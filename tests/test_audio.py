"""
tests/test_audio.py  -  the delay and MIDI sync, measured
==========================================================
    python3 build.py && python3 tests/test_audio.py

The delay (js/fx.js, DelayFx) is rendered offline in Chromium (OfflineAudioContext, faster than real
time), and its output measured: when the echoes land, how loud they are, and their pitch (zero
crossings). Then MIDI sync (js/sync.js) follows a fake MIDI clock master with jittery timestamps,
and the distance between LivePy's pulses and the master's grid is measured.
Nobody listens here: these numbers are what "it sounds right" can be checked against.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bench import Bench, browser, check  # noqa: E402

RENDER = r"""async ([setup, seconds, input]) => {
  const rate = 48000, ctx = new OfflineAudioContext(2, rate * seconds, rate);
  const out = ctx.createGain();
  out.connect(ctx.destination);
  const fx = new DelayFx(ctx, out, ctx.createGain());
  const v = { time: 0.25, feedback: 0.5, cross: 0, pingpong: 0, width: 0, lp: 16000, hp: 20, reverb: 0, level: 0.79,
              wobble: 0, flutter: 0, drive: 0, slide: 0.005, pitch: 0, shift: 0, ratio: 1, ...setup };
  fx.setTempo(120, 0);                                   // 1/4 = 0.5 s
  for (const [k, x] of Object.entries(v)) fx.set(k, x, 0);
  const src = ctx.createBufferSource(), b = ctx.createBuffer(1, rate * 0.12, rate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = input === "click" ? (i < 48 ? 1 : 0) : Math.sin(2 * Math.PI * 440 * i / rate) * Math.sin(Math.PI * i / d.length);
  src.buffer = b; src.connect(fx.input); src.start(0.1);
  const started = performance.now(), L = (await ctx.startRendering()).getChannelData(0), ms = performance.now() - started;
  const echoes = [];
  for (let n = 1; n <= 4; n++) {                         // around 0.1 + n * 0.5 s
    let peak = 0, at = 0;
    for (let i = Math.round((n * 0.5) * rate); i < Math.round((n * 0.5 + 0.3) * rate); i++) if (Math.abs(L[i]) > peak) { peak = Math.abs(L[i]); at = i; }
    let c = 0, first = null, last = null;
    for (let i = at - 1200; i < at + 1200; i++) if (L[i - 1] < 0 && L[i] >= 0) { c++; first ??= i; last = i; }
    echoes.push({ ms: (at / rate - 0.1) * 1000, peak, hz: c > 2 ? (c - 1) / ((last - first) / rate) : 0 });
  }
  return { ms, echoes, finite: L.every(Number.isFinite) };
}"""

FOLLOW = r"""() => {
  const f = page.follower;
  window.rec = [];
  const report = f.report.bind(f);
  f.report = s => {
    report(s);
    const fit = f.fit();
    if (s.playing && s.clock && fit && f.base !== null) window.rec.push([s.tempo, s.clock[1] - fit.at(f.base + s.clock[0])]);
  };
  page.clock.set({ mode: "midi_clock", syncPort: "fake", follow: true });   // MIDI sync from a fake input
  window.master = { bpm: 125, next: performance.now() / 1000 + 0.05 };
  window.queue = [];
  setInterval(() => {      // the master: delivered up to 8 ms late, timestamps ±1 ms off (like USB)
    const m = window.master, now = performance.now() / 1000;
    while (m.next <= now - Math.random() * 0.008) {
      while (window.queue.length && window.queue[0][0] <= m.next) f.message(window.queue.shift()[1], m.next - 0.001);
      f.message([0xF8], m.next + (Math.random() - 0.5) * 0.002);
      m.next += 60 / (m.bpm * 24);
    }
  }, 4);
}"""


def main():
    with Bench() as bench, sync_playwright() as pw:
        b, page = browser(pw)
        page.goto(bench.url)
        page.wait_for_function("document.getElementById('state').textContent.includes('Press Play')", timeout=30000)

        print("Delay: echoes of a click, Time 1/4 at 120 BPM (every 500 ms)")
        r = page.evaluate(RENDER, [{}, 3, "click"])
        check(all(abs(e["ms"] - 500 * (n + 1)) < 0.5 for n, e in enumerate(r["echoes"])), "echoes on the beat: " + ", ".join(f"{e['ms']:.2f}" for e in r["echoes"]) + " ms")
        check(abs(r["echoes"][1]["peak"] / r["echoes"][0]["peak"] - 0.5) < 0.03, "Feedback 0.5 halves each echo")
        r = page.evaluate(RENDER, [{"drive": 1, "feedback": 0.9}, 3, "click"])
        check(r["finite"] and max(e["peak"] for e in r["echoes"]) < 0.5, "Saturation 1, Feedback 0.9: no blow-up")
        r = page.evaluate(RENDER, [{"ratio": 0.75, "cross": 1, "pingpong": 1, "width": 1}, 3, "click"])
        check(r["finite"], "Right time ×3/4 with Cross 1 runs")

        print("Delay: pitch shifter, a 440 Hz tone")
        for pitch, want in [(12, [880, 1760, 3520]), (-12, [220, 110, 55]), (7, [659, 988, 1480])]:
            r = page.evaluate(RENDER, [{"pitch": pitch, "shift": 1, "feedback": 0.8}, 3, "sine"])
            got = [e["hz"] for e in r["echoes"][1:]]
            check(all(abs(g / w - 1) < 0.04 for g, w in zip(got, want)), f"Pitch {pitch:+d}: repeats at " + ", ".join(f"{g:.0f}" for g in got) + " Hz")
        r = page.evaluate(RENDER, [{"feedback": 0.8}, 3, "sine"])
        check(all(abs(e["hz"] / 440 - 1) < 0.02 for e in r["echoes"]), "Pitch 0: repeats stay at 440 Hz")

        print("Delay: cost")
        r = page.evaluate(RENDER, [{"pitch": 7, "shift": 0.6, "wobble": 0.5, "flutter": 0.5, "drive": 0.5, "feedback": 0.7, "cross": 0.7}, 60, "sine"])
        check(r["ms"] < 6000, f"60 s with everything on renders in {r['ms']:.0f} ms (at least 10× faster than real time)")

        print("MIDI sync: a master at 125 BPM, then 140")
        page.evaluate(FOLLOW)
        page.wait_for_timeout(1200)
        page.evaluate("() => { window.queue.push([window.master.next + 0.2, [0xFA]]); }")
        page.wait_for_timeout(4000)
        rec = page.evaluate("() => { const r = window.rec.slice(-60); window.rec = []; return r; }")
        check(rec and abs(rec[-1][0] - 125) < 0.6, f"tempo follows: {rec[-1][0]:.2f} BPM" if rec else "tempo follows")
        check(rec and max(abs(e) for _, e in rec) < 0.003, f"on the grid: at most {max(abs(e) for _, e in rec) * 1000:.2f} ms off" if rec else "on the grid")
        page.evaluate("() => { window.master.bpm = 140; }")
        page.wait_for_timeout(4000)
        rec = page.evaluate("() => window.rec.slice(-60)")
        check(rec and abs(rec[-1][0] - 140) < 0.7 and max(abs(e) for _, e in rec) < 0.003,
              f"after a jump to 140: {rec[-1][0]:.2f} BPM, at most {max(abs(e) for _, e in rec) * 1000:.2f} ms off" if rec else "after a jump to 140")
        check(not page.errors, "no errors in the page" + ("" if not page.errors else ": " + " | ".join(page.errors[:3])))
        b.close()
    print("\nAll passed." if not check.failed else f"\n{check.failed} FAILED.")
    sys.exit(1 if check.failed else 0)


if __name__ == "__main__":
    main()
