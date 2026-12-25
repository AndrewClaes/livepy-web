/*
  sound.js  -  the built-in synths and drums
  ===========================================
  For people without MIDI gear, made with Web Audio only.

    voices -> strip (filter for cc 74, pan, level, volume for cc 7) -> fader -> master
                                                                        |-> To delay  -> DelayFx  -> fader -> master
                                                                        |-> To reverb -> ReverbFx -> fader -> master

  Each output has its own synth. Channel 10 of every output plays the drum kit, as in General MIDI.
  Samples: one library of folders (this.kits); the files of a folder are numbered from 0 in order
  of name. The Sampler engine of a synth, every drum, smp and brk all pick a folder and a number.
  brk plays slices of a file (a loop).
  Their hits go through inserts first: high-pass -> low-pass -> drive -> crush -> strip.
  The drums add up in the kit's own high-pass -> low-pass -> drive -> crush (makeKitBus) before their fader.
  The faders are the mixer: volume, mute and solo of each track (TRACKS), with a meter each.
  All parameters come in through set(device, param, value, when): from a knob, a preset or live
  code, it makes no difference here. Values come in as 0 to 127 and are turned into Hz, dB or 0 to 1
  right there (toReal, js/patches.js): everything below set() works with those real values. Most of them also change notes that are already sounding.
*/
const MAX_VOICES = 56;
const C4 = 261.63;
const semitones = n => 2 ** (n / 12);
const BUILT_IN_FILES = {                  // made here (makeSamples), so the page needs no files
  "Tones": ["0 String", "1 Bell", "2 Choir"],
};
const TRACKS = ["midi", "midi2", "midi3", "midi4", "drums", "smp", "brk", "midi5", "midi6", "midi7", "midi8", "delay", "reverb", "master"];
// midi5 ... midi8 play MIDI gear only: no sound here, but their mute and solo count for the others
const RETURNS = ["delay", "reverb", "master"];   // solo doesn't silence these, and they have no sends
const MASTER_TRIM = 0.73;                 // master volume 1 (0 dB) = the level the page always had
const OTT_WET = 0.35;                     // the compressed bands are much louder: this evens out Depth
const mod = (n, size) => ((n % size) + size) % size;
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

class Sound {
  constructor(ctx = new AudioContext()) {
    this.ctx = ctx;
    this.voices = new Map();               // "output:channel:note" -> the voice sounding there
    this.offset = null;                    // audio time minus performance.now(), in seconds

    this.faders = Object.fromEntries(TRACKS.map(t => [t, []]));          // track -> its fader nodes
    this.sends = Object.fromEntries(TRACKS.map(t => [t, { delay: [], reverb: [] }]));   // track -> the mixer's sends
    this.meters = Object.fromEntries(TRACKS.map(t => [t, new AnalyserNode(ctx, { fftSize: 512 })]));
    this.master = ctx.createGain();        // every track adds up here
    this.makeMaster();
    this.noise = this.makeNoise(1.5);
    this.kits = new Map();                 // folder -> [{ name, buffer, peak, gain, fix?, beats?, cuts? }], in order of name
    this.kitGain = new Map();              // folder -> one gain for all its files, so their balance stays (smp, drums)
    this.warned = new Set();
    this.ready = false;                    // true once the stored samples are loaded
    this.onMissing = null;                 // (name, kind) a sample, folder or loop that isn't there
    this.tempo = 120;
    this.hits = [];                        // smp and brk hits that may still sound: { env, sources, end }
    this.last = {};                        // smp, brk -> their last hit (for choke)

    this.mixer = {};                       // "brk.mute" -> "On" ... (patches.js, type mixer)
    const returns = Object.fromEntries(["delay", "reverb"].map(t => [t, this.fader(t)]));
    for (const node of Object.values(returns)) node.connect(this.master);
    this.reverb = new ReverbFx(ctx, returns.reverb);
    this.delay = new DelayFx(ctx, returns.delay, this.reverb.input);
    this.synths = [0, 1, 2, 3].map(slot => ({ v: {}, strip: this.makeStrip(OUTPUT_NAMES[slot], { grit: true, chorus: true }) }));
    this.kit = {};                         // drum id -> { v, strip }
    this.drumOf = {};                      // note -> drum id
    this.kitBus = this.makeKitBus();
    for (const { id, notes } of LIVEPY.sounds.drums.drums) {
      this.kit[id] = { v: {}, strip: this.makeStrip("drums", { bus: this.kitBus }) };
      for (const note of notes) this.drumOf[note] = id;
    }
    const all = { filters: true, grit: true, chorus: true };
    this.tracks = { smp: { v: {}, strip: this.makeStrip("smp", all) }, brk: { v: {}, strip: this.makeStrip("brk", all) } };
    for (const [name, buffer, fix] of makeSamples(ctx)) this.addAudio("kits", `Tones/${name}`, buffer, { fix });
  }

  // ---------------------------------------------------------------- set-up
  /* A decoded file: an impulse response (kind "irs"), or a file of the library: "folder/file name".
     gain evens out one file (Sampler, brk); the folder's gain keeps their balance (smp, drums). */
  addAudio(kind, name, buffer, extra = {}) {
    if (kind === "irs") return this.reverb.files.set(name, buffer);
    const [folder, file] = [name.slice(0, name.indexOf("/")), name.slice(name.indexOf("/") + 1)];
    const kit = (this.kits.get(folder) ?? []).filter(s => s.name !== file), peak = peakOf(buffer);
    kit.push({ name: file, buffer, peak, gain: gainFor(peak), ...extra });
    kit.sort((a, b) => byName(a.name, b.name));
    this.kits.set(folder, kit);
    this.kitGain.set(folder, gainFor(Math.max(...kit.map(s => s.peak))));
  }

  /* Take a file or a whole folder out of the library (the page also deletes it from the browser). */
  forget(folder, file) {
    const kit = (this.kits.get(folder) ?? []).filter(s => file !== undefined && s.name !== file);
    if (kit.length) { this.kits.set(folder, kit); this.kitGain.set(folder, gainFor(Math.max(...kit.map(s => s.peak)))); }
    else this.kits.delete(folder);
  }

  /* File number n of a folder: numbers wrap around. null if the folder isn't there. */
  file(folder, n) {
    const kit = this.kits.get(folder);
    return kit?.length ? kit[mod(Math.round(Number(n) || 0), kit.length)] : null;
  }

  missing(name, kind = "sample") {         // say so once
    if (!this.ready || this.warned.has(kind + name)) return;
    this.warned.add(kind + name);
    this.onMissing?.(name, kind);
  }

  makeNoise(seconds) {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * seconds, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /* A fader of the mixer: a track can have several (each drum has one), the mixer sets them all. */
  fader(track) {
    const node = this.ctx.createGain();
    node.connect(this.meters[track]);
    this.faders[track].push(node);
    return node;
  }

  /* The sends come after the fader, as on a mixer: a muted track sends nothing to the effects. The
     sound's own sends (To delay, To reverb) and the mixer's sends of the track both go there.
     inserts, before the strip: high-pass -> low-pass (smp, brk) -> drive -> crush -> chorus.
     Voices and hits go to strip.input. bus (the drums): the strip goes there, and the bus has the fader. */
  makeStrip(track, { filters = false, grit = false, chorus = false, bus = null } = {}) {
    const ctx = this.ctx;
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 19000, Q: 0.7 });
    const pan = ctx.createStereoPanner(), level = ctx.createGain(), volume = ctx.createGain(), fader = bus ? ctx.createGain() : this.fader(track);
    const delay = new GainNode(ctx, { gain: 0 }), reverb = new GainNode(ctx, { gain: 0 });
    filter.connect(pan).connect(level).connect(volume).connect(fader).connect(bus?.dry.hp ?? this.master);
    fader.connect(delay).connect(bus?.delay.hp ?? this.delay.input);
    fader.connect(reverb).connect(bus?.reverb.hp ?? this.reverb.input);
    if (!bus) this.mixerSends(track, fader);
    const strip = { filter, pan, level, volume, delay, reverb, bend: 0, input: filter };
    const chain = [];
    if (filters) {
      Object.assign(strip, this.makeFilters());
      chain.push(strip.hp, strip.lp);
    }
    if (grit) {
      Object.assign(strip, this.makeGrit());
      chain.push(strip.drive, strip.crush);
    }
    if (chorus) {
      strip.chorus = this.makeChorus();
      chain.push(strip.chorus);
    }
    if (chain.length) {
      chain.reduce((from, to) => { (from.output ?? from).connect(to.input ?? to); return to; });
      (chain.at(-1).output ?? chain.at(-1)).connect(filter);
      strip.input = chain[0].input ?? chain[0];
    }
    return strip;
  }

  makeFilters() {
    return { hp: new BiquadFilterNode(this.ctx, { type: "highpass", frequency: 20, Q: 0.7 }),
      lp: new BiquadFilterNode(this.ctx, { type: "lowpass", frequency: 20000, Q: 0.7 }) };
  }

  makeGrit() { return { drive: new WaveShaperNode(this.ctx, { oversample: "2x" }), crush: new WaveShaperNode(this.ctx) }; }

  /* The mixer's sends of a track, after its fader. */
  mixerSends(track, fader) {
    for (const fx of ["delay", "reverb"]) {
      const send = new GainNode(this.ctx, { gain: this.mixer[`${track}.${fx}`] ?? 0 });
      fader.connect(send).connect(this[fx].input);
      this.sends[track][fx].push(send);
    }
  }

  /* The whole kit: all drums -> high-pass -> low-pass -> drive -> crush -> the fader of the drums.
     What each drum sends to the delay and the reverb goes through the same two filters (not the grit:
     it depends on how loud it gets, and a send is quiet), and follows the same fader. */
  makeKitBus() {
    const dry = { ...this.makeFilters(), ...this.makeGrit() }, fader = this.fader("drums");
    dry.hp.connect(dry.lp).connect(dry.drive).connect(dry.crush).connect(fader).connect(this.master);
    this.mixerSends("drums", fader);
    const send = fx => {
      const filters = this.makeFilters(), gain = this.ctx.createGain();
      filters.hp.connect(filters.lp).connect(gain).connect(this[fx].input);
      this.faders.drums.push(gain);
      return filters;
    };
    return { dry, delay: send("delay"), reverb: send("reverb") };
  }

  /* A stereo chorus: two delays of about 14 ms, moved by one LFO in opposite directions. */
  makeChorus() {
    const ctx = this.ctx, input = ctx.createGain(), output = ctx.createGain();
    const dry = new GainNode(ctx, { gain: 1 }), wet = new GainNode(ctx, { gain: 0 });
    const lfo = new OscillatorNode(ctx, { frequency: 0.6 }), merger = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    const depths = [new GainNode(ctx, { gain: 0.003 }), new GainNode(ctx, { gain: -0.003 })];
    input.connect(dry).connect(output);
    depths.forEach((depth, side) => {
      const line = new DelayNode(ctx, { maxDelayTime: 0.05, delayTime: side ? 0.017 : 0.013 });
      lfo.connect(depth).connect(line.delayTime);
      input.connect(line).connect(merger, 0, side);
    });
    merger.connect(wet).connect(output);
    lfo.start();
    return { input, output, dry, wet, lfo, depths };
  }

  // ---------------------------------------------------------------- the master
  /* master -> fader (mixer) -> dry + OTT (three bands, each compressed hard; depth = how much) -> limiter -> out */
  makeMaster() {
    const ctx = this.ctx, fader = ctx.createGain(), end = ctx.createGain();
    this.faders.master.push(fader);
    this.master.connect(fader);
    const ott = this.ott = {
      dry: new GainNode(ctx, { gain: 1 }), wet: new GainNode(ctx, { gain: 0 }),
      input: ctx.createGain(), output: ctx.createGain(), bands: {}, comps: [],
    };
    fader.connect(ott.dry).connect(end);
    fader.connect(ott.input);
    const filters = (type, hz) => [new BiquadFilterNode(ctx, { type, frequency: hz, Q: Math.SQRT1_2 }), new BiquadFilterNode(ctx, { type, frequency: hz, Q: Math.SQRT1_2 })];
    const split = { low: filters("lowpass", 88), mid: [...filters("highpass", 88), ...filters("lowpass", 2500)], high: filters("highpass", 2500) };
    for (const [band, chain] of Object.entries(split)) {
      const comp = new DynamicsCompressorNode(ctx, { threshold: -36, knee: 6, ratio: 4, attack: 0.003, release: 0.12 });
      const gain = ctx.createGain();
      [ott.input, ...chain, comp, gain].reduce((from, to) => from.connect(to));
      gain.connect(ott.output);
      ott.bands[band] = gain;
      ott.comps.push(comp);
    }
    ott.output.connect(ott.wet).connect(end);
    this.limiter = new DynamicsCompressorNode(ctx, { threshold: -10, knee: 8, ratio: 12, attack: 0.002, release: 0.15 });
    this.limited = new GainNode(ctx, { gain: 1 });
    this.unlimited = new GainNode(ctx, { gain: 0 });         // Limiter Off: around it, about as loud as it was
    end.connect(this.limiter).connect(this.limited).connect(ctx.destination);
    end.connect(this.unlimited).connect(ctx.destination);
    this.limited.connect(this.meters.master);
    this.unlimited.connect(this.meters.master);
    this.masterValues = {};
  }

  setMaster(param, value, when) {
    const v = this.masterValues, dB = x => 10 ** (x / 20);
    v[param] = value;
    const { ott } = this;
    if (param === "depth") {               // an equal-power mix; the compressed sound is louder, so less of it
      glide(ott.wet.gain, Math.sin(value * Math.PI / 2) * OTT_WET, when);
      glide(ott.dry.gain, Math.cos(value * Math.PI / 2), when);
    } else if (param === "time") {
      for (const comp of ott.comps) {
        glide(comp.attack, Math.min(1, 0.003 * value), when);
        glide(comp.release, Math.min(1, 0.12 * value), when);
      }
    } else if (param === "input") glide(ott.input.gain, dB(value), when);
    else if (param === "output") glide(ott.output.gain, dB(value), when);
    else if (param in ott.bands) glide(ott.bands[param].gain, dB(value), when);
    else if (param === "threshold") glide(this.limiter.threshold, value, when);
    else if (param === "lrelease") glide(this.limiter.release, value, when);
    if (param === "limiter" || param === "threshold") {     // the limiter adds its own make-up gain
      const on = (v.limiter ?? "On") === "On", makeup = dB(-0.6 * (v.threshold ?? -10) * (1 - 1 / 12));
      glide(this.limited.gain, on ? 1 : 0, when);
      glide(this.unlimited.gain, on ? 0 : makeup, when);
    }
  }

  // ---------------------------------------------------------------- the mixer
  /* Volume, mute and solo of every track. Solo silences the other tracks, not the effect returns. */
  setMix(param, value, when) {
    this.mixer[param] = value;
    const [track, what] = param.split(".");
    if (what === "delay" || what === "reverb") {
      for (const node of this.sends[track]?.[what] ?? []) glide(node.gain, value, when);
      return;
    }
    const soloed = TRACKS.some(t => !RETURNS.includes(t) && this.mixer[`${t}.solo`] === "On");
    for (const track of TRACKS) {
      const silent = this.mixer[`${track}.mute`] === "On" || (soloed && !RETURNS.includes(track) && this.mixer[`${track}.solo`] !== "On");
      const gain = silent ? 0 : (this.mixer[`${track}.volume`] ?? 1) ** 2 * (track === "master" ? MASTER_TRIM : 1);
      for (const node of this.faders[track]) glide(node.gain, gain, when, 0.012);
    }
  }

  /* How loud a track is now, 0..1 and more: the peak of the last 10 ms. */
  meter(track) {
    const analyser = this.meters[track], data = this.meterData ??= new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const x of data) if (Math.abs(x) > peak) peak = Math.abs(x);
    return peak;
  }

  /* Forget the filter sweeps, volume and bend that cc() left behind. */
  resetControls() {
    const now = this.ctx.currentTime;
    this.synths.forEach(({ strip }, slot) => {
      strip.filter.frequency.cancelScheduledValues(0);
      strip.volume.gain.cancelScheduledValues(0);
      glide(strip.filter.frequency, 19000, now);
      glide(strip.volume.gain, 1, now);
      this.bend(slot, 0, now);
    });
  }


  setTempo(bpm) { this.tempo = bpm; }

  // ---------------------------------------------------------------- time
  /* The audio clock and performance.now() drift apart slowly, and the audio clock is read in
     small jumps. So follow the difference gently: no jitter, no drift. */
  sync() {
    const difference = this.ctx.currentTime - performance.now() / 1000;
    if (this.offset === null || Math.abs(difference - this.offset) > 0.08) this.offset = difference;
    else this.offset += (difference - this.offset) * 0.02;
  }

  at(time) { return Math.max(this.ctx.currentTime, time === undefined ? 0 : time + (this.offset ?? 0)); }

  // ---------------------------------------------------------------- parameters
  /* value: 0..127 for most parameters (sounds.json); from here on it is the real value. */
  set(device, param, value, time) {
    const when = this.at(time), type = DEVICES[device], short = param.slice(param.lastIndexOf(".") + 1);
    this.described ??= Object.fromEntries(Object.keys(LIVEPY.sounds).map(t => [t, Object.fromEntries(paramsOf(t).map(p => [p.id, p]))]));
    value = toReal(this.described[type][short], value);
    if (device === "mixer") return this.setMix(param, value, when);
    if (device === "master") return this.setMaster(param, value, when);
    if (device === "delay") return this.delay.set(param, value, when);
    if (device === "reverb") return this.reverb.set(param, value, when);
    if (device === "smp" || device === "brk") {
      const { v, strip } = this.tracks[device];
      v[param] = value;
      return this.setStrip(strip, param, value, when);
    }
    if (device === "drums") {
      const [drum, name] = param.split(".");
      if (drum === "kit") return Object.values(this.kitBus).forEach(part => this.setStrip(part, name, value, when));
      this.kit[drum].v[name] = value;
      return this.setStrip(this.kit[drum].strip, name, value, when);
    }
    const slot = ["midi", "midi2", "midi3", "midi4"].indexOf(device), { v, strip } = this.synths[slot];
    v[param] = value;
    this.setStrip(strip, param, value, when);
    for (const voice of this.voices.values()) if (voice.slot === slot) voice.live[param]?.(value, when);
  }

  setStrip(strip, param, value, when) {
    if (param === "level") glide(strip.level.gain, loudness(value), when);
    else if (param === "pan") glide(strip.pan.pan, value, when);
    else if (param === "delay" || param === "reverb") glide(strip[param].gain, value, when);
    else if (param === "hp" && strip.hp) glide(strip.hp.frequency, value, when, 0.03);
    else if (param === "lp" && strip.lp) glide(strip.lp.frequency, value, when, 0.03);
    else if (param === "reso" && strip.lp) glide(strip.lp.Q, value, when, 0.03);
    else if (param === "drive" && strip.drive) strip.drive.curve = value > 0 ? driveCurve(value) : null;
    else if (param === "crush" && strip.crush) strip.crush.curve = value > 0 ? crushCurve(value) : null;
    else if (param === "chorus" && strip.chorus) {
      glide(strip.chorus.wet.gain, value, when);
      glide(strip.chorus.dry.gain, 1 - value * 0.3, when);
    } else if (param === "crate" && strip.chorus) glide(strip.chorus.lfo.frequency, value, when);
    else if (param === "cdepth" && strip.chorus) strip.chorus.depths.forEach((depth, side) => glide(depth.gain, (side ? -1 : 1) * value * 0.006, when));
  }

  // ---------------------------------------------------------------- events
  play([time, kind, slot, channel, a, b, , , extra]) {
    const when = this.at(time), key = `${slot}:${channel}:${a}`;
    if (kind === "hit") {
      if (slot === 4) this.smpHit(a, b / 127, when, extra);
      else if (slot === 5) this.brkHit(a, b / 127, when, extra);
    } else if (kind === "on") {
      if (channel === 9) return this.drum(a, b / 127, when);
      this.release(key, when);
      this.voices.set(key, this.voice(slot, a, b / 127, when));
      if (this.voices.size > MAX_VOICES) this.release(this.voices.keys().next().value, when);
    } else if (kind === "off") {
      this.release(key, when);
    } else if (kind === "cc") {
      this.control(this.synths[slot].strip, a, b / 127, when);
    } else if (kind === "bend") {
      this.bend(slot, a * 200, when);
    } else if (kind === "panic") {
      for (const k of [...this.voices.keys()]) this.release(k, this.ctx.currentTime, 0.03);
      for (const hit of this.hits) this.stopHit(hit, this.ctx.currentTime);
      this.hits = [];
    }
  }

  silence(slot) {                          // this output plays something else from now on
    for (const [key, voice] of [...this.voices]) if (voice.slot === slot) this.release(key, this.ctx.currentTime, 0.05);
  }

  control(strip, number, value, when) {
    if (number === 74) glide(strip.filter.frequency, 130 * 2 ** (value * 7.2), when, 0.03);
    else if (number === 7 || number === 11) glide(strip.volume.gain, value ** 1.6, when);
    else if (number === 10) glide(strip.pan.pan, value * 2 - 1, when);
    else if (number === 91) glide(strip.reverb.gain, value, when);
    else if (number === 94) glide(strip.delay.gain, value, when);
  }

  bend(slot, cents, when) {
    this.synths[slot].strip.bend = cents;
    for (const voice of this.voices.values()) if (voice.slot === slot) voice.retune(when);
  }

  release(key, when, seconds) {
    const voice = this.voices.get(key);
    if (!voice) return;
    this.voices.delete(key);
    const v = this.synths[voice.slot].v, time = seconds ?? v.release;
    voice.off.gain.setValueAtTime(1, when);
    voice.off.gain.setTargetAtTime(0, when, time / 4);
    if (v.env && seconds === undefined) {    // the filter envelope's release
      const detune = voice.filter.detune;
      if (detune.cancelAndHoldAtTime) detune.cancelAndHoldAtTime(when); else detune.cancelScheduledValues(when);
      detune.setTargetAtTime(0, when, (v.frelease ?? 0.2) / 4);
    }
    for (const source of voice.sources) source.stop(when + time * 1.8);
  }

  /* Try an effect: a short, dry chord into the delay or the reverb. */
  ping(device, when) {
    const out = this.ctx.createGain();
    out.connect(this.master);
    if (this[device]?.input) out.connect(this[device].input);
    for (const note of [57, 64, 69]) {
      const o = new OscillatorNode(this.ctx, { type: "triangle", frequency: 440 * semitones(note - 69) }), amp = this.ctx.createGain();
      amp.gain.setValueAtTime(0.22, when);
      amp.gain.setTargetAtTime(0, when + 0.05, 0.05);
      o.connect(amp).connect(out);
      o.start(when);
      o.stop(when + 0.5);
    }
  }

  // ---------------------------------------------------------------- one synth note
  /*  oscillators (Analog, FM, Organ or Sampler) -> high-pass -> low-pass (filter envelope) -> amp envelope -> off -> strip
      `off` is 1 while the note is held and goes to 0 at the note-off, so a note-off can be
      planned without knowing how far the envelope got.
      voice.live[param](value, when) = what that parameter does to a note that is sounding. */
  voice(slot, note, velocity, when) {
    const ctx = this.ctx, { v, strip } = this.synths[slot];
    const pitch = 440 * semitones(note - 69), power = velocity ** 1.4;
    const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: v.hp ?? 20, Q: 0.7 });
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", Q: v.reso });
    const amp = ctx.createGain(), off = ctx.createGain();
    const cutoff = () => Math.min(18000, Math.max(30, v.lp * (pitch / C4) ** v.follow));
    filter.frequency.value = cutoff();
    if (v.env) {                           // the filter envelope: an ADSR on the low-pass, Amount octaves deep
      const depth = v.env * 1200, attack = v.fattack ?? 0.001;
      filter.detune.setValueAtTime(0, when);
      filter.detune.linearRampToValueAtTime(depth, when + attack);
      filter.detune.setTargetAtTime(depth * (v.fsustain ?? 0), when + attack, v.envtime);
    }
    amp.gain.setValueAtTime(0, when);      // the amp envelope
    amp.gain.linearRampToValueAtTime(power, when + v.attack);
    amp.gain.setTargetAtTime(power * v.sustain, when + v.attack, v.decay / 2);
    hp.connect(filter).connect(amp).connect(off).connect(strip.input);

    const voice = { slot, off, filter, sources: [], tuned: [], live: {
      lp: (_, t) => glide(filter.frequency, cutoff(), t),
      follow: (_, t) => glide(filter.frequency, cutoff(), t),
      reso: (value, t) => glide(filter.Q, value, t),
      hp: (value, t) => glide(hp.frequency, value, t),
    } };
    // cents(): how far this oscillator is from the note, asked again when a knob turns
    const osc = (type, frequency, cents = () => 0) => {
      const o = new OscillatorNode(ctx, { type, frequency: Math.min(20000, frequency), detune: strip.bend + cents() });
      voice.sources.push(o);
      voice.tuned.push([o, cents]);
      return o;
    };
    voice.retune = t => { for (const [o, cents] of voice.tuned) glide(o.detune, strip.bend + cents(), t, 0.01); };
    // a source with its own level; a knob can change it later
    const add = (source, param, level) => {
      const gain = new GainNode(ctx, { gain: level() });
      source.connect(gain).connect(hp);
      const before = voice.live[param];
      voice.live[param] = (value, t) => { before?.(value, t); glide(gain.gain, level(), t); };
    };
    this[{ Analog: "analog", FM: "fm", Organ: "organ", Sampler: "sampler" }[v.engine]](voice, v, pitch, when, osc, add, hp, velocity);

    if (v.vibrato) {
      const lfo = new OscillatorNode(ctx, { frequency: v.vibspeed }), depth = ctx.createGain();
      depth.gain.setValueAtTime(0, when);
      depth.gain.linearRampToValueAtTime(v.vibrato, when + 0.7);
      lfo.connect(depth);
      for (const [o] of voice.tuned) depth.connect(o.detune);
      voice.sources.push(lfo);
      voice.live.vibspeed = (value, t) => glide(lfo.frequency, value, t);
    }
    for (const source of voice.sources) {
      if ("startAt" in source) source.start(when, source.startAt); else source.start(when);
    }
    return voice;
  }

  analog(voice, v, pitch, when, osc, add) {
    const shape = wave => wave === "saw" ? "sawtooth" : wave;
    const even = { sine: 1.5, triangle: 1.5, saw: 0.8, square: 0.65 };         // equally loud waves
    const quarter = Math.PI / 2;
    add(osc(shape(v.wave1), pitch, () => -v.detune), "mix", () => Math.cos(v.mix * quarter) * even[v.wave1] * 0.7);
    add(osc(shape(v.wave2), pitch, () => v.detune + v.pitch2 * 100), "mix", () => Math.sin(v.mix * quarter) * even[v.wave2] * 0.7);
    if (v.sub) add(osc("sine", pitch / 2), "sub", () => v.sub * 0.9);
    if (v.noise) {
      const noise = new AudioBufferSourceNode(this.ctx, { buffer: this.noise, loop: true });
      voice.sources.push(noise);
      add(noise, "noise", () => v.noise);
    }
    voice.live.detune = voice.live.pitch2 = (_, t) => voice.retune(t);
  }

  fm(voice, v, pitch, when, osc, add, filter, velocity) {      // two pairs: the body, and the short "tine"
    const pair = (ratio, amount, fade, out, floor) => {
      const carrier = osc("sine", pitch), modulator = osc("sine", pitch * ratio), depth = this.ctx.createGain();
      depth.gain.setValueAtTime(pitch * amount * (0.35 + velocity * 0.8), when);
      depth.gain.setTargetAtTime(pitch * amount * floor, when, fade);
      modulator.connect(depth).connect(carrier.frequency);
      carrier.connect(out).connect(filter);
      return modulator;
    };
    const body = pair(v.ratio, v.fm, v.fmtime, new GainNode(this.ctx, { gain: 0.95 }), 0.12);
    voice.live.ratio = (value, t) => glide(body.frequency, Math.min(20000, pitch * value), t);
    if (v.tine) {
      const ting = this.ctx.createGain();
      ting.gain.setValueAtTime(v.tine, when);
      ting.gain.setTargetAtTime(0, when, 0.25);
      pair(14, 0.35, 0.06, ting, 0.05);
    }
  }

  organ(voice, v, pitch, when, osc, add) {
    for (const [param, ratio] of [["bar16", 0.5], ["bar8", 1], ["bar4", 2], ["bar3", 3], ["bar2", 4]]) {
      if (v[param] || param === "bar8") add(osc("sine", pitch * ratio), param, () => v[param] * 0.75);
    }
  }

  sampler(voice, v, pitch, when, osc, add) {
    const sample = this.file(v.folder, v.sample);
    if (!sample) {
      this.missing(v.folder, "synth");
      return add(osc("triangle", pitch), "sample", () => 0.6);
    }
    const note = 69 + 12 * Math.log2(pitch / 440), length = sample.buffer.duration;
    const rate = () => semitones(note - v.root) * (sample.fix ?? 1);
    const source = new AudioBufferSourceNode(this.ctx, {
      buffer: sample.buffer, playbackRate: rate(), detune: this.synths[voice.slot].strip.bend,
      loop: v.loop === "On", loopStart: v.start * length, loopEnd: length,
    });
    source.startAt = v.start * length;
    voice.sources.push(source);
    voice.tuned.push([source, () => 0]);   // bend and vibrato
    add(source, "sample", () => sample.gain * 2);
    voice.live.root = (_, t) => glide(source.playbackRate, rate(), t);
    voice.live.loop = value => { source.loop = value === "On"; };
  }

  // ---------------------------------------------------------------- smp and brk
  /* One hit: env is its envelope, sources stop at the end. Choke: the new hit stops the last one. */
  startHit(track, env, sources, when, end) {
    const hit = { env, sources, end: when + end };
    if (this.tracks[track].v.choke === "On") this.stopHit(this.last[track], when);
    this.last[track] = hit;
    const now = this.ctx.currentTime;
    this.hits = this.hits.filter(h => h.end > now);
    this.hits.push(hit);
  }

  stopHit(hit, when) {
    if (!hit || hit.end <= when) return;
    const gain = hit.env.gain;
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(when); else gain.cancelScheduledValues(when);
    gain.setTargetAtTime(0, when, 0.004);
    for (const source of hit.sources) source.stop(when + 0.03);
    hit.end = when;
  }

  /* smp(number): a sample of the folder, by number (wraps around) or by part of its name. */
  smpHit(number, velocity, when, { pitch = 0, reverse = false, seconds = 0 } = {}) {
    const ctx = this.ctx, { v, strip } = this.tracks.smp, kit = this.kits.get(v.folder);
    if (!kit?.length) return this.missing(v.folder, "folder");
    let sample;
    if (typeof number === "string") {
      const wanted = number.toLowerCase();
      sample = kit.find(s => s.name.toLowerCase() === wanted) ?? kit.find(s => s.name.toLowerCase().includes(wanted));
      if (!sample) return this.missing(`${v.folder}: ${number}`, "name");
    } else sample = kit[mod(Math.round(number), kit.length)];
    const back = (v.reverse === "On") !== Boolean(reverse);
    const buffer = back ? reversed(sample) : sample.buffer, length = buffer.duration;
    const rate = semitones(v.pitch + pitch), from = Math.min(v.start, 0.95) * length;
    const grains = v.grains === "On";
    let end = Math.min(30, (length - from) / rate * (grains ? v.stretch : 1));
    const env = ctx.createGain(), power = velocity ** 1.3 * this.kitGain.get(v.folder) * 0.9;
    const attack = Math.min(v.attack, end / 2);
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(power, when + attack);
    if (v.decay < end) {
      env.gain.setTargetAtTime(0, when + Math.max(attack, v.decay * 0.7), v.decay * 0.08);
      end = Math.max(attack, v.decay * 0.7) + v.decay * 0.6;
    }
    if (seconds && seconds < end) {
      env.gain.setTargetAtTime(0, when + Math.max(attack, seconds), 0.006);
      end = Math.max(attack, seconds) + 0.04;
    }
    env.connect(strip.input);
    let sources;
    if (grains) sources = this.grains(buffer, from, rate, v, when, end, env);
    else {
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
      source.connect(env);
      source.start(when, from);
      source.stop(when + end + 0.02);
      sources = [source];
    }
    this.startHit("smp", env, sources, when, end);
  }

  /* The sample as a cloud of grains: the place they come from moves through the sample `stretch`
     times slower than it would play, each grain at the normal speed (so the pitch stays). */
  grains(buffer, from, rate, v, when, end, out) {
    const ctx = this.ctx, length = buffer.duration, gap = 1 / v.density;
    const count = Math.min(800, Math.ceil(end / gap)), level = 1 / Math.sqrt(Math.max(1, v.size / gap));
    const speed = rate / v.stretch, sources = [];
    for (let k = 0; k < count; k++) {
      const t = k * gap + (k ? (Math.random() - 0.5) * gap * 0.3 : 0);
      const place = from + t * speed + (Math.random() * 2 - 1) * v.spray * Math.max(0.03, length * 0.3);
      const at = Math.max(0, Math.min(length - 0.004, place));
      const grainRate = rate * semitones((Math.random() * 2 - 1) * v.spread);
      const size = Math.min(v.size, (length - at) / grainRate, end - t);
      if (size < 0.003) continue;
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: grainRate }), amp = ctx.createGain();
      amp.gain.setValueAtTime(0, when + t);
      amp.gain.linearRampToValueAtTime(level, when + t + size / 2);
      amp.gain.linearRampToValueAtTime(0, when + t + size);
      source.connect(amp).connect(out);
      source.start(when + t, at);
      source.stop(when + t + size + 0.01);
      sources.push(source);
    }
    return sources;
  }

  /* brk(number): a slice of the loop, by number (wraps around). Fit: the loop lasts `beats` beats
     at the tempo, so slices of a grid fit the steps. */
  brkHit(number, velocity, when, { pitch = 0, reverse = false, seconds = 0 } = {}) {
    const ctx = this.ctx, { v, strip } = this.tracks.brk, loop = this.file(v.folder, v.loop);
    if (!loop) return this.missing(v.folder, "loop");
    const cuts = this.cuts(loop, this.sliceCount(loop, v), v.mode), length = loop.buffer.duration;
    const [a, b] = cuts[mod(Math.round(Number(number) || 0), cuts.length)];
    const rate = this.loopRate(loop, v) * semitones(v.pitch + pitch);
    const back = (v.reverse === "On") !== Boolean(reverse);
    let end = (b - a) * Math.max(0.05, v.gate) / rate;
    if (seconds) end = Math.min(end, seconds);
    const env = ctx.createGain(), power = velocity ** 1.3 * loop.gain * 0.9;
    const attack = Math.min(v.attack, end / 3), fade = Math.min(0.006, end / 4);
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(power, when + attack);
    env.gain.setValueAtTime(power, when + end - fade);
    env.gain.linearRampToValueAtTime(0, when + end);
    const source = new AudioBufferSourceNode(ctx, { buffer: back ? reversed(loop) : loop.buffer, playbackRate: rate });
    source.connect(env).connect(strip.input);
    source.start(when, back ? length - b : a);
    source.stop(when + end + 0.01);
    this.startHit("brk", env, [source], when, end);
  }

  beatsOf(loop, v) { return v.beats || (loop.beats ??= guessBeats(loop.name, loop.buffer.duration)); }

  loopRate(loop, v) { return v.fit === "On" ? loop.buffer.duration / (this.beatsOf(loop, v) * 60 / this.tempo) : 1; }

  sliceCount(loop, v) { return v.slices || Math.min(256, this.beatsOf(loop, v) * 4); }     // auto: one per 16th

  /* Where the slices of a loop are: [[start, end] in seconds, ...]. Grid: equal parts.
     Transients: at the strongest hits, as many as asked (fewer if it has fewer), the first at 0. */
  cuts(loop, count, mode) {
    const key = `${mode}:${count}`;
    if (!loop) return [];
    loop.cuts ??= new Map();
    if (!loop.cuts.has(key)) {
      const length = loop.buffer.duration;
      let starts;
      if (mode === "Transients") {
        loop.onsets ??= findOnsets(loop.buffer);
        starts = [0, ...loop.onsets.filter(t => t > 0.03).slice(0, count - 1)].sort((x, y) => x - y);
      } else starts = Array.from({ length: count }, (_, i) => i * length / count);
      loop.cuts.set(key, starts.map((start, i) => [start, starts[i + 1] ?? length]));
    }
    return loop.cuts.get(key);
  }

  // ---------------------------------------------------------------- drums
  hit(strip, when, seconds, level, source, ...chain) {    // source -> chain -> a gain that fades out
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(level, when);
    amp.gain.exponentialRampToValueAtTime(Math.max(1e-6, level * 0.001), when + seconds);
    [source, ...chain, amp].reduce((from, to) => from.connect(to));
    amp.connect(strip.filter);
    source.start(when, source.buffer ? Math.random() * 0.5 : undefined);
    source.stop(when + seconds + 0.02);
    return amp;
  }

  drum(note, velocity, when) {
    const ctx = this.ctx, id = this.drumOf[note] ?? "perc", { v, strip } = this.kit[id];
    const power = velocity ** 1.3 * 2, tune = semitones(v.tune), bright = 2 ** ((v.tone - 0.5) * 3);
    if (power <= 0) return;
    if (v.folder && v.folder !== "synth") {
      const sample = this.file(v.folder, v.sample);
      if (sample) return this.sampleHit(id, note, sample, v, power * this.kitGain.get(v.folder), tune, when, strip);
      this.missing(v.folder, "drum");
    }
    const { decay, punch = 0, snap = 0.5 } = v;
    const noise = () => new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true });
    const pass = (type, frequency, Q = 0.7) => new BiquadFilterNode(ctx, { type, frequency: Math.min(18000, frequency * tune * bright), Q });
    const fall = (type, pitch, times, seconds) => {        // a tone that starts higher and falls quickly
      const o = new OscillatorNode(ctx, { type });
      o.frequency.setValueAtTime(pitch * tune * (1 + punch * times), when);
      o.frequency.exponentialRampToValueAtTime(pitch * tune, when + seconds);
      return o;
    };
    const hit = (...args) => this.hit(strip, ...args);

    if (id === "bd") {
      hit(when, decay, power * 0.95, fall("sine", 46, 4.74, 0.09));
      hit(when, 0.018, power * 0.5 * snap, noise(), pass("lowpass", 3500));
      if (v.tone > 0.5) hit(when, decay * 0.5, power * (v.tone - 0.5) * 0.7, fall("triangle", 92, 3, 0.06));
    } else if (id === "sn") {
      hit(when, decay * 0.7, power * 0.8 * (1 - snap), fall("triangle", 165, 0.9, 0.05));
      hit(when, decay, power * 0.84 * snap, noise(), pass("highpass", 1500), pass("peaking", 4200, 1));
    } else if (id === "rim") {
      hit(when, decay, power * 0.5, fall("square", 1500, 0, 0.02), pass("bandpass", 1800, 3));
    } else if (id === "cp") {
      const gap = 0.004 + snap * 0.014;
      for (const n of [0, 1, 2]) hit(when + n * gap, 0.03, power * 0.9, noise(), pass("bandpass", 1400, 1.4));
      hit(when + 3 * gap, decay, power * 0.85, noise(), pass("bandpass", 1300, 1.1));
    } else if (id === "hh" || id === "oh") {
      this.choke(when);
      const amp = hit(when, decay, power * 0.38, noise(), pass("highpass", 7800), pass("peaking", 10500, 2));
      this.openHat = id === "oh" ? amp : null;
    } else if (id === "tom") {
      const pitch = 75 * 2 ** ((note - 41) / 9);
      hit(when, decay, power * 0.6, fall("sine", pitch, 1.4, 0.08));
      hit(when, 0.02, power * 0.2 * snap, noise(), pass("lowpass", 3000));
    } else if (id === "cy") {
      hit(when, decay, power * 0.3, noise(), pass("highpass", 4800));
    } else if (id === "ride") {
      hit(when, decay, power * 0.26 * snap, noise(), pass("highpass", 8500));
      hit(when, decay * 0.55, power * 0.07, fall("square", 3280, 0, 0.2), pass("bandpass", 5200, 2));
    } else {
      hit(when, decay, power * 0.3, fall("triangle", 700, 0.6, 0.03));
    }
  }

  choke(when) {                            // a new hat stops the open one
    if (!this.openHat) return;
    this.openHat.gain.cancelScheduledValues(when);
    this.openHat.gain.setTargetAtTime(0, when, 0.008);
    this.openHat = null;
  }

  /* A drum that plays a recording: tune = speed, decay fades it out, tone = darker or brighter. */
  sampleHit(id, note, sample, v, power, tune, when, strip) {
    const ctx = this.ctx, rate = tune * (id === "tom" ? 2 ** ((note - 45) / 9) : 1);
    const source = new AudioBufferSourceNode(ctx, { buffer: sample.buffer, playbackRate: rate });
    const dark = new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.5, frequency: Math.min(20000, 300 * 66 ** Math.min(1, v.tone * 2)) });
    const bright = new BiquadFilterNode(ctx, { type: "highshelf", frequency: 5000, gain: Math.max(0, v.tone - 0.5) * 24 });
    const amp = ctx.createGain(), length = sample.buffer.duration / rate;
    amp.gain.setValueAtTime(power * 0.9, when);
    let end = length;
    if (v.decay < length) {
      amp.gain.setTargetAtTime(0, when + v.decay * 0.7, v.decay * 0.06);
      end = v.decay * 1.1;
    }
    source.connect(dark).connect(bright).connect(amp).connect(strip.filter);
    source.start(when);
    source.stop(when + end + 0.02);
    if (id === "hh" || id === "oh") {
      this.choke(when);
      if (id === "oh") this.openHat = amp;
    }
  }
}

/* The built-in samples, made here so the page needs no files: a plucked string, a bell, and a
   choir "ah" that loops without a click. All three play C4 at root 60. */
function makeSamples(ctx) {
  const rate = 44100, C4 = 261.63;
  const make = (seconds, fill) => {
    const buffer = ctx.createBuffer(1, Math.round(seconds * rate), rate);
    fill(buffer.getChannelData(0));
    return { buffer };
  };
  const string = make(3, data => {           // Karplus-Strong: noise in a delay line that averages itself
    const period = 168;
    let soft = 0;
    for (let i = 0; i <= period; i++) { soft += (Math.random() * 2 - 1 - soft) * 0.6; data[i] = soft; }
    for (let i = period + 1; i < data.length; i++) data[i] = (data[i - period] + data[i - period - 1]) * 0.4985;
    for (let i = 0; i < 40; i++) data[i] *= i / 40;
  });
  string.fix = C4 / (rate / 168.5);
  const bell = make(5, data => {              // partials of a church bell: ratio, level, seconds
    const partials = [[0.5, 1, 4], [1, 0.8, 3], [1.183, 0.6, 2.2], [1.506, 0.5, 1.6], [2, 0.45, 1.2],
      [2.514, 0.3, 0.9], [2.662, 0.3, 0.8], [3.011, 0.2, 0.6], [4.166, 0.15, 0.4], [5.433, 0.1, 0.25]];
    for (const [ratio, level, seconds] of partials) {
      const step = 2 * Math.PI * C4 * ratio / rate, fade = Math.exp(-6.9 / (seconds * rate));
      let amp = level;
      for (let i = 0; i < data.length; i++, amp *= fade) data[i] += Math.sin(i * step) * amp * Math.min(1, i / 88);
    }
  });
  bell.fix = 1;
  const choir = make(1, data => {             // three voices, each a whole number of cycles in 1 s: loops clean
    const size = 2048, table = new Float32Array(size + 1);
    const formant = hz => Math.exp(-(((hz - 700) / 130) ** 2)) + 0.5 * Math.exp(-(((hz - 1220) / 140) ** 2)) + 0.25 * Math.exp(-(((hz - 2600) / 180) ** 2));
    for (let h = 1; h * 262 < 5000; h++) {
      const level = (formant(h * 262) + 0.08) / h ** 0.6, phase = Math.random() * 2 * Math.PI;
      for (let i = 0; i <= size; i++) table[i] += Math.sin(2 * Math.PI * h * i / size + phase) * level;
    }
    for (const [cycles, offset] of [[261, 0], [262, 0.31], [263, 0.67]]) {
      for (let i = 0; i < data.length; i++) {
        const at = ((i * cycles / data.length + offset) % 1) * size, j = Math.floor(at);
        data[i] += (table[j] + (table[j + 1] - table[j]) * (at - j)) / 3;
      }
    }
  });
  choir.fix = C4 / 262;
  return [["0 String", string.buffer, string.fix], ["1 Bell", bell.buffer, bell.fix], ["2 Choir", choir.buffer, choir.fix]];
}

const OUTPUT_NAMES = ["midi", "midi2", "midi3", "midi4"];

const gainFor = peak => peak ? Math.min(16, 1 / peak) : 1;

function peakOf(buffer) {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    for (const x of buffer.getChannelData(c)) if (Math.abs(x) > peak) peak = Math.abs(x);
  }
  return peak;
}

/* The same recording backwards, made once. */
function reversed(item) {
  if (!item.backwards) {
    const { buffer } = item, copy = new AudioBuffer({ length: buffer.length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
    for (let c = 0; c < buffer.numberOfChannels; c++) copy.getChannelData(c).set(buffer.getChannelData(c).slice().reverse());
    item.backwards = copy;
  }
  return item.backwards;
}

const driveCurve = amount => {             // soft clipping: warmer, then dirtier
  const k = 1 + 40 * amount ** 2;
  return Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(k * (i / 1024 - 1)) / Math.tanh(k));
};

const crushCurve = amount => {             // fewer bits: 16 at 0, 3 at 1
  const steps = 2 ** (16 - 13 * amount - 1);
  return Float32Array.from({ length: 32769 }, (_, i) => Math.round((i / 16384 - 1) * steps) / steps);
};

/* How many beats a loop is, from its length: a tempo in the file name ("amen 136.wav",
   "think_96bpm"), else the number of beats that gives a tempo of 80 to 160 (most breaks). */
function guessBeats(name, seconds) {
  const tempos = [...name.matchAll(/(?:^|[^\d.])(\d{2,3}(?:\.\d+)?)\s*(bpm)?(?![\d])/gi)]
    .map(m => [+m[1], Boolean(m[2])]).filter(([bpm]) => bpm >= 60 && bpm <= 200);
  const named = tempos.find(([, said]) => said) ?? tempos.at(-1);
  if (named) return Math.max(1, Math.round(seconds * named[0] / 60));
  for (const beats of [1, 2, 4, 8, 16, 32, 64]) if (beats * 60 / seconds >= 80 && beats * 60 / seconds < 160) return beats;
  return Math.max(1, Math.round(seconds * 2));
}

/* The hits in a loop, strongest first, in seconds. A hit is a sudden rise of the energy of the
   high frequencies (the difference between samples), measured every 3 ms. */
function findOnsets(buffer) {
  const rate = buffer.sampleRate, hop = Math.round(rate * 0.003), size = buffer.length;
  const mono = new Float32Array(size);
  for (let c = 0; c < buffer.numberOfChannels; c++) buffer.getChannelData(c).forEach((x, i) => { mono[i] += x; });
  const frames = Math.floor(size / hop), energy = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = Math.max(1, f * hop - hop); i < Math.min(size, f * hop + hop); i++) {
      const d = mono[i] - mono[i - 1];
      sum += d * d + mono[i] * mono[i] * 0.05;
    }
    energy[f] = Math.sqrt(sum / (2 * hop));
  }
  const rise = energy.map((e, f) => Math.max(0, e - Math.max(energy[f - 1] ?? 0, energy[f - 2] ?? 0, energy[f - 3] ?? 0)));
  let top = 0;
  for (const r of rise) top = Math.max(top, r);
  const peaks = [];
  for (let f = 1; f < frames; f++) {
    if (rise[f] < top * 0.05) continue;      // weaker: an echo or the tail of a hit, not a hit
    let biggest = true;
    for (let g = Math.max(0, f - 8); g <= Math.min(frames - 1, f + 8); g++) if (rise[g] > rise[f] || (rise[g] === rise[f] && g < f)) biggest = false;
    if (biggest) peaks.push([f, rise[f]]);
  }
  peaks.sort((a, b) => b[1] - a[1]);
  const chosen = [];                       // at least 45 ms apart
  for (const [f] of peaks) if (chosen.every(g => Math.abs(g - f) * hop / rate > 0.045)) chosen.push(f);
  return chosen.map(f => Math.max(0, ((f - 1) * hop) / rate - 0.0015));
}

