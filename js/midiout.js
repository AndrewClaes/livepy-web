/*
  midiout.js  -  MIDI out settings: how an output plays your gear
  =================================================================
  Opens instead of the sound editor when midi ... midi4 plays a MIDI port (click its name in the
  mixer, or "MIDI out" in the sound editor), and for midi5 ... midi8, which only play MIDI gear
  (they have no built-in sound, so no "Knobs → CC" and no "Built-in too"). Everything here happens in the page, after LivePy:
  the code stays the same whatever gear it plays.

    channel, transpose, range    which notes go out, on which channel
    velocity, fixed, gate        how hard and how long
    offset                       earlier or later, to line up with the built-in sounds or a slow synth
    clock, start/stop            MIDI clock (24 per beat) and transport for this port
    program, bank                sent now, or at every Play
    volume -> CC 7               the mixer's volume knob of this track
    knobs -> CC                  the sound editor's knobs (and .sound() in the code) as control changes
    built-in too                 play the built-in sound as well

  Remembered in this browser, per output.
*/
const GEAR_PARAMS = [
  { id: "channel", name: "Channel", group: "Notes", min: 0, max: 16, step: 1, zero: "code", def: 0, help: "the MIDI channel for everything; code = the channel your code gives (channel=...)" },
  { id: "transpose", name: "Transpose", group: "Notes", min: -48, max: 48, step: 1, unit: "st", def: 0, help: "every note up or down, in semitones" },
  { id: "low", name: "Lowest", group: "Notes", min: 0, max: 127, step: 1, def: 0, note: true, help: "notes below this don't go out (or move up, with Fold)" },
  { id: "high", name: "Highest", group: "Notes", min: 0, max: 127, step: 1, def: 127, note: true, help: "notes above this don't go out (or move down, with Fold)" },
  { id: "outside", name: "Outside", group: "Notes", choices: ["Drop", "Fold"], def: "Drop", help: "notes outside Lowest..Highest: leave them out, or move them by octaves into the range" },
  { id: "velocity", name: "Velocity", group: "Velocity and length", min: 0, max: 2, unit: "×", def: 1, help: "every velocity times this: below 1 softer, above 1 harder" },
  { id: "fixed", name: "Fixed", group: "Velocity and length", min: 0, max: 127, step: 1, zero: "off", def: 0, help: "every note with this velocity; off = as the code says" },
  { id: "gate", name: "Gate", group: "Velocity and length", min: 0.05, max: 4, curve: "log", unit: "×", def: 1, help: "every note this many times as long. Above 1, a repeated note can be cut short" },
  { id: "offset", name: "Offset", group: "Timing", min: -100, max: 250, step: 1, unit: "ms", def: 0, help: "send earlier (-) or later (+): to line up this gear with the rest" },
  { id: "clock", name: "Clock", group: "Timing", choices: ["Off", "On"], def: "Off", help: "send MIDI clock (24 per beat), so the gear follows the tempo" },
  { id: "transport", name: "Start/stop", group: "Timing", choices: ["Off", "On"], def: "Off", help: "send start, stop and song position at Play, Stop and Rewind" },
  { id: "stopoff", name: "Stop = all off", group: "Timing", choices: ["Off", "On"], def: "On", help: "at Stop, also send All notes off (CC 123): no hanging notes" },
  { id: "program", name: "Program", group: "Program", min: 0, max: 128, step: 1, zero: "none", def: 0, help: "program change 1 to 128; none = don't send one" },
  { id: "msb", name: "Bank MSB", group: "Program", min: -1, max: 127, step: 1, named: { "-1": "none" }, def: -1, help: "bank select, CC 0; none = don't send" },
  { id: "lsb", name: "Bank LSB", group: "Program", min: -1, max: 127, step: 1, named: { "-1": "none" }, def: -1, help: "bank select, CC 32; none = don't send" },
  { id: "when", name: "Send", group: "Program", choices: ["At Play", "Not by itself"], def: "At Play", help: "send bank and program at every Play (and when you choose this port), or only with Send now" },
  { id: "volumecc", name: "Volume → CC 7", group: "Mixer and sound", choices: ["Off", "On"], def: "Off", help: "the mixer's volume knob of this track sends CC 7 (0 dB = 100)" },
  { id: "cc", name: "Knobs → CC", group: "Mixer and sound", choices: ["Off", "On"], def: "Off", help: "the knobs of the sound editor (and .sound() in your code) send control changes, as in the list" },
  { id: "layer", name: "Built-in too", group: "Mixer and sound", choices: ["Off", "On"], def: "Off", help: "also play the built-in sound of this output, together with the gear" },
];
const GEAR = Object.fromEntries(GEAR_PARAMS.map(p => [p.id, p]));
// Which knob of the sound editor sends which control change (the usual numbers for sound controllers).
const CC_MAP = { lp: 74, reso: 71, attack: 73, decay: 75, release: 72, vibrato: 1, level: 11, pan: 10, reverb: 91, delay: 94 };
/* Settings from before Low-pass was called lp. */
const upgradeGear = all => {
  for (const s of Object.values(all ?? {})) if (s?.ccs && "cutoff" in s.ccs) { s.ccs.lp ??= s.ccs.cutoff; delete s.ccs.cutoff; }
  return all;
};
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const noteName = n => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);

class GearSettings {
  /* on: { ports(), route(device), midiOnly(device), choose(device, value), connect(), send(device, event), sound params } */
  constructor(memory, on) {
    this.memory = memory;
    this.on = on;
    this.all = upgradeGear(memory.get("midiout", {}));
    this.used = {};                        // device -> the channels notes went out on (for all notes off)
    this.gated = new Set();                // notes whose note-off we send ourselves (gate)
  }

  get(device) {
    const s = this.all[device] ?? {};
    return { ...Object.fromEntries(GEAR_PARAMS.map(p => [p.id, p.def])), ...s, ccs: { ...CC_MAP, ...s.ccs } };
  }

  set(device, id, value) {
    (this.all[device] ??= {})[id] = value;
    this.memory.set("midiout", this.all);
    this.refresh();
    this.on.changed(device, id);
  }

  // ---------------------------------------------------------------- what goes out
  /* One event of LivePy for the port of this output, changed by the settings. Returns nothing:
     it sends (or not). time is in seconds of performance.now(). */
  play(device, port, event, muted, tempo) {
    const s = this.get(device), offset = s.offset / 1000;
    let [time, kind, slot, channel, a, b, , length] = event;
    time += offset;
    const out = (...message) => this.on.send(port, message);
    if (kind === "clock") return s.clock === "On" && out(time, "clock");
    if (kind === "start" || kind === "continue" || kind === "songpos") return s.transport === "On" && out(time, kind, slot, 0, a);
    if (kind === "stop") {
      if (s.transport === "On") out(time, "stop");
      if (s.stopoff === "On") this.allOff(device, port, time + 0.01);
      return;
    }
    if (kind === "panic") return this.allOff(device, port, time, true);
    const ch = s.channel ? s.channel - 1 : channel;
    if (kind === "cc" || kind === "bend" || kind === "program") return out(time, kind, slot, ch, a, b);
    if (kind !== "on" && kind !== "off") return;
    let note = a + s.transpose;
    if (s.outside === "Fold" && s.high - s.low >= 11) {
      while (note > s.high) note -= 12;
      while (note < s.low) note += 12;
    }
    if (note < s.low || note > s.high || note < 0 || note > 127) return;
    const key = `${device}:${ch}:${note}`;
    if (kind === "off") {
      if (this.gated.delete(key)) return;      // sent already, at the gate's time
      return out(time, "off", slot, ch, note, 0);
    }
    if (muted) return;
    (this.used[device] ??= new Set()).add(ch);
    out(time, "on", slot, ch, note, s.fixed || Math.min(127, Math.max(1, Math.round(b * s.velocity))));
    if (s.gate !== 1 && length) {
      this.gated.add(key);
      out(time + length / (tempo * 0.4) * s.gate, "off", slot, ch, note, 0);
    }
  }

  /* All notes off (CC 123) on the channels this output used; panic: on all 16, and sound off too. */
  allOff(device, port, time = 0, panic = false) {
    const channels = panic ? [...Array(16).keys()] : [...(this.used[device] ?? [])];
    for (const ch of channels) {
      this.on.send(port, [time, "cc", 0, ch, 123, 0]);
      if (panic) this.on.send(port, [time, "cc", 0, ch, 120, 0]);
    }
    this.gated.clear();
  }

  channels(device) {
    const s = this.get(device);
    return s.channel ? [s.channel - 1] : [...(this.used[device] ?? [0])];
  }

  /* Bank select and program change, now. */
  sendProgram(device, port) {
    const s = this.get(device), time = performance.now() / 1000;
    for (const ch of this.channels(device)) {
      if (s.msb >= 0) this.on.send(port, [time, "cc", 0, ch, 0, s.msb]);
      if (s.lsb >= 0) this.on.send(port, [time, "cc", 0, ch, 32, s.lsb]);
      if (s.program > 0) this.on.send(port, [time, "program", 0, ch, s.program - 1]);
    }
    return s.program > 0 || s.msb >= 0 || s.lsb >= 0;
  }

  /* The mixer's volume, as CC 7: 0 dB = 100. */
  sendVolume(device, port, value, time) {
    if (this.get(device).volumecc !== "On") return;
    for (const ch of this.channels(device)) this.on.send(port, [time, "cc", 0, ch, 7, Math.min(127, Math.round(value))]);
  }

  /* A knob of the sound editor (or .sound() in the code) as a control change. */
  sendKnob(device, port, param, value, time) {
    const s = this.get(device), number = s.ccs[param.id];
    if (s.cc !== "On" || number === undefined || number === null || param.choices) return;
    for (const ch of this.channels(device)) this.on.send(port, [time, "cc", 0, ch, number, Math.round(turn.of(param, value) * 127)]);
  }

  // ---------------------------------------------------------------- the window
  draw(host, device) {
    this.host = host;
    this.device = device;
    const only = this.on.midiOnly(device), shown = GEAR_PARAMS.filter(p => !only || !["cc", "layer"].includes(p.id));
    const groups = [...new Set(shown.map(p => p.group))];
    host.innerHTML = `
      <div class="bar">
        <h2>${device} → MIDI</h2>
        <label class="portpick">Port <select id="gearPort"></select></label>
        <button id="connectHere" hidden>Connect MIDI gear</button>
        <button id="testNote">Test note</button>
        <button id="sendProgram">Send program now</button>
        <button id="notesOff">All notes off</button>
        <span class="space"></span>
        <button id="closePanel" title="Close (Esc)" aria-label="Close">×</button>
      </div>
      <div class="groups">${groups.map((g, i) => `<fieldset data-group="${i}"><legend>${g === "Mixer and sound" && only ? "Mixer" : g}</legend></fieldset>`).join("")}
        <fieldset class="ccs" ${only ? "hidden" : ""}><legend>Knob → CC</legend><div id="ccList"></div></fieldset></div>
      <p class="help" role="status"></p>`;
    const $ = selector => host.querySelector(selector);
    this.controls = shown.map(p => {
      const box = $(`[data-group="${groups.indexOf(p.group)}"]`);
      const param = { ...p, id: `gear-${p.id}`, text: p.note ? noteName : undefined };
      const control = p.choices ? this.choice(param, p) : new Knob(param, value => value === 0 && p.zero ? p.zero : p.named?.[value] ?? (p.note ? noteName(value) : patchesLabel(param, value)), {
        set: value => this.set(device, p.id, value),
        reset: () => this.set(device, p.id, p.def),
        tell: () => this.say(`${p.name}: ${p.help}.`),
      });
      box.append(control.box);
      return { p, control };
    });
    $("#ccList").innerHTML = Object.keys(CC_MAP).map(id => `<label>${escapeHtml(this.on.paramName(id))} <input data-cc="${id}" inputmode="numeric" size="3" aria-label="Control change for ${escapeHtml(this.on.paramName(id))}"></label>`).join("");
    $("#ccList").onchange = ({ target }) => {
      const value = target.value.trim() === "" ? null : Math.min(127, Math.max(0, Math.round(+target.value)));
      const s = this.all[device] ??= {};
      s.ccs = { ...s.ccs, [target.dataset.cc]: Number.isFinite(value) ? value : null };
      this.memory.set("midiout", this.all);
      this.refresh();
    };
    $("#ccList").onfocusin = () => this.say("Which control change each knob sends when Knobs → CC is on. Empty = none.");
    $("#gearPort").onchange = event => this.on.choose(device, event.target.value);
    $("#connectHere").onclick = () => this.on.connect();
    $("#testNote").onclick = () => {
      const port = this.port();
      if (!port) return this.say("Choose a port first.");
      const s = this.get(device), now = performance.now() / 1000 + s.offset / 1000, ch = s.channel ? s.channel - 1 : 0;
      const note = Math.min(127, Math.max(0, 60 + s.transpose));
      this.on.send(port, [now, "on", 0, ch, note, s.fixed || 100]);
      this.on.send(port, [now + 0.4, "off", 0, ch, note, 0]);
      this.say(`Sent ${noteName(note)} on channel ${ch + 1}.`);
    };
    $("#sendProgram").onclick = () => {
      const port = this.port();
      if (!port) return this.say("Choose a port first.");
      this.say(this.sendProgram(device, port) ? `Sent to channel ${this.channels(device).map(c => c + 1).join(", ")}.` : "Set a program or a bank first.");
    };
    $("#notesOff").onclick = () => { const port = this.port(); if (port) this.allOff(device, port, 0, true); this.say("Sent All notes off and All sound off on all 16 channels."); };
    $("#closePanel").onclick = () => this.on.close();
    this.refresh();
    this.say(only ? `${device} only plays MIDI gear: choose a port, and a channel if your code doesn't give one. Clock sends MIDI clock, so the gear follows the tempo.`
      : "Everything here changes what goes to the gear; your code stays the same. Hover over a setting to see what it does.");
  }

  port() { const route = this.on.route(this.device); return route.startsWith("midi:") ? route.slice(5) : null; }

  choice(param, p) {
    const box = document.createElement("div"), id = `choice-${param.id}`;
    box.className = "choice";
    box.innerHTML = `<label class="name" for="${id}">${p.name}</label><select id="${id}">${p.choices.map(c => `<option>${c}</option>`).join("")}</select>`;
    const select = box.querySelector("select");
    select.onchange = () => this.set(this.device, p.id, select.value);
    box.onpointerenter = select.onfocus = () => this.say(`${p.name}: ${p.help}.`);
    return { box, show: value => { select.value = value; } };
  }

  refresh() {
    if (!this.host?.isConnected || !this.controls) return;
    const s = this.get(this.device), $ = selector => this.host.querySelector(selector);
    for (const { p, control } of this.controls) control.show(s[p.id], false);
    const ports = this.on.ports(), route = this.on.route(this.device);
    const only = this.on.midiOnly(this.device);
    const options = (only ? "" : `<option value="synth">Built-in sound</option>`) + ports.map(p => `<option value="midi:${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("") +
      (route.startsWith("midi:") && !ports.some(p => "midi:" + p.id === route) ? `<option value="${escapeHtml(route)}">Port not connected</option>` : "") +
      `<option value="off">${only ? "No port" : "Off"}</option>`;
    const select = $("#gearPort");
    if (select.dataset.options !== options) { select.innerHTML = options; select.dataset.options = options; }
    select.value = route;
    $("#connectHere").hidden = this.on.connected();
    for (const input of this.host.querySelectorAll("[data-cc]")) {
      if (document.activeElement !== input) input.value = s.ccs[input.dataset.cc] ?? "";
      input.disabled = s.cc !== "On";
    }
  }

  say(text) { const help = this.host?.querySelector(".help"); if (help) help.textContent = text; }
}

const patchesLabel = (param, value) => {   // as Patches.label, for numbers without a preset table
  if (value === 0) return "0";
  const size = Math.abs(value);
  return String(size >= 100 ? Math.round(value) : +value.toFixed(size >= 10 ? 1 : size >= 1 ? 2 : 3));
};
