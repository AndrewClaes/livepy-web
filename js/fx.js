/*
  fx.js  -  the two AUX effects: a tempo delay and an impulse response reverb
  ============================================================================
  Both work like the aux sends of a mixer: every output and every drum has a "To delay" and a
  "To reverb" amount, and only the effect comes out here. The delay can also go into the reverb.

  Both have:  input (connect sends to it), set(param, value, when), with real values (Hz, 0 to 1): Sound.set
  has already converted them from 0 to 127.
*/
const glide = (param, value, when, time = 0.02) => param.setTargetAtTime(value, when, time);
const loudness = level => level * level;               // a level knob feels even this way

class DelayFx {
  /*  input -> high-pass -+-> left  delay -> low-pass -> loop cut -> saturation -> latency -+-> out left
                        +-> right delay -> ...                                        +-> out right
      Feedback goes back to the same side (straight) and to the other side (cross). The right side
      can have its own time (Right time = a part of Time), so with Cross the echoes fall in a pattern.
      Tape: wow and flutter move the delay time; saturation is a soft clip inside the loop; Slide is how
      slowly a new time arrives, so the pitch sweeps like a tape machine changing speed.
      Pitch: part of the feedback goes through a pitch shifter, so every repeat goes up or down.
        The shifter is two short delay lines whose times run like a saw (a falling time plays higher),
        each faded in and out so the jump back is never heard (the "Doppler" shifter: no AudioWorklet,
        cheap). It delays by WINDOW / 2 on average, so the straight feedback gets that delay too
        (latency), and the delay itself is that much shorter: the echoes stay on the beat.
      Timing: a loop of Web Audio nodes takes one block (128 samples) longer than its delays add up to,
      so the output gets one block more latency than the feedback, and the delay is a block shorter.
      Measured offline (tools in HANDOVER.md): the echoes land within 0.1 ms of the beat. */
  static WINDOW = 0.05;                                  // the shifter's delay range, in seconds
  static LATENCY = DelayFx.WINDOW / 2 + 0.003;           // its average delay (never under one block)

  constructor(ctx, out, reverbIn) {
    this.ctx = ctx;
    this.bpm = 120;
    this.input = ctx.createGain();
    this.hp = new BiquadFilterNode(ctx, { type: "highpass", Q: 0.5 });
    this.level = ctx.createGain();
    this.toReverb = ctx.createGain();
    this.input.connect(this.hp);
    this.level.connect(out);
    out.connect(this.toReverb).connect(reverbIn);       // out is the delay's fader: muted, it feeds nothing

    const curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * 1.5) / 1.5);
    this.block = 128 / ctx.sampleRate;                   // what a feedback loop adds by itself
    const shifter = this.makeShifter();
    this.sides = [-1, 1].map(side => {
      const s = {
        entry: ctx.createGain(), delay: ctx.createDelay(8),
        lp: new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.4 }),
        loopcut: new BiquadFilterNode(ctx, { type: "highpass", Q: 0.5 }),   // each repeat a little thinner
        drive: ctx.createGain(), clip: new WaveShaperNode(ctx, { curve }), makeup: ctx.createGain(),   // no oversampling: it delays
        latency: new DelayNode(ctx, { maxDelayTime: 0.2, delayTime: DelayFx.LATENCY }),
        outLatency: new DelayNode(ctx, { maxDelayTime: 0.2, delayTime: DelayFx.LATENCY + this.block }),
        dry: ctx.createGain(), wet: new GainNode(ctx, { gain: 0 }), loop: ctx.createGain(),
        straight: ctx.createGain(), cross: ctx.createGain(), pan: ctx.createStereoPanner(), out: ctx.createGain(),
        wow: new GainNode(ctx, { gain: 0 }), flutter: new GainNode(ctx, { gain: 0 }), side,
      };
      this.hp.connect(s.entry).connect(s.delay).connect(s.lp).connect(s.loopcut)
        .connect(s.drive).connect(s.clip).connect(s.makeup).connect(s.latency).connect(s.dry).connect(s.loop);
      s.makeup.connect(s.outLatency).connect(s.out).connect(s.pan).connect(this.level);
      for (const line of shifter.lines) {                  // the pitch shifter, fed before the latency
        const d = new DelayNode(ctx, { maxDelayTime: 0.2, delayTime: 0 }), fade = new GainNode(ctx, { gain: 0 });
        line.time.connect(d.delayTime);
        line.fade.connect(fade.gain);
        s.makeup.connect(d).connect(fade).connect(s.wet);
        (s.lines ??= []).push(d);
      }
      s.wet.connect(s.loop);
      s.wow.connect(s.delay.delayTime);
      s.flutter.connect(s.delay.delayTime);
      return s;
    });
    const [left, right] = this.sides;
    for (const [from, to] of [[left, right], [right, left]]) {
      from.loop.connect(from.straight).connect(from.delay);
      from.loop.connect(from.cross).connect(to.delay);
    }
    const wow = new OscillatorNode(ctx, { frequency: 0.7 }), flutter = new OscillatorNode(ctx, { frequency: 6.3 });
    for (const s of this.sides) { wow.connect(s.wow); flutter.connect(s.flutter); }
    wow.start();
    flutter.start();
    this.shifter = shifter;
    this.v = { time: 0.1875, ratio: 1, feedback: 0.45, cross: 0.7, pingpong: 0.7, width: 0.7, slide: 0.04, pitch: 0, shift: 0 };
    this.setPitch(ctx.currentTime);
  }

  /* Two saw waves (the delay times) and two fades, half a turn apart, shared by both sides. */
  makeShifter() {
    const ctx = this.ctx, size = 2048, rate = ctx.sampleRate;
    const buffer = shape => {
      const b = ctx.createBuffer(1, size, rate), data = b.getChannelData(0);
      for (let i = 0; i < size; i++) data[i] = shape(i / size);
      return b;
    };
    const saw = buffer(x => x), fade = buffer(x => Math.sin(Math.PI * x) ** 2);   // the fade is 0 where the saw jumps back
    const when = ctx.currentTime + 0.05, sources = [];
    const lines = [0, 0.5].map(start => {
      const source = b => {
        const node = new AudioBufferSourceNode(ctx, { buffer: b, loop: true, playbackRate: 0 });
        node.start(when, start * b.duration);
        sources.push(node);
        return node;
      };
      const time = new GainNode(ctx), base = new ConstantSourceNode(ctx, { offset: 0 });
      source(saw).connect(time);
      base.start(when);
      const sum = new GainNode(ctx);
      time.connect(sum);
      base.connect(sum);
      return { time: sum, depth: time, base, fade: source(fade) };
    });
    return { lines, sources, duration: size / rate };
  }

  set(param, value, when) {
    this.v[param] = value;
    if (param === "time" || param === "ratio") this.setTime(when);
    else if (["feedback", "cross", "pingpong", "width", "drive"].includes(param)) {
      const { feedback = 0.45, cross = 0.7, pingpong = 0.7, width = 0.7, drive = 0 } = this.v;
      const gain = 1 + 4 * drive * drive;                // saturation: the clip starts earlier ...
      for (const s of this.sides) { glide(s.drive.gain, gain, when); glide(s.makeup.gain, 1 / gain, when); }   // ... quiet echoes stay as they were
      const [, right] = this.sides;
      glide(right.entry.gain, 1 - pingpong, when);       // ping-pong: the first echo only on the left
      for (const s of this.sides) {
        glide(s.straight.gain, feedback * (1 - cross), when);
        glide(s.cross.gain, feedback * cross, when);
        glide(s.pan.pan, s.side * width, when);
        glide(s.out.gain, Math.sqrt(gain) / (2 - pingpong), when);   // what the clip takes off, partly back
      }
    } else if (param === "lp") this.sides.forEach(s => glide(s.lp.frequency, value, when));
    else if (param === "wobble") this.sides.forEach(s => glide(s.wow.gain, s.side * value * 0.003, when));
    else if (param === "flutter") this.sides.forEach(s => glide(s.flutter.gain, s.side * value * 0.0004, when));
    else if (param === "hp") {
      glide(this.hp.frequency, value, when);
      this.sides.forEach(s => glide(s.loopcut.frequency, value * 0.5, when));
    } else if (param === "pitch" || param === "shift") this.setPitch(when);
    else if (param === "reverb") glide(this.toReverb.gain, value, when);
    else if (param === "level") glide(this.level.gain, loudness(value) * 1.6, when);
  }

  /* pitch: semitones per repeat. shift: how much of the feedback goes through the shifter. */
  setPitch(when) {
    const { pitch = 0, shift = 0 } = this.v, ratio = 2 ** (pitch / 12), W = DelayFx.WINDOW;
    const rate = Math.abs(ratio - 1) / W * this.shifter.duration;   // saw turns per second, as a playback rate
    for (const node of this.shifter.sources) node.playbackRate.setValueAtTime(rate, when);
    for (const line of this.shifter.lines) {            // up: the time falls from W to 0; down: it rises
      line.depth.gain.setValueAtTime(ratio >= 1 ? -W : W, when);
      line.base.offset.setValueAtTime(ratio >= 1 ? W + 0.003 : 0.003, when);
    }
    const on = shift > 0 && pitch !== 0 ? shift : 0;
    for (const s of this.sides) { glide(s.wet.gain, on, when); glide(s.dry.gain, 1 - on, when); }
  }

  setTempo(bpm, when) {
    if (Math.abs(bpm - this.bpm) < 0.01) return;
    this.bpm = bpm;
    this.setTime(when);
  }

  setTime(when) {                                        // slides like tape, no clicks
    const beat = this.v.time * 240 / this.bpm, slide = Math.max(0.005, this.v.slide ?? 0.04);
    const seconds = [beat, beat * (this.v.ratio ?? 1)].map(t => Math.min(7.9, Math.max(0.003, t - DelayFx.LATENCY - this.block)));
    this.sides.forEach((s, i) => glide(s.delay.delayTime, seconds[i], when, slide));
  }
}

class ReverbFx {
  /*  input -> pre-delay -> convolver A or B -> high-pass -> low-pass -> level
      Changing the space makes a new impulse response and fades to it: two convolvers in turn. */
  constructor(ctx, out) {
    this.ctx = ctx;
    this.files = new Map();                              // name -> AudioBuffer: loaded impulse responses
    this.input = ctx.createGain();
    this.predelay = ctx.createDelay(1);
    this.hp = new BiquadFilterNode(ctx, { type: "highpass", Q: 0.5 });
    this.lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.4 });
    this.level = ctx.createGain();
    this.input.connect(this.predelay);
    this.hp.connect(this.lp).connect(this.level).connect(out);
    this.rooms = [0, 1].map(() => {
      const room = { convolver: ctx.createConvolver(), out: new GainNode(ctx, { gain: 0 }) };
      room.convolver.connect(room.out).connect(this.hp);
      return room;
    });
    this.active = 0;
    this.v = { ir: "Hall", decay: 2.4, size: 1, width: 1 };
  }

  set(param, value, when) {
    this.v[param] = value;
    if (param === "predelay") glide(this.predelay.delayTime, value, when);
    else if (param === "hp") glide(this.hp.frequency, value, when);
    else if (param === "lp") glide(this.lp.frequency, value, when);
    else if (param === "level") glide(this.level.gain, loudness(value) * 1.8, when);
    else this.waiting ??= setTimeout(() => this.build(), 120);     // ir, decay, size, width: heavy, so not too often
  }

  build() {
    clearTimeout(this.waiting);
    this.waiting = null;
    const old = this.rooms[this.active], room = this.rooms[this.active = 1 - this.active], now = this.ctx.currentTime;
    this.predelay.connect(room.convolver);
    room.convolver.buffer = this.impulse();
    glide(room.out.gain, 1, now, 0.03);
    glide(old.out.gain, 0, now, 0.03);
    clearTimeout(this.resting);                          // a silent convolver costs nothing once disconnected
    this.resting = setTimeout(() => { try { this.predelay.disconnect(old.convolver); } catch { /* it was not connected */ } }, 400);
  }

  impulse() {
    const { ir, decay, size, width } = this.v, rate = this.ctx.sampleRate;
    const file = this.files.get(ir);
    const [left, right] = file ? stretch(file, size, decay, rate) : makeSpace(ir, decay, size, rate);
    for (let i = 0; i < left.length; i++) {
      const middle = (left[i] + right[i]) / 2, side = (left[i] - right[i]) / 2 * width;
      left[i] = middle + side;
      right[i] = middle - side;
    }
    const buffer = this.ctx.createBuffer(2, left.length, rate);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    return buffer;                                       // the convolver evens out the loudness itself
  }
}

/* A loaded impulse response: resampled by `size`, and faded so it is 60 dB down after `decay` seconds. */
function stretch(file, size, decay, rate) {
  const step = file.sampleRate / rate / size;
  const length = Math.max(64, Math.floor(Math.min(file.length / step, decay * 1.1 * rate, 15 * rate)));
  return [0, 1].map(channel => {
    const from = file.getChannelData(Math.min(channel, file.numberOfChannels - 1));
    const to = new Float32Array(length), natural = file.length / step / rate;
    for (let i = 0; i < length; i++) {
      const at = i * step, j = Math.floor(at), between = at - j;
      const fade = decay >= natural ? 1 : Math.exp(-6.9 * i / rate / decay);
      to[i] = ((from[j] ?? 0) * (1 - between) + (from[j + 1] ?? 0) * between) * fade;
    }
    return to;
  });
}

/* The built-in spaces: noise, shaped in time and getting darker while it fades. */
function makeSpace(kind, decay, size, rate) {
  const tail = kind === "Reverse" ? 1 : 1.15;
  const length = Math.floor(Math.min(15, decay * tail + 0.05) * rate);
  return [0, 1].map(channel => {
    const data = new Float32Array(length);
    const [bright, dark, rise] = {                       // how open at the start / the end, and seconds to build up
      Room: [0.7, 0.25, 0.001], Hall: [0.55, 0.08, 0.03], Plate: [0.95, 0.5, 0.0005], Reverse: [0.6, 0.6, 0.01], Dust: [0.9, 0.6, 0.001],
    }[kind] ?? [0.55, 0.08, 0.03];
    let soft = 0;
    for (let i = 0; i < length; i++) {
      const seconds = i / rate, t = seconds / decay;
      let sample = Math.random() * 2 - 1;
      if (kind === "Dust") sample = Math.random() < 90 / size / rate ? sample * 14 : 0;      // single grains
      const open = Math.min(1, (bright + (dark - bright) * Math.min(1, t)) / size ** 0.5);
      soft += (sample - soft) * open;
      const fade = kind === "Reverse" ? Math.exp(-6.9 * (1 - Math.min(1, i / length))) * Math.min(1, (length - i) / (rate * 0.005))
        : Math.exp(-6.9 * t);
      data[i] = soft * fade * Math.min(1, seconds / (rise * size));
    }
    if (kind === "Room" || kind === "Hall") {            // the first walls
      for (let n = 1; n <= 7; n++) {
        const at = Math.floor((0.004 + (0.0061 + 0.0008 * channel) * n ** 1.35) * size * (kind === "Hall" ? 2.6 : 1) * rate);
        if (at < length) data[at] += (n % 2 ? 1 : -1) * (kind === "Room" ? 2.2 : 0.8) / n ** 0.7;
      }
    }
    return data;
  });
}

/* Loaded impulse responses and samples are kept in this browser, in IndexedDB (too big for
   localStorage). kind = "irs" or "samples". */
const stored = {
  /* irs: name -> bytes.  kits: "folder/file" -> bytes (the sample library).  midi: name -> bytes (MIDI files).
     handles: script folder -> the folder on your disk it is linked to (File System Access).
     samples and loops: from an earlier version, moved into kits by migrate(). */
  async open() {
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open("livepy", 5);
      request.onupgradeneeded = () => {
        for (const kind of ["irs", "samples", "kits", "loops", "handles", "midi"]) {
          if (!request.result.objectStoreNames.contains(kind)) request.result.createObjectStore(kind);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.db;
  },
  async run(kind, mode, work) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const request = work(db.transaction(kind, mode).objectStore(kind));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },
  async all(kind) {                                      // { name: ArrayBuffer }
    try {
      const names = await this.run(kind, "readonly", store => store.getAllKeys());
      const files = await this.run(kind, "readonly", store => store.getAll());
      return Object.fromEntries(names.map((name, i) => [name, files[i]]));
    } catch { return {}; }
  },
  async names(kind) { try { return await this.run(kind, "readonly", store => store.getAllKeys()); } catch { return []; } },
  put(kind, name, bytes) { return this.run(kind, "readwrite", store => store.put(bytes, name)); },
  remove(kind, name) { return this.run(kind, "readwrite", store => store.delete(name)); },
  /* A whole folder of the library: loading a folder again replaces it, and the library deletes them. */
  removeFolder(folder) { return this.run("kits", "readwrite", store => store.delete(IDBKeyRange.bound(folder + "/", folder + "/\uffff"))); },
  /* Samples and loops loaded in an earlier version become the folders "My samples" and "My loops". */
  async migrate() {
    for (const [kind, folder] of [["samples", "My samples"], ["loops", "My loops"]]) {
      const files = await this.all(kind);
      for (const [name, bytes] of Object.entries(files)) {
        await this.put("kits", `${folder}/${name}`, bytes);
        await this.remove(kind, name);
      }
    }
  },
};
