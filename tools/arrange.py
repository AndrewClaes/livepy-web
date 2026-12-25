#!/usr/bin/env python3
"""
tools/arrange.py  -  arrange the knobs of the sound editors with the mouse
==========================================================================
    python3 tools/arrange.py              opens the page in your browser; Ctrl+C stops
    python3 tools/arrange.py --no-open    only prints the address

Drag knobs and boxes, double-click a name to change it, Save. Save writes the order, the boxes and
the names to py/sounds.json; then run build.py as usual. Ids, values, presets and the sound are never
touched, so scripts and presets keep working. Only for you: nothing of this is in livepy-web.html.

It shows the real page (index.html and js/) with py/sounds.json as it is now. tools/arrange.html is
the window around it. Only this computer can reach it (127.0.0.1).
"""
import hashlib
import json
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB = HERE.parent
sys.path.insert(0, str(HERE))
from sounds_json import PATH, load, save  # noqa: E402

LISTS = ("params", "kit")                   # kit: the filter and grit of the whole drum kit


def stamp(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def arranged(table, layout):
    """The table with the order, boxes and names of layout: {type: {"params": [[id, name, box], ...]}}."""
    for kind, lists in layout.items():
        if kind not in table or not isinstance(lists, dict):
            raise ValueError(f"unknown editor {kind!r}")
        for key, rows in lists.items():
            if key not in LISTS or key not in table[kind]:
                raise ValueError(f"{kind} has no list {key!r}")
            known = {p["id"]: p for p in table[kind][key]}
            if sorted(row[0] for row in rows) != sorted(known):
                raise ValueError(f"{kind}: these are not the same knobs as in sounds.json")
            for ident, name, group in rows:
                if not all(isinstance(x, str) and x.strip() for x in (name, group)):
                    raise ValueError(f"{kind}.{ident}: a knob and its box need a name")
                known[ident]["name"], known[ident]["group"] = name.strip(), group.strip()
            table[kind][key] = [known[row[0]] for row in rows]
    return table


def server(port=8766, path=PATH):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, code, body, kind="application/json"):
            data = body if isinstance(body, bytes) else body.encode()
            self.send_response(code)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def ours(self):                     # another website in your browser can't use this
            here = f"127.0.0.1:{self.server.server_address[1]}"
            return self.headers.get("Host") == here and self.headers.get("Origin", f"http://{here}") == f"http://{here}"

        def do_GET(self):
            name = self.path.split("?")[0]
            if not self.ours():
                return self.reply(403, "{}")
            if name == "/":
                return self.reply(200, (HERE / "arrange.html").read_bytes(), "text/html")
            if name == "/page.html":        # the real page, with sounds.json as it is now
                sounds = json.dumps(load(path)).replace("</", "<\\/")
                tag = '<script src="js/livepy.js"></script>'
                page = (WEB / "index.html").read_text(encoding="utf-8").replace(
                    tag, f"{tag}\n<script>LIVEPY.sounds = {sounds}; window.STAMP = '{stamp(path)}';</script>")
                return self.reply(200, page, "text/html")
            script = WEB / "js" / name.removeprefix("/js/")
            if name.startswith("/js/") and script.parent == WEB / "js" and script.suffix == ".js" and script.exists():
                return self.reply(200, script.read_bytes(), "text/javascript")
            self.reply(404, "{}")

        def do_POST(self):
            if not self.ours() or self.path != "/save":
                return self.reply(403, "{}")
            try:
                sent = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                if sent["stamp"] != stamp(path):
                    return self.reply(409, json.dumps({"error": "sounds.json was changed by something else meanwhile. Nothing is saved: reload this page."}))
                save(arranged(load(path), sent["layout"]), path)
            except (ValueError, KeyError, TypeError) as exc:
                return self.reply(400, json.dumps({"error": str(exc)}))
            print("Saved in py/sounds.json. Now: python3 build.py")
            self.reply(200, json.dumps({"stamp": stamp(path)}))

    try:
        return ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError:                         # the port is taken: any other one
        return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


def main():
    if set(sys.argv[1:]) - {"--no-open"}:
        sys.exit(__doc__)
    if not (WEB / "js" / "livepy.js").exists():
        sys.exit("Build the page once first: python3 build.py")
    site = server()
    url = f"http://127.0.0.1:{site.server_address[1]}/"
    print(f"Arrange the editors at {url}   (Ctrl+C stops)", flush=True)
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    try:
        site.serve_forever()
    except KeyboardInterrupt:
        print()


if __name__ == "__main__":
    main()
