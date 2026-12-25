"""
tests/bench.py  -  serve the built page with Python running locally instead of Pyodide
======================================================================================
The page normally downloads Pyodide (Python in WebAssembly, ~10 MB) from a CDN. For tests that is
slow and needs the internet, so the bench serves a fake `pyodide.mjs`: its Python calls go, through
synchronous HTTP requests from the page's worker, to a local CPython process that runs py/adapter.py
exactly as Pyodide would. Files the page writes into Python's file system land in a temporary folder.

    from bench import Bench
    with Bench() as bench:              # builds nothing: run `python3 build.py` first
        page.goto(bench.url)            # the page, with the fake Pyodide

Needs: Python 3.10+ and Playwright (`pip install playwright && playwright install chromium`; without that Chromium it uses Google Chrome).
What it does not test: Pyodide itself, the real CDN, audio you can hear, real MIDI ports
(tests fake navigator.requestMIDIAccess).
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB = HERE.parent
PAGE = WEB / "livepy-web.html"
CDN = "https://cdn.jsdelivr.net/pyodide/v0.29.0/full/"     # as in js/engine.js

FAKE_PYODIDE = '''
const session = Math.random().toString(36).slice(2);      // one Python per page
const call = (path, body) => {
  const x = new XMLHttpRequest();
  x.open("POST", location.origin + path + "?" + session, false);
  x.send(body);
  if (x.status !== 200) throw new Error(x.responseText);
  return x.responseText;
};
export async function loadPyodide() {
  call("/new", "");
  return {
    FS: {
      mkdirTree() {},
      writeFile(p, c) { call("/write", JSON.stringify({ p, text: typeof c === "string" ? c : null, bytes: typeof c === "string" ? null : [...c] })); },
    },
    runPython() {},
    pyimport() { call("/import", ""); return { handle: t => call("/handle", t) }; },
  };
}
'''

CHILD = '''
import json, os, sys, traceback
sys.path.insert(0, os.environ["LIVEPY_WEB"])
out, sys.stdout = sys.stdout, sys.stderr
import adapter
print("ok", file=out, flush=True)
for line in sys.stdin:
    try:
        reply = "1" + adapter.handle(json.loads(line))
    except Exception:
        reply = "0" + json.dumps(traceback.format_exc())
    print(reply, file=out, flush=True)
'''


class Bench:
    def __init__(self, port=0):
        self.root = Path(tempfile.mkdtemp(prefix="livepy-bench-"))
        self.procs = {}             # page session -> its Python process
        bench = self

        class Handler(SimpleHTTPRequestHandler):
            def __init__(self, *args):
                super().__init__(*args, directory=str(WEB))

            def log_message(self, *args):
                pass

            def reply(self, code, body, kind="text/plain"):
                data = body.encode()
                self.send_response(code)
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                if self.path.endswith("pyodide.mjs"):
                    return self.reply(200, FAKE_PYODIDE, "text/javascript")
                if self.path.split("?")[0] == "/test.html":
                    page = PAGE.read_text(encoding="utf-8").replace(CDN, f"http://{self.headers['Host']}/pyodide/")
                    return self.reply(200, page, "text/html")
                super().do_GET()

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()
                what, _, session = self.path.partition("?")
                root = bench.root / (session or "page")
                if what == "/new":
                    bench.stop_python(session)
                    shutil.rmtree(root, ignore_errors=True)
                elif what == "/write":
                    item = json.loads(body)
                    path = root / item["p"].lstrip("/")
                    path.parent.mkdir(parents=True, exist_ok=True)
                    if item["text"] is not None:
                        path.write_text(item["text"], encoding="utf-8")
                    else:
                        path.write_bytes(bytes(item["bytes"]))
                elif what == "/import":
                    env = {**os.environ, "LIVEPY_FOLDER": str(root / "livepy"), "LIVEPY_WEB": str(root / "livepy-web")}
                    proc = subprocess.Popen([sys.executable, "-c", CHILD], stdin=subprocess.PIPE,
                                            stdout=subprocess.PIPE, text=True, env=env)
                    proc.stdout.readline()
                    bench.procs[session] = proc
                elif what == "/handle":
                    proc = bench.procs.get(session)
                    if proc is None:
                        return self.reply(500, "no Python for this page")
                    proc.stdin.write(json.dumps(body) + "\n")
                    proc.stdin.flush()
                    answer = proc.stdout.readline()
                    if not answer:
                        return self.reply(500, "Python stopped")
                    return self.reply(200 if answer[0] == "1" else 500, answer[1:])
                self.reply(200, "ok")

        self.server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/test.html"

    def stop_python(self, session=None):
        for key in [session] if session is not None else list(self.procs):
            proc = self.procs.pop(key, None)
            if proc:
                proc.kill()

    def __enter__(self):
        if not PAGE.exists():
            raise SystemExit("Build the page first: python3 build.py")
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.stop_python()
        shutil.rmtree(self.root, ignore_errors=True)


def browser(pw, width=1440, height=900, init_script=None):
    """A Chromium page that may play sound without a click, with errors collected in page.errors."""
    args = ["--autoplay-policy=no-user-gesture-required"]
    try:
        b = pw.chromium.launch(args=args)
    except Exception:  # noqa: BLE001      Playwright has no Chromium for an older macOS: use the installed Chrome
        b = pw.chromium.launch(args=args, channel="chrome")
    context = b.new_context(viewport={"width": width, "height": height})
    if init_script:
        context.add_init_script(init_script)
    page = context.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append("uncaught: " + (e.stack or str(e))[:600]))
    page.on("console", lambda m: m.type == "error" and page.errors.append(m.text[:600]))
    return b, page


def check(condition, what):
    """A test line: prints ok or FAIL, and remembers failures for the exit code."""
    print(("  ok    " if condition else "  FAIL  ") + what)
    if not condition:
        check.failed += 1
    return condition


check.failed = 0

if __name__ == "__main__":
    with Bench(8765) as b:
        print(f"Serving {b.url} (Python runs locally). Ctrl+C stops.")
        try:
            threading.Event().wait()
        except KeyboardInterrupt:
            pass
