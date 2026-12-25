/*
  roll.js  -  the piano roll: what is playing, two bars at a time
  ================================================================
  Notes appear as the playhead reaches them. The previous two bars stay faintly
  visible to the right of it. Drums (channel 10) have their own rows at the bottom, and so do
  smp and brk, with the number of the sample or slice.
*/
const SLOT_COLOURS = ["#39ff7a", "#3ee6ff", "#ffb02e", "#ff7ac8", "#f4ee5c", "#ff8a50",   // midi ... midi4, smp, brk
  "#a6ffc4", "#a8f3ff", "#ffd696", "#ffbfe4"];                                                // midi5 ... midi8: lighter
const HIT_ROWS = [["smp", 4], ["brk", 5]];
const DRUM_ROWS = [
  ["cymbal", [49, 51, 52, 53, 55, 57, 59]], ["open hat", [46]], ["hat", [42, 44]],
  ["clap", [37, 39]], ["snare", [38, 40]], ["kick", [35, 36]],
];
const LOWEST = 28, HIGHEST = 92;

class Roll {
  constructor(canvas, onHit, label = (slot, number) => number) {
    this.canvas = canvas;
    this.onHit = onHit;                    // (output, is it a drum) when a note sounds, for the meters
    this.label = label;                    // (slot, number) -> what to write on a hit of smp or brk
    this.notes = [];
    this.steps = [];
    this.playing = false;
    new ResizeObserver(() => this.draw()).observe(canvas);
    const loop = () => { if (this.playing) this.draw(); requestAnimationFrame(loop); };
    loop();
  }

  add(events, steps) {
    for (const step of steps) {
      if (this.steps.length && step[1] <= this.steps.at(-1)[1]) { this.notes = []; this.steps = []; }  // rewound
      this.steps.push(step);
    }
    for (const [time, kind, slot, channel, note, velocity, pulse, length] of events) {
      if (kind === "on") this.notes.push({ time, slot, note, velocity, pulse, length, drum: channel === 9, hit: false });
      if (kind === "hit") this.notes.push({ time, slot, note: this.label(slot, note), velocity, pulse, length: length || 3, sample: true, hit: false });
    }
    if (this.steps.length > 80) this.steps.splice(0, 40);
  }

  stop() {
    this.playing = false;
    this.draw();
  }

  /* Where are we, in pulses? Counted on from the last step that has sounded. */
  where(now) {
    let i = this.steps.length - 1;
    while (i > 0 && this.steps[i][0] > now) i--;
    const step = this.steps[i];
    if (!step || step[0] > now) return null;
    const next = this.steps[i + 1], perStep = 24 / step[6];
    const seconds = next ? next[0] - step[0] : 0.125;
    return { step, pulse: step[1] + Math.min(1, (now - step[0]) / seconds) * perStep, page: step[5] * perStep * 2 };
  }

  draw() {
    const { canvas } = this, scale = devicePixelRatio || 1;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width) return;
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
    }
    const g = canvas.getContext("2d");
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, width, height);
    g.font = "12px ui-monospace, Menlo, Consolas, monospace";
    g.textBaseline = "middle";

    const left = 70, right = width - 12, row = 13;
    const drumTop = height - DRUM_ROWS.length * row - 6, hitTop = drumTop - HIT_ROWS.length * row - 2;
    const pitchTop = 10, pitchBottom = hitTop - 8;
    const now = performance.now() / 1000;
    const at = this.where(now);
    const last = at?.step ?? [0, 0, 0, 0, 0, 16, 4];
    const page = at?.page ?? 192, start = at ? Math.floor(at.pulse / page) * page : 0;
    const x = pulse => left + (pulse - start) / page * (right - left);
    const y = note => pitchBottom - (Math.min(HIGHEST, Math.max(LOWEST, note)) - LOWEST) / (HIGHEST - LOWEST) * (pitchBottom - pitchTop);

    // grid
    const beats = page / 24;
    for (let beat = 0; beat <= beats; beat++) {
      g.fillStyle = beat % (beats / 2) === 0 ? "#1d6b3a" : "#10321e";
      g.fillRect(Math.round(x(start + beat * 24)), pitchTop, 1, height - pitchTop - 6);
    }
    for (let c = 36; c <= HIGHEST; c += 12) {
      g.fillStyle = "#0e2a19";
      g.fillRect(left, Math.round(y(c)), right - left, 1);
      g.fillStyle = "#5fae7f";
      g.fillText("C" + (c / 12 - 1), 16, y(c));
    }
    DRUM_ROWS.forEach(([name], i) => {
      g.fillStyle = i % 2 ? "#07120b" : "#0a1a10";
      g.fillRect(left, drumTop + i * row, right - left, row);
      g.fillStyle = "#5fae7f";
      g.fillText(name, 4, drumTop + i * row + row / 2);
    });
    HIT_ROWS.forEach(([name, slot], i) => {
      g.fillStyle = i % 2 ? "#07120b" : "#0a1a10";
      g.fillRect(left, hitTop + i * row, right - left, row);
      g.fillStyle = SLOT_COLOURS[slot];
      g.fillText(name, 4, hitTop + i * row + row / 2);
    });
    if (!at) return;

    // notes
    this.notes = this.notes.filter(n => n.pulse + n.length > start - page);
    const thick = Math.max(4, (pitchBottom - pitchTop) / (HIGHEST - LOWEST) * 1.6);
    for (const n of this.notes) {
      if (n.time > now) continue;
      if (!n.hit) { n.hit = true; this.onHit(n.slot, n.drum); }
      const old = n.pulse < start, sounding = at.pulse < n.pulse + n.length;
      let from = old && !(sounding && !n.drum) ? n.pulse + page : Math.max(n.pulse, start);
      let to = Math.min(old && !(sounding && !n.drum) ? n.pulse + page + n.length : n.pulse + n.length, start + page);
      const ghost = from > at.pulse;
      if (old && !ghost && !sounding) continue;
      g.globalAlpha = ghost ? 0.2 : 0.45 + 0.55 * n.velocity / 127;
      if (n.sample) {
        const top = hitTop + (n.slot - 4) * row, wide = Math.max(3, Math.min(x(n.pulse + 6) - x(n.pulse), x(to) - x(from)) - 1);
        g.fillStyle = SLOT_COLOURS[n.slot];
        g.fillRect(x(from), top + 2, wide, row - 4);
        if (wide >= 12 && !ghost) {
          g.fillStyle = "#050a07";
          g.font = "10px ui-monospace, Menlo, Consolas, monospace";
          g.fillText(String(n.note).slice(0, Math.floor(wide / 6.5)), x(from) + 2, top + row / 2 + 0.5);
          g.font = "12px ui-monospace, Menlo, Consolas, monospace";
        }
      } else if (n.drum) {
        const line = DRUM_ROWS.findIndex(([, notes]) => notes.includes(n.note));
        g.fillStyle = sounding && !ghost ? "#ffffff" : "#d8ffe6";
        g.fillRect(x(from), drumTop + (line < 0 ? 4 : line) * row + 3, 5, row - 6);
      } else {
        const long = Math.max(4, x(Math.min(to, ghost ? to : Math.max(at.pulse, from))) - x(from) - 1);
        g.fillStyle = SLOT_COLOURS[n.slot];
        g.fillRect(x(from), y(n.note) - thick / 2, long, thick);
        if (sounding && !ghost) {
          g.fillStyle = "#ffffff";
          g.fillRect(x(from) + long - 3, y(n.note) - thick / 2, 3, thick);
        }
      }
    }
    g.globalAlpha = 1;
    g.fillStyle = "#3ee6ff";
    g.fillRect(x(at.pulse), pitchTop, 2, height - pitchTop - 6);
  }
}
