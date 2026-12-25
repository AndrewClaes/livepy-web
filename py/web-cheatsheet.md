## Sounds and effects (only in this web version)

| function | what |
|---|---|
| `midi4.sound(preset=None, **parameters)` | the built-in synth of an output: `midi4.sound("Lead", lp=70, delay=40)`. Most values go from 0 to 127, as in MIDI |
| `kit(*names, **parameters)` | the drum kit: `kit("Boom kit")`, one drum `kit("bd", tune=-3)`, several `kit("sn", "cp", reverb=50)`, all `kit(delay=25)`. The whole kit together has a filter and grit: `kit(lp=80, hp=20, reso=30, drive=40, crush=20)`. Drums: bd sn rim cp hh oh tom cy ride perc |
| `fx.delay(preset=None, **parameters)` | the delay effect: `fx.delay("Dub echo", time=3/16)`. `time` is a note length and follows the tempo. Also `ratio` (right side), `cross`, `pingpong`, `width`, `wobble`, `flutter`, `drive`, `slide`, `pitch` (semitones per repeat), `shift` (how much is shifted), `hp`, `lp` (inside the loop). (`delay(midi, bars)` is something else: it repeats notes) |
| `fx.reverb(preset=None, **parameters)` | the reverb: `fx.reverb("Hall", decay=4)` |
| `fx.master(preset=None, **parameters)` | the master bus: OTT (three-band up/down compression) and a limiter. `fx.master("OTT", depth=76)`, `fx.master(limiter="Off")`. Presets: Clean, Glue, OTT, Smash, Bright, No limiter |
| `smp(number=0, velocity=100, length=None, pitch=0, reverse=False)` | sample `number` of a folder, counted from 0 in order of file name; numbers wrap around. A list plays several, a string plays the first sample whose name has it: `smp("snare")`. `length` cuts it short (`1/32`), `pitch` in semitones |
| `brk(number=0, velocity=100, length=None, pitch=0, reverse=False)` | slice `number` of a loop, from 0; numbers wrap around, so `brk(step)` plays the loop straight. `brk(4, length=1/32)` stutters, `brk(4, reverse=True)` backwards |
| `smp.sound(preset=None, **parameters)`, `brk.sound(...)` | their settings: `smp.sound("Tight", folder="perc")`, `brk.sound(folder="breaks", loop=2, mode="Transients")` |
| `brk.mute(on=True)`, `brk.solo(on=True)`, `brk.volume(value)` | the mixer, for every track: `midi` … `midi4`, `smp`, `brk`, `kit`, `fx.delay`, `fx.reverb`, `fx.master`. Volume 100 = 0 dB, 50 = -12 dB, 127 = +4 dB. `midi2.mute(bar % 4 == 3)` |
| `midi5(note, ...)` … `midi8(...)` | four more outputs, for MIDI gear only: everything `midi()` does (`.cc()`, `.bend()`, `.program()`, `.mute()`, `.volume()`), but no `.sound()` and no sends. Port, clock and channel in the mixer's "MIDI only" rows |
| `brk.send(delay=None, reverb=None)` | the mixer's sends to the two effects, after the fader, 0 to 127: `midi2.send(reverb=40)`. They add to the sound's own To delay / To reverb |

- Every sample is a folder and a number: the files of a folder are numbered from 0, in order of file name, and the
  numbers wrap around. Built in: "Tones" (0 String, 1 Bell, 2 Choir), "Loops" (for brk) and the folders bundled with
  this page. smp starts on "Tones", brk on "Loops".
- Values: 0 to 127 for levels, sends, sustain, mix, drive, resonance, the filters ... Real units stay where they are easier:
  seconds, semitones, cents, octaves (`env`), note lengths, dB (master) and `pan` (-1 left to 1 right).
- Filters are called `hp` (high-pass, 0 = open) and `lp` (low-pass, 127 = open) everywhere: synths, smp, brk, the kit, delay, reverb.
  0 to 127 is 20 Hz to 20 kHz, the same for both: 39 = 170 Hz, 64 = 650 Hz, 90 = 2.7 kHz. The editor shows the Hz when you hover.
- The synth: High-pass, then Low-pass. Two envelopes: Filter envelope (Amount in octaves, Attack, Decay, Sustain, Release)
  and Amp envelope. Grit (Drive, Crush) and Chorus (mix, Rate, Depth) come after it. smp and brk have Grit and Chorus too.
  `midi.sound("Juno pad", hp=42, fattack=0.3, chorus=76)`. The older names `env` (Amount) and `envtime` (Decay) stay.
- The Sampler engine: `midi2.sound(engine="Sampler", folder="Tones", sample=1, root=48, loop="On")` plays a file at the pitch of each note.
- The drums: `kit(folder="my kit")` gives every drum its own number in that folder (bd 0, sn 1, hh 2, oh 3, cp 4, rim 5,
  tom 6, perc 8, ride 10, cy 14); `kit("bd", sample=3)` changes one; `kit("bd", folder="synth")` gives it back its synth sound.
- `seq()` works with smp and brk: `smp(seq([0, (1, 2), _, 1]))`, `brk(seq([0, 3, 5]))`. Each lasts as long as its slot, unless you give a length.
- smp plays any file of its folder: `smp(3)`. With `grains="On"` every hit becomes a cloud of grains: `smp.sound(grains="On", stretch=8, spray=38)`.
- brk slices one file of its folder: `brk.sound(loop=bar // 8)` moves to the next loop every 8 bars. A tempo in the file name
  ("amen 136.wav") tells it how many beats the loop is. `fit="On"` follows the tempo; `mode="Transients"` cuts at the hits.
- Load a folder (or loose files: they go to "My samples", "My loops" for brk) in any sound editor, or drop it on the editor.
  Library (under the mixer): every sample folder, impulse response and MIDI file. Listen, New folder, Load a folder or files,
  Add files to your folder, delete a file or folder, load or delete impulse responses and MIDI files. All of it stays in this browser.
- Open (top right): your folders of scripts, numbered from 0. New script, Save as (a name, or folder/name), New folder,
  Open a folder from your disk (Chrome and Edge save straight into it), Save or download a folder.
- sounds.py (tab next to functions.py): every preset, knob and the mixer as code, `midi2.sound("Warm pad", lp=85)`.
  It follows the knobs; edit it and Ctrl+S to set them. Web only: your scripts stay clean.
- Save project (top right, Ctrl+Shift+S): the folder becomes a project: sounds.py; project.json keeps your presets, the
  outputs and MIDI settings, the clock, the scratchpad and functions.py; sequence.txt the sequence. Tick "include samples"
  for a .zip with the samples, impulse responses and MIDI files it uses. Opening the folder (or the unzipped .zip) brings it
  all back. From Examples, Save project makes a new folder.
- The sequencer (second row): rows of a script number and how long: bars (`4`), or a condition, like the `when` of `hold()`:
  `every(64)`, `bar % 16 == 15 and beat == 3`. Click Sequence to play the rows of this folder, a row's number to start it at the
  next bar. Saving a script that isn't playing waits for its turn. Kept in the folder as sequence.txt.
  A script in a sequence sets its own sounds (`midi2.sound("Warm pad")` at the top): the `# sounds:` line only counts when you open it.
- The mixer: 1 … 9 and 0 open a track (midi … midi4, drums, smp, brk, delay, reverb, master), Shift+1 … 0 mute it.
  The small dly and rev knobs are the sends. Click master (or 0) for OTT and the limiter. What the code sets
  (`brk.mute()`) wins over the buttons until you click them, as with the knobs.
- The delay: `fx.delay("Shimmer")` (octave up every repeat), `fx.delay("Tape echo", slide=1)` then change `time=`
  for a tape-speed sweep, `fx.delay(ratio=3/4, cross=127)` for echoes in a pattern. Presets: Dotted echo, Slapback,
  Dub echo, Tape echo, Triplets, Cross rhythm, Long canon, Shimmer, Fifths, Down spiral.
- midi5 … midi8: only MIDI. In their mixer row: the port, **clk** (MIDI clock and start/stop out), M, S, the channel
  (ch = as your code says) and volume (CC 7, if on in their MIDI settings). Click the name for all MIDI settings.
- Clock (button beside the tempo, key c): Internal, MIDI sync or Step advance (Link: only on the desktop).
  MIDI sync: tempo from the master, `tempo()` ignored; Follow Start/Stop off = Play here starts at its next clock.
  Step advance: every trigger note (port, note or any, channel, Learn) plays one step; `pulses()` isn't called.
- About (under the mixer): Reset deletes everything this page kept in this browser and starts fresh, as on a first visit
  (the sequencer then plays every example for 4 bars, round and round).
- Editor tabs: livecode.py, functions.py, sounds.py, a LivePy doc (read only: choose it in Files, bottom right) and the scratchpad
  (kept in the browser and in Save project). Expand (key x): the code takes the piano roll's space.
- An output that plays MIDI gear: click its name in the mixer for the MIDI settings: channel, transpose, range, velocity,
  gate, offset, clock, start/stop, program and bank, the mixer volume as CC 7, the knobs as control changes.
- Calling them on every step is fine, so anything can move: `midi3.sound(lp=lfo(64, 40, 95))`.
- What the code sets wins over the knobs, until you turn that knob. Delete the line and save: after one bar the knob is back.
- "Code" in the sound editor copies these lines for you; sounds.py has them all.
- `midi.cc()` works on the built-in sounds too: 74 filter, 7 / 11 volume, 10 pan, 91 to reverb, 94 to delay.
