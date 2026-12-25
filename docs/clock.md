# The clock (core/clock.py, core/clock_sources.py)

> **In the web version:** open the clock with the button next to the tempo (key c): Internal, MIDI sync or Step advance. Ableton Link, the terminal screen (TUI) and the timing measurements below are only for the desktop version.

The clock is LivePy's heartbeat. Everything is counted in MIDI clock **pulses**:
24 per quarter note, the standard all MIDI gear uses.

## Pulse and step

| | rate | use it for |
|---|---|---|
| `step` | the **subdivision** you choose | almost everything: `livecode()` runs once per step |
| `pulse` | 24 per quarter note, fixed | very fast or very precise timing in `pulses()`: `pulse % 3 == 0` = 32nd notes |

Subdivisions (press **d** to cycle, or choose in the clock window, **c**):

| subdivision | pulses per step | steps per beat | steps per 4/4 bar |
|---|---|---|---|
| 1/4 | 24 | 1 | 4 |
| 1/8 | 12 | 2 | 8 |
| 1/8T (triplets) | 8 | 3 | 12 |
| **1/16** (default) | 6 | 4 | 16 |
| 1/16T | 4 | 6 | 24 |
| 1/32 | 3 | 8 | 32 |
| 1/32T | 2 | 12 | 48 |

So at 1/16, `step % 4 == 0` and `pulse % 24 == 0` both mean "on every beat".

**A new subdivision starts on the next beat**, so your groove stays in time. The step grid
stays aligned to the bar (at 1/16, `step % 16 == 0` is still the downbeat). The step
*number* does jump, because `step` always counts steps since the start, at the current size.

`beat` counts beats in the bar, `bar` counts bars. Change the number of beats per bar in the
clock window. That change waits for the next bar line.

## The four sync modes

Choose in the clock window (**c**) or with keys **1**, **2**, **3**, **4**.

### 1. INTERNAL: LivePy is the master
LivePy makes its own clock at the tempo you set (`tempo(128)` in your code, **+**/**-** keys,
or the clock window). Press **space** to play/stop and **r** to rewind.
To make other gear follow LivePy, switch on *clock out* for an output in the MIDI window
(**m**). LivePy then sends MIDI clock plus Start/Stop to it.

### 2. MIDI SYNC: follow another device
LivePy follows an external MIDI clock (a DAW, drum machine, another computer). Choose the
*clock in* port in the MIDI window. Every incoming clock pulse **is** a LivePy pulse, so you
stay locked to the master's timing exactly. The tempo shown is measured (marked with `~`).

With *follow start/stop* on (default), LivePy plays when the master presses play, stops
when it stops, and jumps when the master sends a song position. Turn it off if your master
sends clock but no Start message.
`tempo()` can't change the tempo in this mode: the master decides.

### 3. STEP ADVANCE: every note is a step
Each incoming note-on (a chosen note, on a chosen port and channel) moves `step` forward by
one. Use it to drive LivePy from a sequencer, a drum pad, or a foot switch. Choose the port
and note in the MIDI window. **Learn** sets the note to the next one you play. Note "any"
reacts to every note.

There are no pulses in this mode, so `pulses()` isn't called and `pulse` conditions never
fire. `livecode()` runs once per incoming note. `beat` and `bar` are
counted from the steps (at 1/16: 4 notes = 1 beat). Note lengths use the tempo LivePy
measures from how fast the notes come in.

### 4. LINK: join an Ableton Link session
[Ableton Link](https://www.ableton.com/link/) connects apps over your network (WiFi or
cable): Ableton Live, Bitwig, many iOS apps, other computers running LivePy. They share
one tempo, one beat grid and (optionally) play/stop. Nobody is the master: anyone can
change the tempo.

LivePy needs one extra package for this mode (the other modes work without it):
```
pip install aalink
```
Then press **4** (or choose LINK in the clock window). The bottom of the TRANSPORT panel
shows how many other apps (*peers*) LivePy found. In Ableton, switch on **Link** (top left)
and, in *Preferences → Link, Tempo & MIDI*, **Start Stop Sync** if you want to share play/stop.

- **Locked to the bar.** LivePy follows the Link beat position itself, not only the tempo,
  so `step`, `beat` and `bar` line up with the other apps. LivePy always starts on a Link
  bar line, the same way Ableton launches a clip. *Beats per bar* in the clock window is
  the bar length (Link calls it the *quantum*). Keep it the same as in your other apps.
- **Tempo.** `tempo(128)`, the **+**/**-** keys and the clock window change the tempo of
  the **whole session**. Every app follows.
- **Play/stop.** With *share play/stop* on (default), **space** in LivePy starts every app
  that has Start Stop Sync on, and pressing play in Ableton starts LivePy (on the next bar).
  Turn it off to start and stop LivePy on its own while staying in time.
- **Rewind (r)** makes the current Link bar LivePy's bar 0. LivePy stays in phase.
- **MIDI clock out** works in this mode too, so gear without Link can follow LivePy, and
  through it the Link session.

#### Offset: when LivePy sounds early or late
Link keeps the *clocks* of all apps together, even over WiFi. But what you **hear** can still
be off: your synth or DAW may add output latency, a busy or slow WiFi connection may need a
moment, or another app may compensate differently. The **offset** shifts LivePy against
the session, in milliseconds. The sign works like a track delay in Ableton:

| offset | effect |
|---|---|
| negative, e.g. `-20` | LivePy plays **20 ms earlier** (use when LivePy sounds late) |
| positive, e.g. `15` | LivePy plays **15 ms later** (use when LivePy sounds early) |

Set it with the keys **,** / **.** (-1 / +1 ms) and **<** / **>** (-10 / +10 ms), in the
clock window, or from your code with `link_offset(-20)`. It applies immediately while
playing and is saved in settings.json (`link_offset_ms`, limit ±1000 ms). Tip: play a
hi-hat on every beat from LivePy and from the other app at the same time, then nudge until
they sound like one.

## Timing quality

The internal clock uses absolute target times, so it never drifts (measured: less than
0.01 ms over minutes), and a special sleep method that keeps each pulse within about a
millisecond (typical error 0.005 ms) while using about 2% of one CPU core. MIDI clock
out is sent first on each pulse, before your code runs, so a slow `livecode()` can never make
the clock you send to other gear wobble.

### Keeping the screen out of the way

LivePy runs the clock, your code and the screen (TUI) inside one Python program. Python
normally does two things that can make the clock late while the screen is busy drawing.
Since 2026-11-27 LivePy handles both (details in `core/realtime.py`):

- **Taking turns.** Only one part of a Python program runs at a time. A busy part used to
  keep its turn for up to 5 ms; now it hands over every 0.5 ms.
- **Cleaning up memory.** Python's "garbage collector" pauses *everything* while it runs,
  for up to 20 ms when the screen is on. LivePy now runs it itself, right after a pulse has
  been handled, in the quiet gap before the next one.

Measured with the TUI on (130 BPM, 60 seconds), how late a pulse could be:

| | 99% of pulses within | worst pulse |
|---|---|---|
| before | 19.2 ms | 30.7 ms |
| now | 0.7 ms | 1.9 ms |

### Checking it yourself

- **In the TUI**: the bottom border of the TRANSPORT panel shows `timing 0.7ms`, the
  worst lateness of recent notes (the clock's own lateness plus the wait before your code
  ran). `late 3` appears if your code ever started more than 30 ms late.
- **Without the TUI**: `python main.py --headless --timing` prints the same numbers every
  10 seconds. Run both and compare.
- A message *"live code started … ms late"* in the LOG means either `livecode()` /
  `pulses()` took too long (a big loop, lots of `log()` lines), or the computer was busy.
  If it only happens with the TUI, please measure and report: `core/realtime.py`
  explains how.

In LINK mode, the same `timing` readout shows how late LivePy fired its pulses compared
with the Link beat grid (measured against a real Link session: worst case about 1–2 ms).

## Coming later
- **Tap-tempo pulses in step-advance mode**: LivePy already measures the speed of the
  incoming notes. Later it can make pulses from that, so `pulse` works there too.
