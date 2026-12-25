# livecode.py: writing music

> **In the web version:** save with Ctrl+S (Mac: Cmd+S). Your scripts and the examples are in Open, top right. Choose MIDI ports in the mixer; `log()` and `print()` write in the Log, bottom right.

`livecode.py` is the file you edit during a performance. It holds your music in up to
two functions:

| function | runs | use it for |
|---|---|---|
| `livecode()` | **once per step** (every 1/16 by default) | almost everything: beats, melodies, chords, randomness |
| `pulses()` | **on every MIDI clock pulse** (24 per beat). *Optional.* | the occasional fast detail: rolls, flams, ratchets |

Save the file and the new version plays from the very next pulse.

The empty starting point:

```python
from functions import *

def livecode():
    pass
```

- `from functions import *` gives you everything from functions.py and all
  built-ins. It mainly helps your code editor; LivePy also works without it.
- Replace `pass` with your music. Everything inside `livecode()` must be indented
  (4 spaces is the norm).
- For triplets, quintuplets and fast groups, `seq()` is easier than `pulses()`: see
  [functions.md](functions.md#a-bar-from-a-list-seq).
- You only write `pulses()` when you need it. Leave it out and it simply doesn't run.

---

## The counters

These numbers are always available. They are what your music "counts" with.

| name | what it counts | example values |
|---|---|---|
| `step` | Steps. One step = the **subdivision** you chose (1/16 by default). Never stops counting up. | at 1/16: 0 … 15 is one bar of 4/4 |
| `beat` | Which beat of the bar. | 0, 1, 2, 3, 0, 1 … |
| `bar` | Bars. Never stops counting up. | 0, 1, 2 … |
| `bar2` … `bar16` | Bars counted in groups: `bar4` goes up by one every 4 bars (it's `bar // 4`). For any other size: `bars(32)`. | `bar4`: 0, 0, 0, 0, 1, 1 … |
| `pulse` | MIDI clock pulses. 24 per quarter note. Never stops counting up. | 0, 1, 2 … 23 (one beat), 24 … |

Use `%` ("modulo", the remainder after dividing) to make repeating patterns:

```python
def livecode():
    if step % 4 == 0:       bd()     # every 4th step: every beat at 1/16
    if step % 16 == 0:      cy()     # once per bar
    if step % 8 == 4:       sn()     # steps 4, 12, 20… : the backbeat
    if bar % 4 == 3:        oh()     # every step of every 4th bar
    if chance(25):          hh()     # a quarter of the steps
    midi(walk(step, [60, 63, 67]))   # a note on every step
    midi2(chord(walk(bar4, [I, IV])), length=1)   # chord changes every 4 bars
```

`walk(step, list)` picks the item that belongs to this step, whether you play it or not.
`next(list)` instead gives the next item **each time it's called**, so with a rhythm every
hit gets the next note: `if euclid(step, 3, 8): midi(next([60, 63, 67, 70]))`. Every
`next()` in your code keeps its own place; give several the same name to share one:
`next(notes, "lead")`. See [functions.md](functions.md#rhythm).

Because `livecode()` runs once per step, everything in it happens once per step: a note
without a condition plays once, `chance(25)` is a real 25% per step, and `harp()` or your
own counters move on by one.

---

## Going faster: `pulses()`

`pulses()` runs on all 24 pulses of every beat. At 1/16 that's 6 times per step, so
**anything in it without a `pulse` condition happens 6 times per step.** Always decide the
timing with `pulse`:

```python
def pulses():
    if pulse % 24 == 12:                   # exactly halfway through each beat
        hh()
    if beat == 3 and pulse % 4 == 0:       # a 16th-triplet roll on the last beat
        sn(60)
    if bar % 4 == 3 and pulse % 3 == 0:    # 32nd-note hats in every 4th bar
        hh(40)
```

- `step`, `beat` and `bar` tell you *where you are* (they stay the same for all pulses of
  a step); `pulse` tells you *when* to play.
- On a pulse that starts a step, `livecode()` runs first, then `pulses()`.
- Keep random things and counters in `livecode()`, unless you really want them 24 times
  per beat.
- In **step advance** mode there are no pulses: `pulses()` isn't called, and `pulse`
  conditions in `livecode()` never come true. (In the LOG, `pulse` then shows with a `~`.)

---

## Playing notes: `midi()`

There are four outputs: `midi`, `midi2`, `midi3`, `midi4`. Each one is connected to a
MIDI port in the MIDI setup (press **M**).

```python
midi(60)                        # middle C, velocity 100, a 1/16 note, channel 1
midi(60, 80)                    # velocity 80
midi(60, 80, 1/4)               # a quarter note long
midi(36, length=1, channel=10)  # a whole note on channel 10
midi([60, 64, 67])              # a chord: any list of notes
midi2(48)                       # the same, on output 2
midi2(chord(c), octave=-1)      # a whole chord an octave lower
```

| argument | meaning | default |
|---|---|---|
| note | 0–127 (60 = middle C, C4). Or a list of notes. | – |
| velocity | 1–127 (how hard). | 100 |
| length | fraction of a **whole note**: `1` = whole note (a bar of 4/4), `1/4` = quarter, `1/16` = sixteenth. | 1/16 |
| channel | 1–16 | 1 |
| octave | moves every note this many octaves: `1` up, `-1` down. Happens before min/max. | 0 |
| min, max | the lowest and highest note that may play (both included); notes outside are not played. Give one or both. | no limit |
| wrap | `True`: notes outside min/max are moved by octaves into the range instead of dropped. | False |
| poly | `False`: monophonic, see below. | True |

Values that are too big or too small are clamped to the MIDI range instead of giving an error.

### Keeping notes in a range

```python
midi2(melody, min=36, max=96)             # notes below 36 or above 96 are skipped
midi2(melody, min=36, max=96, wrap=True)  # ... or folded back in by octaves
midi3(chord(c) + 24, max=84, wrap=True)   # only a ceiling
```

With `wrap=True` a note above `max` comes down by octaves until it fits (99 -> 87, same
note name) and a note below `min` goes up, so one note too high stays near the top
instead of turning into a bass note. If a folded note lands on a pitch that is already
in the chord, it is played once. With a range smaller than an octave, a note whose name
doesn't fit is skipped.

### Monophonic: `poly=False`

```python
midi3(bassline, 100, 1/4, poly=False)   # each new note ends the one still sounding
midi3(chord(c), poly=False)             # a chord: only its highest note plays
```

The newest note always wins: it ends every note still sounding on that output and
channel, also notes played without `poly=False`. It goes legato: the new note-on is sent
first and the old note-off right after, so a mono synth hears the notes overlap and can
glide (portamento) instead of restarting its envelope. Other channels are not touched.

To give an output a range, make it mono or move it by octaves for the whole script, write
`midi2 = limit(midi2, 36, 96, wrap=True)`, `midi3 = limit(midi3, poly=False)` or
`midi4 = limit(midi4, octave=-1)` above `livecode()`; see [functions.md](functions.md).

### Other messages

```python
midi.cc(74, 100)          # control change: controller 74 to 100 (0-127)
midi.cc(1, lfo(32))       # mod wheel following an LFO
midi.bend(0.5)            # pitch bend, -1.0 (down) to +1.0 (up)
midi.program(5)           # program change
```

Tip: to control a plug-in parameter, use `midi.cc(...)` and *MIDI learn* it in your DAW.

---

## Controlling the clock from your code

```python
tempo(128)            # set the tempo (internal clock, or the whole Link session)
tempo()               # read the current tempo (also measured in MIDI sync / step mode)
link_offset(-15)      # Ableton Link: play 15 ms earlier (+ = later); link_offset() reads it
subdivision("1/32")   # change the step size (from the next beat): 1/4 1/8 1/8T 1/16 1/16T 1/32 1/32T
subdivision()         # read it: "1/16"
```

It's fine to leave `tempo(128)` at the top of `livecode()`: it only does something when the
value changes.

## Messages to yourself

```python
log("bar", bar)          # shows in the LOG panel
print("hello")           # same thing
```

`livecode()` runs 16 times per bar at 1/16, so guard your logs:
`if step % 16 == 0: log(bar)`. Never log without a condition in `pulses()`.

---

## Keeping values between pulses

Variables you create inside `livecode()` (or `pulses()`) are forgotten after each call. To keep a value,
create it **outside** the function and use `global`:

```python
count = 0

def livecode():
    global count
    if step % 4 == 0:
        count += 1
        midi(48 + count % 12)
```

Values in livecode.py are reset when you save livecode.py. Values in **functions.py** (or an
extension) survive livecode.py saves. See [functions.md](functions.md).

---

## When you make a mistake

Nothing stops. LivePy refuses a save with a typo, or reverts it within one bar if it breaks
while playing, and keeps playing the previous version. The CODE panel and the LOG show what
happened, with the line number:

```
livecode.py: unknown name 'bx' (line 3). Typo? Or a function that isn't defined in functions.py?
livecode.py line 4: AttributeError: 'MidiOut' object has no attribute 'ccc'   ->  midi.ccc(1, 1)
```

Fix it and save again. The full story is in [reloader.md](reloader.md).

**Never needed: extra import lines.** Everything from functions.py and the extensions
(`deg`, `chord`, `bd`…) is already available in livecode.py. Some code editors add an
import line automatically when you accept an autocomplete suggestion, for example
`from LivePy.extensions.scales import deg`. That line breaks the save: delete it.
VS Code users: LivePy includes a `.vscode/settings.json` that switches this off. In other
editors, look for a setting called "auto import" (or similar) and turn it off for LivePy.

---

## Cheat sheet

```python
from functions import *

def livecode():
    tempo(124)
    if every(4):            bd()                    # every beat (at 1/16)
    if every(8, 4):         sn()                    # backbeat
    if euclid(step, 5, 8):  hh(rand(40) + 40)       # euclidean hats, random velocity
    if chance(10):          oh()                    # 10% of the steps
    if step % 16 == 0:                              # once per bar:
        midi2(chord(walk(bar, [I, VI, IV, V])), 70, length=1)
    if step % 16 == 8 and bar4 % 2 == 1:            # half-way bars 4-7, 12-15 ...
        midi2(chord("V7b9"), 60, 1/2)               # a chord symbol
    if euclid(step, 5, 16):
        midi3(deg(next([0, 2, 4, 6, 7, 4])) + 12, 90, 1/16)   # next note on every hit
    midi.cc(74, lfo(64, 30, 110))                   # slow filter sweep (4 bars)

def pulses():                                       # optional fast details
    if bar % 4 == 3 and beat == 3 and pulse % 3 == 0:
        sn(50)                                      # a 32nd roll into every 4th bar
```

More in the `examples/` folder.
