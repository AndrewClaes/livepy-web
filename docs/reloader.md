# The safety net (core/reloader.py)

> **In the web version:** save with Ctrl+S (Mac: Cmd+S). The same checks run, and the messages are under the code and in the Log. The CODE panel and the key l are only in the desktop version.

The reloader watches `livecode.py`, `functions.py` and the extension files you include.
When you save one, it loads the new version **without ever stopping the music**.

## What happens when you save livecode.py

| | check | if it fails |
|---|---|---|
| 1 | **Syntax**: is it valid Python? (missing `:`, bracket, wrong indent…) | save **rejected**, old version keeps playing |
| 2 | **Load**: does it run, and does it have `def livecode():`? (`pulses()` is optional) | **rejected** |
| 3 | **Names**: is every name you use defined somewhere? This catches typos like `bx()` instead of `bd()`, even inside an `if` that only runs every 8 bars. | **rejected** |
| 4 | **Test bar**: the new version plays, but on probation. `livecode()` and `pulses()` have to run one full bar without an error. | **reverted** to the last version that worked |
| 5 | **OK**: trusted. An error later (say, something that only goes wrong in bar 17) is logged but it keeps playing, because reverting a good pattern mid-performance would be its own surprise. | logged |

The CODE panel shows the state of each file:

| state | meaning |
|---|---|
| ● OK | running and trusted |
| ◐ TESTING | new version playing, in its test bar (progress bar shown) |
| ✖ REJECTED | your last save was refused; the previous version is playing |
| ↺ REVERTED | your last save broke while playing and was undone |
| ✖ ERROR | trusted code hit an error (it keeps running) |

Messages tell you the file, the line, what went wrong, and show the line itself:

```
livecode.py line 4: AttributeError: 'MidiOut' object has no attribute 'ccc'   ->  midi.ccc(1, 1)
```

## Saving functions.py (or an extension)

The new functions.py is loaded and then livecode.py is loaded again on top of it, so it
sees the new functions. If either fails, **both** stay as they were. For example, removing a
function livecode.py still uses gets refused with a clear message.

Saving functions.py resets the values stored in it, because it runs from the top again.
Saving livecode.py doesn't.

## Good to know

- Saving without changing anything does nothing.
- Very quick saves are never missed: LivePy compares the file *contents*, not timestamps.
- Press **l** in the TUI to force a reload of everything.
- The "names" check can't see typos after a dot (`midi.ccc`): the test bar catches those.
- A mistake hidden behind something rarer than one bar (`if bar % 8 == 7:`) can get past
  the test bar if it isn't a plain name typo. It's then logged when it happens, and the
  music keeps going.
- `print()` in your code goes to the LOG panel.

## For developers

Code is loaded with `compile()` + `exec()` into fresh module objects, not with `import`.
Python's import cache can load stale code when a file is saved twice within one second with
the same size. Don't switch this to importlib. Details are in the docstring of
`core/reloader.py`.
