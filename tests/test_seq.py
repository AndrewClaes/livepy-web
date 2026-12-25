"""
tests/test_seq.py  -  seq() in the web version's engine
========================================================
    python3 tests/test_seq.py

No browser: LivePy with py/adapter.py, as the page's Python worker runs it, on a made-up clock.
"""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent
folder = Path(tempfile.mkdtemp(prefix="livepy-seq-"))
sys.path.insert(0, str(WEB))
from build import find_livepy  # noqa: E402

LIVEPY = find_livepy(None)
shutil.copytree(LIVEPY / "core", folder / "core")
shutil.copytree(LIVEPY / "extensions", folder / "extensions")
shutil.copy(LIVEPY / "functions.py", folder)
for name in ("adapter.py", "web.py", "sounds.json"):
    shutil.copy(WEB / "py" / name, folder)
os.environ["LIVEPY_FOLDER"] = str(folder)
sys.path.insert(0, str(folder))
sys.dont_write_bytecode = True
import adapter  # noqa: E402

failed, now = 0, 1.0


def do(what, *args):
    return json.loads(adapter.handle(json.dumps({"do": what, "args": args})))


def check(good, text, more=""):
    global failed
    failed += not good
    print(f"  {'ok  ' if good else 'FAIL'}  {text}" + ("" if good else f": {more}"))


def play(line, seconds=2.0, above=""):
    """Every note-on and hit of `seconds` at 120 BPM (a bar is 2 s): (time, kind, output, note, pulse, length)."""
    global now
    do("pause"), do("panic"), do("rewind")
    logs = do("save", "livecode.py", f"from functions import *\n{above}\ndef livecode():\n    {line}\n")["logs"]
    do("tempo", 120)
    now += 5
    do("render", now, now)
    do("play", now)
    start, end, events = now + 0.06, now + 0.06 + seconds - 0.001, []
    while now < end:
        reply = do("render", now, min(end, now + 0.15))
        # what is already in the past can't sound in time any more
        late = [e for e in reply["events"] if e[1] in ("on", "hit") and e[0] < now]
        events += reply["events"]
        logs += reply["logs"]
        if late:
            logs.append(["error", "test", f"{len(late)} notes came too late"])
        now += 0.02
    errors = [text for level, _, text in logs if level == "error"]
    if errors:
        print("       ", errors[:2])
    return [(round(e[0] - start, 4), e[1], e[2], e[4], e[6], e[7]) for e in events if e[1] in ("on", "hit")], errors


def times(n, length=2.0):
    return [round(i * length / n, 4) for i in range(n)]


def near(got, wanted):
    return len(got) == len(wanted) and all(abs(a - b) < 0.0002 for a, b in zip(got, wanted))


def main():
    do("start")
    print("seq() in the web engine")
    for n in (3, 5, 7):
        got, errors = play(f"midi(seq([60] * {n}))")
        check(near([g[0] for g in got], times(n)) and not errors, f"{n} notes in a bar, at the exact time", got)
        check(all(abs(g[4] % 96 - i * 96 / n) < 0.01 and abs(g[5] - 96 / n) < 0.02 for i, g in enumerate(got)),
              "... and at the right place and length in the piano roll", got)
    got, errors = play("seq([bd, (sn, sn, sn), _, [bd, hh]])")
    check([g[3] for g in got] == [36, 38, 38, 38, 36, 42] and near([g[0] for g in got], [0, .5, .6667, .8333, 1.5, 1.5]) and not errors,
          "drums, a group, a rest, two together", got)
    got, errors = play("smp(seq([0, 1, 2, 1, 0]))")
    check([g[1] for g in got] == ["hit"] * 5 and near([g[0] for g in got], times(5)) and abs(got[0][5] - 19.2) < .02 and not errors,
          "smp: samples as long as their slot", got)
    do("output", 6, "Some port")
    got, errors = play("midi5(seq([60, 62, 64]))")
    check([g[2] for g in got] == [6] * 3 and near([g[0] for g in got], times(3)) and not errors, "midi5", got)
    got, errors = play("midi2(seq([60] * 5))", 4.0, "midi2 = delay(midi2, 1)")
    check(near([g[0] for g in got], [2 + t for t in times(5)]) and not errors, "through delay()", got)
    for what in ("pause", "panic"):
        play("midi(seq([60] * 64))", 0.97)
        do(what)
        if what == "panic":
            do("pause")
        after = [e for e in do("render", now + 1, now + 1.1)["events"] if e[1] == "on"]
        check(not after, f"nothing plays on after {what}", after)
    shutil.rmtree(folder, ignore_errors=True)
    print("\nAll passed." if not failed else f"\n{failed} FAILED.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
