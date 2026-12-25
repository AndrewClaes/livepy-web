/*
  panel.js  -  the sound editor that opens on top of the piano roll
  ==================================================================
  One panel for all devices (see js/patches.js). It draws a knob for every parameter in
  py/sounds.json, so a new parameter there appears here by itself.

  Knobs: drag up or down (Shift = fine), mouse wheel, arrow keys, double-click = back to the
  preset. Click the number to type a value. Drop audio on the panel: a folder (or loose files, which
  go to "My samples" or "My loops") for the Sampler, a drum, smp or brk; an impulse response (reverb).
  Every sample is a folder and a number: a strip of numbers shows the files of the folder (hover
  for the name, click to choose and hear). brk also shows its loop with the slices.
  For an output that plays MIDI gear, the panel shows the MIDI settings instead (js/midiout.js).
*/
const LOADERS = {                          // the buttons next to a list of files: [text, what the picker takes]
  irs: [["Load an IR", "file"]], folders: [["Load a folder", "folder"], ["Load files", "files"]],
};
const NUMBER_OF = { synth: "sample", smp: null, brk: "loop" };   // the parameter that picks a file of the folder
const START = -135, SWEEP = 270;           // degrees, 0 = up

function arc(from, to) {                   // an SVG path along the edge of the knob, 0..1
  const point = t => {
    const angle = (START + SWEEP * t) * Math.PI / 180;
    return `${(24 + 19 * Math.sin(angle)).toFixed(2)} ${(24 - 19 * Math.cos(angle)).toFixed(2)}`;
  };
  return `M${point(from)}A19 19 0 ${Math.abs(to - from) * SWEEP > 180 ? 1 : 0} 1 ${point(to)}`;
}

/* value <-> how far the knob is turned (0..1) */
const turn = {
  of(p, value) {
    if (p.steps) return p.steps.reduce((best, s, i) => Math.abs(s - value) < Math.abs(p.steps[best] - value) ? i : best, 0) / (p.steps.length - 1);
    const v = Math.min(p.max, Math.max(p.min, value));
    return p.curve === "log" ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min);
  },
  to(p, t) {
    t = Math.min(1, Math.max(0, t));
    if (p.steps) return p.steps[Math.round(t * (p.steps.length - 1))];
    let v = p.curve === "log" ? p.min * (p.max / p.min) ** t : p.min + (p.max - p.min) * t;
    if (p.step) v = Math.round(v / p.step) * p.step;
    return +v.toPrecision(4);
  },
};

class Knob {
  /* on: { set(value), reset(), tell() } */
  constructor(param, label, on) {
    Object.assign(this, { param, label, on });
    this.box = document.createElement("div");
    this.box.className = "knob";
    this.box.innerHTML = `<span class="name"></span>
      <svg viewBox="0 0 48 48" role="slider" tabindex="0" aria-valuemin="${param.min}" aria-valuemax="${param.max}">
        <path class="track" d="${arc(0, 1)}"/><path class="arc"/><line x1="24" y1="24" x2="24" y2="9"/></svg>
      <input class="value" inputmode="decimal" spellcheck="false" autocomplete="off">`;
    [this.name, this.dial, this.input] = this.box.children;
    this.name.textContent = param.name;
    this.dial.setAttribute("aria-label", param.name);
    this.input.setAttribute("aria-label", `${param.name}, value`);
    this.input.id = `value-${param.id.replace(".", "-")}`;
    [, this.arc, this.line] = this.dial.children;

    const move = by => {                   // by: part of the full range
      const steps = param.steps?.length - 1 || (param.step && (param.max - param.min) / param.step);
      this.at = Math.min(1, Math.max(0, this.at + by));
      const value = turn.to(param, steps ? Math.round(this.at * steps) / steps : this.at);
      if (value !== this.value) on.set(value);
    };
    const oneStep = param.steps ? 1 / (param.steps.length - 1) : param.step ? param.step / (param.max - param.min) : 0.02;
    this.dial.onpointerdown = event => {
      if (event.button) return;
      event.preventDefault();
      this.dial.focus({ preventScroll: true });
      this.dial.setPointerCapture(event.pointerId);
      this.y = event.clientY;
      this.at = turn.of(param, this.value);
    };
    this.dial.onpointermove = event => {
      if (!this.dial.hasPointerCapture(event.pointerId)) return;
      move((this.y - event.clientY) / (event.shiftKey ? 1400 : 180));
      this.y = event.clientY;
    };
    this.dial.ondblclick = () => on.reset();
    this.dial.addEventListener("wheel", event => {
      event.preventDefault();
      const now = performance.now();
      if (!(now - this.wheeled < 400)) this.at = turn.of(param, this.value);      // a new turn of the wheel
      this.wheeled = now;
      move(-event.deltaY / (event.shiftKey ? 8000 : 1200));
    }, { passive: false });
    this.dial.onkeydown = event => {
      const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[event.key];
      if (by) { this.at = turn.of(param, this.value); move(by * oneStep / (event.shiftKey && !param.step && !param.steps ? 5 : 1)); }
      else if (event.key === "Home") on.set(param.min);
      else if (event.key === "End") on.set(param.steps?.at(-1) ?? param.max);
      else if (event.key === "Backspace" || event.key === "Delete") on.reset();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    this.box.onpointerenter = this.dial.onfocus = () => on.tell();
    this.input.onfocus = () => { on.tell(); this.input.value = label(this.value); this.input.select(); };
    this.input.onkeydown = event => {
      if (event.key === "Enter") this.input.blur();
      if (event.key === "Escape") { event.stopPropagation(); this.input.value = label(this.value); this.input.blur(); }
    };
    this.input.onblur = () => {
      const [a, b] = this.input.value.replace(",", ".").replace("−", "-").split("/").map(parseFloat);   // 3/16 works too
      const value = param.parse ? param.parse(this.input.value) : b ? a / b : a;
      if (Number.isFinite(value) && this.input.value !== label(this.value)) on.set(Math.min(param.max, Math.max(param.min, value)));
      this.show(this.value, this.byCode);
    };
  }

  show(value, byCode) {
    this.value = value;
    this.byCode = byCode;
    const p = this.param, t = turn.of(p, value), zero = p.min < 0 ? turn.of(p, 0) : 0;
    this.arc.setAttribute("d", arc(Math.min(zero, t), Math.max(zero, t)));
    this.line.setAttribute("transform", `rotate(${START + SWEEP * t} 24 24)`);
    this.box.classList.toggle("bycode", byCode);
    const text = `${this.label(value)}${p.unit ? " " + p.unit : ""}`;
    this.dial.setAttribute("aria-valuenow", value);
    this.dial.setAttribute("aria-valuetext", text + (byCode ? ", set by the code" : ""));
    if (document.activeElement !== this.input) this.input.value = text;
  }
}

class Panel {
  /* on: { play(device, drum | number), load(param, files?, how), list(kind) -> names, changed(),
           files(folder) -> names | null, shows("brk") -> the loop, library(), midi: { draw(host, device), refresh() } } */
  constructor(host, patches, on) {
    Object.assign(this, { host, patches, on, device: null, view: "sound", drum: "bd", controls: [] });
    new ResizeObserver(() => this.fill()).observe(host);
    host.addEventListener("dragover", event => {
      if (!this.target()) return;
      event.preventDefault();
      host.classList.add("drop");
    });
    host.addEventListener("dragleave", event => { if (!host.contains(event.relatedTarget)) host.classList.remove("drop"); });
    host.addEventListener("drop", async event => {
      event.preventDefault();
      host.classList.remove("drop");
      const param = this.target();
      if (!param) return;
      const files = await dropped(event.dataTransfer);
      if (files.length) this.on.load(param, files);
    });
  }

  /* Where a loaded file goes: the sample of this synth or drum, the impulse response, the folder
     of smp, the loops of brk. */
  target() {
    if (!this.device || this.view !== "sound") return null;
    const { type } = this.patches.devices[this.device], params = this.patches.params[type];
    return { synth: params.folder, drums: params[`${this.drum}.folder`], reverb: params.ir, smp: params.folder, brk: params.folder }[type] ?? null;
  }

  toggle(device, view = "sound") {
    if (this.device === device && this.view === view) this.close(); else this.open(device, view);
  }

  close() {
    this.device = null;
    this.host.hidden = true;
    this.on.changed();
  }

  open(device, view = "sound") {
    if (device !== this.device) this.chosen = undefined;
    this.device = device;
    this.view = view;
    this.host.hidden = false;
    this.host.dataset.device = device;
    this.host.dataset.view = view;
    this.draw();
    if (this.host.getBoundingClientRect().top < 0) this.host.scrollIntoView();     // on a phone the Edit buttons are far below
    this.on.changed();
  }

  /* Something changed (a preset, live code, a knob): redraw once per frame at most. */
  news(device) {
    if (device !== this.device || this.waiting) return;
    this.waiting = requestAnimationFrame(() => { this.waiting = 0; if (this.device) this.refresh(); });
  }

  // ---------------------------------------------------------------- build it
  draw() {
    if (this.view !== "sound") {           // the MIDI settings and the clock: drawn by their own files
      this.controls = [];
      this.$ = selector => this.host.querySelector(selector);
      return this.on.views[this.view].draw(this.host, this.device);
    }
    const { patches, device } = this, { type } = patches.devices[device];
    const params = Object.values(patches.params[type]).filter(p => !p.drum || p.drum === this.drum);
    const groups = [...new Set(params.map(p => p.group))];
    this.host.innerHTML = `
      <div class="bar">
        <h2>${device}</h2>
        <select id="preset" aria-label="Preset"></select>
        <button id="undoSound" title="Back to the preset">Undo</button>
        <form id="saving"><input id="presetName" aria-label="Name for the preset" autocomplete="off" spellcheck="false"><button id="savePreset"></button></form>
        <button id="deletePreset">Delete</button>
        <span class="space"></span>
        <button id="tryIt" title="Hear it">Try</button>
        ${type === "synth" ? '<button id="midiOut" title="Play MIDI gear with this output">MIDI out</button>' : ""}
        ${["synth", "drums", "smp", "brk", "reverb"].includes(type) ? '<button id="library" title="Your folders and impulse responses: listen, delete">Library</button>' : ""}
        <button id="copyCode" title="Copy this sound as code">Code</button>
        <button id="exportPresets">Export</button>
        <button id="importPresets">Import</button>
        <input id="presetFile" type="file" accept=".json" hidden>
        <button id="closePanel" title="Close (Esc)" aria-label="Close">×</button>
      </div>
      ${type === "drums" ? `<div class="pads" role="group" aria-label="Drums">${patches.table.drums.drums.map(d =>
        `<button data-drum="${d.id}" aria-pressed="${d.id === this.drum}">${d.name} <small>${d.id}</small></button>`).join("")}</div>` : ""}
      <div class="groups">${type === "brk" ? '<fieldset class="loopview"><legend>Slices</legend><canvas id="loopCanvas" role="img"></canvas><p id="loopInfo"></p></fieldset>' : ""}${groups.map((g, i) => `<fieldset data-group="${i}"><legend>${escapeHtml(g)}</legend></fieldset>`).join("")}</div>
      <div class="foot">${["synth", "drums", "smp", "brk"].includes(type) ? `<div class="files" role="group" aria-label="The files of the folder, by number">
        <span class="folder"></span><div class="cells"></div><span class="filename" aria-live="polite"></span>
        <span class="loaders">${LOADERS.folders.map(([text, how]) => `<button type="button" data-load="${how}">${text}</button>`).join("")}</span></div>` : ""}
      <p class="help" role="status"></p></div>`;
    this.$ = selector => this.host.querySelector(selector);

    this.controls = params.map(p => {
      const box = this.$(`[data-group="${groups.indexOf(p.group)}"]`);
      const control = p.choices ? this.choice(p) : new Knob(p, value => patches.label(p, value), {
        set: value => patches.byHand(this.device, p.id, value),
        reset: () => patches.byHand(this.device, p.id, patches.preset(type, patches.devices[this.device].preset)[p.id]),
        tell: () => this.tell(p),
      });
      box.append(control.box);
      return { p, control };
    });
    this.$("#preset").onchange = event => patches.choose(device, event.target.value);
    this.$("#undoSound").onclick = () => { patches.letGo(device); patches.choose(device, patches.devices[device].preset); };
    this.$("#presetName").oninput = () => this.nameSave();
    this.$("#saving").onsubmit = event => { event.preventDefault(); this.save(); };
    this.$("#deletePreset").onclick = () => {
      const { preset } = patches.devices[device];
      patches.remove(type, preset);
      patches.choose(device, FIRST_PRESETS[device]);
      this.say(`Deleted “${preset}”.`);
      this.on.changed();
    };
    this.$("#tryIt").onclick = () => this.on.play(device, type === "drums" ? this.drum : this.chosen ?? 0);
    if (this.$("#midiOut")) this.$("#midiOut").onclick = () => this.on.midiOut(device);
    if (this.$("#library")) this.$("#library").onclick = () => this.on.library();
    const files = this.$(".files");
    if (files) {
      const name = this.$(".filename");
      files.onpointerover = event => { const cell = event.target.closest("[data-number]"); if (cell) name.textContent = cell.title; };
      files.onpointerleave = () => { name.textContent = name.dataset.chosen ?? ""; };
      files.onfocusin = event => { const cell = event.target.closest("[data-number]"); if (cell) name.textContent = cell.title; };
      files.onclick = event => {
        const cell = event.target.closest("[data-number]"), load = event.target.closest("[data-load]");
        if (cell) this.pickFile(+cell.dataset.number);
        if (load) this.on.load(this.target(), null, load.dataset.load);
      };
    }
    const canvas = this.$("#loopCanvas");
    if (canvas) {
      canvas.onpointerdown = event => {
        const shown = this.shownLoop;
        if (!shown?.cuts.length) return;
        const at = (event.clientX - canvas.getBoundingClientRect().left) / canvas.clientWidth * shown.length;
        this.chosen = Math.max(0, shown.cuts.findLastIndex(([start]) => start <= at));
        this.on.play(device, this.chosen);
        this.drawLoop(true);
        this.say(`Slice ${this.chosen}.`, `brk(${this.chosen})`);
      };
      new ResizeObserver(() => this.drawLoop(true)).observe(canvas);
    }
    this.$("#copyCode").onclick = () => this.copy();
    this.$("#exportPresets").onclick = () => this.export();
    this.$("#importPresets").onclick = () => this.$("#presetFile").click();
    this.$("#presetFile").onchange = event => this.import(event.target.files[0]);
    this.$("#closePanel").onclick = () => this.close();
    const pads = this.$(".pads:not(.samples)");
    if (pads) pads.onclick = event => {
      const pad = event.target.closest("[data-drum]");
      if (!pad) return;
      const other = pad.dataset.drum !== this.drum;
      this.drum = pad.dataset.drum;
      this.on.play(device, this.drum);
      if (other) { this.draw(); this.$(`[data-drum="${this.drum}"]`).focus(); }
    };
    this.refresh();
    this.say("Drag a knob up or down. Shift = fine, double-click = back to the preset, click a number to type it.");
  }

  choice(p) {
    const box = document.createElement("div"), id = `choice-${p.id.replace(".", "-")}`;
    box.className = "choice";
    box.innerHTML = `<label class="name" for="${id}">${escapeHtml(p.name)}</label><span class="pick"><select id="${id}"></select>${
      p.list === "folders" ? "" : (LOADERS[p.list] ?? []).map(([text, how], i) => `<button type="button" id="load${i || ""}-${id}" data-how="${how}">${text}</button>`).join("")}</span>`;
    const select = box.querySelector("select");
    select.onchange = () => this.patches.byHand(this.device, p.id, select.value);
    box.onpointerenter = select.onfocus = () => this.tell(p);
    for (const button of box.querySelectorAll("button")) button.onclick = () => this.on.load(p, null, button.dataset.how);
    return { box, show: (value, byCode) => {
      const names = [...p.choices, ...(p.list ? this.on.list(p.list).filter(n => !p.choices.includes(n)) : [])];
      if (!names.includes(value)) names.push(value);
      const options = names.map(n => `<option>${escapeHtml(n)}</option>`).join("");
      if (select.innerHTML !== options) select.innerHTML = options;
      select.value = value;
      box.classList.toggle("bycode", byCode);
    } };
  }

  // ---------------------------------------------------------------- show the values
  refresh() {
    if (this.view !== "sound") return this.on.views[this.view].refresh();
    const { patches, device } = this, { type, preset, code } = patches.devices[device];
    const values = patches.values(device);
    for (const { p, control } of this.controls) {
      control.show(values[p.id], p.id in code);
      if (p.engine) control.box.hidden = p.engine !== values.engine;
      if (p.if) control.box.hidden = values[p.if[0]] !== p.if[1];
      if (p.synthOnly) control.box.hidden = values[`${p.drum}.folder`] !== "synth";
      if (p.sampledOnly) control.box.hidden = values[`${p.drum}.folder`] === "synth";
    }
    this.drawFiles(type, values);
    this.fill();
    if (type === "brk") this.drawLoop();
    const { factory, own } = patches.names(type), select = this.$("#preset");
    const options = (own.length ? `<optgroup label="Yours">${own.map(n => `<option>${escapeHtml(n)}</option>`).join("")}</optgroup>` : "") +
      `<optgroup label="Built-in">${factory.filter(n => !own.includes(n)).map(n => `<option>${escapeHtml(n)}</option>`).join("")}</optgroup>`;
    if (select.dataset.options !== options) { select.innerHTML = options; select.dataset.options = options; }
    select.value = preset;
    const changed = patches.changes(device).length > 0;
    this.$("#undoSound").disabled = !changed && !Object.keys(code).length;
    this.$("#deletePreset").hidden = !patches.isOwn(type, preset);
    const field = this.$("#presetName");
    if (this.shown !== device + preset || !field.value) {
      this.shown = device + preset;
      let name = preset, n = 2;
      if (!patches.isOwn(type, preset)) while (patches.exists(type, name)) name = `${preset} ${n++}`;
      field.value = name;
    }
    this.nameSave();
  }

  /* The boxes fill the window: everything in them as large as fits without scrolling (--k, 1 to 2.6, see
     index.html), and each box as wide as its number of knobs asks for. Only again when something that
     matters changed: the window, or which knobs show. */
  fill() {
    const { host } = this;
    if (host.hidden || this.view !== "sound" || !this.controls.length || !matchMedia("(min-width:1001px)").matches) return;
    const groups = host.querySelector(".groups"), files = host.querySelector(".files");
    const key = [host.clientWidth, host.clientHeight, files?.hidden, files?.className, ...this.controls.map(c => +c.control.box.hidden)].join();
    if (groups.dataset.filled === key) return;
    for (const box of groups.querySelectorAll("[data-group]")) {
      box.style.setProperty("--knobs", Math.max(1, [...box.children].filter(c => c.matches(".knob, .choice") && !c.hidden).length));
    }
    const largest = least => {             // the largest size that fits, or 0
      for (let k = 260; k >= least; k -= 4) {
        host.style.setProperty("--k", k / 100);
        if (host.scrollHeight <= host.clientHeight && host.scrollWidth <= host.clientWidth) return k;
      }
      return 0;
    };
    host.dataset.help = 2;                 // two lines of help, unless that makes the knobs small
    if (!largest(120)) { host.dataset.help = 1; largest(100); }
    groups.dataset.filled = [host.clientWidth, host.clientHeight, ...key.split(",").slice(2)].join();
  }

  nameSave() {
    const { type } = this.patches.devices[this.device];
    this.$("#savePreset").textContent = this.patches.isOwn(type, this.$("#presetName").value.trim()) ? "Update preset" : "Save preset";
  }

  /* Where this editor picks a file: [folder parameter, number parameter] (null: smp plays any). */
  fileParams(type) {
    if (type === "drums") return [`${this.drum}.folder`, `${this.drum}.sample`];
    return type in NUMBER_OF ? ["folder", NUMBER_OF[type]] : null;
  }

  /* One line of numbers: the files of the folder. The chosen one is lit; hover shows its name. */
  drawFiles(type, values) {
    const box = this.$(".files"), [folderParam, numberParam] = this.fileParams(type) ?? [];
    if (!box) return;
    const folder = values[folderParam];
    box.hidden = type === "synth" && values.engine !== "Sampler";
    box.classList.toggle("synthsound", folder === "synth");              // a drum with its synth sound: only the Load buttons
    if (box.hidden || folder === "synth") return;
    const names = this.on.files(folder);
    const chosen = names?.length ? mod(numberParam ? values[numberParam] : this.chosen ?? -1, names.length) : -1;
    const byCode = numberParam && numberParam in this.patches.devices[this.device].code;
    const html = names ? names.map((name, i) => `<button data-number="${i}" title="${i}  ${escapeHtml(name.replace(/^\d+[\s_.-]+(?=\S)/, ""))}" aria-label="${i} ${escapeHtml(name)}" aria-pressed="${i === chosen}"${i === chosen && byCode ? ' class="bycode"' : ""}>${i}</button>`).join("")
      : `<small>“${escapeHtml(folder)}” is not in this browser: load it.</small>`;
    const cells = box.querySelector(".cells");
    if (cells.dataset.html !== html) {
      cells.innerHTML = html;
      cells.dataset.html = html;
      cells.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    box.querySelector(".folder").textContent = names ? `${names.length} file${names.length === 1 ? "" : "s"}` : "";
    const name = box.querySelector(".filename");
    name.dataset.chosen = chosen >= 0 ? cells.children[chosen].title : "";
    if (!box.matches(":hover")) name.textContent = name.dataset.chosen;
  }

  /* A number in the strip: choose that file (and hear it). smp only plays it. */
  pickFile(n) {
    const { type } = this.patches.devices[this.device], [, numberParam] = this.fileParams(type);
    if (numberParam) this.patches.byHand(this.device, numberParam, n);
    else { this.chosen = n; this.news(this.device); }
    this.on.play(this.device, type === "drums" ? this.drum : type === "smp" ? n : 0);
    const call = { smp: `smp(${n})`, brk: `brk.sound(loop=${n})`, drums: `kit("${this.drum}", sample=${n})`, synth: `${this.device}.sound(sample=${n})` }[type];
    this.say(`${n}: ${this.on.files(this.patches.value(this.device, this.fileParams(type)[0]))?.[n] ?? ""}.`, call);
  }

  /* brk: the loop, its slices with their numbers, the slice that was clicked. */
  drawLoop(again) {
    const canvas = this.$("#loopCanvas");
    if (!canvas) return;
    const shown = this.on.shows("brk"), key = shown && [shown.name, shown.cuts.length, shown.cuts[1]?.[0], shown.beats, this.chosen, canvas.clientWidth].join();
    if (!again && key === this.loopKey) return;
    this.loopKey = key;
    this.shownLoop = shown;
    const scale = devicePixelRatio || 1, width = canvas.clientWidth, height = canvas.clientHeight;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const g = canvas.getContext("2d"), style = getComputedStyle(this.host);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, width, height);
    const info = this.$("#loopInfo");
    if (!shown) {
      info.textContent = "This loop is not in this browser: load it.";
      return;
    }
    const own = style.getPropertyValue("--own").trim() || "#fff", x = t => t / shown.length * width;
    if (this.chosen !== undefined && shown.cuts.length) {
      const [a, b] = shown.cuts[mod(this.chosen, shown.cuts.length)];
      g.fillStyle = "#ffffff22";
      g.fillRect(x(a), 0, x(b) - x(a), height);
    }
    const peaks = shown.peaks(Math.round(width)), middle = height / 2 + 6;
    g.fillStyle = own;
    peaks.forEach(([low, high], i) => g.fillRect(i, middle - high * (height / 2 - 8), 1, Math.max(1, (high - low) * (height / 2 - 8))));
    g.font = "11px ui-monospace, Menlo, Consolas, monospace";
    g.textBaseline = "top";
    const room = width / shown.cuts.length;
    shown.cuts.forEach(([start], i) => {
      g.fillStyle = "#d8ffe6aa";
      g.fillRect(Math.round(x(start)), 0, 1, height);
      if (room > 14 || i % Math.ceil(16 / room) === 0) { g.fillStyle = "#d8ffe6"; g.fillText(i, x(start) + 3, 2); }
    });
    info.textContent = `${shown.length.toFixed(2)} s, ${shown.cuts.length} slice${shown.cuts.length === 1 ? "" : "s"}, ${shown.beats} beats` +
      `${shown.guessed ? " (a guess: set Beats if it's wrong)" : ""}, made at ${Math.round(shown.beats * 60 / shown.length)} BPM` +
      (shown.rate !== 1 ? `, plays at ${shown.rate.toFixed(2)}× speed` : "");
    info.title = info.textContent;         // on a laptop it is cut off at one line
  }

  tell(p) {
    const { type, code } = this.patches.devices[this.device], id = p.short ?? p.id;
    const call = SOUND_CALL[type] ? `${this.device}.sound(` : type === "drums" ? (p.drum ? `kit("${p.drum}", ` : "kit(") : `fx.${this.device}(`;
    const value = this.patches.value(this.device, p.id);
    const text = p.choices ? JSON.stringify(value) : this.patches.label(p, value);
    const real = p.real?.unit ? ` Now ${this.patches.tidy(toReal(p, value))} ${p.real.unit}.` : "";
    this.say(`${p.name}: ${p.help}.${real}`, `${call}${id}=${text})`, p.id in code ? "  Your code sets this now." : "");
  }

  say(text, code = "", more = "") {
    const help = this.$(".help");
    help.textContent = text + (code ? "  In code: " : "");
    if (code) help.append(Object.assign(document.createElement("code"), { textContent: code }), more);
  }

  // ---------------------------------------------------------------- the buttons
  save() {
    const { patches, device } = this, { type } = patches.devices[device], name = this.$("#presetName").value.trim();
    if (!name) return this.say("Give the preset a name first.");
    if (name in patches.table[type].presets) return this.say(`“${name}” is a built-in preset. Choose another name.`);
    patches.save(device, name);
    this.refresh();
    this.say(`Saved “${name}” in this browser.`, `${SOUND_CALL[type] ? `${device}.sound` : type === "drums" ? "kit" : `fx.${device}`}(${JSON.stringify(name)})`);
    this.on.changed();
  }

  async copy() {
    const text = this.patches.code(this.device);
    try {
      await navigator.clipboard.writeText(text);
      this.say("Copied. Paste it in livecode.py:", text.split("\n")[0], text.includes("\n") ? " …" : "");
    } catch { this.say("Copy this:", text); }
  }

  export() {
    const count = Object.values(this.patches.own).reduce((n, presets) => n + Object.keys(presets).length, 0);
    if (!count) return this.say("You have no presets of your own yet. Save one first.");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([this.patches.text()], { type: "application/json" }));
    link.download = "livepy-presets.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    this.say(`Exported all your presets (${count}) to livepy-presets.json. Put it in the presets folder and run build.py to give them to everyone.`);
  }

  async import(file) {
    if (!file) return;
    try {
      const count = this.patches.add(await file.text());
      this.refresh();
      this.say(count ? `Added ${count} preset${count === 1 ? "" : "s"}.` : "No presets found in that file.");
      this.on.changed();
    } catch { this.say("That file is not a LivePy preset file."); }
  }
}

/* The files of a drop, folders included: [{ file, path: "folder/sub/name.wav" }] */
async function dropped(transfer) {
  const entries = [...transfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...transfer.files].map(file => ({ file, path: file.name }));
  const found = [];
  const walk = async (entry, path) => {
    if (entry.isFile) found.push({ file: await new Promise((ok, fail) => entry.file(ok, fail)), path: path + entry.name });
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (let batch; (batch = await new Promise((ok, fail) => reader.readEntries(ok, fail))).length;) {
        for (const child of batch) await walk(child, `${path}${entry.name}/`);
      }
    }
  };
  for (const entry of entries) await walk(entry, "");
  return found;
}
