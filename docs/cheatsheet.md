# LivePy cheatsheet

Every function you can use in livecode.py, on one page. Details: [livecode.md](livecode.md)
(counters, `pulses()`) and [functions.md](functions.md) (toolbox, scales, chords).

Lengths are fractions of a whole note (`1/4` = quarter). Channels are 1–16.
Degrees count from 0 (`deg(0)` = root); Roman numerals count like musicians (`I` = root).

## Counters

| name | what |
|---|---|
| `step` | steps (one step = the subdivision, 1/16 by default), counts up forever |
| `beat` | beat of the bar: 0, 1, 2, 3 |
| `bar` | bars, counts up forever |
| `bar2` … `bar16` | bars in groups: `bar4` = `bar // 4` |
| `pulse` | MIDI clock pulses, 24 per beat (for `pulses()`) |

## Your two functions in livecode.py

| function | runs |
|---|---|
| `livecode()` | once per step |
| `pulses()` | on every pulse, 24 per beat (optional) |

## MIDI out

| function | what |
|---|---|
| `midi(note, velocity=100, length=1/16, channel=1, min=None, max=None, wrap=False, poly=True, octave=0)` | play a note, or a chord (list); `octave=1` / `-1` moves it all an octave up / down, before min/max; notes outside min..max are skipped, or with `wrap=True` folded in by octaves; `poly=False`: mono, the new note ends the sounding one (legato), a chord plays its highest note |
| `midi.note(...)` | same as `midi(...)` |
| `midi.cc(control, value, channel=1)` | control change |
| `midi.bend(amount, channel=1)` | pitch bend, -1.0 … +1.0 |
| `midi.program(number, channel=1)` | program change |
| `midi.port` | name of the connected port (or None) |
| `midi2`, `midi3`, `midi4` | outputs 2–4, same methods |
| `limit(output, min=None, max=None, wrap=False, poly=True, octave=0)` | above `livecode()`: `midi2 = limit(midi2, 36, 96, wrap=True)` gives every midi2 note that range; `limit(midi3, poly=False)` makes midi3 mono; `limit(midi4, octave=-1)` an octave lower; a call's own min/max/wrap/poly/octave wins; drums ignore it |
| `delay(output, bars)` | above `livecode()`: `midi2 = delay(midi2, 2)` plays midi2 two bars late; drums are not delayed; 0 = off |

## Clock and feedback

| function | what |
|---|---|
| `tempo(bpm=None)` | set the tempo (internal / Link); no argument = current tempo |
| `subdivision(value=None)` | set the step length: `"1/16"`, `"1/8T"` …; no argument = current |
| `link_offset(ms=None)` | play earlier (-) or later (+) than Link, in ms |
| `log(*values)` | write a line in the TUI log (`print()` does the same) |
| `is_held(value)` | True between steps (for writing helpers) |
| `rng` | LivePy's random generator: `rng.uniform(0, 1)`, `rng.shuffle(notes)` |

## Drums (functions.py; output `DRUMS`, channel `DRUM_CHANNEL`)

| function | sound |
|---|---|
| `bd(velocity=110, length=1/16)` | kick |
| `sn(velocity=100, length=1/16)` | snare |
| `cp(velocity=100, length=1/16)` | clap |
| `hh(velocity=70, length=1/32)` | closed hi-hat |
| `oh(velocity=70, length=1/8)` | open hi-hat |
| `cy(velocity=90, length=1/2)` | crash |

## Rhythm and sequencing (extensions/builtin.py)

| function | what |
|---|---|
| `every(n, offset=0)` | True once every n steps |
| `euclid(position, hits, length, rotate=0)` | euclidean rhythm: `euclid(step, 3, 8)` |
| `chance(percent)` | True that % of the time |
| `walk(position, values, direction="forward")` | item for this position, wrapping: `walk(bar, [I, IV, V])`; direction `"backward"` / `"pingpong"` |
| `next(values, name=None, reset=False, direction="forward")` | next item on every call; same name = shared sequence; direction as in `walk` |
| `hold(value, when, name=None)` | new value only when `when` is True, else the last one: `hold(chord(rand(5)), every(16))` |
| `seq(items, bars=1, legato=1)` | divide `bars` bars evenly over a list, tuplets are exact: `seq([bd, sn, (bd, bd), sn])`, `midi(seq([60, 62, 64]))`. `( )` = squeezed into one slot, `[ ]` inside = together (chord), `_` = rest. Call it on every step; write `bd`, not `bd()` |
| `bars(n)` | bars in groups of n (= `bar // n`) |

## Random (extensions/builtin.py)

| function | what |
|---|---|
| `rand(x)` | whole number 0 … x |
| `rint(low, high)` | whole number low … high |
| `choice(values, weights=None)` | one random item; weights or `{item: weight}` make some more likely |
| `choices(values, k=1, weights=None)` | list of k random items (may repeat); weights as in `choice` |
| `seed(value)` | make "random" repeat |
| `rpat(length, min, max, seed=None, negative=False, floats=False)` | random pattern (list); same seed = same pattern |
| `markov(table, when=True, start=None, name=None, reset=False)` | Markov chain: next state picked from the current state's row (list or `{state: weight}`) |
| `learn(sequence, loop=True, track=None, channel=None, chords=True)` | make a `markov()` table from an example sequence, or from a MIDI file: `learn("bass.mid")` |
| `midifile(name, track=None, channel=None, chords=True)` | the notes of `midifiles/<name>` in order; notes starting together = a chord tuple; track = number or name, channel 1-16 |
| `rhythm(name, grid=1/16, track=None, channel=None, note=None, bars=False, lengths=False)` | the rhythm of a MIDI file: one velocity per grid step, 0 = rest, whole bars: `if walk(step, r): midi2(n, walk(step, r))`; `note=36` (or a list) picks a drum sound; `bars=True`: a tuple per bar, for `learn()`; `lengths=True`: note lengths instead |
| `groove(name, grid=1/16, track=None, channel=None, note=None)` | per step of the bar, how often the file plays there in percent: `if chance(g[step % 16]): hh()` |

## Shapes and mapping (extensions/builtin.py)

| function | what |
|---|---|
| `lfo(steps, low=0, high=127, shape="sine")` | wave over `steps` steps: sine, tri, saw, square |
| `translate(value, in_low, in_high, out_low, out_high)` | map one range onto another |
| `harp(octaves=3)` | next octave offset per call: 0, 12, 24, 0 … |
| `voice(notes, number=0, octave=0)` | one voice of a chord: 0 = bass, then from the top 1, 2, 3 … (1 = highest); a single note works too; missing = None (plays nothing); `voice(c, 2, -1)` = an octave down (not `- 12`) |

## Notes, keys and degrees (extensions/scales.py)

| function | what |
|---|---|
| `key(root=None, scale=None, size=7, age=None, fit=False, exclude=())` | set the key: `key("D", "dorian")`; no argument = current; `key("follow")` / `key("C", "follow")` follow NOTE INPUT (options: follow only) |
| `follow()` | the followed notes, pitch classes 0–11, root first: `[2, 5, 9]` |
| `snap(note, to="follow", direction="down")` | nearest followed note (`to="key"`: of the key); tie goes down; works on lists |
| `deg(degree, octave=0)` | note of a scale degree: `deg(0)` root, `deg(V)`, `deg("bIII")`; a list gives a list, for `seq()`: `deg([0, (2, 4), _])` |
| `note(name)` | note name → number: `note("C#3")` (C4 = 60) |
| `note_name(number)` | number → name: `note_name(61)` = `"C#4"` |
| `scale_notes(root=None, scale=None, octaves=1)` | all notes of a scale as a list |
| `scale_note(index, octave=0)` | note at a 0-based scale position (like `deg()` for numbers) |
| `read_numeral(text)` | split `"bVIIm7"` → `(VII, -1, "m7")` (for helpers) |
| `I` … `XII` | Roman numeral degrees (`I` = 0, prints as `I`) |
| `SCALES` | scale shapes, add your own; also `ROOT`, `SCALE` = current key |

Scales: major, minor, harmonic_minor, melodic_minor, dorian, phrygian, lydian, mixolydian,
locrian, major_pentatonic, minor_pentatonic, blues, whole_tone, bebop_dominant, diminished,
chromatic.

Follow: the last `size` different notes played into NOTE INPUT (MIDI window); root = lowest
note, or the given root. `age` = forget after n bars. `fit=True` / a list: the smallest scale
containing every played note (kept while it fits); none fits = the notes as played. A
changed fit shows in the LOG.
`exclude=[...]` keeps scales out of the fit.

## Chords (extensions/chords.py)

| function | what |
|---|---|
| `chord(degree, size=3, octave=0, spread=2)` | scale chord `chord(II)`, or a symbol `chord("V7b9")` (size/spread: scale chords only) |
| `voicelead(notes, low=None, high=None, bass=False, reset=False, name=None)` | voice each chord close to the previous one |
| `sus(degree, kind=4, octave=0)` | suspended chord (kind 4 or 2) |
| `chord_shape(suffix)` | semitones of a quality: `chord_shape("m7")` = `[0, 3, 7, 10]` |
| `QUALITIES`, `TENSIONS` | the chord library, add your own |

Chord symbols: numeral + quality + tensions, flat/sharp in front: `"IIm7"` `"bVIImaj7#11"`
`"V7(b9,b13)"`. Qualities: m dim aug sus sus2 5 6 m6 69 7 maj7 m7 mmaj7 m7b5 dim7 aug7 7sus4
9 maj9 m9 11 m11 13 maj13 m13. Tensions: b9 9 #9 11 #11 b13 13 6 add9 b5 #5 no3 no5.

## Canons and counterpoint (extensions/counterpoint/counterpoint.py)

Both return a list, the given/leading line first: `c[0]`, `c[1]` … (None = silent; `midi(c)` plays all).

| function | what |
|---|---|
| `canon(lead=None, when=True, voices=2, lag=4, interval=-7, mirror=False, species=1, phrase=None, snap=False, low=None, high=None, name=None, reset=False)` | leader + followers that copy it `lag` notes later, moved `interval` degrees (-7 = octave down, 4 = 5th up). `lead`: None = it writes the melody, a list of degrees = yours, a note number = this call's note (`markov(bach)`; a chord gives its top note), `"follow"` = the player |
| `counterpoint(cantus, when=True, voices=2, below=False, species=1, flip=None, swap=False, double=None, phrase=None, low=None, high=None, name=None, reset=False)` | new voice(s) against a line. `cantus`: a note number per call, a list of degrees, or `"follow"`. `flip=7/9/11`: still correct swapped at the 8ve/10th/12th; `swap=True` plays it swapped; `double=9`: + a voice a 10th away |

- `lag` counts notes (calls), not beats. Intervals in degrees: -7 = 8ve, -11 = 12th, -14 = two 8ves down.
- As lists: one per follower, counted from the leader (`lag=[2, 6], interval=[4, -7]`). As numbers they add up
  (`voices=3, lag=4` = after 4 and 8). Same lag (`[4, 4]`) = parallel voices: only a 3rd/6th apart (`[-7, -9]`).
- `species=2`: every 2nd note may be a passing dissonance (canon: use an even lag).
- `phrase=16`: a cadence every 16 notes.
- A list or `"follow"` plays exactly as given (melody is king). `snap=True` moves notes that break a real
  rule (dissonance, parallel 5ths/8ves): **your melody can change**, differently on each pass.
- `mirror=True`: canon by inversion. `voices=3` in counterpoint: two new voices.
- Rules: strict style (consonant strong notes, no parallel 5ths/8ves, passing notes by step).
  2–3 voices and counterpoint() are clean; 4 voices at the octave too; close 4-voice canons
  break a rule now and then.
- The LOG warns (once) when followers at different intervals can hardly fit each other
  (Taneyev's index). Lively and clean: `interval=4` / `-4` / `-7` (equal steps), `[-7, -11]`, `[-7, -14]`.
  Clean but stuck on a few notes: `interval=-2`, `[-2, -7]`.

## In functions.py (optional)

| function | runs |
|---|---|
| `on_step()` | once per step, just before `livecode()` |
| `on_pulse()` | every pulse, just before `pulses()` |
| `include(name)` | load `extensions/<name>.py`; keep `include("builtin")` first |

A function with the same name as a standard one replaces it (write it below the include lines).
