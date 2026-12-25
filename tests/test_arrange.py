"""
tests/test_arrange.py  -  tools/arrange.py: drag knobs and boxes, rename, undo, save
====================================================================================
    python3 build.py && python3 tests/test_arrange.py

Works on a copy of py/sounds.json: yours is never changed.
"""
import json
import shutil
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "tools")]
from arrange import server  # noqa: E402
from bench import browser, check  # noqa: E402
from sounds_json import PATH, load  # noqa: E402


def main():
    copy = Path(tempfile.mkdtemp(prefix="livepy-arrange-")) / "sounds.json"
    shutil.copy(PATH, copy)
    original, before = load(copy), PATH.read_bytes()
    site = server(0, copy)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}/"
    rows = lambda kind, key="params": [(p["id"], p["group"]) for p in load(copy)[kind][key]]

    with sync_playwright() as pw:
        b, page = browser(pw, 1440, 900)
        answers = []
        page.on("dialog", lambda d: d.accept(answers.pop(0)) if d.type == "prompt" else d.accept())
        page.goto(url)
        page.wait_for_function("document.getElementById('fit').textContent")
        frame = page.frame(url=url + "page.html")

        def box(text, legend=False):
            """The place on the screen of a knob (by its id) or of a box's title."""
            handle = frame.evaluate_handle("""([what, legend]) => legend ? [...document.querySelectorAll("#sound legend")].find(l => l.textContent === what)
                : page.panel.controls.find(c => (c.p.drum ? c.p.short : c.p.id) === what).control.box""", [text, legend])
            return handle.as_element().bounding_box()

        def drag(a, to, side=0.9, legend=False, to_legend=False):
            r = box(a, legend)
            page.mouse.move(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
            page.mouse.down()
            page.mouse.move(r["x"] + r["width"] / 2 + 8, r["y"] + r["height"] / 2 + 8)
            if to == "new":
                t = frame.query_selector(".arrange-new").bounding_box()
            else:
                t = box(to, to_legend)
            page.mouse.move(t["x"] + t["width"] * side, t["y"] + t["height"] / 2, steps=4)
            page.mouse.up()

        def save():
            page.click("#save")
            page.wait_for_function("document.getElementById('say').textContent.startsWith('Saved') || document.getElementById('say').className === 'bad'")

        choose = lambda device: page.select_option("#editor", device)
        for device in ["midi", "drums", "smp", "brk", "delay", "reverb", "master"]:
            choose(device)
            print("   ", device, "-", page.inner_text("#fit"))
        choose("midi")
        check(page.is_disabled("#save") and page.is_disabled("#undo"), "nothing to save at the start")

        value = frame.evaluate("page.patches.value('midi', 'drive')")
        drag("drive", "hp", 0.1)
        ids = frame.evaluate("LIVEPY.sounds.synth.params.map(p => p.id)")
        check(ids.index("drive") == ids.index("hp") - 1 and frame.evaluate("LIVEPY.sounds.synth.params.find(p => p.id === 'drive').group") == "Filter", "a knob dragged into another box, before High-pass")
        check(frame.evaluate("page.patches.value('midi', 'drive')") == value, "dragging doesn't turn the knob")
        page.click("#undo")
        check(page.is_disabled("#save"), "Undo brings it back")
        drag("drive", "hp", 0.1)
        drag("Amp envelope", "Filter", 0.1, legend=True, to_legend=True)
        drag("pan", "new")
        page.keyboard.press("Escape")
        r = box("reso")
        page.mouse.click(r["x"] + r["width"] / 2, r["y"] + 10)
        page.keyboard.press("ArrowLeft")
        answers.append('Shape <b>"&')
        page.mouse.dblclick(box("Amp envelope", True)["x"] + 20, box("Amp envelope", True)["y"] + 6)
        answers.append("Dirt")
        r = box("crush")
        page.mouse.dblclick(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
        save()
        synth = load(copy)["synth"]["params"]
        order = [p["id"] for p in synth]
        groups = list(dict.fromkeys(p["group"] for p in synth))
        check(groups.index('Shape <b>"&') == groups.index("Filter") - 1, "a box dragged before Filter, and renamed (with odd characters)")
        check(groups[-1] == "New box" and order[-1] == "pan", "a knob in a new box")
        check(order.index("reso") == order.index("lp") - 1, "the arrow key moves the chosen knob")
        check(next(p for p in synth if p["id"] == "crush")["name"] == "Dirt", "a knob renamed; its id stays")
        check(all(len({i for i, q in enumerate(synth) if q["group"] == g}) == max(i for i, q in enumerate(synth) if q["group"] == g) - min(i for i, q in enumerate(synth) if q["group"] == g) + 1 for g in groups), "the knobs of a box are together in the file")

        choose("drums")
        drag("tune", "kit.lp")
        check("whole kit" in page.inner_text("#say") and page.is_disabled("#save"), "one drum's knob can't go into the kit's filter box")
        drag("kit.crush", "kit.hp", 0.1)
        drag("level", "tune", 0.1)
        save()
        check(rows("drums", "kit")[0] == ("crush", "Kit filter") and rows("drums").index(("level", "Sound")) == rows("drums").index(("tune", "Sound")) - 1, "drums: the kit's knobs, and those of a drum")

        after = load(copy)
        rest = lambda t: {k: {key: sorted(({x: y for x, y in p.items() if x not in ("name", "group")} for p in v), key=lambda p: p["id"]) if key in ("params", "kit") else v
                              for key, v in part.items()} for k, part in t.items()}
        check(rest(after) == rest(original), "only order, boxes and names changed: ids, ranges, defaults and presets are the same")

        def post(body, **headers):
            try:
                return urllib.request.urlopen(urllib.request.Request(url + "save", json.dumps(body).encode(), headers)).status
            except urllib.error.HTTPError as exc:
                return exc.code
        kept = copy.read_bytes()
        stamp = frame.evaluate("STAMP")
        from arrange import stamp as stamp_of
        check(post({"stamp": stamp, "layout": {}}) == 409, "an old page can't overwrite a newer sounds.json")
        check(post({"stamp": stamp_of(copy), "layout": {"smp": {"params": [["pitch", "Pitch", "A"]]}}}) == 400, "a layout with knobs missing is refused")
        check(post({"stamp": stamp_of(copy), "layout": {}}, Origin="http://example.com") == 403, "another website is refused")
        check(copy.read_bytes() == kept and post({"stamp": stamp_of(copy), "layout": {}}) == 200 and copy.read_bytes() == kept, "saving without a change leaves the file as it was")
        check(PATH.read_bytes() == before, "py/sounds.json itself was not touched by this test")
        errors = [e for e in page.errors if "pyodide" not in e.lower() and "Failed to load resource" not in e]
        check(not errors, "no errors in the page" + ("" if not errors else ": " + " | ".join(errors[:3])))
        choose("midi")
        if len(sys.argv) > 1:
            page.screenshot(path=sys.argv[1])
        for knob in ["env", "attack", "decay", "sustain", "release", "fattack", "envtime", "vibrato", "level", "delay", "reverb"]:
            drag(knob, "new")
        page.select_option("#screen", "1366x768")
        page.wait_for_timeout(300)
        over = frame.evaluate("(s => s.scrollHeight - s.clientHeight)(document.getElementById('sound'))")
        check(over > 0 and f"1366x768 Analog ({over} px" in page.inner_text("#fit"), f"too many boxes: it says that the editor scrolls, as it really does ({over} px)")
        b.close()
    site.shutdown()
    print("\nAll passed." if not check.failed else f"\n{check.failed} FAILED.")
    sys.exit(1 if check.failed else 0)


if __name__ == "__main__":
    main()
