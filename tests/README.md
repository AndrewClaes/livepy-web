# Tests

    pip install playwright && playwright install chromium     # once
    python3 build.py                                          # the tests use livepy-web.html
    python3 tests/test_page.py                                # about 60 s
    python3 tests/test_values.py                              # about 20 s
    python3 tests/test_audio.py                               # about 30 s

They don't need each other: run them at the same time. Without Playwright's Chromium they use Google Chrome.

Each prints `ok` or `FAIL` per check and exits with 1 when something failed.

| file | what |
|---|---|
| `bench.py` | serves the page with a fake Pyodide: Python runs as a local CPython process per page, files go to a temporary folder. `python3 tests/bench.py` serves it on http://127.0.0.1:8765/test.html for poking around by hand |
| `test_page.py` | loads and plays, layout fits 1440x900 (code : mixer = φ²), logo link, Panic, tools under the mixer, About, Expand, Files and the editor tabs, every editor, live code reaches sounds, mixer, master and delay, midi5 to a fake MIDI port (notes, channel, clock), MIDI sync from a fake master, step advance with Learn, sounds.py both ways and its errors, the Library (new folder, add files, a MIDI file), Save project as a .zip with its samples, and opening that in a fresh browser; the first visit (sequencer plays every piece) and Reset |
| `test_values.py` | every parameter 0 to 127, filters are hp and lp, settings and projects from before are converted, old names in code give an error with the new one, the kit's filter and grit measured in offline renders, all editors fit without scrolling at 1366x768 and 1440x790 |
| `test_seq.py` | `seq()` through `py/adapter.py`, without a browser: exact times between pulses, smp, midi5, stop and panic |
| `test_docs.py` | every doc as formatted text: no Markdown signs left, no words lost, links work, nothing sticks out; Expand in a narrow window |
| `test_arrange.py` | `tools/arrange.py` on a copy of `sounds.json`: drag knobs and boxes, rename, undo, save, and what it refuses |
| `test_audio.py` | the delay rendered offline: echo times, feedback, saturation, the pitch of shifted repeats, cost; MIDI sync: tempo and distance from the master's grid |

Not covered: real Pyodide and the CDN, real MIDI hardware, Firefox and Safari, and how it sounds.
