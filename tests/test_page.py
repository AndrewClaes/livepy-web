"""
tests/test_page.py  -  the page in a real (headless) Chromium, Python running locally
=====================================================================================
    python3 build.py && python3 tests/test_page.py

Plays the first piece, opens every editor, checks the layout fits (golden ratio), the top row,
the tools and About, Expand, the Files tab and the editor tabs, saves live code that sets sounds,
the mixer and the master, plays midi5 to a fake MIDI port with clock, follows a fake MIDI clock
(MIDI sync), plays steps from trigger notes (Step advance, with Learn), sounds.py both ways, the
Library (a new folder, a MIDI file), saves a project with its samples as a .zip and opens it again
in a fresh browser. Prints ok / FAIL per check.
"""
import math
import struct
import sys
import tempfile
import wave
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bench import Bench, browser, check  # noqa: E402

FAKE_MIDI = '''window.sent = [];
const fakeIn = { id: "in1", name: "Fake master", onmidimessage: null };
navigator.requestMIDIAccess = async () => ({
  outputs: new Map([["p1", { id: "p1", name: "Fake synth", send(bytes, at) { window.sent.push([Array.from(bytes), at - performance.now()]); } }]]),
  inputs: new Map([["in1", fakeIn]]), onstatechange: null });
window.fakeIn = fakeIn;'''


def log_lines(page):
    return page.evaluate("[...document.querySelectorAll('#log li')].map(l => l.textContent)")


def save_code(page, code, wait=1500):
    page.fill("#source", code)
    page.keyboard.press("Control+s")                # save only (Ctrl+Enter would also press Play)
    page.wait_for_timeout(wait)


def main():
    with Bench() as bench, sync_playwright() as pw:
        b, page = browser(pw, init_script=FAKE_MIDI)
        page.goto(bench.url)
        page.wait_for_function("document.getElementById('state').textContent.includes('Press Play')", timeout=30000)
        print("The page")
        check(page.title().startswith("LivePy"), "loads")
        pieces = page.evaluate("LIVEPY.pieces.length")
        check(page.get_attribute("#seqOn", "aria-pressed") == "true" and page.eval_on_selector_all("#seqRows li", "x => x.length") == pieces
              and page.is_checked("#seqLoop") and any("Welcome" in line for line in log_lines(page)),
              f"the first time, the sequencer plays all {pieces} pieces, 4 bars each, in a loop")
        page.click("#seqOn")                     # the rest of the test plays one script

        page.click("#play")
        page.wait_for_timeout(2500)
        check(page.inner_text("#play") == "Stop", "plays the first piece")
        check(page.evaluate("page.sound.meter('midi') + page.sound.meter('drums') + page.sound.meter('master')") > 0
              or page.evaluate("[...document.querySelectorAll('.meter')].some(m => +m.dataset.height > 0)"), "something sounds (a meter moves)")
        sizes = page.evaluate("[document.documentElement.scrollHeight > innerHeight, (a => a.scrollHeight > a.clientHeight)(document.querySelector('aside'))]")
        check(sizes == [False, False], "page and mixer fit 1440×900 without scrolling")
        widths = page.evaluate("[document.getElementById('editing').offsetWidth, document.querySelector('aside').offsetWidth]")
        check(abs(widths[0] / widths[1] - 2.618) < 0.03, f"code column : mixer = {widths[0] / widths[1]:.3f} (φ² = 2.618)")
        check(page.get_attribute("h1 a", "href") == "https://andrewclaes.net/livepy.html", "the LivePy logo links to andrewclaes.net/livepy.html")
        check(page.inner_text("#panic") == "Panic", "the Panic button")
        tools, mixer = page.evaluate("['tools', 'outputs'].map(id => document.getElementById(id).getBoundingClientRect().top)")
        check(tools > mixer and page.evaluate("document.querySelector('aside').contains(document.getElementById('tools'))"), "Library, Cheatsheet, Keys, About sit under the mixer")
        page.click("#openAbout")
        check("Creative Data Console" in page.inner_text("#aboutText") and "Andrew Claes" in page.inner_text("#aboutText"), "About shows about.md")
        page.keyboard.press("Escape")

        print("Expand, Files, tabs")
        page.check("#expand")
        page.wait_for_timeout(200)
        check(not page.is_visible("#stage"), "Expand hides the piano roll")
        page.click("h1")
        page.keyboard.press("Digit2")
        page.wait_for_timeout(300)
        check(page.is_visible("#stage") and page.is_visible("#sound"), "an editor window makes the code small again")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check(not page.is_visible("#stage"), "closing it expands the code again")
        page.uncheck("#expand")
        page.click("#tab-files")
        page.click("[data-doc='clock.md']")
        page.wait_for_timeout(300)
        check(page.inner_text("#tab-doc") == "clock.md" and page.evaluate("document.getElementById('source').readOnly")
              and page.input_value("#source").startswith("# The clock"), "a doc opens in the third tab, read only")
        page.click("#tab-scratch")
        page.fill("#source", "my notes")
        page.click("#tab-livecode")
        page.click("#tab-scratch")
        check(page.input_value("#source") == "my notes", "the scratchpad keeps what you type")
        page.click("#tab-livecode")
        page.click("#tab-log")

        print("Editors")
        for key, title in [("Digit1", "midi"), ("Digit5", "drums"), ("Digit6", "smp"), ("Digit7", "brk"),
                           ("Digit8", "delay"), ("Digit9", "reverb"), ("Digit0", "master")]:
            page.keyboard.press("Escape")
            page.click("h1")
            page.keyboard.press(key)
            page.wait_for_timeout(300)
            check(page.inner_text("#sound h2") == title, f"key {key[-1]} opens {title}")
        page.keyboard.press("Escape")

        print("Live code")
        save_code(page, 'from functions import *\nfx.master("Glue", depth=50)\nfx.delay("Shimmer", feedback=64)\n'
                        'brk.send(delay=25)\nmidi.sound("Juno pad", hp=42)\nmidi7.volume(50)\n'
                        'def livecode():\n    if every(8): midi([48, 55, 60])\n    if every(4): brk(step % 8)\n', 2500)
        value = lambda d, p: page.evaluate(f"page.patches.value('{d}', '{p}')")
        check(page.evaluate("page.patches.devices.master.preset") == "Glue" and value("master", "depth") == 50, "fx.master() sets the master")
        check(value("delay", "pitch") == 12 and value("delay", "feedback") == 64, "fx.delay('Shimmer') sets pitch 12, feedback 64")
        check(value("mixer", "brk.delay") == 25 and value("mixer", "midi7.volume") == 50, ".send() and midi7.volume() reach the mixer")
        check(value("midi", "hp") == 42, "midi.sound(hp=42)")
        save_code(page, 'from functions import *\nmidi5.sound("Lead")\ndef livecode():\n    pass\n')
        check(any("only plays MIDI gear" in line for line in log_lines(page)), "midi5.sound() explains that midi5 is MIDI only")
        page.click("#play")

        print("MIDI only: midi5 to a fake port, with clock")
        page.click("#connect")
        page.wait_for_timeout(300)
        page.select_option("#out-midi5", "midi:p1")
        page.select_option("[data-channel=midi5]", "3")
        page.click("[data-clock=midi5]")
        page.evaluate("sent.length = 0")
        save_code(page, 'from functions import *\ntempo(120)\ndef livecode():\n    if every(8): midi5(60, 100, 1/8)\n', 300)
        page.click("#play")
        page.wait_for_timeout(2500)
        page.click("#play")
        page.wait_for_timeout(300)
        sent = page.evaluate("sent")
        print("    realtime bytes sent:", sorted({hex(m[0]) for m, t in sent if m[0] >= 0xF0}))
        notes = [m for m, t in sent if m[0] >> 4 == 9]
        check(len(notes) >= 2 and all(m[0] == 0x92 for m in notes), f"notes go out on channel 3 ({len(notes)} notes)")
        check(sum(1 for m, t in sent if m[0] == 0xF8) >= 100, "MIDI clock goes out (24 per beat)")
        check(any(m[0] in (0xFA, 0xFB) for m, t in sent) and any(m[0] == 0xFC for m, t in sent), "start (or continue) and stop go out")

        print("MIDI sync: a fake master at 100 BPM")
        page.click("#clockBtn")
        page.click("[data-mode=midi_clock]")
        page.select_option("#syncPort", "in1")
        page.evaluate("""() => { let t = performance.now() / 1000;
          window.master = setInterval(() => { const now = performance.now() / 1000;
            while (t < now) { fakeIn.onmidimessage?.({ data: new Uint8Array([0xF8]), timeStamp: t * 1000 }); t += 60 / (100 * 24); } }, 5); }""")
        page.wait_for_timeout(1200)
        check("100.0 BPM" in page.inner_text("#sound .help"), "the clock window shows the measured tempo: 100.0")
        page.evaluate("fakeIn.onmidimessage({ data: new Uint8Array([0xFA]), timeStamp: performance.now() })")
        page.wait_for_timeout(1500)
        check(page.inner_text("#play") == "Stop" and page.input_value("#tempo") == "100", "Start from the master plays LivePy at 100 BPM")
        check(page.evaluate("document.getElementById('tempo').readOnly"), "the tempo can't be changed while following")
        page.evaluate("fakeIn.onmidimessage({ data: new Uint8Array([0xFC]), timeStamp: performance.now() })")
        page.wait_for_timeout(500)
        check(page.inner_text("#play") == "Play", "Stop from the master stops it")
        page.evaluate("clearInterval(window.master)")

        print("Step advance: every trigger note plays a step")
        page.click("[data-mode=step_advance]")
        page.select_option("#stepPort", "in1")
        page.click("#learn")
        page.evaluate("fakeIn.onmidimessage({ data: new Uint8Array([0x93, 62, 100]), timeStamp: performance.now() })")
        page.wait_for_timeout(200)
        check(page.input_value("#stepNote") == "62" and page.input_value("#stepChannel") == "4", "Learn takes note 62 on channel 4")
        save_code(page, 'from functions import *\ndef livecode():\n    midi5(60 + step % 4, 100, 1/32)\n', 400)
        page.evaluate("sent.length = 0")
        page.evaluate("""() => { let n = 0; const t = setInterval(() => {
            fakeIn.onmidimessage({ data: new Uint8Array([0x93, 62, 100]), timeStamp: performance.now() });
            fakeIn.onmidimessage({ data: new Uint8Array([0x93, 64, 100]), timeStamp: performance.now() });   // not the trigger
            if (++n === 8) clearInterval(t); }, 150); }""")
        page.wait_for_timeout(1700)
        ons = [m for m, t in page.evaluate("sent") if m[0] == 0x92]
        check(len(ons) == 8, f"8 trigger notes play 8 steps ({len(ons)} notes; the other note plays none)")
        check([m[1] for m in ons[:4]] == [60, 61, 62, 63], "step counts up: notes 60, 61, 62, 63")
        check(page.inner_text("#play") == "Steps" and abs(float(page.input_value("#tempo")) - 100) < 3,
              f"the tempo is measured from the triggers: {page.input_value('#tempo')} (a step every 150 ms at 1/16 = 100 BPM)")
        page.click("[data-mode=internal]")
        page.keyboard.press("Escape")

        print("sounds.py")
        page.evaluate("page.patches.byHand('midi2', 'lp', 85)")
        page.wait_for_timeout(400)
        page.click("#tab-sounds")
        check('midi2.sound("Warm pad", lp=85)' in page.input_value("#source"), "it follows a knob: midi2 lp=85")
        text = page.input_value("#source").replace('midi3.sound("Bass")', 'midi3.sound("Bass", lp=55)\nmidi4.mute()')
        page.fill("#source", text)
        page.keyboard.press("Control+s")
        page.wait_for_timeout(800)
        check(page.evaluate("page.patches.hand('midi3', 'lp')") == 55 and page.evaluate("page.patches.hand('mixer', 'midi4.mute')") == "On",
              "saving it sets the knobs: midi3 lp 55, midi4 muted")
        page.fill("#source", text.replace("lp=55", "levl=55"))
        page.keyboard.press("Control+s")
        page.wait_for_timeout(800)
        check("sounds.py line" in log_lines(page)[-1] and "level" in log_lines(page)[-1], "a typo is explained, with its line")
        page.click("#tab-livecode")

        print("Library")
        folder = Path(tempfile.mkdtemp(prefix="livepy-wavs-"))
        for i, hz in enumerate([220, 330]):
            with wave.open(str(folder / f"{i:02d} pot.wav"), "w") as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100)
                w.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(2 * math.pi * hz * n / 44100))) for n in range(6000)))
        track = bytes([0, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0, 0, 0xFF, 0x2F, 0])
        (folder / "tune.mid").write_bytes(b"MThd" + struct.pack(">IHHH", 6, 0, 1, 480) + b"MTrk" + struct.pack(">I", len(track)) + track)
        answers = ["Pots", "Bench project"]
        page.on("dialog", lambda d: d.accept(answers.pop(0) if answers and d.type == "prompt" else ""))
        page.click("#openLibrary")
        with page.expect_file_chooser() as chooser:
            page.click("#libNewFolder")
        chooser.value.set_files([str(folder / "00 pot.wav")])
        page.wait_for_timeout(1200)
        with page.expect_file_chooser() as chooser:
            page.click("#libAdd")
        chooser.value.set_files([str(folder / "01 pot.wav")])
        page.wait_for_timeout(1200)
        check(page.eval_on_selector_all(".libfiles [data-play]", "bs => bs.length") == 2, "New folder “Pots”, then Add files: 2 files")
        with page.expect_file_chooser() as chooser:
            page.click("#libAddMidi")
        chooser.value.set_files(str(folder / "tune.mid"))
        page.wait_for_timeout(600)
        check("tune.mid" in page.inner_text("#libMidi"), "an added MIDI file shows in the Library")
        page.keyboard.press("Escape")
        page.evaluate("page.patches.byHand('smp', 'folder', 'Pots')")

        print("Project, with its samples")
        page.click("#saveProject")
        check("1 sample folder (2 files: Pots)" in page.inner_text("#usedMedia") and "1 MIDI file" in page.inner_text("#usedMedia"),
              "the Save project window lists what it uses")
        page.check("#withSamples")
        with page.expect_download() as download:
            page.click("#saveNow")
        page.wait_for_timeout(800)
        check(any("Saved the project" in line for line in log_lines(page)), "Save project")
        settings = page.evaluate("(() => { const s = projectSettings(); return [s.scratchpad, s.clock.mode]; })()")
        check(settings == ["my notes", "internal"], "the project keeps the scratchpad and the clock")
        unzipped = Path(tempfile.mkdtemp(prefix="livepy-project-")) / "Bench project"
        with zipfile.ZipFile(download.value.path()) as z:
            names = z.namelist()
            z.extractall(unzipped)
        check({"sounds.py", "project.json", "samples/Pots/00 pot.wav", "samples/Pots/01 pot.wav", "midifiles/tune.mid"} <= set(names),
              "the .zip has sounds.py, project.json, samples/Pots/ and midifiles/")
        check(not any("# --- sounds" in (unzipped / n).read_text() for n in names if n.endswith(".py") and n != "sounds.py"), "the scripts stay clean")
        check('smp.sound("Clean", folder="Pots")' in (unzipped / "sounds.py").read_text(), "sounds.py in the project says smp uses Pots")

        b2, fresh = browser(pw)
        fresh.goto(bench.url)
        fresh.wait_for_function("document.getElementById('state').textContent.includes('Press Play')", timeout=30000)
        fresh.set_input_files("#scriptFolder", str(unzipped))
        fresh.wait_for_timeout(2500)
        check(any("brings its own files: 2 samples in 1 folder (Pots)" in line for line in log_lines(fresh)), "opening it in a fresh browser says it brings its samples")
        check(fresh.evaluate("page.patches.value('smp', 'folder')") == "Pots" and fresh.evaluate("page.patches.hand('midi2', 'lp')") == 85,
              "and the sounds come back: smp plays Pots, midi2 lp 85")
        fresh.click("#openAbout")
        fresh.on("dialog", lambda d: d.accept())
        fresh.click("#resetAll")
        fresh.wait_for_timeout(500)
        fresh.wait_for_function("document.getElementById('state').textContent.includes('Press Play')", timeout=30000)
        check(fresh.evaluate("""new Promise(done => { const q = indexedDB.open('livepy', 5); q.onsuccess = () => {
            const n = q.result.transaction('kits').objectStore('kits').count(); n.onsuccess = () => done(n.result); }; })""") == 0 and fresh.get_attribute("#seqOn", "aria-pressed") == "true",
              "Reset in About: the samples are gone and the page starts as on a first visit")
        check(not fresh.errors, "no errors in the fresh browser" + ("" if not fresh.errors else ": " + " | ".join(fresh.errors[:3])))
        b2.close()

        check(not page.errors, "no errors in the page" + ("" if not page.errors else ": " + " | ".join(page.errors[:3])))
        b.close()
    print("\nAll passed." if not check.failed else f"\n{check.failed} FAILED.")
    sys.exit(1 if check.failed else 0)


if __name__ == "__main__":
    main()
