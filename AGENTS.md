# AGENTS.md: machine handoff for livepy-web

Audience: LLMs/coding agents. Dense by design; humans: README.md, DEVELOPING.md. Paths are relative to repo root.
Precedence when sources disagree: code > this file > DEVELOPING.md > comments. If you change a contract listed here, edit this file in the same change.

## 0. TL;DR
- Product: Python live-coding for music, in ONE static HTML file (`livepy-web.html`). User edits `livecode()`; it runs once per step; save hot-swaps it without stopping sound.
- Stack: unmodified LivePy engine (CPython source) in Pyodide 0.29.0 (Python 3.13) in a classic Blob worker; UI + Web Audio + Web MIDI in vanilla JS classic scripts. No npm, framework, bundler, modules, server, telemetry.
- `livepy-web.html` is GENERATED. Never edit it. Sources: `index.html` (markup+all CSS), `js/*.js`, `py/*`, `pieces/`, `docs/`, `about.md`, assets. `build.py` inlines them.
- First commands in a fresh clone:
```
python3 tools/unpack_engine.py        # engine source -> livepy-engine/ (gitignored); skip if this folder sits inside a LivePy checkout
python3 build.py --no-commit          # WITHOUT --no-commit build.py makes a git commit
python3 tests/test_seq.py             # no browser needed, seconds
pip install playwright && playwright install chromium   # for the other suites; falls back to installed Google Chrome
```

## 1. Invariants (breaking one = regression)
I1 Engine files (`core/`, `functions.py`, `extensions/`; in a clone: `livepy-engine/`) are upstream and read-only from here. Web behaviour goes in `py/adapter.py` (replaces what a browser lacks) or `py/web.py` (adds names). Edits to `livepy-engine/` do reach the page but are lost at the next unpack/upstream sync: propose them upstream.
I2 Must work from `file://` as one file: classic worker from Blob, no ES modules in the page, no fetch of local files. Pyodide >=314 needs a module worker, refused by Chrome on file://: do not upgrade casually. Only external dependency: jsDelivr Pyodide.
I3 All `js/*.js` share ONE global lexical scope in `<script src>` order of `index.html`: top-level `const/class/function` names must be unique across files. Exception: `js/app.js` body is one `{ }` block, so its consts/async functions are not global. Debug/test handle: `window.page = {sound, patches, panel, gear, midi, engine, scripts, follower, clock}`.
I4 `py/sounds.json` is the single source of truth for sound params/presets; knobs, code validation, help and cheatsheet derive from it.
I5 User-facing values are 0..127 except where a real unit is easier (s, st, ct, oct, note lengths, dB, pan -1..1). Conversion happens ONLY in `Sound.set` via `toReal`. Below it (sound.js internals, fx.js) values are real units.
I6 Filters are named `hp`/`lp` everywhere. No synonyms (cutoff, lowcut...). Same range for all: 20 Hz..20 kHz log.
I7 Python never blocks and starts no threads (Pyodide has none). Time is data: `render(now, until)` returns timestamped events; never sleep or use wall clock in `py/`.
I8 Layout is static: editor windows have a fixed size and scroll inside or shrink knobs; mixer column and Files/Log box never move. Golden-ratio grid. Windows never grow with content.
I9 A user mistake never stops the music: bad saves are refused or reverted with a readable message.
I10 Saved user data must keep loading. Changed ids need `was` in sounds.json and/or an `upgrade*` function.
I11 Order, `group` and `name` of params in sounds.json are hand-arranged by the maintainer (`tools/arrange.py`). Don't reorder, regroup or relabel.

## 2. Runtime dataflow
```
worker: core/* + py/adapter.py(Page) + py/web.py(Board)
  every 20 ms: render(now, now+AHEAD=0.15) -> report{events,steps,logs,status[,hand]}   (clock = page performance.now(), seconds)
js/engine.js PythonEngine -> js/app.js play(event)
  on|off|cc|bend, slot 0-3, route "synth" -> js/sound.js      hit (smp/brk) -> js/sound.js
  route "midi:<portId>" -> js/midiout.js -> js/midi.js (timestamped Web MIDI)
  set|free -> js/patches.js(code values) -> onChange -> sound.js / CC out
  steps,logs,status -> js/roll.js, log, transport
knob/preset/mixer click -> patches.byHand -> onChange -> sound.js
MIDI clock in -> js/midi.js -> js/sync.js -> sync_tempo|sync_start|nudge     trigger note -> js/clock.js -> step_in(t)
```
Consequences: a save is heard ~0.15 s later; slow Python is inaudible up to the lookahead; an endless loop is caught by the watchdog (STUCK_AFTER 3 s, two checks) which restarts the worker with the last version that ran a clean bar (`good` in app.js).

### 2.1 Worker protocol
`adapter.handle('{"do":NAME,"args":[...]}') -> JSON report`. NAME = method of `Page`:
render(now,until) play(now) pause rewind panic tempo(bpm) subdivision(name) beats(n) output(slot,port|null) clock_out(slot,on) save(file,text) sequence(rows,on,loop) cue(i,now) presets({type:[names]}) note_in(note,vel,ch) midifile(name,bytes) forget_midifile(name) sounds(text) clock_mode(internal|midi_clock|step_advance) step_in(t) sync_tempo(bpm) sync_start(now,at,from_top) sync_stop sync_position(pulse) nudge(s). `start` only creates the page.
To add a request: method on `Page`, then `engine.send("name", ...args)` in JS.

### 2.2 Event tuples
```
[time, kind, slot, channel0, a, b, pulse, lengthPulses]   kind on: a=note b=velocity; off: a=note; cc: a=ctl b=val; bend: a=-1..1; program: a
[time, "hit", slot, 0, number, velocity, pulse, lengthPulses(0=whole), {pitch,reverse,seconds}]
[time, clock|start|continue|stop|songpos|panic, slot, 0, a]
[time, "set", device, param, value]   [time, "free", device, param]
```
`pulse` can be fractional (seq()). Slots: 0-3 midi..midi4 | 4 smp, 5 brk (always built-in) | 6-9 midi5..midi8 (MIDI ports only). Channel 10 (index 9) on 0-3 = drum kit.

## 3. Engine semantics you need
- 24 pulses per beat (PPQN). Step = subdivision (default 1/16 = 6 pulses). Reloader calls, per step: `_builtin_step()` (extensions/builtin.py), the user's optional `on_step()`, `livecode()`; per pulse: optional `on_pulse()`, `pulses()`. Step-advance mode has no pulses.
- Namespaces: functions.py is exec'd in one dict; `include("x")` execs extensions/x.py in that SAME dict (later definitions win, so users override builtins below the includes). livecode.py gets a copy of its public names + `core.api.__all__`. Counters (`step beat bar bar2..bar16 pulse`) are injected as plain values before every call, so a helper reading `step` sees the current one.
- Save pipeline: compile -> exec -> undefined-name check (codecheck) -> TESTING for one bar -> OK, or REVERTED on exception. functions.py save re-runs everything (its state resets); livecode.py save keeps functions state.
- Per-call-site memory: `next/hold/markov/voicelead/canon` key state on code location + line text, so editing the line resets it; `name=` pins it.
- Between-step timing: `core.api._moment` (thread-local: tick, in_pulses, late); `with api._later(wholeNotes):` shifts every send; outputs implement `later(seconds, since, fn, *args)` (adapter: heap drained in `MidiOutputs.advance`). `seq()` returns `TimedNotes` [(late, length, note)], which outputs unpack. New output classes must handle `TimedNotes` (see `SampleOut` in web.py) and send through `api._send`.
- `seq(items, bars=1, legato=1)`: tuple = subdivide slot; inner list = together; `_`/None/False = rest; callables are called at their time, notes are returned. Stateless; exact Fractions. First version; planned: per-note velocity/chance, hold, weights, multi-bar variation.
- Lengths are fractions of a whole note. Degrees are 0-based; Roman numerals I..XII are ints with I=0. `chord()` returns a list; `midifile()` uses tuples for chords (conflicts with seq groups).
- Randomness: use `rng` / builtin helpers, never `random` (breaks `seed()`).
- Desktop-only and absent here: core/midi_io.py, link_clock.py, scheduler.py (`NOT_IN_A_BROWSER` in build.py), tui/, main.py. adapter.py registers a fake `core.midi_io`. build.py prints a note when upstream MidiOutputs gains a method adapter.py lacks.

## 4. Values model (patches.js + web.py Board)
- device -> type: midi..midi4 synth; drums, smp, brk, delay, reverb, master, mixer = own type. Params: `LIVEPY.sounds[type].params`; drums are per drum `bd.tune`, whole kit `kit.lp`; mixer `<track>.volume|mute|solo|delay|reverb`.
- Two layers: hand (knob, saved in presets) and code (live code). Code wins until the knob is touched. `Board.set` sends only changes, so per-step calls are cheap. One bar after a save, code values not set by the new version are freed; a refused save restores the old ones.
- sounds.py tab = generated mirror of hand values; saving it runs with `board.hand = []`, which collects assignments and restores them as knobs. Not a script; never put sounds blocks in user scripts.
- Persisted sets carry `scale: 127`; without it `upgradeValues/upgradePresets/upgradeDevices/upgradeSoundsText/upgradeGear` convert once.

### 4.1 sounds.json param fields
`id, name(label), group(box), def, help` always. Numeric: `min max step? steps?[allowed values] zero?(text shown for 0) unit? curve:"log"? real?{min,max,curve?,unit?}` (`real` = what 0..127 maps to). Choice: `choices[]`, `open`(accept unknown strings), `list`("folders"|"irs": extra options at runtime), `labels`. Visibility: `engine`(synth engine), `if:[param,value]`, `synthOnly|sampledOnly`, `only:[drums]`, `defs{drum:value}`. `wrap` = index that wraps around. `was` = former id (code using it gets an error naming the new id). Presets list only differences from defaults. Layout is one param per line: write with `tools/sounds_json.py` (`load/save`), not json.dump.

## 5. File map
| file | owns |
|---|---|
| `py/adapter.py` | `MidiOutputs` (events), `WebClock/WebMidiSync/WebStep`, `WebEngine`, `Sequence`, `WebReloader`, `Page`, `handle` |
| `py/web.py` | `Board`, `_checked`, `.sound() .mute() .solo() .volume() .send()`, `kit`, `fx`, `SampleOut`, `MidiOnly`, `install(api)` |
| `py/check.py` | pre-build gate: plays 8 bars of each piece with no threads and stdlib only |
| `js/engine.js` | worker source (`workerMain` is stringified: no outer references), watchdog, PYODIDE_URL, AHEAD |
| `js/app.js` | wiring: tabs, scripts, projects, routes, mixer rows, keys (`KEYS`), status, storage |
| `js/patches.js` | hand/code values, presets, toReal/fromReal, upgrades |
| `js/sound.js` | class `Sound`: voices, strips, drums, smp/brk, sends, kit bus, master; `makeSamples` ("Tones") |
| `js/fx.js` | `DelayFx`, `ReverbFx`, IndexedDB `stored` |
| `js/panel.js` | sound editor; `Knob`; `Panel.fill` sets `--k` (1..2.6) = largest knobs that fit |
| `js/mixer.js js/midiout.js js/midi.js js/sync.js js/clock.js` | mixer UI; MIDI gear settings; Web MIDI; clock follower; clock window |
| `js/scripts.js js/library.js` | folders/zip/disk; media library |
| `js/editor.js js/markdown.js js/roll.js` | textarea editor + highlighter; docs renderer (escapes first); piano roll |
| `js/livepy.js` | GENERATED data bundle `window.LIVEPY` {built, files, python, pieces, midifiles, sounds, irs, kits, cheatsheet, docs, about}; gitignored |
| `docs/*.md` | GENERATED copies of upstream docs (`web-docs.json` decides). Exception: `sample_credits.md` |
| `py/web-cheatsheet.md` | web-only part of the cheatsheet; its tables also feed the editor's hover help and name highlighting |
| `for-livepy/web.py` | silent twins of web-only names, for the desktop |
| `pieces/*.py` | examples; `# sounds: A, B, C, D` picks presets for midi..midi4 |
| `tools/arrange.py` | mouse editor for param order/group/name |

Storage: localStorage `livepy.*`; IndexedDB `livepy` v5 (irs, kits, midi, handles; legacy samples, loops). No `livepy.*` key = first visit = sequencer on, all pieces.

## 6. Audio graph
Voice: osc engine (Analog|FM|Organ|Sampler) > hp > lp (filter ADSR on detune) > amp ADSR > strip. Strip: [smp/brk: hp > lp] > drive > crush > chorus > cc74 filter > pan > level > cc7 > fader > master; post-fader sends to delay/reverb. Drums sum in kit bus: hp > lp > drive > crush > fader. Master: dry + 3-band OTT > limiter.
Delay: per side delay > lp > hp > tanh saturation > output tap and feedback tap (straight + cross), optional Doppler pitch shifter in the loop. A Web Audio feedback loop adds one 128-sample block; the code compensates (verified in Chrome only). Muted tracks also silence their sends.

## 7. Recipes (touch list)
- Sound param: sounds.json line > effect in `Sound.set`/`setStrip`/voice, or `DelayFx.set`/`ReverbFx.set`/`setMaster` > cheatsheet if notable. Knob, validation, help come free. Check the editor still fits (test_values).
- Rename a param: new `id` + `"was": "old"` > every use in js, presets, pieces, docs > confirm old saved values load.
- Preset: sounds.json `presets`, only differing values.
- Web-only live-code name: web.py + `install()` (`api` attribute and `api.__all__`) > for-livepy/web.py twin > py/web-cheatsheet.md > DEVELOPING.md.
- Engine-level function (works on desktop too): belongs upstream in `extensions/builtin.py`, not here. `functions.py` stays minimal (drum kit example).
- Output/track: `MidiOutputs._slots` (+ `_clock_out`) > object in web.py > `mixer.tracks` in sounds.json > `TRACKS` in sound.js > `SLOTS` etc. in app.js > `showOutputs()` > `SLOT_COLOURS` in roll.js.
- New JS file: add `<script src>` to index.html before app.js; build.py inlines whatever is listed.
- Layout: grid on `main`, columns `2.618fr 1fr`, rows `.382/.472/.146fr`; media queries at widths 1560/1380/1000/600 and heights 960/800/640. Check 1366x768, 1440x790, 1440x900, 1920x970.

## 8. Verification
Always rebuild first: browser tests load `livepy-web.html`, not the sources.
| suite | covers |
|---|---|
| `tests/test_seq.py` | adapter without a browser: timing between pulses, smp, midi5, delay(), stop/panic. Best template for Python-side tests |
| `tests/test_page.py` | UI end to end, routes, fake MIDI, sync, sequencer, projects, first visit |
| `tests/test_values.py` | 0..127, hp/lp, upgrades, kit bus rendered offline, editors fit and fill |
| `tests/test_docs.py` | markdown renderer on all docs |
| `tests/test_arrange.py` | tools/arrange.py |
| `tests/test_audio.py` | delay rendered offline, MIDI sync precision |

Suites are independent: run in parallel. Exit code 1 = failure. `tests/bench.py` replaces Pyodide by local CPython; `python3 tests/bench.py` serves http://127.0.0.1:8765/test.html.
NOT covered: real Pyodide/CDN, Firefox/Safari, real MIDI hardware, how anything sounds. You can't listen: after audio changes, measure an offline render and tell the user it was not heard.

## 9. Traps
- `python3 build.py` commits unless `--no-commit`.
- Editing `docs/*.md`, `js/livepy.js` or `livepy-web.html`: overwritten or ignored. Doc fixes go upstream; in a clone without upstream docs the copies stay as they are, so say so.
- Tests can't call app.js internals; use `window.page` or the UI.
- `workerMain` can't see outer constants: pass them in the "load" message.
- Param `delay`/`reverb` = send amount; `fx.delay` = the effect; `delay(output, bars)` = note delay. Three different things.
- `bars` is both a builtin function and a parameter of `seq`, `delay`, `rhythm`.
- Builtins shadow Python: `next` is LivePy's. In extensions/builtin.py use `builtins.next`; core/api.py keeps `_builtins`.
- Mixer volume: gain = (v/100)^2, 100 = 0 dB.
- `bd` vs `bd()` inside `seq`: the call plays immediately and returns None (a rest).
- `for _ in ...` in user code rebinds the rest symbol.
- Time from Web MIDI is assumed to be on the performance.now() clock.
- AudioContext needs a user gesture: nothing sounds before Play.

## 10. Known limits / open work
No Ableton Link (no UDP). MIDI sync is predicted: ~1.5 ms from the grid with a fake master, ~30 ms for under 1 s after a tempo jump; no latency offset yet. Step advance plays 20 ms after its trigger. Doppler pitch shifter is grainy. At 1280x720 the fuller editors scroll. High kit drive is much louder than dry (not level-matched).
Ideas: sync latency offset; tap-tempo pulses in step advance; AudioWorklet pitch shifter; sidechain; per-track insert effects; delay freeze; keys for midi5-8; seq() extensions (section 3).

## 11. Maintainer preferences
- Musicians are the users: plain short English in UI, docs and errors; an error names the fix. Every control has help and works from the keyboard.
- Simple beats complete: reuse existing concepts, no speculative options. Discuss the design first for new musical features or visible behaviour.
- Decided, don't reopen unasked: static layout; five fixed editor tabs; docs read-only; "Panic" as the name; pan stays -1..1; smp/brk never go to MIDI; step advance only from MIDI notes; samples addressed as folder + number.
- Code style: small files with a header docstring saying what and why, comments for reasons, no new dependencies, 4-space Python, 2-space JS.
- Docs move with code: cheatsheet, DEVELOPING.md, this file.
- Report honestly what was not tested.
- Licence MIT. Added samples must be redistributable (credits in `docs/sample_credits.md`).
