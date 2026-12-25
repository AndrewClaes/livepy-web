/*
  mixer.js  -  the mixer on the right: a row for every track
  ===========================================================
    meter  name  what it plays  M  S  to delay  to reverb  volume
  midi5 ... midi8 have their own rows: MIDI gear only, so a port, clock out, M, S, channel and volume
  (sent as CC 7 when that is on in their MIDI settings).
  The last rows: the two effect returns, and the master (its editor has a three-band compressor
  and the limiter).

  The name opens the editor of that track (or the MIDI settings, when it plays MIDI gear).
  Volume, mute and solo are parameters of the device "mixer" in js/patches.js, so live code can
  set them too (brk.mute(), midi2.volume(50)) and they are remembered like the sounds.
  Keys: 1 to 9 open a track, 0 the master; Shift+1 to 0 mute it (by the key's place, so AZERTY works too).
*/
const MIX = {                              // the volume knob: 0..127, 100 = 0 dB, shown in dB (gain = (value / 100)²)
  id: "volume", name: "Volume", min: 0, max: 127, def: 100,
  text: value => {
    const db = value > 0 ? 40 * Math.log10(value / 100) : -Infinity;
    return db === -Infinity ? "−∞" : Math.abs(db) < 0.05 ? "0.0" : (db > 0 ? "+" : "−") + Math.abs(db).toFixed(1);
  },
  parse: text => /inf|∞/i.test(text) ? 0 : 100 * 10 ** (parseFloat(text.replace("−", "-").replace(",", ".")) / 40),
};
const dB = value => MIX.text(value) + (value > 0 ? " dB" : " dB (silent)");

class Mixer {
  /* boxes: [tracks, MIDI only, effects]. on: { edit(track), sound(), measured(track) } */
  constructor(boxes, patches, on) {
    Object.assign(this, { boxes, patches, on, knobs: {}, shown: "", levels: {} });
    for (const box of boxes) {
      box.addEventListener("click", ({ target }) => {
        const button = target.closest("button");
        if (!button) return;
        if (button.dataset.edit) on.edit(button.dataset.edit);
        if (button.dataset.mute) this.toggle(button.dataset.mute, "mute");
        if (button.dataset.solo) this.toggle(button.dataset.solo, "solo");
      });
    }
    const meters = () => { this.meter(); requestAnimationFrame(meters); };
    requestAnimationFrame(meters);
  }

  toggle(track, what) {
    this.patches.byHand("mixer", `${track}.${what}`, this.patches.value("mixer", `${track}.${what}`) === "On" ? "Off" : "On");
  }

  /* rows: { html of the tracks, of midi5 ... midi8, of the effects }. Built again only when it changed: the knobs stay. */
  show({ tracks, midi, effects }) {
    if (tracks + midi + effects !== this.shown) {
      const focused = document.activeElement?.id;
      [tracks, midi, effects].forEach((html, i) => { this.boxes[i].innerHTML = html; });
      this.shown = tracks + midi + effects;
      this.knobs = {};
      for (const box of document.querySelectorAll("[data-volume]")) {
        const track = box.dataset.volume, param = { ...MIX, id: `mix-${track}`, name: `${track} volume` };
        const knob = new Knob(param, MIX.text, {
          set: value => this.patches.byHand("mixer", `${track}.volume`, value),
          reset: () => this.patches.byHand("mixer", `${track}.volume`, MIX.def),
          tell: () => {},
        });
        knob.box.classList.add("small");
        box.append(knob.box);
        this.knobs[track] = knob;
      }
      this.sendKnobs = {};
      for (const box of document.querySelectorAll("[data-send]")) {     // "brk.delay": the mixer's sends
        const key = box.dataset.send, [track, fx] = key.split(".");
        const param = { id: `send-${track}-${fx}`, name: `${track} to ${fx}`, min: 0, max: 127, step: 1, def: 0 };
        const knob = new Knob(param, value => `${Math.round(value)}`, {
          set: value => this.patches.byHand("mixer", key, value),
          reset: () => this.patches.byHand("mixer", key, 0),
          tell: () => {},
        });
        knob.box.classList.add("small", "send");
        box.append(knob.box);
        this.sendKnobs[key] = knob;
      }
      if (focused && document.getElementById(focused)) document.getElementById(focused).focus();
    }
    const { code } = this.patches.devices.mixer;
    for (const [track, knob] of Object.entries(this.knobs)) {
      const volume = this.patches.value("mixer", `${track}.volume`);
      knob.show(volume, `${track}.volume` in code);
      knob.dial.setAttribute("aria-valuetext", dB(volume));
      for (const what of ["mute", "solo"]) {
        const button = document.querySelector(`[data-${what}="${track}"]`), on = this.patches.value("mixer", `${track}.${what}`) === "On";
        if (!button) continue;
        button.setAttribute("aria-pressed", on);
        button.classList.toggle("bycode", `${track}.${what}` in code);
      }
    }
    for (const [key, knob] of Object.entries(this.sendKnobs ?? {})) {
      const value = this.patches.value("mixer", key);
      knob.show(value, key in code);
      knob.box.parentElement.title = `${knob.param?.name ?? key}: ${Math.round(value)} of 127. Double-click = 0`;
    }
    const soloed = TRACKS.some(t => !RETURNS.includes(t) && this.patches.value("mixer", `${t}.solo`) === "On");
    for (const track of TRACKS) {
      const row = document.querySelector(`.out[data-track="${track}"]`);
      row?.classList.toggle("silent", this.patches.value("mixer", `${track}.mute`) === "On" ||
        (soloed && !RETURNS.includes(track) && this.patches.value("mixer", `${track}.solo`) !== "On"));
    }
  }

  /* A track that plays MIDI gear has no sound to measure: its meter blinks at every note. */
  blink(track) { this.levels[track] = Math.max(this.levels[track] ?? 0, 0.75); }

  meter() {
    const sound = this.on.sound();
    for (const track of TRACKS) {
      const bar = document.getElementById("meter-" + track);
      if (!bar) continue;
      const peak = this.on.measured(track) && sound ? sound.meter(track) : 0;
      const level = peak > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(peak) + 48) / 48)) : 0;
      const shown = this.levels[track] = Math.max(level, (this.levels[track] ?? 0) * 0.86);
      const height = shown < 0.02 ? "0" : shown.toFixed(2);
      if (bar.dataset.height !== height) {
        bar.dataset.height = height;
        bar.style.setProperty("--level", height);
        bar.classList.toggle("hot", peak >= 0.98);
      }
    }
  }
}
