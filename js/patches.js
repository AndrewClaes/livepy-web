/*
  patches.js  -  every sound setting, and the presets
  ====================================================
  The DEVICES: the four outputs (synths), the drum kit, smp (a folder of samples), brk (a loop
  slicer), the delay, the reverb, and the mixer (volume, mute, solo of every track).
  py/sounds.json describes their parameters and holds the factory presets.

  A parameter can have two values at the same time:
    by hand    what the knob says. This is what a preset saves.
    by code    midi4.sound(cutoff=800) in livecode.py. This wins while it is there. When the
               code no longer sets it (or you turn the knob) the hand value is back.

  Most values go from 0 to 127, as in MIDI. What such a number means to the sound (Hz, dB, 0 to 1) is the
  parameter's "real" range in sounds.json: toReal() and fromReal() below. Knobs, code and presets only see
  0 to 127; sound.set() turns it into the real value, in one place. Presets and projects from before
  (0 to 1, Hz, and names as cutoff and lowcut) are converted when they are loaded: upgradeValues().

  This file knows nothing about audio: it calls onChange(device, param, value, time), and
  sound.js does the rest. That way the editor also works before the sound has started.
*/
const DEVICES = {
  midi: "synth", midi2: "synth", midi3: "synth", midi4: "synth", drums: "drums", smp: "smp", brk: "brk",
  delay: "delay", reverb: "reverb", master: "master", mixer: "mixer",
};
const FIRST_PRESETS = {
  midi: "Electric piano", midi2: "Warm pad", midi3: "Bass", midi4: "Lead",
  drums: "Classic kit", smp: "Clean", brk: "Jungle", delay: "Dotted echo", reverb: "Hall", master: "Clean", mixer: "Flat",
};
const SOUND_CALL = { synth: true, smp: true, brk: true };      // these are set with <device>.sound(...)

const SCALE = 127;                         // written in what is saved; without it, it is from before 0 to 127
const toReal = (p, value) => {             // 0..127 -> what the sound needs
  if (!p?.real || typeof value !== "number") return value;
  const { min, max, curve } = p.real, t = value / 127;
  return curve === "log" ? min * (max / min) ** t : min + (max - min) * t;
};
const fromReal = (p, value) => {           // and back, to one decimal
  const { min, max, curve } = p.real;
  const t = curve === "log" ? Math.log(Math.max(min, value) / min) / Math.log(max / min) : (value - min) / (max - min);
  return Math.round(Math.min(1, Math.max(0, t)) * 1270) / 10;
};
const paramsOf = type => [...LIVEPY.sounds[type].params, ...(LIVEPY.sounds[type].kit ?? [])];

/* From before 0 to 127: { cutoff: 800, level: 0.5 } -> { lp: 67.8, level: 63.5 }. type: synth, drums, mixer ... */
function upgradeValues(type, values) {
  const params = LIVEPY.sounds[type] ? paramsOf(type) : [];
  return Object.fromEntries(Object.entries(values ?? {}).map(([id, value]) => {
    const dot = id.lastIndexOf(".") + 1, short = id.slice(dot);          // "bd.level", "brk.volume"
    const p = params.find(q => (q.was ?? q.id) === short);
    return p?.real && typeof value === "number" ? [id.slice(0, dot) + p.id, fromReal(p, value)] : [id, value];
  }));
}
const upgradePresets = own => Object.fromEntries(Object.entries(own ?? {}).filter(([type]) => LIVEPY.sounds[type]).map(([type, presets]) =>
  [type, Object.fromEntries(Object.entries(presets ?? {}).map(([name, values]) => [name, upgradeValues(type, values)]))]));
const upgradeDevices = devices => Object.fromEntries(Object.entries(devices ?? {}).filter(([device]) => DEVICES[device]).map(([device, d]) =>
  [device, { ...d, hand: upgradeValues(DEVICES[device], d?.hand) }]));

/* A sounds.py from before 0 to 127, as the page wrote it: midi2.sound("Warm pad", cutoff=2345) */
function upgradeSoundsText(text) {
  return text.split("\n").map(line => {
    const call = /^\s*(?:(kit)|(?:fx\.)?(\w+)(?:\.sound)?)\(/.exec(line), mix = /^\s*[\w.]+\.(volume|send)\(/.exec(line);
    const type = mix ? "mixer" : call ? (call[1] ? "drums" : DEVICES[call[2]]) : null;
    if (!type) return line;
    if (mix?.[1] === "volume") return line.replace(/\((-?[\d.]+)/, (_, n) => `(${upgradeValues("mixer", { volume: +n }).volume}`);
    return line.replace(/\b(\w+)=(-?[\d.]+)(?=\s*[,)])/g, (all, id, n) => Object.entries(upgradeValues(type, { [id]: +n })).map(([k, v]) => k === id && v === +n ? all : `${k}=${v}`)[0]);
  }).join("\n");
}

class Patches {
  constructor(table, memory, onChange, onNews) {
    this.table = table;
    this.memory = memory;                  // get(name, otherwise), set(name, value)
    this.onChange = onChange;
    this.onNews = onNews;                  // (device) something to redraw
    this.describe();
    this.upgraded = memory.get("scale") !== SCALE;    // kept by an older page: convert it, once
    if (this.upgraded) {
      if (memory.get("presets")) memory.set("presets", upgradePresets(memory.get("presets")));
      if (memory.get("patches")) memory.set("patches", upgradeDevices(memory.get("patches")));
      memory.set("scale", SCALE);
    }
    this.own = memory.get("presets", {});  // type -> { name: { param: value } }
    this.devices = {};
    const stored = memory.get("patches", {});
    for (const [device, type] of Object.entries(DEVICES)) {
      const preset = stored[device]?.preset ?? FIRST_PRESETS[device];
      this.devices[device] = { type, preset, hand: { ...this.preset(type, preset), ...this.checked(type, stored[device]?.hand) }, code: {} };
    }
  }

  /* The table as params: type -> { id: description }. Again after the table changed (tools/arrange.py). */
  describe() {
    this.params = {};
    for (const [type, { params, drums, tracks, kit = [] }] of Object.entries(this.table)) {
      const parts = drums ?? tracks;       // drums: "bd.tune" ...  mixer: "brk.mute" ...
      const all = parts ? parts.flatMap(d => params.filter(p => !p.only || p.only.includes(d.id))
        .map(p => ({ ...p, id: `${d.id}.${p.id}`, drum: d.id, short: p.id, def: p.defs?.[d.id] ?? p.def }))) : params;
      all.push(...kit.map(p => ({ ...p, id: `kit.${p.id}`, short: p.id })));      // the whole kit: "kit.lp"
      this.params[type] = Object.fromEntries(all.map(p => [p.id, p]));
    }
  }

  // ---------------------------------------------------------------- values
  value(device, param) {
    const { hand, code } = this.devices[device];
    return code[param] ?? hand[param];
  }

  values(device) { return { ...this.devices[device].hand, ...this.devices[device].code }; }

  byHand(device, param, value) {
    const d = this.devices[device];
    delete d.code[param];
    d.hand[param] = value;
    this.store();
    this.onChange(device, param, value);
    this.onNews(device);
  }

  byCode(device, param, value, time) {
    const d = this.devices[device];
    if (!(param in this.params[d.type])) return;
    d.code[param] = value;
    this.onChange(device, param, value, time);
    this.onNews(device);
  }

  /* The code stopped setting these: back to the hand values. */
  letGo(device, params = Object.keys(this.devices[device].code), time) {
    const d = this.devices[device];
    for (const param of params) {
      if (!(param in d.code)) continue;
      delete d.code[param];
      this.onChange(device, param, d.hand[param], time);
    }
    this.onNews(device);
  }

  // ---------------------------------------------------------------- presets
  names(type) { return { factory: Object.keys(this.table[type].presets), own: Object.keys(this.own[type] ?? {}).sort() }; }

  isOwn(type, name) { return name in (this.own[type] ?? {}); }

  exists(type, name) { return this.isOwn(type, name) || name in this.table[type].presets; }

  /* All values of a preset; what it doesn't mention gets the default. */
  preset(type, name) {
    const values = Object.fromEntries(Object.values(this.params[type]).map(p => [p.id, p.def]));
    return Object.assign(values, this.checked(type, this.own[type]?.[name] ?? this.table[type].presets[name]));
  }

  /* Only parameters that exist, within their range: presets can come from an older version or a file. */
  checked(type, values) {
    const good = {};
    for (const [id, value] of Object.entries(values ?? {})) {
      const p = this.params[type][id];
      if (!p) continue;
      if (p.choices) { if (p.choices.includes(value) || (p.open && typeof value === "string")) good[id] = value; }
      else if (Number.isFinite(value)) good[id] = Math.min(p.max, Math.max(p.min, value));
    }
    return good;
  }

  choose(device, name, time) {
    const d = this.devices[device];
    if (!this.exists(d.type, name)) return false;
    d.preset = name;
    d.hand = this.preset(d.type, name);
    this.store();
    for (const [param, value] of Object.entries(d.hand)) if (!(param in d.code)) this.onChange(device, param, value, time);
    this.onNews(device);
    return true;
  }

  /* The parameters that differ from the preset: [[id, value], ...] */
  changes(device) {
    const { type, preset, hand } = this.devices[device];
    if (!this.exists(type, preset)) return Object.entries(hand);
    const from = this.preset(type, preset);
    return Object.entries(hand).filter(([id, value]) => value !== from[id]);
  }

  save(device, name) {
    const d = this.devices[device];
    (this.own[d.type] ??= {})[name] = { ...d.hand };
    d.preset = name;
    this.memory.set("presets", this.own);
    this.store();
    this.onNews(device);
  }

  remove(type, name) {
    delete this.own[type]?.[name];
    this.memory.set("presets", this.own);
    for (const device of Object.keys(DEVICES)) this.onNews(device);
  }

  /* Export and import: one JSON file, { type: { name: values } }. build.py reads the same format. */
  text() { return JSON.stringify({ scale: SCALE, ...this.own }, null, 1); }

  add(text) {
    let found = JSON.parse(text);
    if (found && found.scale !== SCALE) found = upgradePresets(found);
    let count = 0;
    for (const type of Object.keys(this.table)) {
      for (const [name, values] of Object.entries(found?.[type] ?? {})) {
        if (!values || typeof values !== "object") continue;
        (this.own[type] ??= {})[name] = this.checked(type, values);
        count++;
      }
    }
    this.memory.set("presets", this.own);
    for (const device of Object.keys(DEVICES)) this.onNews(device);
    return count;
  }

  store() {
    this.onStore?.();                      // js/app.js: sounds.py follows
    clearTimeout(this.storing);            // a knob gives 60 changes a second: store once
    this.storing = setTimeout(() => this.memory.set("patches", Object.fromEntries(
      Object.entries(this.devices).map(([device, { preset, hand }]) => [device, { preset, hand }]))), 200);
  }

  // ---------------------------------------------------------------- a project (js/app.js, Save project)
  /* Every device's preset and knobs, and your own presets. Not what the code sets: the code does that. */
  snapshot() {
    return {
      scale: SCALE,
      devices: Object.fromEntries(Object.entries(this.devices).map(([device, { preset, hand }]) => [device, { preset, hand: { ...hand } }])),
      own: JSON.parse(JSON.stringify(this.own)),
    };
  }

  /* A snapshot back: your presets are added (yours with the same name are replaced), the knobs set. */
  restore(snap) {
    if (snap && snap.scale !== SCALE) snap = { devices: upgradeDevices(snap.devices), own: upgradePresets(snap.own) };
    for (const [type, presets] of Object.entries(snap?.own ?? {})) {
      if (!this.table[type]) continue;
      for (const [name, values] of Object.entries(presets)) (this.own[type] ??= {})[name] = this.checked(type, values);
    }
    this.memory.set("presets", this.own);
    for (const [device, d] of Object.entries(this.devices)) {
      const saved = snap?.devices?.[device];
      if (!saved) continue;
      if (this.exists(d.type, saved.preset)) d.preset = saved.preset;
      d.hand = { ...this.preset(d.type, d.preset), ...this.checked(d.type, saved.hand) };
      for (const [param, value] of Object.entries(d.hand)) if (!(param in d.code)) this.onChange(device, param, value);
      this.onNews(device);
    }
    this.store();
  }

  hand(device, param) { return this.devices[device].hand[param]; }

  // ---------------------------------------------------------------- as Python code
  code(device) {
    const { type, preset } = this.devices[device];
    const python = value => typeof value === "string" ? JSON.stringify(value) : this.tidy(value);
    const changes = this.changes(device);
    if (type === "drums") {
      const perDrum = {};
      for (const [id, value] of changes) (perDrum[id.split(".")[0]] ??= []).push(`${id.split(".")[1]}=${python(value)}`);
      return [`kit(${JSON.stringify(preset)})`,
        ...Object.entries(perDrum).map(([drum, args]) => `kit(${drum === "kit" ? "" : `"${drum}", `}${args.join(", ")})`)].join("\n");
    }
    const name = SOUND_CALL[type] ? `${device}.sound` : `fx.${device}`;
    return `${name}(${[JSON.stringify(preset), ...changes.map(([id, value]) =>
      `${id}=${id === "time" ? this.label(this.params[type][id], value) : python(value)}`)].join(", ")})`;
  }

  tidy(value) {                            // 1234.567 -> 1235, 0.12345 -> 0.123
    if (value === 0) return "0";
    const size = Math.abs(value);
    return String(size >= 100 ? Math.round(value) : +value.toFixed(size >= 10 ? 1 : size >= 1 ? 2 : 3));
  }

  label(param, value) {                    // the value as text, without the unit
    if (param.choices) return value;
    if (param.zero && value === 0) return param.zero;
    if (param.named?.[value] !== undefined) return param.named[value];
    if (param.text) return param.text(value);
    if (param.steps) {
      const i = param.steps.findIndex(s => Math.abs(s - value) < 1e-4);
      if (i >= 0) return param.labels[i];
    }
    return this.tidy(value);
  }
}
