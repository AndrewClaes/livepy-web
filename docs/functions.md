# functions.py: your own functions, and LivePy's

> **In the web version:** add MIDI files for `learn()` and `midifile()` in the Library, under the mixer. The note input for `key("follow")` is under the mixer too. There is no terminal screen: messages are in the Log.

`functions.py` is yours. It holds a drum kit as an example, and it's the place to add your own
functions. LivePy's standard functions (rhythm, random, LFOs…) are tucked away in
`extensions/builtin.py`. functions.py includes that file, so they are always there.

- **Your own version wins:** write a function with the same name in functions.py, below the
  include lines, and LivePy uses yours.

- Loaded at startup, and again every time you save it.
- **Saving functions.py resets the values stored in it** (like a counter), because it runs
  again from the top. Saving livecode.py doesn't touch them.
- A mistake in it never stops the music: the save is refused and the old version keeps
  playing. The LOG shows what's wrong.

## What's in it

### Playing notes: `midi()` (built in)

Part of LivePy itself, always there: the four outputs `midi`, `midi2`, `midi3`,
`midi4`. The full story is in [livecode.md](livecode.md).

| function | what it does |
|---|---|
| `midi(note, velocity=100, length=1/16, channel=1, min=None, max=None, wrap=False, poly=True, octave=0)` | play a note, or a chord (any list of notes; `None` = nothing). `length` is a fraction of a whole note, channel 1-16. `octave=1` moves everything an octave up, `-1` down, `2` two up…; this happens first, so `min`/`max`/`wrap` see the moved notes. Notes outside `min`..`max` are skipped; with `wrap=True` they move by octaves into the range instead (a folded note that is already in the chord plays once). `poly=False` = monophonic: the new note ends every note still sounding on that output and channel, legato (new note-on first, then the old note-off, so a mono synth can glide); a chord plays only its highest note |
| `midi.note(...)` | same as `midi(...)` |
| `midi.cc(control, value, channel=1)` | control change |
| `midi.bend(amount, channel=1)` | pitch bend, -1.0 … +1.0 |
| `midi.program(number, channel=1)` | program change |
| `midi.port` | name of the connected port (or None) |

```python
midi(60, 80, 1/4)                         # middle C, velocity 80, a quarter note
midi2(melody, min=36, max=96, wrap=True)  # kept between 36 and 96, folded by octaves
midi3(bassline, 100, 1/4, poly=False)     # mono: each note cuts the previous one
```

For a range, or mono, on every note of an output, see `limit()` below.

### Drums (in functions.py, General MIDI note numbers)

| function | sound | note |
|---|---|---|
| `bd(velocity=110, length=1/16)` | bass drum / kick | 36 |
| `sn(velocity=100, length=1/16)` | snare | 38 |
| `cp(...)` | clap | 39 |
| `hh(velocity=70, length=1/32)` | closed hi-hat | 42 |
| `oh(velocity=70, length=1/8)` | open hi-hat | 46 |
| `cy(velocity=90, length=1/2)` | crash | 49 |

They all play on `DRUMS` (default `midi`) and `DRUM_CHANNEL` (default 10). Change those
two lines in functions.py to match your setup.

The rest of this list is in `extensions/builtin.py`, unless it says otherwise.

### Rhythm

| function | what it does | example |
|---|---|---|
| `every(n, offset=0)` | True once every n steps | `if every(4): bd()` |
| `euclid(position, hits, length, rotate=0)` | spreads hits evenly over a length | `if euclid(step, 3, 8): sn()` |
| `walk(position, list, direction="forward")` | the item belonging to this position, wrapping | `midi(walk(step, [60, 63, 67]))` |
| `next(list, name=None, reset=False, direction="forward")` | the next item each time it's called, wrapping | `if euclid(step, 3, 8): midi(next([60, 63, 67]))` |
| `hold(value, when, name=None)` | takes a new value only when `when` is True, otherwise keeps the last one | `c = hold(chord(rand(5)), step % 16 == 0)` |
| `seq(list, bars=1, legato=1)` | divides a bar evenly over a list, see below | `seq([bd, sn, (bd, bd), sn])` |
| `bars(n)` | bars counted in groups of n (= `bar // n`); `bar2`…`bar16` are built in | `walk(bars(32), [I, IV])` |
| `chance(percent)` | True that % of the time | `if chance(25): oh()` |

**`walk` or `next`?** `walk(step, notes)` follows the clock: on step 5 it gives item 5,
whether anything played on steps 0 to 4 or not. With a sparse rhythm, notes get skipped.
`next(notes)` follows the *hits*: it only moves on when it's called, so every hit plays the
next note and none are skipped.

- **Every `next()` is separate.** Two `next(notes)` in your code (even on the same line)
  each keep their own place.
- **Sharing on purpose:** give them the same name, `next(notes, "lead")`. Every call with
  that name moves the same sequence on, from wherever it's called (more calls = it runs
  faster). Lists of different lengths can share a name too.
- **Back to the start:** `next(notes, reset=(step % 64 == 0))` starts from the first
  item every 4 bars.
- **Backwards or there-and-back:** both take `direction=`: `"forward"` (the default),
  `"backward"` (starts at the last item) or `"pingpong"` (there and back; the end items
  aren't repeated). `walk(step, [60, 63, 67, 70], "pingpong")` plays 60 63 67 70 67 63 60 …,
  `next(notes, direction="backward")` plays the list from the end.
- Its place survives saving livecode.py, unless you edit the line itself (then that one
  starts from the top). Saving functions.py resets all of them.
- A `next()` inside a function of your own is one place for every call of that function;
  pass a name if you want separate ones.

**Keeping a random choice: `hold()`.** `livecode()` runs on every step, so
`c = chord(rand(5))` is a new chord on every step. To pick once and keep it, hold it:

```python
c = hold(chord(rand(5)), step % 16 == 0)    # a new random chord at the start of each bar
if every(16):           midi(c, length=1)
if euclid(step, 5, 16): midi2(c[0] - 24)     # the bass plays the root of THAT chord
```

- `c[0]` is the root, `c[-1]` the top note (`voicelead()` sorts low to high, so there `[0]`
  is the lowest note, not always the root).
- The first time it takes the value straight away, so you never get an error.
- Like `next()`: every `hold()` keeps its own value; it survives saving livecode.py unless
  you edit that line. Give it a name (`name="chords"`) to keep it while you edit, or to share
  one value between lines. Saving functions.py resets it.
- Works for anything: `vel = hold(rand(40) + 60, every(4))`.
- Use it in `livecode()`. In `pulses()`, `step % 16 == 0` is True for 6 pulses in a row,
  so write the condition with `pulse` there.
- Why not a plain variable? A variable set inside `if step % 16 == 0:` is gone on the next
  step (Python forgets it when `livecode()` ends), and a `global` one starts over on every save.

### A bar from a list: `seq()`

`seq()` divides a bar evenly over the items of a list. One item lasts the whole bar, two items
half a bar each, three items make a triplet, five a quintuplet:

```python
def livecode():
    seq([bd, sn, bd, sn])                  # four quarter notes
    midi(seq([60, 62, 64]))                # three notes in a bar
    midi2(seq([48, 55, 51], bars=2), 80)   # three notes over two bars
```

Call it on every step, without `if every(16):`. It follows the bar by itself.

**Two kinds of items:**
- **Functions play themselves:** `seq([bd, sn])`. Write `bd`, not `bd()`: with brackets it plays
  right away. Any function works, also your own, as long as it can be called without arguments.
  For a hit with its own settings, put `lambda:` in front: `seq([bd, sn, bd, lambda: sn(60)])`.
- **Notes come back,** and you give them to an output: `midi(seq([60, 62]))`. Or to a function of
  your own that plays a note: `violin(seq([60, 62]))`.

**What you can write in the list:**

| write | what it does | example |
|---|---|---|
| `( )` | squeezes items into one slot; groups can go inside groups | `seq([bd, (sn, sn), bd, sn])` |
| `[ ]` | plays items together: a chord, or drums | `midi(seq([[60, 64, 67], 65]))`, `seq([[bd, hh], hh])` |
| `_` | a rest | `seq([bd, _, sn, _])` |
| `*` and `+` | repeats and joins, as with any Python list | `seq([bd] * 3 + [(sn, sn)])` |

- **Scale degrees:** `midi(seq(deg([0, (2, 4), _, 7])))`. `chord()` works too:
  `midi(seq([chord(I), chord(IV)]))`.
- **Moving all notes:** `midi(seq([60, 62, 64]) - 12)`.
- **Length:** a note lasts as long as its slot. `legato=0.5` makes it half as long. A length you give
  yourself wins: `midi(seq([60, 62]), 80, 1/16)`.
- **Exact timing:** notes may fall between two steps, or two pulses, so quintuplets and septuplets
  are in time too.
- **Changing it while it plays:** save, and it goes on from the same place in the bar.

Good to know:
- `midifile()` uses `( )` for chords, and `seq()` plays those as quick notes after each other. Turn
  them into lists: `[list(n) if isinstance(n, tuple) else n for n in midifile("Chorale.mid")]`.
- `_` is a normal Python name. A loop like `for _ in range(4)` in the same function changes it: use
  another name there. (In TidalCycles `_` means "hold"; here it's a rest.)
- In step advance there is no time between two steps, so everything in a step plays on it.

### Random

| function | gives | |
|---|---|---|
| `rand(x)` | whole number 0…x | `hh(rand(40) + 50)` |
| `rint(low, high)` | whole number low…high | |
| `choice(list, weights=None)` | one random item; weights make some more likely | `midi(choice([60, 63, 67], weights=[60, 30, 10]))` |
| `choices(list, k=1, weights=None)` | a **list** of k random items (also when k is 1) | `midi(choices([60, 63, 67, 70], k=2))` |
| `seed(n)` | makes "random" repeat the same way | `if step % 16 == 0: seed(66)` → the same "random" bar, every bar |
| `rpat(length, min, max, seed=None, negative=False, floats=False)` | a random pattern: a list of `length` numbers from min to max | `midi(deg(walk(step, rpat(8, 0, 7, seed=3))))` |
| `markov(table, when=True, start=None, name=None, reset=False)` | a Markov chain: the next state depends on the current one | `c = markov(chain, every(16))` |
| `learn(sequence, loop=True, track=None, channel=None, chords=True)` | makes a `markov()` table from an example, or from a MIDI file | `markov(learn([0, 2, 4, 2, 0, 4, 7]))`, `markov(learn("bass.mid"))` |
| `midifile(name, track=None, channel=None, chords=True)` | the notes of a MIDI file in the `midifiles` folder, in order | `midi(next(midifile("melody.mid")))` |

**Weights: some items more likely.** `choice()` and `choices()` take `weights`, one per item,
or a dict of `item: weight`:

```python
midi(choice([60, 63, 67], weights=[60, 30, 10]))    # 60 most of the time, 67 rarely
midi(choice({60: 60, 63: 30, 67: 10}))              # the same, written as note: weight
prog = choices({"IIm7": 2, "V7": 2, "bII7": 1}, k=4)
```

- Weights are relative: `[60, 30, 10]` is 60/30/10 %, and `[2, 1, 1]` is 50/25/25 %. They don't
  have to add up to 100.
- `0` means never: switch an item off without removing it.
- The dict form keeps each item next to its weight, so it's easy to edit while playing. Lists
  (like `chord(I)`) can't be dict keys; use `weights=` for those.
- A wrong number of weights, a negative weight or all zeros gives a clear message in the LOG.

**Markov chains: `markov()` and `learn()`.** Like `choice()`, but the odds depend on what
came before. Write a table: for each state, which states can follow. Each row is written like
`choice()`: a list (all equally likely), a dict of `state: weight`, or one fixed state.

```python
chain = {
    "I":   {"IV": 2, "V": 2, "VIm": 1},    # after I: IV or V, sometimes VIm
    "IV":  ["V", "I"],
    "V":   {"I": 3, "VIm": 1},
    "VIm": ["IV", "IIm"],
    "IIm": "V",
}
c = markov(chain, every(16))               # moves on at each bar, the same chord in between
if every(16):           midi(chord(c), length=1)
if euclid(step, 5, 16): midi2(chord(c)[0] - 24)
```

- **`when`**: it moves on only when this is True, and gives the current state otherwise.
  The default `True` moves on at every call, like `next()`. Don't wrap it in `hold()`:
  `markov()` would still move on every step. Use `when` instead.
- **`start`**: the first state. Default: the first row of the table. `reset=True` goes back
  to it.
- **Dead ends**: a state without its own row (or whose weights are all 0) goes back to the
  start. Handy as a deliberate "back to the top".
- Like `next()`: every `markov()` keeps its own state, which survives saving livecode.py
  unless you edit that line; `name=` shares one between lines. `seed()` makes it repeat.
- States must be numbers or text (degrees, `"IIm7"`), not lists: turn them into notes with
  `deg()` or `chord()`.

**`learn(sequence)`** builds the table from an example by counting what follows what:

```python
table = learn([0, 2, 4, 2, 0, 4, 7, 4])
# {0: {2: 1, 4: 1}, 2: {4: 1, 0: 1}, 4: {2: 1, 7: 1, 0: 1}, 7: {4: 1}}
if euclid(step, 5, 8): midi(deg(markov(table)))     # a melody "in the style of" the example
```

With `loop=True` (the default) the last item leads back to the first, so the chain never gets
stuck. Works for chord progressions too: `learn(["IIm7", "V7", "Imaj7", "VIm7"])`.

**Learning from a MIDI file.** Put `.mid` files in the `midifiles` folder (next to
functions.py) and give `learn()` the file name: it learns the notes in the order they play.

```python
bass = learn("bass.mid")                          # a bass line "in the style of" the file
lead = learn("song.mid", track="melody")          # one track, by name (or number: track=2)
beat = learn("groove.mid", channel=10)            # only channel 10 (drums)

def livecode():
    if euclid(step, 5, 8): midi3(markov(bass), 100, 1/8)
    if every(2):           midi(markov(beat), channel=10)
```

- The states are MIDI note numbers, so it plays in the file's key and octave. Notes that
  start together become a chord, a tuple like `(57, 60, 64)`; `midi()` plays a tuple as a
  chord. `chords=False` keeps every note on its own (lowest first).
- `track=`: a track's number (1 = the first track in the file; many files have a tempo
  track first) or its name. `channel=`: 1–16. Without them every note in the file counts.
  A mistake lists the tracks or files there are.
- Only the order of the notes is learned, not the rhythm: the rhythm comes from your code,
  or from the file with `rhythm()` (below).
- **Separate voices:** `markov()` gives a single note or a chord, so pick from it with
  `voice()`. Call `markov()` once and store it, so all voices come from the same chord
  (two `markov()` calls would be two independent chains):
  ```python
  c = markov(bach, every(4))
  midi3(voice(c, 0))       # the bass (lowest note)
  midi4(voice(c, 1))       # the top voice (highest note)
  midi2(voice(c, 2))       # the voice below the top (nothing if the chord is too small)
  ```
  These are the lowest and highest notes of the learned chords, not the file's real voices;
  for those, learn each track on its own (`track=1`, `track=2`).
- **`midifile(name, ...)`** gives the note list itself, with the same options: play the file
  back with `midi(next(midifile("melody.mid")))`, or `log()` it to see what's in it.
- A file is read once and then remembered; save a new version and it's read again.
  `midifiles/example.mid` has a melody (track 1, channel 1) and chords (track 2, channel 2)
  to try.

**Learning a rhythm: `rhythm()` and `groove()`.** `learn()` takes the notes of a file;
these take its *timing*, so you can generate notes on a rhythm from a file. The whole thing
is in `examples/09_rhythm.py`, with `midifiles/groove.mid` (drums on channel 10, a bass on
channel 2).

**`rhythm(name, grid=1/16, track=None, channel=None, note=None, bars=False, lengths=False)`**
gives one item per grid step for the whole file: the velocity of the note starting there,
`0` = a rest. Play it with `walk()`; the velocity is the hit and the accent at once:

```python
bass = rhythm("groove.mid", channel=2)            # [100, 0, 0, 80, 0, 0, 80, 0, ...]
kick = rhythm("groove.mid", channel=10, note=36)  # one drum sound (GM: 36 = kick)
hats = rhythm("groove.mid", channel=10, note=[42, 46])   # closed + open hi-hat together

def livecode():
    v = walk(step, bass)
    if v: midi2(deg(markov(tune, v > 0), -2), v)  # the file's rhythm, new notes
```

- `grid`: the step size, as a fraction of a whole note. Notes between steps go to the
  nearest one (swing gets straightened). Keep it equal to your `subdivision()` (1/16 by
  default) so one item is one step.
- The list is rounded up to whole bars, using the file's time signature (4/4 when it has
  none), so `walk(step, ...)` loops cleanly and a bar is `step % 16` at 1/16 in 4/4.
- Notes starting on the same step are one hit, with the loudest velocity.
- `track=`, `channel=` as in `midifile()`; `note=` keeps only that note (or list of notes):
  handy for drums, which are all on one channel.
- **`lengths=True`**: the same steps, but with the note lengths, in whole notes like
  `midi()`'s `length` (0 = a rest): `midi2(n, walk(step, r), walk(step, rhythm(..., lengths=True)))`.
  Often simpler: play long notes with `poly=False`, so each note rings until the next one
  cuts it: `midi3(n, v, 1, poly=False)`.
- **`bars=True`**: a list of bars, each a tuple of its steps. `learn()` makes a Markov chain
  of them: every bar is a real bar from the file, in a new order.
  ```python
  kick_bars = learn(rhythm("groove.mid", channel=10, note=36, bars=True))
  kick = markov(kick_bars, every(16))               # a new bar at each bar
  if kick[step % 16]: bd(kick[step % 16])
  ```

**`groove(name, grid=1/16, track=None, channel=None, note=None)`** gives, for each step of
the bar, how often the file plays there, in percent: ready for `chance()`.

```python
hats = groove("groove.mid", channel=10, note=[42, 46])   # [100, 0, 100, 0, 100, 0, 50, ...]
if chance(hats[step % 16]): hh()
```

Endless variations that still sit in the bar like the original: what the file always plays
stays certain, what it rarely plays stays rare. Bars without a note (an intro, a break)
don't count.

**`rpat()`, random patterns.** `rpat(8, 0, 7)` gives a list like `[3, 0, 6, 6, 1, 4, 7, 2]`.
- **With a seed** (`rpat(8, 0, 7, seed=5)`) it's the same pattern every time: try seeds until
  you like one, then keep it. It has its own generator, so it doesn't disturb `seed()` or the
  other random functions.
- **Without a seed** it's a new pattern on every call, so on every step. Keep one with
  `hold()`: `pat = hold(rpat(8, 0, 7), step % 64 == 0)` (a new pattern every 4 bars).
- `negative=True`: each number may also come out negative, so `rpat(8, 1, 3, negative=True)`
  gives numbers like 2, -1, 3, -3. Handy for melodic steps up and down.
- `floats=True`: any number in the range, not only whole ones: `rpat(4, 0, 1, floats=True)`.

All of these use **`rng`**, LivePy's own random generator, and `seed()` controls it. Need
another kind of randomness? Use `rng` too: `rng.uniform(0, 1)`, `rng.shuffle(notes)`,
`rng.gauss(64, 10)`. **Don't use Python's `random` module** in your music: the screen uses
it as well, so `seed()` can't make it repeat. LivePy warns you in the LOG if you import it.

A seeded sequence repeats as long as the same random calls happen in the same order after
each `seed()`. A random call inside a condition that's only *sometimes* true makes it drift.

### Shapes and mapping

| function | what it does |
|---|---|
| `lfo(steps, low=0, high=127, shape="sine")` | a wave that repeats every `steps` steps. Shapes: sine, tri, saw, square. `midi.cc(74, lfo(32))` |
| `translate(value, in_low, in_high, out_low, out_high)` | maps a range onto another: `translate(step % 16, 0, 15, 40, 120)` |
| `harp(octaves=3)` | each call gives the next octave: 0, 12, 24, 0… `midi(60 + harp(3))` |
| `voice(notes, number=0, octave=0)` | one voice of a chord: **0 = the bass**, then from the top down **1 = highest**, 2 = the one below it… In `(48, 55, 64, 67)`: 0 = 48, 1 = 67, 2 = 64, 3 = 55. A single note is bass and top at once; a chord with fewer notes gives `None`, which `midi()` plays as nothing. `octave` moves it: `voice(c, 2, -1)` is an octave down; write that instead of `voice(c, 2) - 12`, which is an error when the voice isn't there. `midi4(voice(c, 1))` |

### Delay: `delay()`

`delay(output, bars)` makes an output play everything a number of bars later. Put it above
`livecode()` in livecode.py; the rest of your code stays exactly the same:

```python
from functions import *

midi2 = delay(midi2, 2)      # midi2 sounds two bars late

def livecode():
    ...
```

- Notes, `cc`, `bend` and `program` are all delayed, locked to the clock: tempo changes,
  MIDI sync, Link and step advance all keep it in time. Note lengths are worked out when the
  note actually plays.
- `bars` can be a fraction: `delay(midi3, 1/4)` is one beat late (in 4/4).
- **Drums:** `bd()`, `sn()` … are not delayed; they always play on `DRUMS` at once.
- **Turning it off:** `delay(midi2, 0)`, or remove the line. What was already waiting still
  comes out.
- Notes waiting in a delay survive saving livecode.py. They're forgotten when the clock
  starts over from the top, and when you save functions.py.
- Notes played in `pulses()` come out at the step they fall in.
- LivePy plays the waiting notes by itself, also when you write your own `on_step()`.

### Note range, mono and octave: `limit()`

`limit(output, min=None, max=None, wrap=False, poly=True, octave=0)` gives every note on an
output a range, makes it mono, or moves it by octaves, so you don't have to write
`min=`/`max=`/`poly=`/`octave=` in each call. Put it above `livecode()`, like `delay()`:

```python
from functions import *

midi2 = limit(midi2, 36, 96)              # notes outside 36..96 are skipped
midi3 = limit(midi3, 48, 84, wrap=True)   # ... or folded in by octaves
midi4 = limit(midi4, max=84, poly=False)  # only a ceiling, and mono
midi2 = limit(midi2, octave=-1)           # everything on midi2 an octave lower

def livecode():
    ...
```

- It works exactly like `min=`, `max=`, `wrap=`, `poly=` and `octave=` in a `midi2(...)` call
  (see [livecode.md](livecode.md)); the octave is applied first, then the range. A value
  given in a call wins: `midi2(n, max=72)` uses 72 and still the limit's `min`, `wrap` and
  `poly`; `midi4(c, poly=True)` plays a full chord. For octave that means it *replaces* the
  limit's: with `limit(midi2, octave=-1)`, `midi2(n, octave=1)` is one octave up, and
  `midi2(n, octave=0)` is the note as written.
- **Turning it off:** remove the line. Writing `limit()` twice on the same output: the
  second one replaces the first.
- Works with `delay()` in either order: `midi2 = delay(limit(midi2, 36, 96), 2)`.
- **Drums:** `bd()`, `sn()` … ignore it; they always play on `DRUMS` as it is.
- `cc`, `bend` and `program` pass straight through.

### Notes, scales and degrees (from `extensions/scales.py`)

| function | what it does |
|---|---|
| `note("C#3")` | note name → number (C4 = 60). Flats: `"Bb2"` |
| `note_name(61)` | number → name: `"C#4"` |
| `key("D", "dorian")` | sets the current key (root + scale). Remembered until you change it |
| `deg(degree, octave=0)` | note of a scale degree in the current key. **0 = the root**, 2 = the third, 4 = the fifth, 7 = the root an octave up, -1 = the scale note below the root. A list gives a list back, groups and rests stay: `deg([0, (2, 4), _])` |
| `I`, `II` … `XII` | Roman numerals count like musicians: `I` is the root, `V` the fifth. Behind the scenes `I` = 0 … `XII` = 11, so `deg(V)` = `deg(4)`. They print as numerals |
| `deg("bIII")` | a flat or sharp degree, written as text with the sign in front: `"bVII"`, `"#IV"` |
| `scale_notes(root, scale, octaves=1)` | all notes of a scale as a list |

Plain numbers count from 0, so they work straight away with `step`, `rand()` and sums:
`deg(step % 7)`, `deg(rand(6))` (a random note of a 7-note scale), and "a fifth above `x`" is
`deg(x + 4)`. Want it to read musically? Use numerals: `deg(rand(VI))` is the same as
`deg(rand(5))`, a random degree from I to VI. Keep one style per list: `[I, IV, V]` or
`[0, 3, 4]`, not `[I, 3, V]`.

Scales: major, minor, harmonic_minor, melodic_minor, dorian, phrygian, lydian, mixolydian,
locrian, major_pentatonic, minor_pentatonic, blues, whole_tone, bebop_dominant, diminished,
chromatic. Add your own to `SCALES` in extensions/scales.py. Scales can have any number of
notes; in an 8-note scale the octave is degree 8 (`deg(8)`).

### Following a player: `key("follow")`, `follow()` and `snap()`

Choose a **NOTE INPUT** port (and channel) in the MIDI window (press M); give it its own
port, not one of LivePy's outputs (LivePy warns if you do, see midi_io.md (desktop version)). Then the key can
follow what someone plays into it: the different notes played lately become the scale, and
everything you write with `deg()`, `chord(II)`, `scale_note()` and `scale_notes()` moves along
with the player.

```python
key("follow")                 # the scale = the last 7 different notes played; lowest = root
key("C", "follow")            # root C, only the scale follows

def livecode():
    if euclid(step, 5, 8): midi(deg(walk(step, [0, 2, 4, 2])))   # follows the player
```

- **What counts:** note-ons only, reduced to one octave (pitch classes). A note played again
  only counts as recent again; only a *new* note pushes the oldest one out. The followed
  notes are taken in once per step.
- **The root:** with `key("follow")` the lowest note played (placed in the octave of the
  key). With `key("C", "follow")` it is C; if C wasn't played, `deg(0)` is the first played
  note above C. `key(62)` while following changes the root and keeps following.
- **Fewer than 7 notes:** `deg()` wraps sooner. Over 3 notes `deg(3)` is the root an octave
  up, so a melody becomes an arpeggio of what was played.
- **Before anything is played** the last fixed key is used. Sounding notes keep going when
  the notes change.
- Chord symbols (`chord("V7")`) take their root from the followed scale; their quality comes
  from the symbol.

Options (each `key("follow", ...)` line sets all of them; left out = the default):

| option | what |
|---|---|
| `size=7` | how many different notes to remember |
| `age=None` | forget notes older than this many bars; off by default |
| `fit=False` | `True`: use the scale from `SCALES` that contains every played note; or a list to choose from: `fit=["phrygian", "minor"]` |
| `exclude=()` | scales `fit` must not choose: `exclude=["locrian"]` |

**How `fit` chooses.** Played notes are measured from the root, so the mode is clear: the
white notes over D give dorian. Of the scales that contain every played note, it takes the
smallest (fewest notes you didn't play); a tie goes to the first in the list (or in
`SCALES`). Once chosen, a scale is **kept while it still fits**, so it doesn't flicker. No
scale fits (`chromatic` doesn't count: it fits anything)? Then the notes as played. Every
scale takes part, so with root C, notes from C# major fit C **locrian**; leave it out with
`exclude=` if you don't want that. Every change shows in the LOG: `follow: fits C phrygian`, or
`follow: no scale fits, playing the notes as played: C# D D#`.

**`follow()`** gives the followed notes as pitch classes 0–11 (C = 0), root first: handy for
`log(follow())` or your own logic. With `fit` it's the fitted scale; `[]` before anything is
played.

**`snap(note, to="follow", direction="down")`** gives the nearest note that's in the followed
notes, also while the key is fixed. That's how you combine the two systems: write in
`key("C", "minor")` and snap a line to the player, or snap random notes:

```python
key("C", "minor")
midi(snap(deg(walk(step, [0, 2, 4, 6]))))   # a fixed-key line, bent to what's played
midi(snap(48 + rand(24)))                    # random notes that fit the player
```

A note exactly between two candidates goes down (`direction="up"`: up). `to="key"` snaps to
the current key instead. Before anything is played it snaps to the last fixed key. Works on
chords (lists) too. While the key is fixed, `snap()` and `follow()` use the default options.

### Chords (from `extensions/chords.py`)

There are two ways to ask for a chord, and both use the current key:

**1. From the scale: `chord(II)`, no quotes.** The chord the scale itself gives on that
degree (stacked thirds of scale notes), so it always fits the key. In C major `chord(II)` is
D minor; in C minor it's D diminished.

| | |
|---|---|
| `chord(II)` | triad on degree II (`chord(1)` is the same) |
| `chord(V, 4)` | 4 notes: the seventh chord on V |
| `chord(I, 3, -1)` | one octave down |
| `chord(I, 3, spread=3)` | stacked fourths instead of thirds |

**2. Chord symbols: `chord("IIm7")`, in quotes.** Like a lead sheet with Roman numerals.
The numeral picks the root (a degree of the current key); the rest says exactly which chord,
whatever the scale. `chord("IV")` is always major, `chord("IVm")` always minor.

```python
midi(chord(walk(bar, ["IIm7", "V7b9", "Imaj7", "bVImaj7#11"])), 80, length=1)
```

| part | write | examples |
|---|---|---|
| root | `I` … `XII`, in capitals. Flat or sharp **in front**. | `"bII"` `"#IV"` `"bVII"` |
| quality | nothing (major), `m`, `dim` / `o`, `aug` / `+`, `sus` / `sus4`, `sus2`, `5`, `6`, `m6`, `69`, `7`, `maj7`, `m7`, `mmaj7`, `m7b5` / `ø`, `dim7` / `o7`, `aug7`, `7sus4`, `9`, `maj9`, `m9`, `11`, `m11`, `13`, `maj13`, `m13` | `"Im"` `"VIIm7b5"` |
| tensions | after the quality, any order: `b9` `9` `#9` `11` `#11` `b13` `13` `6` `add9` `b5` `#5` `no3` `no5` | `"V7b9b13"` `"IVmaj7#11"` `"V7(b9,#11)"` |

- **Sharps work**: `#` only starts a comment *outside* quotes. Inside `"..."` it's an
  ordinary sign.
- **Why the flat goes in front** (`"bII"`, as in theory books): so `"IIb9"` can only mean
  "II with a flat 9".
- Numerals go up to `XII`, for scales with more than 7 notes. In C minor, `"III"` has Eb as
  its root (the scale's third degree).
- `11` leaves out the 3rd and `13` leaves out the 11, as is usual (they clash).
- A typo gives a clear message in the LOG, and the previous version keeps playing.
- Missing a chord? Add it to `QUALITIES` in extensions/chords.py: a name and the semitones
  above the root, e.g. `"m7#5": [0, 3, 8, 10]`.

`sus(degree, kind=4)` gives a quick suspended chord on a scale degree (kind 4 or 2).

### Voice leading: `voicelead()`

Wrap any chord in `voicelead()` and each new chord is voiced as close as possible to the
previous one: notes the chords share stay put, the others move to the nearest note of the
new chord. `chord()` decides *which* notes, `voicelead()` decides *which octave* each goes in.

```python
prog = walk(bar, ["IIm7b5", "V7b9", "Im7", "Im7"])
if every(4):
    midi(voicelead(chord(prog, octave=-1), "C3", "C5", reset=(bar % 4 == 0)))
```

| | |
|---|---|
| `voicelead(c)` | every note moves freely (the root may end up in the middle) |
| `voicelead(c, 48, 72)` or `voicelead(c, "C3", "C5")` | keep every note in this window (at least an octave wide). Without one, a long progression can slowly creep up or down |
| `voicelead(c, bass=True)` | the chord's first note (the root) stays the lowest note and moves on its own |
| `voicelead(c, reset=(bar % 4 == 0))` | forget the previous chord and play this one as written, e.g. when the progression starts again |
| `voicelead(c, name="pad")` | like `next()`: each `voicelead()` remembers its own last chord; the same name shares one memory |

- The same chord again gives the same voicing, so playing it several times per bar never drifts.
- Works with any list of notes, not only `chord()`: `voicelead([60, 63, 67])`.
- When the next chord has more or fewer notes, all of its notes are used, each placed close to the old voices.
- Its memory survives livecode.py saves; saving functions.py or chords.py resets it.

**What `name` is for.** To voice the next chord, `voicelead()` has to remember the last one.
Without a name, that memory belongs to the line of code it's on (like `next()`): every
`voicelead()` line has its own, and that's usually what you want. Give it a name when:

1. **Two lines play the same part.** A normal pattern and a variation in another branch
   should carry on one voice-leading line, instead of each remembering only its own chords:
   ```python
   c = chord(prog, 4, -1)
   if bar % 4 == 3:
       if every(2):  midi(voicelead(c, "C3", "C5", name="keys"))   # busier last bar
   else:
       if every(4):  midi(voicelead(c, "C3", "C5", name="keys"))
   ```
2. **You edit the line while playing.** Without a name, the memory is tied to the line's
   text: change the velocity or the window and it counts as a new line, so it starts again
   from the chord as written. With `name="keys"` the voicing carries on smoothly.
3. **`voicelead()` sits inside your own function.** Every call of that function uses the
   same line, so pass a name through to give each use its own memory:
   ```python
   def pad(notes, out, name):
       out(voicelead(notes, "C3", "C5", name=name), 70, 1)

   pad(chord(prog), midi2, "strings")
   pad(chord(prog2), midi3, "organ")
   ```

### Canons and counterpoint (from `extensions/counterpoint/counterpoint.py`)

Two functions that write music in the strict style of the 16th century, one note per call,
as you play. The theory behind them (Taneyev's two books) is summarised in
[counterpoint.md](counterpoint.md).

**`canon()`: one melody and its echoes.** A leader plays a melody; each follower plays the
same melody a few notes later, moved up or down. `canon()` writes the leader so that it fits
every follower, now and later, when the leader's notes come back in the followers.

```python
def livecode():
    if every(4):                               # one canon note per beat
        c = canon(voices=3, lag=4, interval=-7)
        midi2(c[0], 90, 1/4)                   # the leader
        midi3(c[1], 80, 1/4)                   # an octave lower, 4 notes later
        midi4(c[2], 70, 1/4)                   # two octaves lower, 8 notes later
```

It returns a list of notes, leader first. A follower is `None` until it comes in, and
`midi()` plays `None` as nothing, so you don't need to check. `midi2(c)` plays all voices on
one sound.

| | |
|---|---|
| `canon()` | 2 voices: the follower an octave lower, 4 notes later. `lag` counts notes (calls of `canon()`), not beats: inside `if every(4):` a note is a beat |
| `canon(lag=2, interval=4)` | the follower a 5th higher, 2 notes later |
| `canon(interval=-2)` / `interval=0` | a 3rd lower / the same notes (canon at the unison) |
| `canon(voices=3, lag=2, interval=4)` | each follower 2 notes after the one before, each a 5th higher |
| `canon(lag=[2, 6], interval=[4, -7])` | each follower its own start and interval, both counted **from the leader**: a 5th higher after 2 notes, an octave lower after 6 notes (a list = one item per follower) |
| `canon(mirror=True, interval=0)` | the follower plays the melody upside down (canon by inversion) |
| `canon(species=2, lag=2)` | every 2nd note may be a passing dissonance (use an even `lag`) |
| `canon(phrase=16)` | a cadence every 16 notes: the leader comes to rest on the tonic, by step. With 2 voices nearly always; with 3, about 4 in 10 (the followers are copies of earlier notes, so the tonic doesn't always fit) |
| `canon(low="C4", high="G5")` | the leader's range (the followers move with it). Default: the key's root to an octave and a 5th up |
| `canon(when=every(4))` | move on only when True, otherwise the same notes again (like `markov()`) |
| `canon(reset=(bar % 8 == 0))`, `canon(name="a")` | start again; share or keep one memory (like `next()`) |

**Who leads.** The first argument says where the leader's notes come from:

| | |
|---|---|
| `canon()` | `canon()` writes the melody itself (the most precise) |
| `canon([0, 2, 4, 5, 4, 2, 1, 0])` | your melody in degrees, looped (`I`, `V` … work, `None` = a rest). Every voice plays your notes exactly as written, even where they clash. Add `snap=True` to fix clashes, but note: **with `snap=True` your melody can change.** A note that breaks a real rule (a dissonance, parallel 5ths or octaves) is moved to the nearest note that doesn't, and the followers copy the moved note, so each pass can differ. Unisons and other matters of taste never move a note. Tip: a follower whose lag equals the length of your list plays exactly what the leader plays (parallel unisons): make the list longer than the last lag |
| `canon(n)` | a note number leads, new at every call, from anything that makes notes: `leader = markov(bach)`, then `canon(leader, lag=4)`. A chord (from a MIDI file) gives its top note; a note outside the key goes to the nearest key note |
| `canon("follow")` | the player leads: the newest note played into NOTE INPUT (the same input `key("follow")` uses), once per call. Nothing played = a rest, which the followers copy too, so they repeat your rhythm. The followers copy exactly what you play. With `snap=True` a clashing note is moved for the followers, so **they may not copy your melody exactly**; then turn local control off on your keyboard and play `c[0]` from LivePy to hear what they copy |

**`counterpoint()`: a new voice against any line.** Give it the line (the *cantus*), and it
adds a voice that follows the same rules. Again it returns a list: `[cantus, new voice]`.

```python
song = learn("example.mid")
def livecode():
    if every(4):
        n = markov(song, True)
        v = counterpoint(n)                    # a voice above the melody
        midi2(v[0], 90, 1/4)
        midi3(v[1], 75, 1/4)
```

| | |
|---|---|
| `counterpoint(n)` | `n` is a note number, new at every call (from `markov()`, `deg()`, a list …); `None` = the line rests |
| `counterpoint([0, 3, 4, 0])` | the cantus as a list of degrees, looped. Then it knows the next note, which makes passing notes better |
| `counterpoint("follow")` | the player is the cantus; the last note played counts until the next one |
| `counterpoint(n, below=True)` | the new voice goes below the line |
| `counterpoint(n, voices=3)` | two new voices (`v[1]` the outer one, `v[2]` the inner one) |
| `counterpoint(n, species=2)` | every 2nd call may be a passing dissonance. Textbook second species: give the same cantus note twice. Against a live line its end is a guess, so it uses them sparingly; with a list it knows where they lead |
| `counterpoint(n, flip=7)` | *invertible counterpoint*: the voices also work swapped at the octave (`9` = 10th, `11` = 12th) |
| `counterpoint(n, flip=7, swap=bar4 % 2)` | play the swapped version every other 4 bars: the new voice jumps to the other side, still correct |
| `counterpoint(n, double=9)` | adds a voice that runs a 10th away from the new voice (`v[2]`): three voices for the price of two |
| `counterpoint(n, phrase=8)` | every 8 calls a cadence: an octave (or 5th) with the cantus, reached by step |
| `low=`, `high=`, `when=`, `name=`, `reset=` | as in `canon()` |

**The rules it follows** (the strict style, as in Taneyev's books): strong notes are
consonant (unison, 3rd, 5th, 6th, octave); a dissonance only as a passing note on a weak
note; no parallel 5ths or octaves; no hidden 5ths/octaves between the outer voices; no
unison except at the start and end of a phrase; mostly steps, a big leap followed by a step
back, no tritone leaps. Melodies move in degrees of the current key, but the harmony is
judged on the real notes, so it works in any scale and catches a tritone.

- **There is always a note.** If nothing is perfect, it takes the least bad one, so the
  music never stops. With 2 or 3 voices and with `counterpoint()` that practically never
  happens (measured: 3 broken notes in over 20,000); a 4-voice canon at the octave is
  clean too. 4 voices close together (`voices=4, lag=2, interval=-4`) break a rule on
  3 to 8 notes in a hundred: that's the music, not the code (Taneyev calls those hard).
- **Not every set of intervals can work.** With followers at different intervals
  (`interval=[-4, -7]`), two followers also meet each other, at a distance Taneyev calls
  the *index*. At some indices almost nothing stays consonant (a 5th lower + an octave
  lower: a 3rd becomes a 2nd). `canon()` works this out and writes a warning in the LOG,
  once.
- **Followers that come in together** (`lag=[4, 4]`) play the same melody in parallel.
  That only works a 3rd or 6th apart (`interval=[-7, -9]`: an octave and a 10th lower).
  At other distances every move would be a parallel 5th or octave, so the melody freezes
  on one note. The LOG warns.
- **Clean is not the same as lively.** Some settings follow every rule but leave so few
  good notes that the melody circles around two or three of them: the canon at the 3rd
  (`interval=-2`) and `[-2, -7]`. Measured lively and clean: equal steps (`interval=4`,
  `-4`, `-7`), `[-7, -11]` and `[-7, -14]`.
- **Fast**: well under a millisecond per note, a few ms at most.
- **Change it while it plays**: change `interval`, `lag` or the key and the followers copy
  the same leader with the new settings. The key is used when the note is played, so
  `key("D", "dorian")` turns the whole canon into D dorian.
- Its memory survives saving livecode.py; saving functions.py or counterpoint.py starts again.
- Don't call your variable `cp`: that's the clap drum.

### Built in (always there, from LivePy itself)

`pulse`, `step`, `beat`, `bar`, `bar2`…`bar16`, `midi`…`midi4`, `tempo()`,
`subdivision()`, `log()`, `rng`, `is_held()`. See [livecode.md](livecode.md).

---

## Adding your own function

Open functions.py, add it at the bottom, save:

```python
def bass(note, velocity=100):
    """My bass synth on output 2, channel 3."""
    midi2(note, velocity, 1/8, channel=3)
```

Now `bass(36)` works in livecode.py. Tips:
- The text in `"""triple quotes"""` describes the function. Your future self will thank you.
- Functions can use `step`, `bar` etc. directly: they always hold the current values.
- A function runs as often as the place you call it from: once per step from
  `livecode()`, 24 times per beat from `pulses()`.

### Keeping values (state)

A variable created at the top level of functions.py keeps its value while you edit
livecode.py:

```python
fills = 0

def fill():
    global fills          # 'global' lets the function change the stored value
    fills += 1
    sn(120)
```

### Running something automatically: `on_step()` and `on_pulse()`

Define `on_step()` in functions.py and LivePy calls it once per step, just **before**
`livecode()`. Good for counters that must keep going whatever livecode.py does:

```python
phrase = 0

def on_step():
    global phrase
    if step % 64 == 0:       # every 4 bars at 1/16
        phrase += 1
```

`on_pulse()` works the same way but runs on every pulse, just before `pulses()`. Only use
it for things that really need the fast rate.

---

## Extension files

Big collections (chord libraries, a drum kit map, a friend's tricks) are easier to keep in
their own file. That's what the `extensions` folder is for.

**To add one:**

1. Create a file in `extensions/`, for example `extensions/chords.py`.
2. Write your functions and lists in it, exactly like in functions.py.
3. In functions.py, in the INCLUDES section, add:
   ```python
   include("chords")
   ```
4. Save. Done.

`include("chords")` works as if the text of chords.py were pasted into functions.py at that
spot. Everything in it is available in functions.py (below the include line) and in
livecode.py, and it can use everything defined above the include line.

- Saving an extension file reloads it, just like saving functions.py.
- Sub-folders work: `include("drums/808")` loads `extensions/drums/808.py`.
- Including the same file twice does nothing the second time.
- To **share**, just send the file. To use someone else's, drop it in `extensions/` and add
  the `include` line. `extensions/scales.py` and `extensions/chords.py` are good
  examples to copy from. `extensions/counterpoint/` shows a bigger extension in its own
  folder: `include("counterpoint/counterpoint")`.

Keep functions.py for your drum kit and small functions, and put personal or specialised things in
extensions. That way you can update or share each part on its own.
