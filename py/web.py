"""
py/web.py  -  live code functions that exist ONLY in the web version
====================================================================
LivePy itself knows nothing about this file. The adapter adds these names next to
midi, tempo() ... when LivePy runs in the page:

    midi4.sound("Lead", lp=70)          the synth of an output: preset and/or parameters
    midi5(60) ... midi8(60)             four more outputs, for MIDI gear only (no built-in sound)
    kit("bd", tune=-3)                  the drum kit
    fx.delay(time=3/16, feedback=78)    the two AUX effects
    fx.reverb("Hall", decay=4)
    smp(3)                              sample 3 of a folder (the samples are numbered from 0)
    brk(step)                           a slice of a loop: brk(0) is the first slice
    smp.sound("Tight", folder="perc")   their settings, as midi4.sound()
    brk.mute()   midi2.volume(50)       the mixer: also .solo(), and kit.mute(), fx.delay.volume() ...
    brk.send(delay=40)                  the mixer's sends to the two effects

All parameters, ranges and factory presets are in py/sounds.json, which the page reads too. Most go
from 0 to 127, as in MIDI; seconds, semitones, octaves, note lengths, dB and pan (-1 to 1) don't.

WHAT THE CODE SETS, AND FOR HOW LONG
------------------------------------
- A value only goes to the page when it CHANGES, so calling these on every step is fine.
- What the code sets wins over the knobs, until you turn that knob.
- After you save, the new version plays one bar. Parameters it did not set in that bar go
  back to the knobs: delete a line, save, and its effect is gone.
- A save that is refused or reverted changes nothing: the old values come back too.
"""

import difflib
import json
from pathlib import Path

TABLE = json.loads((Path(__file__).parent / "sounds.json").read_text(encoding="utf-8"))
PARAMS = {device: {p["id"]: p for p in part["params"] + part.get("kit", [])} for device, part in TABLE.items()}
WHOLE_KIT = [p["id"] for p in TABLE["drums"]["kit"]]      # kit(lp=80): the filter and the grit after all the drums
DRUMS = [d["id"] for d in TABLE["drums"]["drums"]]
PRESET = "preset"           # stored like a parameter with this name


class Board:
    """Remembers what the live code has set, and sends only the changes to the page."""

    def __init__(self):
        self.outputs = None         # MidiOutputs in adapter.py: its events go to the page
        names = Path(__file__).parent / "preset-names.json"      # written by the page: your own ones too
        self.presets = (json.loads(names.read_text(encoding="utf-8")) if names.exists() else
                        {device: list(part["presets"]) for device, part in TABLE.items()})
        self.values = {}            # (device, parameter) -> value set by the code
        self.version = 0            # +1 at every save
        self.set_in = {}            # (device, parameter) -> the version that set it last
        self.hand = None            # a list while sounds.py runs: what it sets becomes the knobs, not code values

    # --- used by the functions below ----------------------------------
    def set(self, device, param, value):
        if self.hand is not None:
            self.hand.append([device, param, value])
            return
        key = (device, param)
        self.set_in[key] = self.version
        if self.values.get(key) != value:
            self.values[key] = value
            self._send(device, param, value)

    def _send(self, device, param, value):
        if self.outputs is not None:
            self.outputs.events.append([round(self.outputs.now, 5), "set", device, param, value])

    def _let_go(self, key):
        self.values.pop(key, None)
        self.set_in.pop(key, None)
        if key[1] != PRESET and self.outputs is not None:       # a chosen preset simply stays
            self.outputs.events.append([round(self.outputs.now, 5), "free", *key])

    # --- used by the adapter, around a save ------------------------------
    def before_save(self):
        """Call before loading new code. Returns what after_refusal() needs."""
        memory = (dict(self.values), dict(self.set_in), self.version)
        self.version += 1
        for key in [k for k in self.values if k[1] == PRESET]:   # so the code can choose it again
            del self.values[key]
        return memory

    def after_refusal(self, memory):
        """The old code plays on: give it back its values."""
        values, self.set_in, self.version = dict(memory[0]), dict(memory[1]), memory[2]
        for key in [k for k in self.values if k not in values]:
            self._let_go(key)
        for (device, param), value in values.items():
            if self.values.get((device, param)) != value:
                self._send(device, param, value)
        self.values = values

    def after_test(self):
        """The new version has played a bar: forget what only the old one set."""
        for key in [k for k, version in self.set_in.items() if version < self.version]:
            self._let_go(key)


board = Board()


hinted = set()


def _hint(who, name, value):
    """0.5 where it goes from 0 to 127 is probably code from before: say so, once."""
    if (who, name) not in hinted and log is not None:
        hinted.add((who, name))
        log(f"{who}: {name}={value:g} is almost 0: {name} goes from 0 to 127 (0.5 is now 64)")


log = None                  # LivePy's log(), from install()


def _checked(who, kind, name, value):
    """The value, inside its range. A name that doesn't exist is an error: probably a typo."""
    p = PARAMS[kind].get(name)
    if p is None:
        for new in PARAMS[kind].values():
            if new.get("was") == name:
                raise TypeError(f"{who}: '{name}' is now called '{new['id']}', from 0 to 127: {new['id']}=80")
        close = difflib.get_close_matches(name, PARAMS[kind], 1)
        raise TypeError(f"{who} has no '{name}'. " + (f"Did you mean '{close[0]}'?" if close else
                        "It has: " + ", ".join(PARAMS[kind])))
    if "choices" in p:
        for choice in p["choices"]:
            if str(value).lower() == choice.lower():
                return choice
        if p.get("open"):
            return str(value)
        raise ValueError(f"{who}: {name} can be {', '.join(p['choices'])}, not {value!r}")
    try:
        number = float(value)
    except (TypeError, ValueError):
        what = "the number of a file in the folder (0 is the first)" if p.get("wrap") else f"a number, {p['min']} to {p['max']}"
        raise ValueError(f"{who}: {name} is {what}, not {value!r}") from None
    if p.get("real") and 0 < number < 1 and number != int(number):
        _hint(who, name, value)
    if p.get("wrap"):                   # a file of a folder: any whole number, it wraps around
        return int(round(number))
    return round(min(p["max"], max(p["min"], number)), 5)


def _preset(who, kind, name):
    for known in board.presets[kind]:
        if known.lower() == str(name).lower():
            return known
    raise ValueError(f"{who}: there is no preset {name!r}. There are: {', '.join(board.presets[kind])}")


def _change(who, device, kind, preset, params):
    params = {name: _checked(who, kind, name, value) for name, value in params.items()}
    if preset is not None:
        board.set(device, PRESET, _preset(who, kind, preset))
    for name, value in params.items():
        board.set(device, name, value)


# ----------------------------------------------------------------------
# What live code sees
# ----------------------------------------------------------------------
def sound(self, preset=None, **params):
    """midi4.sound("Lead", lp=70, delay=40): preset and/or parameters of this output's sound.
    smp.sound() and brk.sound() have their own parameters (see sounds.json)."""
    _change(f"{self.name}.sound()", self.name, getattr(self, "kind", "synth"), preset, params)


class Track:
    """The mixer, from the code. Every track has these: midi ... midi8, smp, brk, kit, fx.delay, fx.reverb, fx.master.
    Like sound(), what the code sets wins over the mixer until you click it, and a deleted line lets go."""

    def mute(self, on=True):
        """brk.mute() silences it, brk.mute(False) brings it back. Also: brk.mute(every(32))"""
        board.set("mixer", f"{self.name}.mute", "On" if on else "Off")

    def solo(self, on=True):
        """only the soloed tracks play (the effects too)"""
        board.set("mixer", f"{self.name}.solo", "On" if on else "Off")

    def volume(self, value):
        """100 = 0 dB, 50 = -12 dB, 0 = silent, up to 127 (+4 dB)"""
        board.set("mixer", f"{self.name}.volume", _checked(f"{self.name}.volume()", "mixer", "volume", value))

    def send(self, delay=None, reverb=None):
        """the mixer's sends of this track: brk.send(delay=40, reverb=25). 0 to 127, after its volume"""
        for effect, value in (("delay", delay), ("reverb", reverb)):
            if value is not None:
                board.set("mixer", f"{self.name}.{effect}", _checked(f"{self.name}.send()", "mixer", effect, value))


def _number(value):
    """A sample or slice: a whole number, or (smp only) part of a file name."""
    if isinstance(value, str):
        return value
    return int(float(value))


def sample_out(api):
    """smp and brk: outputs whose 'note' is the number of a sample or a slice."""

    class SampleOut(api.MidiOut):
        def __init__(self, slot, name, kind):
            super().__init__(slot)
            self.name, self.kind = name, kind

        def __call__(self, number=0, velocity=100, length=None, pitch=0, reverse=False, channel=1):
            """smp(3) plays sample 3 of the folder, brk(3) slice 3 of the loop. A list plays several.
            length cuts it short (a note length: 1/32), pitch is in semitones, reverse=True backwards."""
            engine = api._engine
            if engine is None or number is None:
                return
            if isinstance(number, api.TimedNotes):        # smp(seq([0, (1, 2)])): each at its own time
                for late, slot, one in number:
                    with api._later(late):
                        self(one, velocity, slot if length is None else length, pitch, reverse)
                return
            numbers = number if isinstance(number, (list, tuple, set, frozenset, range)) else [number]
            seconds = engine.seconds_for(float(length)) if length else 0
            for n in numbers:
                if n is not None:
                    api._send(engine.outputs.play_hit, self.slot, _number(n), velocity, seconds, float(pitch), bool(reverse))

        note = __call__

        def cc(self, *args, **kwargs):
            raise TypeError(f"{self.name} has no cc(): use {self.name}.sound(...) for its settings")

        bend = program = cc

    return SampleOut(4, "smp", "smp"), SampleOut(5, "brk", "brk")


def midi_only(api):
    """midi5 ... midi8: like midi ... midi4, for MIDI gear only. The page chooses the port and channel."""

    class MidiOnly(api.MidiOut):
        def __init__(self, slot, name):
            super().__init__(slot)
            self.name = name

        def sound(self, *args, **kwargs):
            raise TypeError(f"{self.name} only plays MIDI gear: it has no built-in sound. Choose its port in the "
                            f"mixer; for the gear's knobs use {self.name}.cc(74, 90)")

        def send(self, *args, **kwargs):
            raise TypeError(f"{self.name} only plays MIDI gear: it has no sends to the effects")

    return [MidiOnly(6 + i, f"midi{5 + i}") for i in range(4)]


MIDI_ONLY = ["midi5", "midi6", "midi7", "midi8"]


class _Kit(Track):
    """kit("Boom kit")            choose a drum kit
    kit("bd", tune=-3)         change one drum: bd sn rim cp hh oh tom cy ride perc
    kit("sn", "cp", reverb=50)  or several
    kit(delay=25)              or all of them
    kit(lp=80, drive=40)       the whole kit together: hp, lp, reso, drive, crush
    kit.mute()  kit.volume(70)  the drums in the mixer"""
    name = "drums"

    def __call__(self, *names, **params):
        _kit(*names, **params)


def _kit(*names, **params):
    drums = []
    for name in names:
        name = getattr(name, "__name__", name)          # kit(bd, tune=-3) works too
        if name in DRUMS:
            drums.append(name)
        else:
            board.set("drums", PRESET, _preset("kit()", "drums", name))
    for name, value in params.items():
        value = _checked("kit()", "drums", name, value)
        if name in WHOLE_KIT:
            if drums:
                raise TypeError(f"kit(): {name} is for the whole kit, not for one drum: kit({name}={value:g})")
            board.set("drums", f"kit.{name}", value)
            continue
        only = PARAMS["drums"][name].get("only", DRUMS)
        for drum in drums or DRUMS:
            if drum in only:
                board.set("drums", f"{drum}.{name}", value)


kit = _Kit()


class _Effect(Track):
    def __init__(self, name):
        self.name = name

    def __call__(self, preset=None, **params):
        _change(f"fx.{self.name}()", self.name, self.name, preset, params)


class fx:
    """The two AUX effects. How much each sound sends to them: sound(delay=, reverb=), kit(delay=, reverb=).
    fx.delay("Dub echo", time=3/16, feedback=90). Not the same as delay(midi, bars), which repeats notes.
    fx.reverb("Hall", decay=4, predelay=0.02)
    fx.delay.mute(), fx.reverb.volume(50): their returns in the mixer
    fx.master("OTT", depth=64): the master, with a three-band compressor and a limiter. fx.master.volume(80)"""
    delay = _Effect("delay")
    reverb = _Effect("reverb")
    master = _Effect("master")


def install(api):
    """Add the names above to LivePy's built-ins (core/api.py), in memory only."""
    global log
    log = api.log
    api.MidiOut.sound = sound
    for name in ("mute", "solo", "volume", "send"):
        setattr(api.MidiOut, name, getattr(Track, name))
    api.kit, api.fx = kit, fx
    api.smp, api.brk = sample_out(api)
    for out in midi_only(api):
        setattr(api, out.name, out)
    api.__all__ += [name for name in ("kit", "fx", "smp", "brk", *MIDI_ONLY) if name not in api.__all__]
