"""
py/adapter.py  -  LivePy's core/ inside a web page
==================================================
Runs in the browser with Pyodide (Python compiled to WebAssembly). LivePy's own
files are used UNCHANGED. A browser has no threads, no MIDI driver and no real
disk, so this file replaces exactly these parts:

    core/midi_io.py      -> MidiOutputs below: messages get a TIME and go to the page
    InternalClock        -> WebClock: no thread, the page asks for the next pulses
    MidiClockIn          -> WebMidiSync: js/sync.js predicts the master's grid, pulses made ahead
    StepAdvance          -> WebStep: the page sends each trigger note, one step at once
    (LinkClock needs network sockets, which a browser doesn't have.)
    Engine worker thread -> WebEngine: live code runs straight after the pulse
    Reloader file watch  -> WebReloader: the page calls save()

What is NEW in the web version (sounds, kit, fx) is in py/web.py.

HOW TIME WORKS HERE
-------------------
Nothing in this file waits. The page calls render(now, until) every 20 ms: play
every pulse up to `until`, a little ahead of now. Each note carries the moment it
must sound, and the browser's audio clock (or Web MIDI) plays it exactly then.
So Python may be a bit slow or late without anyone hearing it.

The page talks to this file with ONE function: handle(json text) -> json text.
"""

import collections
import heapq
import itertools
import json
import math
import os
import struct
import sys
import types
from pathlib import Path

FOLDER = Path(os.environ.get("LIVEPY_FOLDER", "/livepy"))     # build.py tests with another folder
if str(FOLDER) not in sys.path:
    sys.path.insert(0, str(FOLDER))


# ----------------------------------------------------------------------
# MIDI files (the two readers functions.py imports from core.midi_io)
# ----------------------------------------------------------------------
def _read_tracks(path):
    """(ticks per quarter, [[(ticks, kind, ...)] per track]) of a standard MIDI file."""
    data = Path(path).read_bytes()
    if data[:4] != b"MThd":
        raise ValueError(f"{Path(path).name} is not a MIDI file")
    header = struct.unpack(">I", data[4:8])[0]
    count, quarter = struct.unpack(">HH", data[10:14])
    at, tracks = 8 + header, []
    for _ in range(count):
        size = struct.unpack(">I", data[at + 4:at + 8])[0]
        body, at = data[at + 8:at + 8 + size], at + 8 + size
        i = ticks = status = 0
        events = []

        def number():                       # a variable-length number
            nonlocal i
            value = 0
            while True:
                byte = body[i]
                i += 1
                value = value << 7 | byte & 127
                if byte < 128:
                    return value

        while i < len(body):
            ticks += number()
            if body[i] & 128:
                status = body[i]
                i += 1
            if status == 0xFF:
                kind = body[i]
                i += 1
                size = number()
                events.append((ticks, "meta", kind, body[i:i + size]))
                i += size
            elif status in (0xF0, 0xF7):
                i += number()
            else:
                size = 1 if status >> 4 in (12, 13) else 2
                values = body[i:i + size]
                i += size
                if status >> 4 == 9 and values[1]:
                    events.append((ticks, "on", status & 15, values[0], values[1]))
                elif status >> 4 in (8, 9):
                    events.append((ticks, "off", status & 15, values[0]))
        tracks.append((ticks, events))
    return quarter, tracks


def read_midi_file(path):
    """Same result as core.midi_io.read_midi_file()."""
    names, notes = [], []
    for number, (_, events) in enumerate(_read_tracks(path)[1], start=1):
        names.append(next((e[3].decode("latin1") for e in events
                           if e[1] == "meta" and e[2] == 3), ""))
        notes += [(e[0], number, e[2] + 1, e[3], e[4]) for e in events if e[1] == "on"]
    notes.sort(key=lambda n: (n[0], n[3]))
    return names, notes


def read_midi_timing(path):
    """Same result as core.midi_io.read_midi_timing()."""
    quarter, tracks = _read_tracks(path)
    bar, notes = None, []
    for number, (end, events) in enumerate(tracks, start=1):
        sounding = {}
        for e in events:
            if e[1] == "meta" and e[2] == 0x58 and bar is None:
                bar = round(quarter * 4 * e[3][0] / 2 ** e[3][1])
            elif e[1] == "on":
                sounding.setdefault(e[2:4], []).append(len(notes))
                notes.append([e[0], number, e[2] + 1, e[3], e[4], None])
            elif e[1] == "off" and sounding.get(e[2:4]):
                first = notes[sounding[e[2:4]].pop(0)]
                first[5] = e[0] - first[0]
        for waiting in sounding.values():
            for i in waiting:
                notes[i][5] = end - notes[i][0]
    notes.sort(key=lambda n: (n[0], n[3]))
    return quarter, bar or quarter * 4, [tuple(n) for n in notes]


# ----------------------------------------------------------------------
# MIDI out: every message is written down with its time
# ----------------------------------------------------------------------
def _clamp7(value):
    return min(127, max(0, int(round(float(value)))))     # float(): see core/midi_io.py


def _channel(value):
    return min(15, max(0, int(float(value))))


class MidiOutputs:
    """The same methods as core.midi_io.MidiOutputs. The page empties `events`:
    [time, kind, output 0-3, channel 0-15, value, value, pulse, length in pulses].
    py/web.py adds [time, "set", device, parameter, value] and [time, "free", device, parameter],
    and the hits of smp and brk (outputs 4 and 5, always the built-in sound):
    [time, "hit", output, 0, number, velocity, pulse, length in pulses (0 = all of it),
     {"pitch": semitones, "reverse": bool, "seconds": length in seconds (0 = all of it)}]"""

    def __init__(self, bus):
        self.bus = bus
        self.events = []
        self.now = 0.0                  # the time of the pulse being played
        self.pulse = 0
        self.pulses_per_second = 48.0
        self._slots = [None] * 4 + ["Built-in"] * 2 + [None] * 4    # 4, 5: smp and brk; 6-9: midi5-midi8 (py/web.py)
        self._clock_out = [False] * 10
        self._sounding = {}             # (output, channel, note) -> which note-on it is
        self._offs = []                 # heap of (time, which, key)
        self._later = []                # heap of (time, which, pulse, function, arguments): seq() between steps
        self._count = itertools.count(1)

    def start(self): pass
    def stop(self): self.all_notes_off()

    def assign(self, slot, name):
        if self._slots[slot] != name:
            for key in [k for k in self._sounding if k[0] == slot]:
                self._end(key, self.now)
        self._slots[slot] = name
        return True

    def slot_name(self, slot): return self._slots[slot]
    def set_clock_out(self, slot, enabled): self._clock_out[slot] = bool(enabled)
    def clock_out_enabled(self, slot): return self._clock_out[slot]
    def sounding_count(self): return len(self._sounding)

    def _add(self, time, kind, slot=0, channel=0, a=0, b=0, *more):
        self.events.append([round(time, 5), kind, slot, channel, a, b, *more])

    def _end(self, key, time):
        self._sounding.pop(key, None)
        self._add(time, "off", *key)

    def advance(self, now):
        """Write the note-offs that are due before `now`."""
        while True:
            off = self._offs[0][0] if self._offs else math.inf
            on = self._later[0][0] if self._later else math.inf
            if min(off, on) > now:
                break
            if on < off:                             # a note that starts between two steps
                self.now, _, pulse, fn, args = heapq.heappop(self._later)
                before, self.pulse = self.pulse, pulse
                fn(*args)
                self.pulse = before
                continue
            time, which, key = heapq.heappop(self._offs)
            if self._sounding.get(key) == which:     # else: that note was already ended
                self._end(key, time)
        self.now = max(self.now, now)

    def later(self, seconds, since, fn, *args):
        """Call fn(*args) this many seconds after the pulse being played (`since` is for the desktop)."""
        heapq.heappush(self._later, (self.now + seconds, next(self._count),
                                     round(self.pulse + seconds * self.pulses_per_second, 3), fn, args))

    def play_note(self, slot, note, velocity=100, channel=0, seconds=0.1, mono=False):
        note, velocity, channel = _clamp7(note), _clamp7(velocity), _channel(channel)
        if self._slots[slot] is None or velocity == 0:
            return
        key, which = (slot, channel, note), next(self._count)
        if key in self._sounding:
            self._end(key, self.now)
        seconds = max(0.02, float(seconds))
        self._add(self.now, "on", *key, velocity, self.pulse,
                  round(seconds * self.pulses_per_second, 2))
        if mono:
            for other in [k for k in self._sounding if k[:2] == key[:2] and k != key]:
                self._end(other, self.now)
        self._sounding[key] = which
        heapq.heappush(self._offs, (self.now + seconds, which, key))

    def play_hit(self, slot, number, velocity=100, seconds=0, pitch=0, reverse=False):
        velocity = _clamp7(velocity)
        if velocity == 0:
            return
        length = round(seconds * self.pulses_per_second, 2) if seconds else 0
        self._add(self.now, "hit", slot, 0, number, velocity, self.pulse, length,
                  {"pitch": round(pitch, 3), "reverse": reverse, "seconds": round(seconds, 4)})

    def send_cc(self, slot, control, value, channel=0):
        self._add(self.now, "cc", slot, _channel(channel), _clamp7(control), _clamp7(value))

    def send_pitchbend(self, slot, value, channel=0):
        self._add(self.now, "bend", slot, _channel(channel),
                  round(min(1.0, max(-1.0, float(value))), 4))

    def send_program(self, slot, program, channel=0):
        self._add(self.now, "program", slot, _channel(channel), _clamp7(program))

    def _to_clocks(self, kind, value=0):
        for slot, enabled in enumerate(self._clock_out):
            if enabled:
                self._add(self.now, kind, slot, 0, value)

    def send_clock_tick(self): self._to_clocks("clock")
    def send_transport(self, what): self._to_clocks(what)
    def send_song_position(self, sixteenths): self._to_clocks("songpos", int(sixteenths))

    def all_notes_off(self, panic=False):
        for key in list(self._sounding):
            self._end(key, self.now)
        self._offs.clear()
        self._later.clear()
        if panic:
            self._add(self.now, "panic")


class MidiInputs:
    """MIDI in: the page passes on what Web MIDI hears."""

    def __init__(self, bus):
        self._listeners = []

    def subscribe(self, name, callback):
        self._listeners.append(callback)
        return lambda: self._listeners.remove(callback)

    def close_all(self): self._listeners.clear()

    def feed(self, message):
        for callback in list(self._listeners):
            callback(message)


backend = types.ModuleType("core.midi_io")
for part in (read_midi_file, read_midi_timing, MidiOutputs, MidiInputs):
    setattr(backend, part.__name__, part)

import core  # noqa: E402

sys.modules["core.midi_io"] = core.midi_io = backend      # functions.py imports it by name

from core import api, clock_sources, config, engine, reloader, system  # noqa: E402

import web  # noqa: E402

web.install(api)


# ----------------------------------------------------------------------
# The three parts of the engine that would start a thread
# ----------------------------------------------------------------------
class WebClock(clock_sources.InternalClock):
    def activate(self): pass
    def deactivate(self): self._playing.clear()


class WebMidiSync(WebClock):
    """MIDI SYNC. A browser can't play a pulse the moment its clock byte arrives (LivePy plays 0.15 s
    ahead), so js/sync.js measures the master's clock, sets this tempo (Page.sync_tempo), starts and
    stops it (Page.sync_start / sync_stop) and nudges the pulses onto the master's grid (Page.nudge).
    The pulses themselves are made like the internal clock's."""
    mode = config.CLOCK_MIDI
    warned = False

    def play(self):
        return False                 # Play: only with the master (js/sync.js decides, then calls start)

    def start(self):
        return super().play()

    def set_tempo(self, bpm):
        if not self.warned:
            self.warned = True
            self.engine.bus.warn("tempo() and the tempo buttons are ignored in MIDI SYNC: the master sets the tempo.",
                                 "clock")

    def status(self):
        return "following MIDI clock from the page"


class WebStep(clock_sources.ClockSource):
    """STEP ADVANCE. The page passes on every trigger note it accepts (port, note and channel are
    chosen in the clock window) as Page.step_in(time): one step, played at once. No pulses."""
    mode = config.CLOCK_STEP
    has_pulses = False

    def __init__(self, engine):
        super().__init__(engine)
        self.times = collections.deque(maxlen=9)

    def add(self, at):
        if self.times and at - self.times[-1] > 4.0:      # a pause: measure again
            self.times.clear()
        self.times.append(at)

    def tempo(self):
        """Measured from how fast the trigger notes come (one note = one step)."""
        if len(self.times) < 3:
            return None
        gap = (self.times[-1] - self.times[0]) / (len(self.times) - 1)
        return 60.0 / (gap * self.engine.transport.steps_per_beat) if gap > 0 else None

    def status(self):
        return "trigger notes from the page"


class WebEngine(engine.Engine):
    def start(self):
        for slot, name in enumerate(self.settings.outputs):
            self.outputs.assign(slot, name)
        self.source.activate()
        self.note_input.open("web", 0)

    def on_source_step(self):          # step advance: no queue and no thread here
        tick = self.transport.advance_step()
        self.outputs.pulse = tick.pulse
        try:
            self._tick_handler(tick)
        except Exception as exc:  # noqa: BLE001
            self.bus.error(f"tick handler crashed: {exc}", "engine", throttle=2.0)
        return tick

    def on_source_pulse(self):
        tick = self.transport.advance_pulse()
        self.outputs.pulse = tick.pulse
        self.outputs.send_clock_tick()
        try:
            self._tick_handler(tick)
        except Exception as exc:  # noqa: BLE001 - the reloader catches its own; belt and braces
            self.bus.error(f"tick handler crashed: {exc}", "engine", throttle=2.0)
        return tick


class Sequence:
    """The script sequencer: rows of (script, how long), played in order.

    How long: a whole number = bars, counted from the bar the row started in; anything else is
    a condition in Python, like the `when` of hold(): `every(64)`, `bar % 16 == 15 and beat == 3`.
    It is checked at every step (in the playing script, so every() and the counters work there),
    and the next row starts at the step where it is True.
    A row starts at a bar's first step, or at once when Play starts the sequence from the top."""

    def __init__(self):
        self.rows, self.on, self.loop = [], False, True
        self.row = None                 # the row playing (None: not started)
        self.start_bar = 0
        self.steps = 0                  # steps since the row started
        self.cued = None                # a row to start at the next bar (click on a row, or Play)
        self.now = False                # start `cued` at the next step, not the next bar
        self.last_bar = None
        self.steps_per_bar = 16
        self.warned = set()

    def set(self, rows, on, loop):
        """rows: [[name, text, how long], ...] from the page."""
        parsed = []
        for name, text, length in rows:
            length = str(length).strip() or "4"
            bars, when = (int(length), None) if length.isdigit() else (None, length)
            if when is not None:
                try:
                    when = compile(when, f"sequence: {name}", "eval")
                except SyntaxError as exc:
                    raise ValueError(f"the sequence: '{length}' is not a number of bars or a condition: {exc.msg}") from None
            parsed.append({"name": name, "text": text, "bars": max(1, bars) if bars is not None else None,
                           "when": when, "length": length})
        started = on and not self.on
        self.rows, self.on, self.loop = parsed, on, loop
        if not parsed or not on:
            self.row = self.cued = None
        elif self.row is not None and self.row >= len(parsed):
            self.row = len(parsed) - 1
        if started:
            self.cue(0)

    def cue(self, index, now=False):
        if self.rows:
            self.cued, self.now = index % len(self.rows), now

    def status(self):
        if not self.on:
            return None
        row = self.rows[self.row] if self.row is not None else None
        return {"row": self.row, "cued": self.cued, "bars": row and row["bars"],
                "elapsed": round(self.steps / self.steps_per_bar, 3) if row else 0}


class WebReloader(reloader.Reloader):
    def start(self):
        self.sequence = Sequence()
        self.release_after = None       # (sound settings before a sequence switch, steps to wait)
        self._reload(functions_changed=True, startup=True)

    before = None                       # (the version that played before this save, its sound settings)

    # --- the script sequencer ---------------------------------------------------------------
    def run_tick(self, tick):
        seq = self.sequence
        if tick.is_step and seq.on and seq.rows:
            new_bar = tick.bar != seq.last_bar
            seq.last_bar, seq.steps_per_bar = tick.bar, tick.steps_per_bar
            target = None
            if seq.cued is not None and (new_bar or seq.now or seq.row is None and tick.step == 0):
                target = seq.cued
            elif seq.row is not None:
                row = seq.rows[seq.row]
                if row["bars"] is not None:
                    done = new_bar and tick.bar - seq.start_bar >= row["bars"]
                else:
                    done = seq.steps > 0 and self._condition(row, tick)
                if done:
                    target = seq.row + 1
                    if target >= len(seq.rows):
                        target = 0 if seq.loop else None
                        if target is None:
                            seq.start_bar, seq.steps = tick.bar, 0     # the last row plays on
            if target is not None:
                self._switch(target, tick)
            seq.steps += 1
        super().run_tick(tick)
        if tick.is_step and self.release_after:
            memory, wait = self.release_after
            self.release_after = (memory, wait - 1) if wait > 1 else None
            if wait <= 1:
                web.board.after_test()      # what the new script didn't set in its first bar goes back

    def _condition(self, row, tick):
        """A row's condition, in the playing script, with this step's counters."""
        version = self._current
        if version is None:
            return False
        namespace = version.livecode.__dict__
        values = {"step": tick.step, "beat": tick.beat, "bar": tick.bar, "pulse": tick.pulse}
        values.update({name: tick.bar // n for n, name in zip(api.BAR_GROUPS, api.BAR_GROUP_NAMES)})
        version.functions.__dict__.update(values)          # every() and friends read them there
        namespace.update(values)
        try:
            return bool(eval(row["when"], namespace))                     # noqa: S307 - your own condition
        except Exception as exc:  # noqa: BLE001
            if row["length"] not in self.sequence.warned:
                self.sequence.warned.add(row["length"])
                self.bus.error(f"sequence: '{row['length']}' doesn't work: {type(exc).__name__}: {exc}", "sequence")
            return False

    def _switch(self, index, tick):
        """Start row `index`: load its script now (its top lines run now, in time), play it."""
        seq, row = self.sequence, self.sequence.rows[index]
        seq.cued, seq.now = None, False
        seq.row, seq.start_bar, seq.steps = index, tick.bar, 0
        path, functions = self.livecode_path, self._current.functions if self._current else self._bare_functions()
        memory = web.board.before_save()
        self.livecode_path = self.folder / "scripts" / f"{row['name']}.py"
        self.livecode_path.parent.mkdir(exist_ok=True)
        self.livecode_path.write_text(row["text"], encoding="utf-8")
        try:
            livecode, entry, fast = self._load_livecode(functions)
        except reloader.LoadError as exc:
            web.board.values, web.board.set_in, web.board.version = memory
            self.bus.error(f"sequence row {index} ({row['name']}): {exc}  ->  the previous script plays on", "sequence")
            return
        finally:
            self.livecode_path = path
        version = reloader.Version(functions, livecode, entry, fast,
                                   self._step_hook(functions),
                                   self._optional(functions.__dict__, reloader.PULSE_HOOK), origin="livecode")
        version.verified = True                 # trusted: an error is logged, the script plays on
        self._current = version
        self.release_after = (memory, tick.steps_per_bar)
        self.bus.info(f"sequence: row {index}, {row['name']} ({row['length']}{' bars' if row['bars'] else ''})", "sequence")

    def save(self, name, text):
        (self.folder / name).write_text(text, encoding="utf-8")
        old, events = self._current, len(web.board.outputs.events)
        memory = web.board.before_save()
        self._reload(functions_changed=(name == "functions.py"))
        if self._current is old:                                # refused
            del web.board.outputs.events[events:]
            web.board.values, web.board.set_in, web.board.version = memory
        else:
            self.before = (old, memory)

    def settle(self):
        """After every pulse: has the last save been tested, or reverted?"""
        if self.before and self.testing_progress() is None:
            old, memory = self.before
            self.before = None
            if self._current is old:
                web.board.after_refusal(memory)
            else:
                web.board.after_test()


clock_sources.SOURCES[config.CLOCK_INTERNAL] = WebClock
clock_sources.SOURCES[config.CLOCK_MIDI] = WebMidiSync
clock_sources.SOURCES[config.CLOCK_STEP] = WebStep
system.Engine, system.Reloader = WebEngine, WebReloader


# ----------------------------------------------------------------------
# What the page can ask for
# ----------------------------------------------------------------------
class Page:
    MAX_LATE_PULSES = 2             # further behind than this: skip ahead (as InternalClock)

    def __init__(self):
        self.next_pulse = 0.0       # when the next pulse sounds
        self.count = 0              # pulses played so far: sync in (js/sync.js) lines these up with the master's clocks
        self.hand = None            # what sounds.py set (a list), or False when it failed: once, in the next report
        self.logs, self.steps = [], []
        self.skipped = 0
        settings = config.Settings(autostart=False, outputs=["Built-in"] * 4)
        self.system = system.LivePySystem(settings, folder=FOLDER, persist=False,
                                          midi_backend=backend)
        web.board.outputs = self.system.outputs
        self.system.bus.subscribe(self._on_event)
        self.system.start()
        self.engine, self.out = self.system.engine, self.system.outputs

    def _on_event(self, event):
        if event.kind == "log":
            self.logs.append([event.data["level"], event.data["source"], event.data["text"]])

    # --- time ----------------------------------------------------------
    def render(self, now, until):
        if self.engine.source.playing and self.engine.source.has_pulses:     # step advance: step_in() instead
            gap = self._gap()
            if now - self.next_pulse > gap * self.MAX_LATE_PULSES:   # the page was asleep
                self.skipped += 1
                self.next_pulse = now + 0.02
            while self.next_pulse < until:
                self.out.pulses_per_second = 1 / gap
                self.out.advance(self.next_pulse)
                tick = self.engine.on_source_pulse()
                self.system.reloader.settle()
                if tick.is_step:
                    self.steps.append([round(self.next_pulse, 5), tick.pulse, tick.step, tick.beat,
                                       tick.bar, tick.steps_per_bar, tick.steps_per_beat])
                gap = self._gap()            # tempo() may just have changed it
                self.next_pulse += gap
                self.count += 1
        else:
            self.out.advance(now)            # long notes still end on time after a stop

    def _gap(self):
        return 60.0 / (self.engine.source.tempo() * 24)

    # --- buttons ---------------------------------------------------------
    def play(self, now):
        if not self.engine.source.playing:
            self.next_pulse = now + 0.06
            self.out.now = max(self.out.now, now)
            self.engine.play()

    def pause(self):
        if self.engine.source.playing:
            self.engine.pause()

    def rewind(self):
        self.engine.rewind()
        self._sequence_to_top()
    def panic(self): self.engine.panic()
    def tempo(self, bpm): self.engine.set_tempo(bpm)
    def subdivision(self, name): self.engine.set_subdivision(name)
    def beats(self, count): self.engine.set_beats_per_bar(count)
    def output(self, slot, name):
        if slot < config.NUM_OUTPUTS:
            self.engine.assign_output(slot, name)
        else:                        # midi5 ... midi8: LivePy's settings only know four outputs
            self.out.assign(slot, name)
    def clock_out(self, slot, enabled): self.out.set_clock_out(slot, enabled)
    def save(self, name, text): self.system.reloader.save(name, text)

    def sequence(self, rows, on, loop):
        """The script sequencer: [[name, text, bars or a condition], ...], on, loop."""
        try:
            self.system.reloader.sequence.set(rows, on, loop)
        except ValueError as exc:
            self.system.bus.error(str(exc), "sequence")

    def cue(self, index, now=False): self.system.reloader.sequence.cue(index, now)

    # --- the clock: INTERNAL, MIDI SYNC, STEP ADVANCE (LINK needs network sockets: not in a browser) ---
    def clock_mode(self, mode):
        if mode not in (config.CLOCK_INTERNAL, config.CLOCK_MIDI, config.CLOCK_STEP):
            return
        source = self.engine.source
        was_playing = source.playing and source.has_pulses     # step advance always counts as "playing"
        self.engine.set_mode(mode)
        if self.engine.source.playing and not was_playing and self.engine.source.has_pulses:
            self.engine.pause()              # LivePy starts the internal clock here; on a page that surprises

    def step_in(self, at):
        """STEP ADVANCE: a trigger note arrived. Play one step, at `at` (just after now)."""
        source = self.engine.source
        if source.mode != config.CLOCK_STEP:
            return
        source.add(at)
        self.out.advance(at)
        bpm = source.tempo() or self.engine._last_tempo or self.engine.settings.tempo
        self.out.pulses_per_second = bpm * 24 / 60
        tick = self.engine.on_source_step()
        self.system.reloader.settle()
        self.steps.append([round(at, 5), tick.pulse, tick.step, tick.beat, tick.bar, tick.steps_per_bar, tick.steps_per_beat])

    # MIDI SYNC: js/sync.js measures the master, these keep LivePy on its grid
    def sync_tempo(self, bpm):
        if self.engine.source.mode == config.CLOCK_MIDI:
            self.engine.source._bpm = min(999.0, max(20.0, float(bpm)))

    def sync_start(self, now, at, from_top=True):
        """The master's Start (from the top) or Continue: the first pulse sounds at `at`."""
        if self.engine.source.mode != config.CLOCK_MIDI:
            return
        self.engine.on_source_transport("start" if from_top else "continue")
        if from_top:
            self._sequence_to_top()
        self.next_pulse = at
        self.out.now = max(self.out.now, now)
        self.engine.source.start()
        self.system.bus.emit("clock", what="start")

    def sync_stop(self):
        if self.engine.source.mode == config.CLOCK_MIDI and self.engine.source.playing:
            self.engine.source.pause()
            self.engine.on_source_transport("stop")

    def sync_position(self, pulse):
        self.engine.on_source_transport("position", pulse=int(pulse))

    def nudge(self, seconds):
        """Move the coming pulses a little earlier (-) or later (+), to stay on the master's grid."""
        self.next_pulse += float(seconds)

    def _sequence_to_top(self):
        seq = self.system.reloader.sequence
        if seq.on:
            seq.row, seq.last_bar = None, None
            seq.cue(0)
    def presets(self, names): web.board.presets = names      # {"synth": [...], ...}: your own ones too

    def note_in(self, note, velocity, channel):
        self.system.inputs.feed(types.SimpleNamespace(
            type="note_on", note=note, velocity=velocity, channel=channel))

    def sounds(self, text):
        """sounds.py: run it with LivePy's names. What it sets comes back as "hand" in the report and
        becomes the presets, knobs and mixer (js/app.js applyHand), as if you had turned them."""
        web.board.hand = []
        try:
            namespace = {name: getattr(api, name) for name in api.__all__ if hasattr(api, name)}
            exec(compile(text, "sounds.py", "exec"), namespace)
            self.hand = web.board.hand
        except Exception as exc:  # noqa: BLE001
            line = getattr(exc, "lineno", None)
            if line is None:
                frames = [f for f in __import__("traceback").extract_tb(exc.__traceback__) if f.filename == "sounds.py"]
                line = frames[-1].lineno if frames else None
            where = f" line {line}" if line else ""
            self.system.bus.error(f"sounds.py{where}: {type(exc).__name__}: {exc}", "sounds")
            self.hand = False
        finally:
            web.board.hand = None

    def midifile(self, name, data):
        folder = FOLDER / "midifiles"
        folder.mkdir(exist_ok=True)
        (folder / Path(name).name).write_bytes(bytes(data))

    def forget_midifile(self, name):
        (FOLDER / "midifiles" / Path(name).name).unlink(missing_ok=True)

    # --- what the page shows ------------------------------------------------
    def report(self):
        st, files = self.engine.status(), self.system.reloader.status
        reply = {
            "events": self.out.events, "steps": self.steps, "logs": self.logs,
            "status": {
                "playing": st.playing, "tempo": round(st.tempo or self.engine._last_tempo or self.engine.settings.tempo, 2),
                "measured": st.tempo_is_estimate, "known": st.tempo is not None, "mode": st.mode, "subdivision": st.subdivision,
                "beats": st.beats_per_bar, "skipped": self.skipped,
                "files": {name: [f.state, f.message] for name, f in files.items()},
                "testing": self.system.reloader.testing_progress(),
                "sequence": self.system.reloader.sequence.status(),
                "clock": [self.count, round(self.next_pulse, 5)] if st.playing and self.engine.source.has_pulses else None,
            },
        }
        if self.hand is not None:
            reply["hand"], self.hand = self.hand, None
        self.out.events, self.steps, self.logs = [], [], []
        return reply


_page = None


def handle(text):
    """One request from the page: {"do": "render", "args": [...]} -> what happened."""
    global _page
    request = json.loads(text)
    if _page is None:
        _page = Page()
    if request["do"] != "start":
        getattr(_page, request["do"])(*request.get("args", []))
    return json.dumps(_page.report())
