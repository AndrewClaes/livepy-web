"""
py/check.py  -  plays every piece the way the web page would
=============================================================
build.py runs this before it writes a new page:   python3 check.py <folder with LivePy's files>
It reads {"name": code} from standard input, plays 8 bars of each piece, and reports.

To be honest about the browser, it takes away what a browser doesn't have: threads, and every
module that is not part of Python itself (mido, rtmidi, numpy ...).
"""

import json
import os
import sys
import threading

folder = os.environ["LIVEPY_FOLDER"] = sys.argv[1]
OURS = {"core", "functions", "web", "adapter"}
NOT_THERE = {"curses", "termios", "fcntl", "tkinter", "multiprocessing", "pty", "tty", "resource"}


class OnlyWhatABrowserHas:
    def find_spec(self, name, path=None, target=None):
        top = name.split(".")[0]
        if top in NOT_THERE or (top not in sys.stdlib_module_names and top not in OURS):
            raise ModuleNotFoundError(f"'{top}' does not exist in the browser version", name=name)
        return None


def no_threads(self):
    raise RuntimeError(f"a browser has no threads (thread '{self.name}')")


sys.meta_path.insert(0, OnlyWhatABrowserHas())
threading.Thread.start = no_threads
sys.dont_write_bytecode = True

import adapter  # noqa: E402

BARS, LOOK_AHEAD = 8, 0.15


def do(what, *args):
    return json.loads(adapter.handle(json.dumps({"do": what, "args": args})))


def errors(reply):
    return [text for level, _, text in reply["logs"] if level == "error"]


pieces, now, failed = json.load(sys.stdin), 1.0, 0
start = do("start")
for problem in errors(start):
    print(f"  FAILED  LivePy itself: {problem}")
    failed += 1

for name, code in pieces.items():
    do("pause")
    do("panic")
    do("rewind")
    reply = do("save", "livecode.py", code)
    problems, notes = errors(reply), 0
    do("play", now)
    while not problems:
        reply = do("render", now, now + LOOK_AHEAD)
        problems += errors(reply)
        notes += sum(event[1] in ("on", "hit") for event in reply["events"])
        now += 0.05
        if reply["steps"] and reply["steps"][-1][4] >= BARS:
            break
    now += 5
    failed += bool(problems)
    print(f"  {'FAILED' if problems else 'ok    '}  {name}" + (f": {problems[0]}" if problems else f" ({notes} notes)"))

sys.exit(1 if failed else 0)
