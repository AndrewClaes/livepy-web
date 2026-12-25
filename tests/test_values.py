"""
tests/test_values.py  -  0 to 127, hp and lp, the kit's filter and grit, and old settings
==========================================================================================
    python3 build.py && python3 tests/test_values.py

Every parameter that has no unit of its own goes from 0 to 127 (js/patches.js toReal turns it into Hz,
dB or 0 to 1). Checks the table, what old names say, that settings, projects and sounds.py from before
are converted, and measures the kit's high-pass, low-pass, drive and crush in offline renders.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bench import Bench, browser, check  # noqa: E402

# One hit of a drum through the whole Sound: how loud, how bright (zero crossings), how many different values.
DRUM = r"""async ([note, values]) => {
  const ctx = new OfflineAudioContext(2, 48000, 48000), s = new Sound(ctx);
  s.at = t => t ?? 0;
  for (const d of ["drums", "mixer", "master", "delay"]) for (const [k, v] of Object.entries(page.patches.preset(DEVICES[d], FIRST_PRESETS[d]))) s.set(d, k, v, 0);
  s.set("master", "limiter", "Off", 0);
  for (const [k, v] of Object.entries(values)) s.set(k.includes("@") ? k.split("@")[1] : "drums", k.split("@")[0], v, 0);
  s.noise.getChannelData(0).forEach((_, i, d) => { d[i] = Math.sin(i * i * 0.37) });     // the same noise every time
  Math.random = () => 0.25;
  s.play([0.3, "on", 0, 9, note, 100]);
  const d = (await ctx.startRendering()).getChannelData(0).slice(14400);
  let sum = 0, cross = 0;
  d.forEach((x, i) => { sum += x * x; if (i && d[i - 1] < 0 && x >= 0) cross++; });
  return { rms: Math.sqrt(sum / d.length), cross, finite: d.every(Number.isFinite) };
}"""


def main():
    with Bench() as bench, sync_playwright() as pw:
        old = {"patches": {"midi2": {"preset": "Warm pad", "hand": {"cutoff": 2000, "hpcut": 200, "level": 0.5, "pan": -0.5, "attack": 0.35, "fm": 4}},
                           "drums": {"preset": "Classic kit", "hand": {"bd.level": 0.5, "bd.decay": 0.42}},
                           "delay": {"preset": "Dotted echo", "hand": {"lowcut": 200, "tone": 2000, "time": 0.25}},
                           "mixer": {"preset": "Flat", "hand": {"brk.volume": 0.5, "brk.delay": 1}}},
               "presets": {"smp": {"Mine": {"highcut": 2000, "drive": 1}}}, "midiout": {"midi": {"ccs": {"cutoff": 20}}},
               "soundsDraft": 'midi2.sound("Warm pad", cutoff=2000, attack=0.5)\nkit("bd", level=0.5, tune=-3)\nbrk.volume(0.5)\nbrk.send(delay=1)\nfx.delay("Dub echo", time=3/16, lowcut=200)'}
        setup = "if (!localStorage.length) { const o = " + json.dumps(old) + "; for (const k in o) localStorage.setItem('livepy.' + k, JSON.stringify(o[k])); }"
        b, page = browser(pw, init_script=setup)
        page.goto(bench.url)
        page.wait_for_function("document.getElementById('state').textContent.includes('Press Play')", timeout=30000)
        hand = lambda d, p: page.evaluate(f"page.patches.hand('{d}', '{p}')")

        print("The table")
        odd = page.evaluate("""Object.keys(LIVEPY.sounds).flatMap(t => paramsOf(t).filter(p => p.min === 0 && p.max <= 1 && !p.unit && !p.steps).map(p => t + "." + p.id))""")
        check(not odd, "nothing goes from 0 to 1 any more" + (f": {odd}" if odd else ""))
        names = page.evaluate("""Object.keys(LIVEPY.sounds).flatMap(t => paramsOf(t).filter(p => p.real?.unit === "Hz" || /pass|(low|high) ?cut/i.test(p.name)).map(p => p.id + "=" + p.name))""")
        check(set(names) == {"hp=High-pass", "lp=Low-pass"} and len(names) == 12, f"every filter is hp / High-pass and lp / Low-pass ({len(names)} of them)")
        check(page.evaluate("""Object.entries(LIVEPY.sounds).every(([t, s]) => Object.values(s.presets).every(p => Object.entries(p).every(([k, v]) => {
            const q = page.patches.params[t][k]; return q && (q.choices || (v >= q.min && v <= q.max)); })))"""), "every factory preset uses names and values that exist")
        real = "(t, id, v) => toReal(paramsOf(t).find(p => p.id === id), v)"
        check(page.evaluate(f"[({real})('synth','lp',0), Math.round(({real})('synth','lp',127)), ({real})('mixer','volume',100), ({real})('synth','reso',127)]") == [20, 20000, 1, 24],
              "lp 0 to 127 = 20 to 20000 Hz, volume 100 = 0 dB, reso 127 = 24 dB")

        print("Settings from before")
        check([hand("midi2", p) for p in ("lp", "hp", "level", "pan", "attack", "fm")] == [84.7, 42.3, 63.5, -0.5, 0.35, 63.5], "knobs: lp, hp, level converted; pan and attack kept")
        check([hand("drums", "bd.level"), hand("drums", "bd.decay"), hand("delay", "hp"), hand("delay", "lp"), hand("delay", "time")] == [63.5, 0.42, 42.3, 84.7, 0.25], "drums and delay")
        check([hand("mixer", "brk.volume"), hand("mixer", "brk.delay"), hand("mixer", "midi.volume")] == [50, 127, 100], "mixer: volume 0.5 is 50, a send of 1 is 127")
        check(page.evaluate("page.patches.own.smp.Mine") == {"lp": 84.7, "drive": 127}, "your own presets")
        page.click("#tab-sounds")
        text = page.input_value("#source")
        check(text == 'midi2.sound("Warm pad", lp=84.7, attack=0.5)\nkit("bd", level=63.5, tune=-3)\nbrk.volume(50)\nbrk.send(delay=127)\nfx.delay("Dub echo", time=3/16, hp=42.3)', "an unsaved sounds.py")
        page.evaluate("""page.patches.restore({ devices: { midi3: { preset: "Bass", hand: { cutoff: 2000 } } }, own: { synth: { Old: { sustain: 1 } } } })""")
        check(hand("midi3", "lp") == 84.7 and page.evaluate("page.patches.own.synth.Old.sustain") == 127, "a project from before")
        page.evaluate("page.patches.restore(JSON.parse(JSON.stringify(page.patches.snapshot())))")
        page.evaluate("page.patches.add(page.patches.text())")
        check(hand("midi3", "lp") == 84.7 and page.evaluate("page.patches.own.synth.Old.sustain") == 127, "saving and loading now changes nothing")
        page.wait_for_timeout(400)
        page.reload()
        page.wait_for_function("document.getElementById('state').textContent.includes('Press Play')", timeout=30000)
        check(hand("midi2", "level") == 63.5 and hand("mixer", "brk.volume") == 50, "after a reload they are not converted again")

        print("Live code")
        def log(code):
            page.click("#tab-livecode")
            page.fill("#source", "from functions import *\n" + code + "\ndef livecode():\n    pass\n")
            page.keyboard.press("Control+s")
            page.wait_for_timeout(700)
            return page.evaluate("[...document.querySelectorAll('#log li')].slice(-3).map(l => l.textContent).join(' ')")
        said = log("midi.sound(cutoff=800)")
        check("'cutoff' is now called 'lp'" in said, "midi.sound(cutoff=800) names lp")
        check("'highcut' is now called 'lp'" in log("brk.sound(highcut=800)"), "brk.sound(highcut=800) names lp")
        check("whole kit" in log('kit("bd", lp=80)'), 'kit("bd", lp=80) says that the filter is for the whole kit')
        check("almost 0" in log("midi.sound(level=0.5)"), "midi.sound(level=0.5) gives a hint")
        log("kit(lp=80, hp=20, drive=40)")
        check(page.evaluate("['lp','hp','drive'].map(p => page.patches.value('drums', 'kit.' + p))") == [80, 20, 40], "kit(lp=80, hp=20, drive=40)")
        page.evaluate("page.patches.byHand('drums', 'kit.lp', 90)")
        check("kit(lp=90)" in page.evaluate("page.patches.code('drums')"), "the knob is written as kit(lp=90)")

        print("The editors fit")
        for width, height in [(1366, 768), (1440, 790)]:
            page.set_viewport_size({"width": width, "height": height})
            scrolls = page.evaluate("""() => { const box = document.getElementById("sound"), out = [];
              for (const d of ["midi", "drums", "smp", "brk", "delay", "reverb", "master"]) for (const engine of d === "midi" ? ["Analog", "FM", "Organ", "Sampler"] : [""]) {
                if (engine) page.patches.byHand("midi", "engine", engine);
                page.panel.open(d); page.panel.refresh();
                if (box.scrollHeight > box.clientHeight || box.scrollWidth > box.clientWidth) out.push(d + " " + engine);
              } page.panel.close(); return out; }""")
            check(not scrolls, f"{width}x{height}: no editor scrolls" + (f", except {scrolls}" if scrolls else ""))

            empty = page.evaluate("""() => { const box = document.getElementById("sound"), out = [];
              for (const d of ["midi", "drums", "smp", "brk", "delay", "reverb", "master"]) {
                page.panel.open(d); page.panel.refresh();
                const all = [...box.querySelectorAll(".groups fieldset")].map(f => f.getBoundingClientRect()), own = box.getBoundingClientRect();
                const right = Math.max(...all.map(r => r.right)), bottom = Math.max(...all.map(r => r.bottom)), foot = box.querySelector(".foot").getBoundingClientRect();
                if (own.right - right > 20 || foot.top - bottom > 6 || own.bottom - foot.bottom > 6) out.push(d);
              } page.panel.close(); return out; }""")
            check(not empty, f"{width}x{height}: the boxes fill the window" + (f", except {empty}" if empty else ""))

            long = page.evaluate("""() => { const box = document.getElementById("sound"), out = [];
              for (const d of ["midi", "drums", "smp", "brk", "delay", "reverb", "master"]) {
                page.panel.open(d);
                for (const { p } of page.panel.controls) { page.panel.tell(p); if (box.scrollHeight > box.clientHeight) out.push(d + "." + p.id); }
              } page.panel.close(); return out; }""")
            check(not long, f"{width}x{height}: no help text makes an editor scroll" + (f", except {long}" if long else ""))

        print("The kit's filter and grit (rendered)")
        flat = page.evaluate(DRUM, [38, {}])
        r = {name: page.evaluate(DRUM, [note, values]) for name, note, values in [
            ("again", 38, {}), ("lp", 38, {"kit.lp": 50}), ("hp", 36, {"kit.hp": 80}), ("bd", 36, {}), ("drive", 38, {"kit.drive": 100}),
            ("crush", 38, {"kit.crush": 127}), ("mute", 38, {"drums.mute@mixer": "On"}), ("sent", 38, {"sn.delay": 127, "sn.level": 127}), ("sent, lp", 38, {"sn.delay": 127, "sn.level": 127, "kit.lp": 0})]}
        print("    snare:", flat, "\n    " + "\n    ".join(f"{k}: {v}" for k, v in r.items()))
        check(abs(r["again"]["rms"] / flat["rms"] - 1) < 0.02, "the measurement repeats")
        check(r["lp"]["cross"] < flat["cross"] * 0.5 and r["lp"]["rms"] < flat["rms"], "lp=50 makes the snare darker")
        check(r["hp"]["rms"] < r["bd"]["rms"] * 0.2, "hp=80 takes the kick away")
        check(r["drive"]["rms"] > flat["rms"] * 1.5 and r["drive"]["finite"], "drive makes it denser")
        check(abs(r["crush"]["rms"] / flat["rms"] - 1) > 0.02, "crush changes it")
        check(r["mute"]["rms"] < flat["rms"] * 0.01, "muting the drums silences the kit")
        check(r["sent"]["rms"] > flat["rms"] and r["sent, lp"]["rms"] < r["sent"]["rms"] * 0.01, "lp=0 closes what the drums send to the delay too")
        check(not page.errors, "no errors in the page" + ("" if not page.errors else ": " + " | ".join(page.errors[:3])))
        b.close()
    print("\nAll passed." if not check.failed else f"\n{check.failed} FAILED.")
    sys.exit(1 if check.failed else 0)


if __name__ == "__main__":
    main()
