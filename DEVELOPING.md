# Developing LivePy web

How the page is built, everything that exists only in the web version, and what each file does.
For what LivePy is and how to play it, see [README.md](README.md).

The page runs LivePy's own `core/`, `functions.py` and extensions, unchanged, with Pyodide (Python compiled
to WebAssembly), plus built-in sounds and effects. To put it online, upload `livepy-web.html`: one file,
nothing needed on the server.

`build.py` needs the main LivePy folder, which is not in the public repository.

## Keeping the web version up to date

This folder lives inside the LivePy folder (next to it works too). After changing LivePy or anything here:

    python3 build.py

LivePy is only read, never changed: only its engine comes along (`core/`, `functions.py`, `extensions/`, new
`include()`s). Everything the page shows comes from this folder, so you choose what goes in:

| here | in the page |
|---|---|
| `pieces/*.py` | the pieces ("Examples" in Open), by file name. The first opens with the page |
| `docs/*.md` | the Files tab (read only), copied from LivePy's `docs/` at every build when they apply here (see below); `docs/cheatsheet.md` + `py/web-cheatsheet.md` = the Cheatsheet |
| `samples/<folder>/`, `samples/*`, `loops/`, `irs/` | sample folders, "Samples", "Loops" (brk), impulse responses |
| `midifiles/` | MIDI files the pieces use (`learn("tune.mid")`) |
| `presets/*.json`, `about.md` | presets for everyone; the About window |

LivePy's own `examples/` and `midifiles/` are not used. Only `livepy-web.html` is uploaded.

**Docs:** `build.py` looks at LivePy's `docs/*.md` and copies those that apply to the web version. `web-docs.json` has the
answer for each: `true`, `false` (desktop only), or a note to put on top of the copy. It asks about a new doc.
Don't edit the copies here: edit LivePy's docs and build. `sample_credits.md` is only for the web.

**Git:** this folder is part of LivePy's repository, there is no separate one. A build commits this folder
(`--no-commit`: not), and Claude Code commits everything at the end of each turn (`../.claude/settings.json`).

Before it writes the page, the script plays 8 bars of every piece the way a browser would. If one fails
you see why, and the old page stays.

| command | what |
|---|---|
| `python3 build.py /path/to/LivePy` | if LivePy is somewhere else (remembered) |
| `python3 build.py --watch` | build again after every change, here or in LivePy |
| `python3 build.py --force` | write the page even if a piece fails |
| `python3 build.py --no-commit` | don't commit afterwards |

The Keys window of the page shows when it was built and from which LivePy commit.

## Only in the web version

LivePy itself knows nothing about these. They live in this folder:

    midi4.sound("Lead", lp=70, delay=40)          the synth of an output
    kit("bd", tune=-3)                              the drum kit
    kit(lp=80, drive=40)                            filter and grit of the whole kit: hp, lp, reso, drive, crush
    fx.delay("Dub echo", time=3/16)                 the two AUX effects
    fx.reverb("Hall", decay=4)
    fx.master("OTT", depth=76)                      the master bus: OTT and a limiter
    midi.sound("Juno pad", hp=42, fattack=0.3, chorus=76)   high-pass, filter envelope, grit, chorus
    midi2.sound(engine="Sampler", folder="Tones", sample=1)   every sample is a folder and a number
    kit(folder="my kit")   kit("bd", sample=3)                      drums too
    smp(3)   smp.sound("Tight", folder="perc")          sample 3 of a folder (numbered from 0, by file name)
    brk(step)   brk.sound(folder="breaks", loop=2)      slices of a loop: brk(step) plays it straight
    brk.mute()   midi2.volume(50)    kit.solo()         the mixer
    brk.send(delay=25, reverb=13)                   the mixer's sends to the two effects
    midi5(60)   midi6.cc(74, 90)   midi8.mute()     four more outputs, for MIDI gear only
    fx.delay("Shimmer", pitch=12, shift=89)         delay: cross-feedback, tape, pitch shifter in the loop

- **Values go from 0 to 127**, as in MIDI: levels, sends, sustain, drive, resonance, filters, mixer volume (100 = 0 dB).
  Seconds, semitones, cents, octaves, note lengths, dB and pan (-1 to 1) keep their own units.
- **Filters are `hp` and `lp` everywhere** (High-pass, Low-pass), 0 to 127 = 20 Hz to 20 kHz. The names from before (`cutoff`,
  `hpcut`, `lowcut`, `highcut`, the `tone` of the effects) give an error that says the new one. Settings, presets and
  projects from before are converted when they are loaded; code in scripts is not.
- **Open: folders of scripts**, numbered from 0. New script, Save as, New folder, Open a folder from your disk
  (Chrome and Edge then save straight into it; other browsers copy it in and download a .zip).
- **sounds.py** (the tab next to functions.py): every preset, knob and the mixer as code. It follows the knobs as you
  turn them; edit it and save (Ctrl+S) and the knobs follow it. A mistake is logged with its line ("sounds.py line 4:
  ..."). It is web only (the desktop has no built-in sounds), so your scripts stay clean.
- **Save project** (Ctrl+Shift+S) asks one thing: include the samples, impulse responses and MIDI files the project
  uses (yours, not the built-in ones), and get it all as a .zip. It writes sounds.py, project.json (your presets,
  outputs, MIDI settings, the clock, the scratchpad and functions.py) and sequence.txt into the folder. Opening the
  folder (or the unzipped .zip) brings it all back and says in the log which files it brought into the Library.
  Older projects with the sounds written on top of every script: Save project moves them into sounds.py.
- **The script sequencer** (second row): rows of a script number and bars, or a condition (`every(64)`).
  It switches at bar starts, in time; each folder keeps its sequence in sequence.txt.
- **Library** (under the mixer): every folder of samples, every impulse response and every MIDI file. Listen; make a
  new folder, load a folder or files, add files to one of your folders; delete a file or a folder; load or delete an
  impulse response; add or delete MIDI files (for `learn("name")`). A MIDI file loaded anywhere shows here.
- **Under the mixer:** Library, Cheatsheet, Keys and About. About shows `about.md` (edit it, then build).
  The LivePy logo links to https://andrewclaes.net/livepy.html. **Panic** (key p) stops every note, MIDI and built-in.
- **The mixer** (on the right): mute, solo, sends to delay and reverb, and volume for every track, with meters.
  The name of a track opens its editor; keys 1 to 9 and 0 (master) do the same, Shift+1 to 0 mute.
  Master opens OTT (three bands, up and down) and a limiter.
- **The sound editors fill their window:** the knobs are as large as fits without scrolling, on any screen.
- **Layout** in golden-ratio proportions: code column : mixer column = φ² : 1 (2.618 : 1), piano roll : (code +
  messages) = 1 : 1.618. Editor windows (sounds, MIDI settings, the clock) open over the piano roll at a fixed size; the mixer
  stays put. **Expand** (above the code, key x) lets the code take the piano roll's space; an editor window that opens
  makes it small again, and closing it expands the code again.
- **Five editor tabs:** livecode.py, functions.py, sounds.py, a doc (read only, chosen in Files, shown as formatted text with working links) and the **scratchpad**
  (anything you type; kept in the browser and in Save project).
- **Files and Log** (bottom right, two tabs): Files lists the docs in `docs/*.md` here, copied in by build.py.
- **The first visit** (or after Reset): the sequencer is on and plays every piece for 4 bars, round and round.
  Press Play. Click Sequence to stay on one piece.
- **Reset** (in About): deletes everything the page kept in this browser (scripts, settings, loaded files) and
  starts fresh. Files on your disk stay.
- **MIDI gear:** choose a port for midi … midi4 in the mixer, then click the name: channel, transpose,
  range, velocity, gate, offset, clock and start/stop, program and bank, the mixer volume as CC 7,
  the sound knobs as control changes, and "built-in too". Remembered per output in that browser.
- **midi5 … midi8** (section "MIDI only" in the mixer): no built-in sound. Their row has the port, a
  **clk** button (MIDI clock and start/stop out), M, S, the channel ("ch" = the channel your code gives)
  and the volume (sent as CC 7 when that is on in their MIDI settings). The name opens the same MIDI settings.
- **Clock** (button next to the tempo, key c): LivePy's clock modes, as on the desktop.
  - *Internal:* LivePy is the master.
  - *MIDI sync:* follow the MIDI clock of an input. Tempo from the master; with *Follow Start/Stop* its Start, Stop,
    Continue and Song position move LivePy (off: Play on the page starts at the master's next clock). LivePy still
    plays 0.15 s ahead: `js/sync.js` predicts the master's grid and nudges onto it.
  - *Step advance:* every trigger note (a port, a note or any note, a channel; Learn) plays one step, at once. No
    pulses, so `pulses()` isn't called. The tempo is measured from the notes.
  - *Link* is listed but can't be chosen: a web page can't make Link's network connections.
- **The delay:** Time and Right time (the right side as a part of Time), Feedback, Cross (feedback to the other
  side), Ping-pong (the first echo on one side), Width; Tape: Wow, Flutter, Saturation (inside the loop),
  Slide (how slowly a new Time arrives: tape-like pitch sweeps); Pitch: every repeat shifted up or down
  (Amount = how much of the feedback); High-pass and Low-pass, both inside the loop. Presets: Tape echo,
  Cross rhythm, Shimmer, Fifths, Down spiral and the earlier ones.

- **Your presets for everyone:** Export in the sound editor, put `livepy-presets.json` in `presets/`, build.
- **Your impulse responses for everyone:** put short WAV files in `irs/`, build. They end up inside the page.
- **Your samples for everyone:** put WAV files in `samples/`, build. Every visitor downloads them with the page, so keep it small.
  Samples you load in the page itself stay in that browser only.
- **Sample folders:** a folder inside `samples/` (`samples/perc/*.wav`) becomes the folder "perc", for every sampler:
  smp, brk, the drums and the Sampler engine. Loose files in `samples/` become "Samples", files in `loops/` "Loops".
  A tempo in a loop's name (`amen 136.wav`, `think_96bpm.wav`) tells brk how many beats it is; otherwise it guesses
  a tempo between 80 and 160. In the page: "Load a folder" in any sound editor, or drop a folder on it.
- **Pieces only for the web:** put them in `pieces/`. A line `# sounds: Lead, Warm pad, Bass, Organ` picks
  the presets for midi, midi2, midi3, midi4. The first file opens with the page.
- **Same livecode.py on the desktop:** copy `for-livepy/web.py` to LivePy's `extensions/` and add
  `include("web")` to `functions.py`. The names above then exist there too, and do nothing.

## Files

| file | what |
|---|---|
| `py/sounds.json` | every parameter (range, help text) and the factory presets. The knobs, the code and the cheatsheet all read this |
| `py/web.py` | `sound()`, `kit()`, `fx` (delay, reverb, master), `smp`, `brk`, and `.mute()`, `.solo()`, `.volume()`, `.send()` |
| `py/adapter.py` | replaces what a browser doesn't have: threads, MIDI driver, file watching; the script sequencer |
| `py/check.py` | plays every piece before a build |
| `js/sound.js`, `js/fx.js` | synths (two envelopes, high- and low-pass, grit, chorus), drums, sampler, smp (grains too), brk (slicing), faders, sends, meters, the master bus (OTT, limiter), the built-in samples, kit and breaks; delay, reverb and the file store |
| `js/patches.js`, `js/panel.js` | values and presets (the mixer too); the editor with the knobs, the sample pads and the loop view |
| `js/mixer.js`, `js/midiout.js` | the mixer; the MIDI out settings and what they do to the messages |
| `js/library.js`, `js/scripts.js` | the Library window; folders of scripts (browser, disk, .zip with samples) and their sequences |
| `about.md` | the text of the About window |
| `js/engine.js` | Python in a background worker; restarts it when code gets stuck |
| `js/markdown.js` | shows the docs and About as formatted text |
| `js/editor.js`, `js/roll.js`, `js/midi.js`, `js/app.js` | code editor, piano roll, Web MIDI, and what connects it all |
| `js/sync.js` | MIDI sync: measures the master's clock, keeps LivePy's pulses on its grid |
| `js/clock.js` | the Clock window: Internal, MIDI sync, Step advance |
| `tools/arrange.py` (+ `arrange.html`) | arrange the knobs and boxes of the sound editors with the mouse: `python3 tools/arrange.py`, drag, Save, build |
| `tools/sounds_json.py` | reads and writes `py/sounds.json` in its one-line-per-parameter layout |
| `tests/` | browser tests (Playwright) and offline audio checks: see `tests/README.md` |
| `publish.py` | puts this folder on GitHub: `python3 publish.py "What changed"` builds, shows what changes, asks, pushes. Only this folder, one commit each time (`--setup` once, `--dry-run` to look) |
| `HANDOVER.md`, `CLAUDE.md` | for whoever (or whatever) works on this next: how it all fits together (not on GitHub) |

Adding a parameter: one line in `py/sounds.json`, and its effect in `js/sound.js`.

## Different from the desktop version

- No Ableton Link. MIDI sync works, but predicted, not pulse by pulse; step advance plays each step 20 ms after its note.
- Music is made 0.15 s ahead and sent with timestamps, so a save is heard 0.15 s later.
- Your code, presets, mixer, MIDI settings, and loaded IRs, samples, folders and loops stay in the browser you used.
  Export your presets as a backup.
- smp and brk exist only here (outputs 4 and 5): they always play the built-in sound, not MIDI.
- midi5 … midi8 exist only here (outputs 6 to 9): MIDI gear only. On the desktop, `for-livepy/web.py` makes them silent.
- Safari has no Web MIDI. The built-in sounds work there.
