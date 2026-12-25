# LivePy web

**LivePy** is a live-coding environment for music, in Python. You write one small function,
`livecode()`, that runs on every step of the beat, and you change it while it plays: save, and you
hear the new version right away. A mistake never stops the music. LivePy keeps playing the last version
that worked and tells you what went wrong.

This is the **web version**: LivePy in a single HTML page, with built-in synths, drums, samples and
effects. There is nothing to install.

![LivePy in the browser: piano roll, code editor and mixer](screenshot.png)

## Start

1. Download [`livepy-web.html`](livepy-web.html) (click the download button on that page).
2. Open it in Chrome, Edge or Firefox. The first time it fetches Python, about 10 MB, so you need to be online.
3. Press **Play**. The examples play one after another; click **Sequence** to stay on one.
4. Change something in the code and save it with **Ctrl+S** (Mac: **Cmd+S**).

## What the code looks like

```python
from functions import *

midi2.sound("Bass")

def livecode():
    tempo(110)
    key("A", "minor")

    seq([bd, sn, (bd, bd), sn])                      # drums, divided over the bar
    if euclid(step, 5, 8):                           # a euclidean rhythm
        hh()
    if every(16):                                    # a new chord on every bar
        midi(chord(walk(bar, [I, VI, IV, V])), 80, length=1)
    midi2(seq(deg([0, _, (0, 2, 4), 7])) - 24, 90)   # a bass line, with a triplet
```

The notes appear in the piano roll as they play. Every function is in the
[cheatsheet](docs/cheatsheet.md), and in the page itself under **Cheatsheet**.

## What it can do

- **Write patterns** with step sequences, euclidean rhythms, tuplets, chance, Markov chains and LFOs.
- **Work with harmony:** scales, chords, voice leading, canons and counterpoint.
- **Play built-in sounds:** four synths, a drum kit, a sampler and a loop slicer, with delay, reverb and a
  mixer. Turn the knobs, or set them from your code.
- **Use your own samples,** impulse responses and MIDI files.
- **Play your own gear** over Web MIDI, with MIDI clock in and out. (Safari has no Web MIDI; the built-in
  sounds should work there.)
- **Make a set:** put scripts in a row and let the sequencer play them, and save it all as a project.

Your scripts, sounds and samples stay in your browser. Nothing is sent to a server.

## Learn more

- [Writing music](docs/livecode.md): start here
- [All functions explained](docs/functions.md)
- [Cheatsheet](docs/cheatsheet.md)
- [Clock and sync](docs/clock.md)
- [Canons and counterpoint](docs/counterpoint.md)
- [Developing](DEVELOPING.md): how the page is built, and what each file does
- [AGENTS.md](AGENTS.md): a handoff file for AI models that work on this code. It's written for them, not for people

## About

LivePy is made by [Andrew Claes](https://andrewclaes.net) and is part of **Creative Data Console**:
open-source tools for musicians and artists. There is also a desktop version, for MIDI gear and
software, with a terminal interface and Ableton Link. More on
[andrewclaes.net/livepy.html](https://andrewclaes.net/livepy.html).

LivePy is a part of Creative Data Console DOI: [10.5281/zenodo.25634791](https://doi.org/10.5281/zenodo.25634791).
Related paper on counterpoint functions: [10.5281/zenodo.25637848](https://doi.org/10.5281/zenodo.25637848)

This software is carefully coded with the assistance of Claude (model: Claude Opus 5.6), made by
[Anthropic](https://www.anthropic.com).

## License

MIT, see [LICENSE](LICENSE). The Amen loop is Creative Commons 0
([credits](docs/sample_credits.md)).
