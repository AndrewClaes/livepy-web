/*
  app.js  -  the page: connects the buttons, the editor, the sounds and LivePy
  =============================================================================
  LivePy (Python, in js/engine.js) -> report -> sounds / MIDI ports, piano roll, log, status
  buttons, keys, editor            -> engine.send("play" | "tempo" | "save" ...), see py/adapter.py
  knobs, presets, live code        -> patches (js/patches.js) -> sound.set() (js/sound.js)
  the mixer (js/mixer.js)          -> patches, device "mixer" -> sound faders, MIDI CC 7
  outputs that play MIDI gear      -> js/midiout.js (settings) -> Web MIDI (js/midi.js)
*/
{
const $ = id => document.getElementById(id);
const OUTPUTS = ["midi", "midi2", "midi3", "midi4"];      // with a built-in synth, or MIDI gear
const MIDI_ONLY = ["midi5", "midi6", "midi7", "midi8"];  // MIDI gear only
const SLOTS = [...OUTPUTS, "smp", "brk", ...MIDI_ONLY];  // LivePy's output numbers: 4, 5 smp and brk; 6-9 midi5-8 (py/web.py)
const GEAR_OUTS = [...OUTPUTS, ...MIDI_ONLY];           // everything that can play a MIDI port
const KEY_TRACKS = ["midi", "midi2", "midi3", "midi4", "drums", "smp", "brk", "delay", "reverb", "master"];   // keys 1 ... 9, 0
const AUDIO_FILE = /\.(wav|aiff?|flac|mp3|ogg|m4a|aac)$/i;
const STEPS = ["1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32", "1/32T"];
const LIVECODE = "livecode.py", FUNCTIONS = "functions.py", SOUNDS = "sounds.py", DOC = "doc", SCRATCH = "scratchpad";   // the editor tabs
const MAC = /Mac|iP(hone|ad)/.test(navigator.platform);
const CMD = MAC ? "Cmd" : "Ctrl";

// Remember code and settings in this browser (it may be switched off: then just don't).
const memory = {
  get(name, otherwise) {
    try { return JSON.parse(localStorage.getItem("livepy." + name)) ?? otherwise; } catch { return otherwise; }
  },
  set(name, value) { if (this.off) return; try { localStorage.setItem("livepy." + name, JSON.stringify(value)); } catch { /* fine */ } },
  names() { try { return Object.keys(localStorage).filter(k => k.startsWith("livepy.")); } catch { return []; } },
  off: false,                              // Reset: nothing is written any more until the page reloads
};
const firstTime = !memory.names().length;  // nothing kept in this browser: the first visit, or after Reset

// ------------------------------------------------------------------ the cheatsheet
const help = {};                           // function name -> { sign, what }
const sections = [];
for (const part of LIVEPY.cheatsheet.split(/^## /m).slice(1)) {
  const title = part.slice(0, part.indexOf("\n")).replace(/\s*\(.*\)/, "");
  const rows = [], notes = [];
  for (const line of part.split("\n").slice(1)) {
    const cells = line.startsWith("|") ? line.slice(1, -1).split(" | ").map(c => c.trim()) : null;
    if (cells?.length >= 2 && cells[0].includes("`")) rows.push(cells);
    else if (!cells && line.trim()) notes.push(line);
  }
  sections.push({ title, rows, notes: notes.join("\n") });
  for (const [sign, what] of rows) {
    for (const piece of sign.split("`, `")) {
      const name = piece.replace(/`/g, "").match(/^(?:midi\d?\.)?((?:fx\.)?[A-Za-z_]\w*)/)?.[1];
      if (name) help[name] ??= { sign: sign.replace(/`/g, ""), what: what.replace(/`/g, "") };
      const method = piece.replace(/`/g, "").match(/^\w+\.(\w+)\(/)?.[1];           // brk.mute( -> mute
      if (method) help[method] ??= { sign: sign.replace(/`/g, ""), what: what.replace(/`/g, "") };
    }
  }
}
for (const name of GEAR_OUTS) help[name] = help.midi;
help.fx = help["fx.delay"];
help.kit ??= help["kit"];

// The parameters of the built-in sounds: from the same table as the knobs.
for (const [call, type, title] of [["sound", "synth", "Parameters of midi.sound()"], ["kit", "drums", "Parameters of kit()"],
                                   ["smp.sound", "smp", "Parameters of smp.sound()"], ["brk.sound", "brk", "Parameters of brk.sound()"],
                                   ["fx.delay", "delay", "Parameters of fx.delay()"], ["fx.reverb", "reverb", "Parameters of fx.reverb()"]]) {
  const rows = paramsOf(type).map(p => {
    const range = p.choices ? p.choices.map(c => `"${c}"`).join(" ") + (p.list ? ` or the name of a loaded ${{ folders: "folder", loops: "loop" }[p.list] ?? "file"}` : "")
      : p.steps ? `a note length, 1/32 to 1` : `${p.min} to ${p.max}${p.unit ? " " + p.unit : ""}${p.real?.unit ? ` (${p.real.min} to ${p.real.max} ${p.real.unit})` : ""}${p.zero ? ` (0 = ${p.zero})` : ""}`;
    help[`${call}(${p.id}`] = { sign: `${p.id}=  ${range}`, what: p.help };
    return ["`" + p.id + "`", `${p.help}. ${range}${p.engine ? ` (${p.engine} only)` : ""}${p.if ? ` (with ${p.if[0]}="${p.if[1]}")` : ""}`];
  });
  sections.push({ title, rows: [["`presets`", Object.keys(LIVEPY.sounds[type].presets).map(n => `"${n}"`).join(" ")], ...rows], notes: "" });
}

const inline = text => escapeHtml(text).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*(.+?)\*\*/g, "$1");
function showSheet(filter = "") {
  const wanted = filter.trim().toLowerCase();
  $("sheet").innerHTML = sections.map(({ title, rows, notes }) => {
    const found = rows.filter(r => !wanted || r.join(" ").toLowerCase().includes(wanted));
    if (wanted ? !found.length : !rows.length && !notes) return "";
    return `<h3>${escapeHtml(title)}</h3><dl>${found.map(([sign, ...what]) =>
      `<div><dt>${escapeHtml(sign.replace(/`/g, ""))}</dt><dd>${inline(what.join(" | "))}</dd></div>`).join("")}</dl>` +
      (notes && !wanted ? `<p>${inline(notes).replace(/\n- /g, "<br>").replace(/^- /, "")}</p>` : "");
  }).join("") || `<p>Nothing found for “${escapeHtml(filter)}”.</p>`;
}

// ------------------------------------------------------------------ the code
// livecode.py is a script of a folder (js/scripts.js): the editor shows `current`.
const pieces = LIVEPY.pieces;
const scripts = new Scripts(memory, pieces);
const drafts = memory.get("drafts", {});   // "folder/name" -> your text, not saved in its folder yet
const played = {};                         // "folder/name" -> what Ctrl+S gave LivePy (for Examples, which don't change)
const keyOf = ({ folder, name }) => `${folder}/${name}`;
let current = memory.get("script", null);  // { folder, name }
if (!current || scripts.text(current.folder, current.name) === undefined) {      // the first time with folders
  const yours = memory.get("livecode"), mine = memory.get("mine"), example = pieces.find(p => p.code === yours);
  if (yours && !example) {                 // your code so far goes to "My scripts"
    scripts.all["My scripts"] ??= { files: {}, sequence: [[0, "4"]], loop: true };
    scripts.all["My scripts"].files["my code"] = yours;
    if (mine && mine !== yours && !pieces.some(p => p.code === mine)) scripts.all["My scripts"].files["my last code"] = mine;
    scripts.store();
    current = { folder: "My scripts", name: "my code" };
  } else current = { folder: EXAMPLES, name: (example ?? pieces[0]).title };
  memory.set("script", current);
}
if (firstTime) {                           // the first time, the sequencer plays every piece for 4 bars, in a loop
  Object.assign(scripts.all[EXAMPLES], { sequence: pieces.map((_, i) => [i, "4"]), loop: true });
  scripts.store();
}
const original = { [LIVECODE]: LIVEPY.pieces[0].code, [FUNCTIONS]: LIVEPY.files[FUNCTIONS] };
const draft = { [LIVECODE]: drafts[keyOf(current)] ?? scripts.text(current.folder, current.name), [FUNCTIONS]: memory.get("functions", original[FUNCTIONS]) };
const saved = { ...draft };                // what LivePy was given last
const good = { ...original };              // the last version that ran a whole bar without errors
const midiFiles = Object.fromEntries(Object.entries(LIVEPY.midifiles).map(
  ([name, data]) => [name, Uint8Array.from(atob(data), c => c.charCodeAt(0))]));
const yoursMidi = new Set();               // MIDI files added in this browser (IndexedDB "midi"): they can be deleted
let file = LIVECODE, savedAt = 0;
const docs = LIVEPY.docs ?? {};             // LivePy's docs/*.md: the Files tab, read only
let docName = docs[memory.get("doc")] !== undefined ? memory.get("doc") : docs["README.md"] !== undefined ? "README.md" : Object.keys(docs)[0];
draft[SCRATCH] = memory.get("scratchpad", "# Scratchpad: notes, ideas, bits of code. Kept in this browser and in Save project.\n");

const editor = new Editor($("code"), new Set(Object.keys(help).filter(n => /[a-z]/.test(n) && n !== "pulse")),
  text => {
    if (file === DOC) return;
    draft[file] = text;
    if (file === SCRATCH) memory.set("scratchpad", text);
    else if (file === SOUNDS) memory.set("soundsDraft", text !== saved[SOUNDS] ? text : null);
    else remember();
    showFiles();
  },
  name => showHint(name));

function remember() {
  memory.set("livecode", draft[LIVECODE]);
  if (draft[LIVECODE] === scripts.text(current.folder, current.name)) delete drafts[keyOf(current)];
  else drafts[keyOf(current)] = draft[LIVECODE];
  memory.set("drafts", drafts);
  memory.set("functions", draft[FUNCTIONS] === original[FUNCTIONS] ? null : draft[FUNCTIONS]);
}

const isCode = name => name === LIVECODE || name === FUNCTIONS;

function showFiles() {
  for (const tab of document.querySelectorAll("#tabs [role=tab]")) {
    const name = tab.dataset.file;
    tab.setAttribute("aria-selected", name === file);
    tab.classList.toggle("changed", (isCode(name) || name === SOUNDS) && draft[name] !== saved[name]);
  }
  $("tab-doc").textContent = docName ?? "docs";
  $("save").hidden = !isCode(file) && file !== SOUNDS;
  $("save").classList.toggle("changed", draft[file] !== saved[file]);
  $("restore").hidden = file !== FUNCTIONS || draft[FUNCTIONS] === original[FUNCTIONS];
  for (const item of document.querySelectorAll("#docList [data-doc]")) item.setAttribute("aria-current", item.dataset.doc === docName);
  showState();
}

const docPlaces = {};                      // doc -> how far you had read: it opens there again
function openFile(name) {
  if (file === DOC) docPlaces[shownDoc] = editor.scroller.scrollTop;
  file = name;
  if (name === DOC) editor.show(docs[docName] ?? "No docs found: build.py takes them from LivePy's docs folder.", { mode: "markdown", readOnly: true, top: docPlaces[docName] });
  else editor.show(draft[name], { mode: name === SCRATCH ? "text" : "python" });
  shownDoc = docName;
  showFiles();
}
let shownDoc = docName;

/* The Files tab: a doc opens in the third editor tab, read only. */
function openDoc(name) {
  docName = name;
  memory.set("doc", name);
  openFile(DOC);
}

function showHint(name) {
  const found = help[name];
  $("hint").innerHTML = found ? `<b>${escapeHtml(found.sign)}</b><br>${escapeHtml(found.what)}`
    : `Put the cursor on an underlined name to see what it does.`;
}

/* Save: LivePy plays it from the next step, and the script is kept in its folder (Examples don't
   change). While the sequencer plays, a script that isn't playing waits for its turn. */
function save() {
  if (file === SOUNDS) return saveSounds();
  if (!isCode(file)) {
    log("info", "page", file === DOC ? `${docName} is LivePy's documentation: read only here. Copy what you need to the scratchpad.`
      : "The scratchpad is kept as you type, and Save project puts it in the project.");
    return;
  }
  savedAt = performance.now();
  if (file === LIVECODE) {
    const here = { ...current }, text = draft[LIVECODE];
    played[keyOf(here)] = text;
    if (!scripts.readOnly(here.folder)) {
      scripts.put(here.folder, here.name, text).catch(error => log("warn", "page", `Saved in this browser, but not in the folder on your disk: ${error.message}.`));
      delete drafts[keyOf(here)];
      memory.set("drafts", drafts);
    }
    if (sequenceOn() && status.playing && playingScript() !== here.name) {
      sendSequence();
      log("info", "page", `Saved “${here.name}”: the sequence plays it when it gets there.`);
      showFiles();
      showScripts();
      return;
    }
  }
  saved[file] = draft[file];
  engine.send("save", file, draft[file]);
  if (sequenceOn()) sendSequence();
  showFiles();
  showScripts();
}

// ------------------------------------------------------------------ Open: folders of scripts
const soundsOf = text => text?.match(/^#\s*sounds:\s*(.+)$/m)?.[1].split(",").map(n => n.trim()).filter(Boolean);

function showScripts() {
  const { folder, name } = current, names = scripts.names(folder), ro = scripts.readOnly(folder);
  const playing = sequenceOn() && status.playing ? playingScript() : null;
  const option = (value, text) => `<option value="${escapeHtml(value)}">${escapeHtml(text)}</option>`;
  $("example").innerHTML =
    `<optgroup label="${escapeHtml(folder)}${scripts.linked(folder) ? " (on your disk)" : ""}">${names.map((n, i) =>
      option("s:" + n, `${i}  ${n}${drafts[keyOf({ folder, name: n })] !== undefined ? " *" : ""}${n === playing ? "  ▶" : ""}`)).join("")}</optgroup>` +
    `<optgroup label="Other folders">${scripts.folders().filter(f => f !== folder).map(f => option("f:" + f, `📁 ${f}`)).join("")}</optgroup>` +
    `<optgroup label="This script">${option("a:new", "New script…")}${option("a:saveas", "Save as…")}${ro ? "" : option("a:rename", "Rename…")}` +
      `${drafts[keyOf(current)] !== undefined ? option("a:revert", "Undo my changes") : ""}${ro ? "" : option("a:delete", "Delete…")}</optgroup>` +
    `<optgroup label="Folders">${option("a:newfolder", "New folder…")}${option("a:load", "Open a folder from your disk…")}` +
      `${option("a:savefolder", scripts.canLink ? "Save this folder to your disk…" : "Download this folder (.zip)")}${ro ? "" : option("a:forget", "Remove this folder…")}</optgroup>`;
  $("example").value = "s:" + name;
}

/* Open a script: the editor shows it, and LivePy plays it (unless the sequencer is playing). */
function openScript(folder, name, play = true) {
  if (scripts.text(folder, name) === undefined) return;
  current = { folder, name };
  memory.set("script", current);
  draft[LIVECODE] = drafts[keyOf(current)] ?? scripts.text(folder, name);
  remember();
  openFile(LIVECODE);
  showSequence();
  showScripts();
  if (!play || (sequenceOn() && status.playing)) {
    if (play) log("info", "page", `Showing “${name}”. The sequence plays on; ${CMD}+S puts your changes in when it is that script's turn.`);
    return;
  }
  const sounds = pieces.find(p => p.code === scripts.text(folder, name))?.sounds ?? soundsOf(scripts.text(folder, name));
  if (sounds) {
    if (sound) {                           // undo what the previous script did with midi.cc()
      sound.resetControls();
      for (const n of OUTPUTS) for (const p of ["pan", "delay", "reverb"]) sound.set(n, p, patches.value(n, p));
    }
    sounds.slice(0, 4).forEach((preset, slot) => {
      if (routes[slot].startsWith("midi:") || !patches.exists("synth", preset)) return;      // your gear stays connected
      setRoute(slot, "synth");
      if (patches.devices[OUTPUTS[slot]].preset !== preset) patches.choose(OUTPUTS[slot], preset);
    });
  }
  save();
}

function openFolder(folder) {
  if (!scripts.readOnly(folder) && !scripts.names(folder).length) scripts.all[folder].files.start = TEMPLATE;
  const project = scripts.all[folder]?.project;
  if (project && !scripts.readOnly(folder)) return openProject(folder, project);
  openScript(folder, scripts.names(folder)[0]);
}

// ------------------------------------------------------------------ sounds.py: the knobs as code
/* sounds.py mirrors every preset, knob and the mixer as code (web-only calls: .sound(), kit(),
   fx.delay(), .volume() ...). Turn a knob and its line changes. Edit it and save: Python runs it with
   web.board in "hand" mode (Page.sounds), so what it sets comes back as knob values, not as code
   values: livecode.py still wins over them, as over the knobs. A device it doesn't mention goes back
   to its first preset. Save project keeps it in the folder as sounds.py; the scripts stay as you
   wrote them (older pages put the sounds on top of every script between two "# ---" lines: Save
   project takes those blocks out). */
const BLOCK_START = "# --- sounds: Save project writes these lines from the knobs and the mixer ---";
const BLOCK_END = "# --- end of the sounds ---";
const SOUNDS_HEAD = `# sounds.py: every sound, effect and the mixer of this page, as code. Only the web version has these.
# Turn a knob and its line changes here. Change a line and save (Ctrl+S): the knobs follow.
# What livecode.py sets wins over these, as it does over the knobs. Save project keeps it with the folder.`;

function soundsText() {
  const code = devices => devices.flatMap(device => patches.code(device).split("\n"));
  const call = { drums: "kit", delay: "fx.delay", reverb: "fx.reverb", master: "fx.master" }, mixer = [];
  for (const track of TRACKS) {
    const hand = param => patches.hand("mixer", `${track}.${param}`), name = call[track] ?? track;
    if (Math.abs(hand("volume") - 100) > 0.05) mixer.push(`${name}.volume(${patches.tidy(hand("volume"))})`);
    const sends = MIDI_ONLY.includes(track) || RETURNS.includes(track) ? [] : ["delay", "reverb"].filter(fx => hand(fx) > 0.05).map(fx => `${fx}=${patches.tidy(hand(fx))}`);
    if (sends.length) mixer.push(`${name}.send(${sends.join(", ")})`);
    if (hand("mute") === "On") mixer.push(`${name}.mute()`);
    if (hand("solo") === "On") mixer.push(`${name}.solo()`);
  }
  return [SOUNDS_HEAD, "", "# The sounds", ...code([...OUTPUTS, "drums", "smp", "brk"]),
    "", "# The effects and the master", ...code(["delay", "reverb", "master"]),
    "", mixer.length ? "# The mixer" : "# The mixer: every track at 0 dB, nothing muted or soloed, no sends", ...mixer, ""].join("\n");
}

/* The knobs changed: sounds.py follows, unless you are changing it yourself (then it waits). */
let mirrorTimer = 0;
function mirrorSounds() {
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(() => {
    if (draft[SOUNDS] !== saved[SOUNDS]) return showFiles();
    const text = soundsText();
    if (text === saved[SOUNDS]) return;
    draft[SOUNDS] = saved[SOUNDS] = text;
    if (file === SOUNDS) editor.show(text, { keep: true, mode: "python" });
    showFiles();
  }, 150);
}

/* Save sounds.py: Python runs it (Page.sounds) and answers with what it set: gotHand(). */
let pendingSounds = null;
function saveSounds(text = draft[SOUNDS]) {
  pendingSounds = text;
  if (!engine.ready) return log("info", "page", "sounds.py is set as soon as Python has started.");
  engine.send("sounds", text);
}

/* [[device, param, value], ...] from sounds.py: the knobs as it says, every other device at its first preset. */
function gotHand(list) {
  const text = pendingSounds;
  pendingSounds = null;
  if (list === false) {                   // the error is in the log
    const line = /sounds\.py line (\d+)/.exec($("log").lastElementChild?.textContent ?? "");
    if (file === SOUNDS && line) editor.mark(+line[1]);
    return;
  }
  const devices = Object.fromEntries(Object.keys(patches.devices).map(device => [device, { preset: FIRST_PRESETS[device], hand: {} }]));
  for (const [device, param, value] of list) {
    const d = devices[device];
    if (!d) continue;
    if (param === "preset") { d.preset = value; d.hand = {}; } else d.hand[param] = value;
  }
  patches.restore({ scale: SCALE, devices });
  const fresh = soundsText();
  if (file === SOUNDS && draft[SOUNDS] !== text) return;   // typed on meanwhile: keep that
  draft[SOUNDS] = saved[SOUNDS] = fresh;
  memory.set("soundsDraft", null);
  if (file === SOUNDS) { editor.show(fresh, { keep: true, mode: "python" }); editor.mark(0); }
  showFiles();
  log("info", "sounds", `sounds.py is set: ${list.length} value${list.length === 1 ? "" : "s"}; the knobs show them.`);
}

/* An older page's block of sounds on top of a script: out, with the empty line after it. */
const withoutBlock = text => {
  const start = text.indexOf(BLOCK_START), end = text.indexOf(BLOCK_END);
  return start >= 0 && end > start ? text.slice(0, start) + text.slice(end + BLOCK_END.length).replace(/^\n\n?/, "\n") : text;
};

function projectSettings() {
  return {
    livepy: 1, saved: new Date().toISOString(), script: current.name,
    sounds: patches.snapshot(), routes: [...routes], midiout: gear.all,
    functions: draft[FUNCTIONS] !== original[FUNCTIONS] ? draft[FUNCTIONS] : null,
    scratchpad: draft[SCRATCH], clock: { ...clock.s },
  };
}

/* The samples, impulse responses and MIDI files of yours the project uses (built-in ones come with the page). */
function usedMedia() {
  const folders = new Set(), irs = new Set();
  for (const d of Object.values(patches.devices)) {
    for (const [id, p] of Object.entries(patches.params[d.type])) {
      for (const value of [d.hand[id], d.code[id]]) {
        if (p.list === "folders" && value && folderKind(value) === "yours") folders.add(value);
        if (p.list === "irs" && value && lists.irs.includes(value) && !(value in LIVEPY.irs)) irs.add(value);
      }
    }
  }
  return { folders: [...folders], irs: [...irs], midi: [...yoursMidi] };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function describeMedia({ folders, irs, midi }) {
  const files = folders.reduce((sum, f) => sum + (catalog.get(f)?.length ?? 0), 0);
  const parts = [folders.length && `${plural(folders.length, "sample folder")} (${plural(files, "file")}: ${folders.join(", ")})`,
    irs.length && plural(irs.length, "impulse response"), midi.length && plural(midi.length, "MIDI file")].filter(Boolean);
  return parts.length ? parts.join(", ") : "";
}

/* The Save project window: with or without the samples. */
function askSaveProject() {
  const text = describeMedia(usedMedia());
  $("usedMedia").textContent = text ? `It uses ${text}. Built-in samples come with the page.` : "It uses only built-in samples: they come with the page.";
  $("withSamples").checked = Boolean(text) && memory.get("withSamples", false);
  $("withSamples").disabled = !text;
  openDialog("saveBox");
}
$("saveNow").onclick = () => {
  memory.set("withSamples", $("withSamples").checked);
  $("saveBox").close();
  saveProject($("withSamples").checked);
};

/* A file's kind from its first bytes, for its name in the zip. */
function audioExtension(bytes) {
  const head = String.fromCharCode(...new Uint8Array(bytes.slice(0, 4)));
  return head === "RIFF" ? ".wav" : head === "FORM" ? ".aif" : head === "fLaC" ? ".flac" : head === "OggS" ? ".ogg"
    : head.startsWith("ID3") || new Uint8Array(bytes)[0] === 0xff ? ".mp3" : ".wav";
}

/* The folder's files, and samples/<folder>/, irs/, midifiles/: download it as one .zip. */
async function downloadProject(folder, media) {
  const files = scripts.filesOf(folder), kits = await stored.all("kits"), irs = await stored.all("irs"), midis = await stored.all("midi");
  let count = 0;
  for (const name of media.folders) for (const file of catalog.get(name) ?? []) {
    const bytes = kits[`${name}/${file}`];
    if (bytes) { files[`samples/${name}/${file}${audioExtension(bytes)}`] = new Uint8Array(bytes); count++; }
  }
  for (const name of media.irs) if (irs[name]) { files[`irs/${name}${audioExtension(irs[name])}`] = new Uint8Array(irs[name]); count++; }
  for (const name of media.midi) if (midis[name] || midiFiles[name]) { files[`midifiles/${name}`] = new Uint8Array(midis[name] ?? midiFiles[name]); count++; }
  download(zip(files), `${folder}.zip`);
  return count;
}

/* Opening a folder that brought its own files (saved with its samples): into the Library. */
async function loadMedia(found) {
  if (!found || !(found.samples.length + found.irs.length + found.midi.length)) return;
  makeSound();
  const folders = new Set(found.samples.map(([folder]) => folder));
  for (const folder of folders) { sound.forget(folder); catalog.delete(folder); try { await stored.removeFolder(folder); } catch { /* not stored */ } }
  let bad = 0;
  for (const [folder, file, bytes] of found.samples) {
    const name = file.replace(/\.\w+$/, "");
    try {
      sound.addAudio("kits", `${folder}/${name}`, await sound.ctx.decodeAudioData(bytes.slice(0)));
      catalogue(folder, [name]);
      yours.add(folder);
      await stored.put("kits", `${folder}/${name}`, bytes).catch(() => {});
    } catch { bad++; }
  }
  for (const [file, bytes] of found.irs) {
    const name = file.replace(/\.\w+$/, "");
    try {
      sound.addAudio("irs", name, await sound.ctx.decodeAudioData(bytes.slice(0)));
      if (!lists.irs.includes(name)) lists.irs.push(name);
      await stored.put("irs", name, bytes).catch(() => {});
    } catch { bad++; }
  }
  for (const [name, bytes] of found.midi) {
    midiFiles[name] = new Uint8Array(bytes);
    yoursMidi.add(name);
    if (engine.ready) engine.send("midifile", name, [...midiFiles[name]]);
    await stored.put("midi", name, bytes).catch(() => {});
  }
  const parts = [found.samples.length && `${plural(found.samples.length, "sample")} in ${plural(folders.size, "folder")} (${[...folders].join(", ")})`,
    found.irs.length && plural(found.irs.length, "impulse response"), found.midi.length && plural(found.midi.length, "MIDI file")].filter(Boolean);
  log("info", "page", `This project brings its own files: ${parts.join(", ")}. They are in the Library now${bad ? `; ${bad} could not be read` : ""}.`);
  panel.news(panel.device);
}

async function saveProject(withSamples = false) {
  let { folder } = current;
  try {
    if (scripts.readOnly(folder)) {        // Examples don't change: the project becomes a folder of yours
      const name = ask("Save project: the name of a new folder for it", "My project");
      if (!name) return;
      if (scripts.has(name) && !confirm(`There is already a folder “${name}”. Save the project into it?`)) return;
      const { rows, loop } = scripts.sequence(folder), names = scripts.names(folder);
      const used = [...new Set([current.name, ...rows.map(([n]) => names[mod(n, names.length)])])];
      scripts.all[name] ??= { files: {}, sequence: [], loop: true };
      used.forEach((n, i) => { scripts.all[name].files[`${i} ${n}`] = drafts[keyOf({ folder, name: n })] ?? scripts.text(folder, n); });
      const moved = scripts.names(name), at = n => moved.indexOf(`${used.indexOf(n)} ${n}`);
      Object.assign(scripts.all[name], { sequence: rows.map(([n, length]) => [at(names[mod(n, names.length)]), length]), loop });
      current = { folder: name, name: `0 ${current.name}` };
      folder = name;
    }
    const own = scripts.all[folder];
    let cleaned = 0;
    for (const name of scripts.names(folder)) {
      const key = keyOf({ folder, name }), text = name === current.name ? draft[LIVECODE] : drafts[key] ?? scripts.text(folder, name);
      own.files[name] = withoutBlock(text);
      if (own.files[name] !== text) cleaned++;
      delete drafts[key];
    }
    if (draft[SOUNDS] !== saved[SOUNDS]) log("warn", "page", "sounds.py has changes you didn't save: the project keeps the knobs as they are. Save sounds.py, then Save project again.");
    own.sounds = soundsText();
    delete own.block;
    const media = usedMedia();
    own.project = { ...projectSettings(), media: withSamples ? media : null };
    scripts.store();
    memory.set("drafts", drafts);
    memory.set("script", current);
    draft[LIVECODE] = own.files[current.name];
    remember();
    openFile(LIVECODE);
    showSequence();
    let where = "in this browser";
    if (scripts.linked(folder)) { await scripts.writeAll(folder); where = "in its folder on your disk"; }
    else if (withSamples) where = "in this browser";             // the .zip below is the copy on your disk
    else if (scripts.canLink) where = `in “${await scripts.saveToDisk(folder)}” on your disk (saving writes there from now on)`;
    else { await scripts.saveToDisk(folder); where = `in this browser, and downloaded as “${folder}.zip”`; }
    log("info", "page", `Saved the project “${folder}” ${where}: ${scripts.names(folder).length} script${scripts.names(folder).length === 1 ? "" : "s"}, sounds.py, the mixer, MIDI settings, clock and sequence.` +
      (cleaned ? ` The sounds an older version put on top of ${cleaned} script${cleaned === 1 ? "" : "s"} are now only in sounds.py.` : ""));
    if (withSamples) {
      const count = await downloadProject(folder, media);
      log("info", "page", `Downloaded “${folder}.zip” with ${plural(count, "file")} of samples, impulse responses and MIDI files (${describeMedia(media)}). ` +
        "Unzip it and open the folder (Open → Open a folder from your disk): its samples go into the Library.");
    }
    save();
  } catch (error) {
    scripts.store();
    if (error.name === "AbortError") log("info", "page", `Saved the project “${folder}” in this browser only (no folder on your disk chosen).`);
    else log("warn", "page", `The project is saved in this browser, but not on your disk: ${error.message}.`);
    showScripts();
  }
}

/* Open a project: its sounds, mixer, outputs, MIDI settings and functions.py come back, then its script. */
function openProject(folder, project) {
  patches.restore(project.sounds);
  if (project.midiout) { gear.all = upgradeGear(project.midiout); memory.set("midiout", gear.all); }
  const stored = fullRoutes(project.routes ?? []);
  for (const device of GEAR_OUTS) setRoute(slotOf(device), stored[slotOf(device)]);
  tellOutputs();
  if (typeof project.scratchpad === "string") {
    draft[SCRATCH] = project.scratchpad;
    memory.set("scratchpad", project.scratchpad);
    if (file === SCRATCH) editor.show(draft[SCRATCH], { mode: "text" });
  }
  if (project.clock) clock.restore(project.clock);
  const text = scripts.all[folder]?.sounds;                                     // edited outside the page? it counts
  if (text) saveSounds(project.sounds?.scale === SCALE ? text : upgradeSoundsText(text));
  if (project.functions && project.functions !== draft[FUNCTIONS]) {
    draft[FUNCTIONS] = saved[FUNCTIONS] = project.functions;
    remember();
    engine.send("save", FUNCTIONS, project.functions);
  }
  const name = scripts.names(folder).includes(project.script) ? project.script : scripts.names(folder)[0];
  openScript(folder, name);
  log("info", "page", `Opened the project “${folder}”: its sounds, mixer, MIDI settings, clock, sequence and scratchpad.`);
}

const ask = (question, answer) => { const text = prompt(question, answer); return text === null ? null : text.trim().replace(/\.py$/, "").replace(/[\\:*?"<>|]/g, ""); };

async function openMenu(value) {
  const [kind, what] = [value.slice(0, 2), value.slice(2)], { folder, name } = current;
  showScripts();                           // the list shows the script again, whatever was picked
  const own = scripts.readOnly(folder) ? "My scripts" : folder;
  const ensure = target => { if (!scripts.has(target)) { scripts.all[target] = { files: {}, sequence: [[0, "4"]], loop: true }; scripts.store(); } };
  try {
    if (kind === "s:") return openScript(folder, what);
    if (kind === "f:") {
      if (await scripts.refresh(what).catch(() => false)) log("info", "page", `Read “${what}” again from your disk.`);
      return openFolder(what);
    }
    if (what === "new") {
      const n = ask(`Name of the new script (in “${own}”):`, scripts.freeName(own));
      if (!n) return;
      ensure(own);
      if (scripts.text(own, n) !== undefined) return log("warn", "page", `“${n}” is already in “${own}”.`);
      await scripts.put(own, n, TEMPLATE);
      return openScript(own, n);
    }
    if (what === "saveas") {
      const answer = ask("Save as: a name, or folder/name:", `${own}/${scripts.readOnly(folder) ? name.toLowerCase() : name + " 2"}`);
      if (!answer) return;
      const [to, n] = answer.includes("/") ? [answer.slice(0, answer.lastIndexOf("/")).trim(), answer.slice(answer.lastIndexOf("/") + 1).trim()] : [own, answer];
      if (!to || !n || scripts.readOnly(to)) return log("warn", "page", "Examples can't change: save in one of your folders.");
      ensure(to);
      if (scripts.text(to, n) !== undefined && !confirm(`“${n}” is already in “${to}”. Replace it?`)) return;
      await scripts.put(to, n, draft[LIVECODE]);
      delete drafts[keyOf(current)];
      current = { folder: to, name: n };
      memory.set("script", current);
      remember();
      showSequence();
      showScripts();
      return log("info", "page", `Saved as “${n}” in “${to}”${scripts.linked(to) ? ", also on your disk" : ""}.`);
    }
    if (what === "rename") {
      const n = ask("New name:", name);
      if (!n || n === name) return;
      if (scripts.text(folder, n) !== undefined) return log("warn", "page", `“${n}” is already in “${folder}”.`);
      const text = drafts[keyOf(current)];
      await scripts.rename(folder, name, n);
      delete drafts[keyOf(current)];
      current = { folder, name: n };
      if (text !== undefined) drafts[keyOf(current)] = text;
      memory.set("script", current);
      remember();
      showSequence();
      return showScripts();
    }
    if (what === "revert") {
      delete drafts[keyOf(current)];
      memory.set("drafts", drafts);
      return openScript(folder, name, false);
    }
    if (what === "delete") {
      if (!confirm(`Delete “${name}” from “${folder}”?${scripts.linked(folder) ? " It is also deleted from the folder on your disk." : ""} This can't be undone.`)) return;
      await scripts.remove(folder, name);
      delete drafts[keyOf(current)];
      memory.set("drafts", drafts);
      return scripts.names(folder).length ? openScript(folder, scripts.names(folder)[0]) : openFolder(EXAMPLES);
    }
    if (what === "newfolder") {
      const n = ask("Name of the new folder:", "My set");
      if (!n) return;
      if (scripts.has(n)) return log("warn", "page", `There is already a folder “${n}”.`);
      scripts.newFolder(n);
      log("info", "page", `Made “${n}” with one script. ${scripts.canLink ? "Open → Save this folder to your disk… links it to a folder there." : ""}`);
      return openFolder(n);
    }
    if (what === "load") {
      if (!scripts.canLink) return $("scriptFolder").click();
      const opened = await scripts.openFromDisk();
      await loadMedia(scripts.found);
      log("info", "page", `Opened “${opened}” from your disk: ${scripts.names(opened).length} scripts. Saving writes there too.`.replace(" 1 scripts", " 1 script"));
      return openFolder(opened);
    }
    if (what === "savefolder") {
      const where = await scripts.saveToDisk(folder);
      return log("info", "page", where === "zip" ? `Downloaded “${folder}.zip”.` : `Saved “${folder}” in “${where}” on your disk. From now on saving writes there too.`);
    }
    if (what === "forget") {
      if (!confirm(`Remove the folder “${folder}” and its ${scripts.names(folder).length} scripts from this page?${scripts.linked(folder) ? " The folder on your disk stays as it is." : " This can't be undone: Download it first if you want to keep it."}`)) return;
      await scripts.forget(folder);
      for (const key of Object.keys(drafts)) if (key.startsWith(folder + "/")) delete drafts[key];
      memory.set("drafts", drafts);
      return openFolder(EXAMPLES);
    }
  } catch (error) {
    if (error.name !== "AbortError") log("warn", "page", `That didn't work: ${error.message}.`);
  }
}

// ------------------------------------------------------------------ the script sequencer: rows of a script number and how long
let sequencing = firstTime && current.folder === EXAMPLES;    // the sequencer is on (the first time: every piece)
let seqStatus = null;                      // { row, cued, bars, elapsed } from LivePy
const sequenceOn = () => sequencing;
const playingScript = () => {
  const { rows } = scripts.sequence(current.folder), names = scripts.names(current.folder);
  const row = rows[seqStatus?.row];
  return row && names.length ? names[mod(row[0], names.length)] : null;
};

function showSequence() {
  const { rows, loop } = scripts.sequence(current.folder), names = scripts.names(current.folder);
  const html = rows.map(([n, length], i) => `<li data-row="${i}">
      <button class="cue" data-cue="${i}" title="${sequencing ? "Play this row from the next bar" : "Open this row's script"}">${i}</button>
      <select data-script="${i}" aria-label="Script of row ${i}">${names.map((name, k) => `<option value="${k}">${k} ${escapeHtml(name)}</option>`).join("")}</select>
      <input data-length="${i}" value="${escapeHtml(length)}" aria-label="Row ${i}: bars, or a condition like every(64)" title="Bars, or a condition like every(64)" spellcheck="false" autocomplete="off">
      <button class="remove" data-remove="${i}" aria-label="Remove row ${i}" title="Remove this row">×</button></li>`).join("");
  if ($("seqRows").dataset.html !== html || $("seqRows").dataset.names !== names.join("/")) {
    $("seqRows").innerHTML = html;
    $("seqRows").dataset.html = html;
    $("seqRows").dataset.names = names.join("/");
    rows.forEach(([n], i) => { $("seqRows").querySelector(`[data-script="${i}"]`).value = names.length ? mod(n, names.length) : 0; });
  }
  $("seqLoop").checked = loop;
  $("seqOn").setAttribute("aria-pressed", sequencing);
  $("seq").classList.toggle("on", sequencing);
  showSeqStatus(seqStatus);
}

function sendSequence() {
  const { folder } = current, { rows, loop } = scripts.sequence(folder), names = scripts.names(folder);
  const text = name => scripts.readOnly(folder) ? played[keyOf({ folder, name })] ?? scripts.text(folder, name) : scripts.text(folder, name);
  engine.send("sequence", names.length ? rows.map(([n, length]) => { const name = names[mod(n, names.length)]; return [name, text(name), length]; }) : [], sequencing, loop);
}

function changeSequence(change) {
  const { rows, loop } = scripts.sequence(current.folder), copy = rows.map(r => [...r]);
  const after = change(copy) ?? { rows: copy, loop };
  scripts.setSequence(current.folder, after.rows ?? copy, after.loop ?? loop);
  showSequence();
  if (sequencing) sendSequence();
}

function showSeqStatus(st) {
  const previous = seqStatus?.row;
  seqStatus = st;
  for (const li of $("seqRows").children) {
    const i = +li.dataset.row, here = st && st.row === i;
    li.classList.toggle("playing", Boolean(here));
    li.classList.toggle("cued", Boolean(st && st.cued === i));
    li.style.setProperty("--done", here && st.bars ? Math.min(1, st.elapsed / st.bars).toFixed(3) : here ? "1" : "0");
  }
  if (st && st.row !== previous && st.row !== null) {
    if ($("seqFollow").checked) {
      const name = playingScript();
      if (name && name !== current.name) openScript(current.folder, name, false);
    }
    showScripts();
  }
}
// ------------------------------------------------------------------ sounds: patches, presets, the editor panel
let sound = null;                          // made at the first Play: browsers only allow sound after a click
const patches = new Patches(LIVEPY.sounds, memory, changed, device => { panel.news(device); showOutputs(); });
patches.onStore = mirrorSounds;            // sounds.py follows the knobs
saved[SOUNDS] = soundsText();
if (patches.upgraded && memory.get("soundsDraft")) memory.set("soundsDraft", upgradeSoundsText(memory.get("soundsDraft")));
draft[SOUNDS] = memory.get("soundsDraft") ?? saved[SOUNDS];
// Audio files: impulse responses, and the sample library (folders of numbered files): built in,
// from the build (samples/ and loops/), and loaded here (kept in this browser).
const lists = { irs: Object.keys(LIVEPY.irs), folders: [] };
const catalog = new Map();                 // folder -> its file names, in order: the numbers
function catalogue(folder, names) {
  catalog.set(folder, [...new Set([...(catalog.get(folder) ?? []), ...names])].sort(byName));
  lists.folders = [...catalog.keys()];
}
for (const [folder, names] of Object.entries(BUILT_IN_FILES)) catalogue(folder, names);
for (const [folder, files] of Object.entries(LIVEPY.kits ?? {})) catalogue(folder, Object.keys(files));
const yours = new Set();                   // folders loaded in this browser (they can be deleted)
const folderKind = folder => folder in BUILT_IN_FILES ? "built-in" : yours.has(folder) ? "yours" : "page";

const library = new Library($("library"), {
  folders: () => catalog,
  kind: folderKind,
  irs: () => lists.irs.map(name => [name, !(name in LIVEPY.irs)]),
  async play(folder, n) {
    makeSound();
    await sound.ctx.resume();
    await sound.loaded;
    const file = sound.file(folder, n);
    if (!file) return;
    const source = new AudioBufferSourceNode(sound.ctx, { buffer: file.buffer, playbackRate: file.fix ?? 1 });
    const amp = new GainNode(sound.ctx, { gain: Math.min(4, file.gain) * 0.6 });
    source.connect(amp).connect(sound.master);
    library.playing?.stop();
    library.playing = source;
    source.start();
  },
  async removeFolder(folder) {
    try { await stored.removeFolder(folder); } catch { /* not stored */ }
    sound?.forget(folder);
    catalog.delete(folder);
    yours.delete(folder);
    lists.folders = [...catalog.keys()];
    panel.news(panel.device);
  },
  async removeFile(folder, name) {
    try { await stored.remove("kits", `${folder}/${name}`); } catch { /* not stored */ }
    sound?.forget(folder, name);
    const left = (catalog.get(folder) ?? []).filter(n => n !== name);
    if (left.length) catalog.set(folder, left); else { catalog.delete(folder); yours.delete(folder); }
    lists.folders = [...catalog.keys()];
    panel.news(panel.device);
  },
  midi: () => Object.keys(midiFiles).sort(byName).map(name => [name, yoursMidi.has(name)]),
  async removeMidi(name) {
    try { await stored.remove("midi", name); } catch { /* not stored */ }
    delete midiFiles[name];
    yoursMidi.delete(name);
    engine.send("forget_midifile", name);
  },
  async removeIr(name) {
    try { await stored.remove("irs", name); } catch { /* not stored */ }
    sound?.reverb.files.delete(name);
    lists.irs = lists.irs.filter(n => n !== name);
    if (patches.value("reverb", "ir") === name) patches.byHand("reverb", "ir", patches.params.reverb.ir.def);
    panel.news(panel.device);
  },
  load(how, folder) {
    if (how === "midi") return $("file").click();
    if (how === "ir") { loading = { ...patches.params.reverb.ir, library: true }; return $("audioFile").click(); }
    loading = how === "into" ? { list: "folders", library: true, into: folder } : "library";
    $(how === "folder" ? "folderFile" : "loopFiles").click();
  },
});
const openLibrary = folder => library.open(folder ?? (panel.device && patches.devices[panel.device] && panel.fileParams?.(patches.devices[panel.device].type)
  ? patches.value(panel.device, panel.fileParams(patches.devices[panel.device].type)[0]) : undefined));
let loading = null;                        // the parameter the file picker is for

/* A value changed (knob, preset, code): to the sound, and to MIDI gear where that is asked for. */
function changed(device, param, value, time) {
  sound?.set(device, param, value, time);
  const at = time ?? performance.now() / 1000;
  if (device === "mixer") {
    const [track, what] = param.split("."), port = gearPort(track);
    if (what === "volume" && port) gear.sendVolume(track, port, value, at);
    else if (value === "On" && (what === "mute" || what === "solo")) for (const t of GEAR_OUTS) if (muted(t) && gearPort(t)) gear.allOff(t, gearPort(t), at);
  } else if (OUTPUTS.includes(device) && gearPort(device)) {
    gear.sendKnob(device, gearPort(device), patches.params.synth[param], value, at);
  }
}

const panel = new Panel($("sound"), patches, {
  play: tryIt,
  list: kind => lists[kind],
  load(param, files, how) {
    if (files) return loadFiles(param, files);
    loading = param;
    $({ folder: "folderFile", files: "loopFiles" }[how] ?? "audioFile").click();
  },
  files: folder => catalog.get(folder) ?? null,
  library: () => openLibrary(),
  changed() { showOutputs(); tellPresets(); showExpand(); },
  shows,
  midiOut: device => openTrack(device, "midi"),
  views: {                                 // windows that aren't a sound: drawn by their own file
    midi: { draw: (host, device) => gear.draw(host, device), refresh: () => gear.refresh() },
    clock: { draw: host => clock.draw(host), refresh: () => clock.refresh() },
  },
});

/* What the editor of brk shows: the loop and its slices. */
function shows() {
  const v = patches.values("brk"), loop = sound?.file(v.folder, v.loop);
  if (!loop) return null;
  return {
    name: `${v.folder}/${loop.name}`, length: loop.buffer.duration, cuts: sound.cuts(loop, sound.sliceCount(loop, v), v.mode), beats: sound.beatsOf(loop, v),
    guessed: !v.beats && !loop.known, rate: sound.loopRate(loop, v),
    peaks(width) {                         // [low, high] of every column
      if (loop.peaks?.length !== width) {
        const data = loop.buffer.getChannelData(0), per = data.length / width;
        loop.peaks = Array.from({ length: width }, (_, i) => {
          let low = 0, high = 0;
          for (let j = Math.floor(i * per); j < Math.floor((i + 1) * per); j++) { low = Math.min(low, data[j]); high = Math.max(high, data[j]); }
          return [low * loop.gain, high * loop.gain];
        });
      }
      return loop.peaks;
    },
  };
}

function makeSound() {
  if (sound) return;
  sound = new Sound();
  for (const device of Object.keys(DEVICES)) {
    for (const [param, value] of Object.entries(patches.values(device))) sound.set(device, param, value);
  }
  sound.setTempo(status.tempo);
  sound.onMissing = (name, kind) => log("warn", "page", {
    synth: `There is no folder “${name}” in this browser, so the Sampler plays a plain tone. Load it in the sound editor.`,
    drum: `There is no folder “${name}” in this browser, so the drum plays its synth sound. Load it in the drum editor (key 5).`,
    folder: `There is no folder “${name}” in this browser, so smp is silent. Load it in the smp editor (key 6).`,
    name: `There is no sample with that name in ${name.split(": ")[0]}: smp("${name.split(": ")[1]}") is silent.`,
    loop: `There is no folder “${name}” in this browser, so brk is silent. Load it in the brk editor (key 7).`,
  }[kind]);
  sound.loaded = loadAudio();                // Play and Try it wait for this: no synth instead of your sample
}

async function loadAudio() {
  const bytes = data => Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer;
  try { await stored.migrate(); } catch { /* no IndexedDB: nothing to move */ }
  const built = {
    irs: LIVEPY.irs,
    kits: Object.fromEntries(Object.entries(LIVEPY.kits ?? {}).flatMap(([folder, files]) => Object.entries(files).map(([name, data]) => [`${folder}/${name}`, data]))),
  };
  for (const kind of ["irs", "kits"]) {
    const files = Object.fromEntries(Object.entries(built[kind]).map(([name, data]) => [name, bytes(data)]));
    Object.assign(files, await stored.all(kind));
    for (const [name, data] of Object.entries(files)) {
      try { sound.addAudio(kind, name, await sound.ctx.decodeAudioData(data)); }
      catch { log("warn", "page", `The file “${name}” (${kind === "irs" ? "impulse response" : "sample"}) can't be read.`); }
    }
  }
  sound.ready = true;
  if (sound.reverb.files.has(sound.reverb.v.ir)) sound.reverb.build();
  panel.news(panel.device);
}

/* Files from a picker or dropped on the panel: param is where they go (see Panel.target).
   files: one File, a FileList, or [{ file, path }] (a dropped folder). */
async function loadFiles(param, files) {
  const items = (files instanceof File ? [files] : [...files]).map(f => f.file ? f : { file: f, path: f.webkitRelativePath || f.name })
    .filter(({ file }) => AUDIO_FILE.test(file.name) || file.type.startsWith("audio/"));
  if (!items.length) return panel.say("No audio files there. WAV, AIFF, FLAC, MP3 and OGG work.");
  if (param.list === "folders") return loadFolders(param.library ? null : param, items, param.into);
  return addAudio(param, items[0].file);
}

const decode = async file => {
  const bytes = await file.arrayBuffer();
  return { bytes, buffer: await sound.ctx.decodeAudioData(bytes.slice(0)) };
};
const fileName = file => file.name.replace(/\.\w+$/, "");

/* Folders into the library: every folder of files becomes a folder of numbered files, named after
   the folder the files are in. Loading a folder again replaces it. Loose files are added to
   "My samples" (or "My loops", for brk). Then the editor that asked uses the first one. */
async function loadFolders(param, items, into = null) {        // into: add to this folder (the Library)
  makeSound();
  const device = param && panel.device, type = param && patches.devices[device]?.type;
  const loose = into ?? (type === "brk" ? "My loops" : "My samples"), folders = new Map();
  for (const item of items.slice(0, 1000)) {
    const parts = item.path.split("/"), folder = into ?? (parts.length > 1 ? parts.at(-2) : loose);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push(item.file);
  }
  (param ? panel : library).say(`Loading ${items.length} file${items.length === 1 ? "" : "s"}…`);
  let kept = true, bad = 0, firstName = null;
  for (const [folder, list] of folders) {
    if (folder !== loose) {
      sound.forget(folder);
      catalog.delete(folder);
      try { await stored.removeFolder(folder); } catch { kept = false; }
    }
    for (const file of list) {
      const name = fileName(file);
      try {
        const { bytes, buffer } = await decode(file);
        sound.addAudio("kits", `${folder}/${name}`, buffer);
        catalogue(folder, [name]);
        yours.add(folder);
        firstName ??= name;
        try { await stored.put("kits", `${folder}/${name}`, bytes); } catch { kept = false; }
      } catch { bad++; }
    }
  }
  const [first] = folders.keys(), names = catalog.get(first) ?? [];
  const say = (text, code) => param ? panel.say(text, code) : library.say(text);
  if (!names.length) return say("This browser can't read these files. Try WAV files.");
  if (!param) {
    library.open(first);
    return say(`Loaded “${first}”: ${names.length} file${names.length === 1 ? "" : "s"}, numbered 0 to ${names.length - 1}${bad ? `. ${bad} could not be read` : ""}.`);
  }
  const number = first === loose ? Math.max(0, names.indexOf(firstName)) : 0;
  const numberParam = { synth: "sample", brk: "loop", drums: `${param.drum}.sample` }[type];
  if (type === "synth") patches.byHand(device, "engine", "Sampler");
  if (type === "brk") patches.byHand(device, "beats", 0);
  patches.byHand(device, param.id, first);
  if (numberParam) patches.byHand(device, numberParam, number);
  const call = type === "drums" ? `kit("${param.drum}", folder=${JSON.stringify(first)}${number ? `, sample=${number}` : ""})`
    : `${device}.sound(folder=${JSON.stringify(first)}${numberParam && number ? `, ${numberParam}=${number}` : ""})`;
  panel.say(`${folders.size > 1 ? `${folders.size} folders; this is` : "Loaded"} “${first}”: ${names.length} file${names.length === 1 ? "" : "s"}, numbered 0 to ${names.length - 1}` +
    `${bad ? `. ${bad} could not be read` : ""}${kept ? ". They stay in this browser." : " (until you close the page)."}`, call);
  tryIt(device, type === "drums" ? param.drum : number);
}

/* An impulse response for the reverb. */
async function addAudio(param, file) {
  const name = file.name.replace(/\.\w+$/, ""), bytes = await file.arrayBuffer();
  const say = (text, code) => param.library ? (library.say(text), library.draw()) : panel.say(text, code);
  makeSound();
  let buffer;
  try { buffer = await sound.ctx.decodeAudioData(bytes.slice(0)); }
  catch { return say(`This browser can't read ${file.name}. Try a WAV file.`); }
  sound.addAudio("irs", name, buffer);
  if (!lists.irs.includes(name)) lists.irs.push(name);
  patches.byHand("reverb", "decay", Math.min(12, Math.max(0.1, +buffer.duration.toFixed(2))));
  patches.byHand("reverb", "size", 1);
  patches.byHand("reverb", "ir", name);
  sound.reverb.build();
  let kept = true;
  try { await stored.put("irs", name, bytes); } catch { kept = false; }
  say(`Loaded “${name}”, ${buffer.duration.toFixed(1)} s${kept ? ". It stays in this browser." : " (until you close the page)."} The reverb uses it now.`, `fx.reverb(ir=${JSON.stringify(name)})`);
}

/* The Try it button: the last notes of that output, a drum, a sample or slice, or a short chord
   through the effect. */
const lastNotes = OUTPUTS.map(() => ({ time: 0, notes: [] }));
async function tryIt(device, drum) {
  makeSound();
  await sound.ctx.resume();
  await sound.loaded;
  sound.sync();
  const now = performance.now() / 1000 + 0.02, slot = OUTPUTS.indexOf(device);
  if (MIDI_ONLY.includes(device)) return;
  if (device === "smp") sound.smpHit(drum ?? 0, 0.85, sound.at(now));
  else if (device === "brk") sound.brkHit(drum ?? 0, 0.85, sound.at(now));
  else if (device === "drums") {
    sound.drum({ tom: 45, perc: 0 }[drum] ?? LIVEPY.sounds.drums.drums.find(d => d.id === drum).notes[0], 0.8, sound.at(now));
  } else if (slot >= 0) {
    const { notes } = lastNotes[slot];
    for (const note of notes.length ? notes : /bass/i.test(patches.devices[device].preset) ? [36] : [60, 64, 67]) {
      sound.play([now, "on", slot, 15, note, 95]);
      sound.play([now + 0.6, "off", slot, 15, note, 0]);
    }
  } else {
    sound.ping(device, sound.at(now));
  }
}

const presetNames = () => Object.fromEntries(Object.keys(LIVEPY.sounds).map(type => {
  const { factory, own } = patches.names(type);
  return [type, [...new Set([...own, ...factory])]];
}));
function tellPresets() { engine.send("presets", presetNames()); }      // live code can choose your own presets too

/* From live code (py/web.py): [time, "set", device, parameter, value] and [time, "free", device, parameter] */
function fromCode([time, kind, device, param, value]) {
  if (kind === "free") patches.letGo(device, [param], time);
  else if (param !== "preset") patches.byCode(device, param, value, time);
  else if (patches.devices[device].preset !== value) patches.choose(device, value, time);
}

// ------------------------------------------------------------------ the mixer: what each track plays, mute, solo, volume
/* Where each output plays, by LivePy's output number (SLOTS): "synth" | "midi:<port id>" | "off".
   4 and 5 (smp, brk) are always "synth"; midi5 ... midi8 are "off" until they get a port. */
const slotOf = device => SLOTS.indexOf(device);
const fullRoutes = list => SLOTS.map((device, slot) => {
  const route = typeof list[slot] === "string" ? list[slot] : null;
  if (MIDI_ONLY.includes(device)) return route?.startsWith("midi:") ? route : "off";
  return OUTPUTS.includes(device) && route ? route : "synth";
});
const routes = fullRoutes(memory.get("routes", []));     // an older page kept four: they stay
const gearSlots = () => GEAR_OUTS.map(slotOf);
const tellOutputs = () => gearSlots().forEach(tellOutput);
const midi = new WebMidi(() => { showOutputs(); showInputs(); gear.refresh(); }, (...note) => engine.send("note_in", ...note));
const follower = new ClockFollower({        // MIDI sync (js/sync.js)
  send: (what, ...args) => engine.ready && engine.send(what, ...args),
  log: (level, text) => log(level, "sync", text),
  changed: () => midi.follow(follower.port),
});
midi.onClock = (data, time) => follower.message(data, time);

/* The clock: Internal, MIDI sync, Step advance (js/clock.js). */
if (memory.get("sync") && !memory.get("clock")) memory.set("clock", { mode: "midi_clock", syncPort: memory.get("sync") });   // an older page
localStorage.removeItem("livepy.sync");
const clock = new ClockWindow(memory, {
  inputs: () => midi.inputs,
  connected: () => Boolean(midi.access),
  connect: () => connectMidi(),
  changed: () => applyClock(),
  describe: () => follower.describe(midi.inputs.find(p => p.id === follower.port)?.name ?? "that input"),
  close: () => panel.close(),
});
let clockSent = null;
function applyClock() {
  const s = clock.s;
  if (engine.ready && clockSent !== s.mode) { engine.send("clock_mode", s.mode); clockSent = s.mode; }
  follower.follow = s.follow;
  follower.listen(s.mode === "midi_clock" ? s.syncPort : "");
  midi.trigger(s.mode === "step_advance" ? s.stepPort : "");
  $("clockBtn").textContent = clock.label;
  $("clockBtn").dataset.mode = s.mode;
  showSync();
}
$("clockBtn").textContent = clock.label;
$("clockBtn").dataset.mode = clock.mode;
midi.onStep = (note, velocity, channel, time) => {          // STEP ADVANCE: a note on the trigger port
  if (!clock.trigger(note, channel) || !engine.ready) return clock.refresh();
  engine.send("step_in", Math.max(time + 0.02, performance.now() / 1000 + 0.005));
  clock.refresh();
};
const gear = new GearSettings(memory, {
  ports: () => midi.outputs,
  connected: () => Boolean(midi.access),
  connect: () => connectMidi(),
  route: device => routes[slotOf(device)],
  midiOnly: device => MIDI_ONLY.includes(device),
  choose: (device, value) => {
    setRoute(slotOf(device), value);
    if (value === "synth") panel.open(device);
  },
  send: (port, event) => midi.send(port, event),
  close: () => panel.close(),
  paramName: id => patches.params.synth[id]?.name ?? id,
  changed(device, id) {
    if (id === "clock" || id === "transport") { tellOutput(slotOf(device)); showOutputs(); }
    if (id === "channel") showOutputs();
    if (id === "volumecc" && gearPort(device)) gear.sendVolume(device, gearPort(device), patches.value("mixer", `${device}.volume`), performance.now() / 1000);
  },
});
const mixer = new Mixer([$("slots"), $("midiouts"), $("effects")], patches, {
  edit: track => openTrack(track),
  sound: () => sound,
  measured: track => !GEAR_OUTS.includes(track) || (OUTPUTS.includes(track) && (!gearPort(track) || gear.get(track).layer === "On")),
});

const gearPort = device => { const route = routes[slotOf(device)]; return GEAR_OUTS.includes(device) && route?.startsWith("midi:") ? route.slice(5) : null; };
const muted = track => {
  const value = id => patches.value("mixer", `${track}.${id}`);
  const soloed = TRACKS.some(t => !RETURNS.includes(t) && patches.value("mixer", `${t}.solo`) === "On");
  return value("mute") === "On" || (soloed && !RETURNS.includes(track) && value("solo") !== "On");
};

/* The name of a track: its sound editor, or its MIDI settings when it plays gear. */
function openTrack(track, view) {
  view ??= gearPort(track) || MIDI_ONLY.includes(track) ? "midi" : "sound";
  if (track === "smp" || track === "brk") {
    makeSound();
    sound.loaded.then(() => panel.news(track));
  }
  panel.toggle(track, view);
}

function showOutputs() {
  const ports = midi.outputs;
  const options = device => {
    const { type, preset } = patches.devices[device], { factory, own } = patches.names(type);
    const list = (label, names) => names.length ? `<optgroup label="${label}">${names.map(n =>
      `<option value="preset:${escapeHtml(n)}">${escapeHtml(n)}${n === preset && patches.changes(device).length ? " *" : ""}</option>`).join("")}</optgroup>` : "";
    return list("Yours", own) + list("Built-in", factory.filter(n => !own.includes(n)));
  };
  const portList = route => (ports.length ? `<optgroup label="MIDI ports">${ports.map(p => `<option value="midi:${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("")}</optgroup>` : "") +
    (route.startsWith("midi:") && !ports.some(p => "midi:" + p.id === route) ? `<option value="${escapeHtml(route)}">MIDI port not connected</option>` : "");
  const midiRow = (device, colour) => {        // midi5 ... midi8: port, clock, M, S, channel, volume (as CC 7)
    const route = routes[slotOf(device)], s = gear.get(device), clock = s.clock === "On" || s.transport === "On";
    return `<div class="out midionly" data-track="${device}" style="--own:${colour}">
      <span class="meter" id="meter-${device}" aria-hidden="true"></span>
      <button class="device" data-edit="${device}" aria-expanded="${panel.device === device}" title="Open the MIDI settings of ${device}">${device}</button>
      <span class="port"><select id="out-${device}" data-device="${device}" aria-label="The MIDI port ${device} plays">
        <option value="off">No port</option>${portList(route)}</select>
        <button class="clk" data-clock="${device}" aria-pressed="${clock}" title="Send MIDI clock and start/stop to this port" aria-label="MIDI clock out for ${device}">clk</button></span>
      <button class="mute" data-mute="${device}" aria-pressed="false" aria-label="Mute ${device}" title="Mute">M</button>
      <button class="solo" data-solo="${device}" aria-pressed="false" aria-label="Solo ${device}" title="Solo: only the soloed tracks play">S</button>
      <select class="channel" data-channel="${device}" aria-label="MIDI channel of ${device}" title="The channel for everything ${device} sends. ch = the channel your code gives (channel=..., 1 if none)">
        <option value="0">ch</option>${Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">ch ${i + 1}</option>`).join("")}</select>
      <span class="vol" data-volume="${device}" title="Volume in dB, sent as CC 7 when Volume → CC 7 is on in its MIDI settings. Double-click = 0 dB"></span></div>`;
  };
  const row = (device, colour, key) => {
    if (MIDI_ONLY.includes(device)) return midiRow(device, colour);
    const slot = OUTPUTS.indexOf(device), route = slot < 0 ? "synth" : routes[slot], gearRoute = route.startsWith("midi:");
    const open = panel.device === device, what = gearRoute ? "MIDI settings" : "sound";
    return `<div class="out" data-track="${device}" style="--own:${colour}">
      <span class="meter" id="meter-${device}" aria-hidden="true"></span>
      <button class="device" data-edit="${device}" aria-expanded="${open}" title="Open the ${what} of ${device} (key ${key})">${device}</button>
      <select id="out-${device}" data-device="${device}" aria-label="What ${device} plays">${options(device)}
        ${slot < 0 ? "" : portList(route) + '<option value="off">Off</option>'}
      </select>
      <button class="mute" data-mute="${device}" aria-pressed="false" aria-label="Mute ${device}" title="Mute (Shift+${key})">M</button>
      ${RETURNS.includes(device) ? "<span></span><span></span><span></span>" : `<button class="solo" data-solo="${device}" aria-pressed="false" aria-label="Solo ${device}" title="Solo: only the soloed tracks play">S</button>
      <span data-send="${device}.delay"></span><span data-send="${device}.reverb"></span>`}
      <span class="vol" data-volume="${device}" title="Volume in dB. Double-click = 0 dB"></span></div>`;
  };
  const head = '<div class="mixhead" aria-hidden="true"><span></span><span></span><span></span><span>M</span><span>S</span><span>dly</span><span>rev</span><span>volume</span></div>';
  const colours = { drums: "var(--ink)", smp: "var(--yellow)", brk: "var(--orange)", delay: "var(--violet)", reverb: "var(--violet)", master: "var(--green)" };
  const colour = track => colours[track] ?? SLOT_COLOURS[slotOf(track)];
  const keyOf = track => (KEY_TRACKS.indexOf(track) + 1) % 10;
  mixer.show({
    tracks: head + KEY_TRACKS.filter(t => !RETURNS.includes(t)).map(t => row(t, colour(t), keyOf(t))).join(""),
    midi: MIDI_ONLY.map(t => row(t, colour(t))).join(""),
    effects: RETURNS.map(t => row(t, colour(t), keyOf(t))).join(""),
  });
  for (const device of TRACKS) {
    const route = routes[slotOf(device)] ?? "synth";
    $("out-" + device).value = route === "synth" ? "preset:" + patches.devices[device].preset : route;
  }
  for (const device of MIDI_ONLY) document.querySelector(`[data-channel="${device}"]`).value = gear.get(device).channel;
}

function setRoute(slot, route) {
  const old = routes[slot], device = SLOTS[slot];
  if (old === route || !GEAR_OUTS.includes(device)) return;
  if (old.startsWith("midi:")) gear.allOff(device, old.slice(5), 0, true);
  sound?.silence(slot);
  routes[slot] = route;
  memory.set("routes", routes);
  tellOutput(slot);
  if (route.startsWith("midi:") && gear.get(device).when === "At Play") gear.sendProgram(device, route.slice(5));
  if (route.startsWith("midi:") && panel.device === device) panel.open(device, "midi");
  showOutputs();
}

function chooseOutput(device, value) {     // from the lists in the mixer
  const slot = slotOf(device);
  if (!value.startsWith("preset:")) return setRoute(slot, value);
  if (OUTPUTS.includes(device)) setRoute(slot, "synth");
  patches.choose(device, value.slice(7));
}

function tellOutput(slot) {                // LivePy knows the name (midi.port) and whether it is off
  const route = routes[slot], port = midi.outputs.find(p => "midi:" + p.id === route), s = gear.get(SLOTS[slot]);
  engine.send("output", slot, route === "off" ? null : port?.name ?? "Built-in");
  engine.send("clock_out", slot, route.startsWith("midi:") && (s.clock === "On" || s.transport === "On"));
}

function play(event) {                     // one event from LivePy
  const [time, kind, slot, channel, note] = event;
  if (kind === "set" || kind === "free") return fromCode(event);
  if (kind === "hit") return sound?.play(event);         // smp and brk: mute and solo are on their faders, exactly in time
  const route = routes[slot] ?? "synth", device = SLOTS[slot];
  if (kind === "panic") {
    sound?.play(event);
    GEAR_OUTS.forEach(d => gearPort(d) && gear.play(d, gearPort(d), event, false, status.tempo));
    return;
  }
  if (route.startsWith("midi:")) {
    gear.play(device, route.slice(5), event, muted(device), status.tempo);
    if (gear.get(device).layer !== "On" || MIDI_ONLY.includes(device)) return;
  }
  if (MIDI_ONLY.includes(device)) return;
  if (route === "off" || !(kind === "on" || kind === "off" || kind === "cc" || kind === "bend")) return;
  sound?.play(event);
  if (kind === "on" && channel !== 9) {
    if (lastNotes[slot].time !== time) lastNotes[slot] = { time, notes: [] };
    lastNotes[slot].notes.push(note);
  }
}

function showInputs() {
  $("noteIn").hidden = !midi.access;
  const inputs = midi.inputs.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");
  $("input").innerHTML = '<option value="">none</option>' + inputs;
  $("input").value = midi.input;
  clock.refresh();
}

/* The Clock button: its mode, and whether an outside clock is arriving. */
function showSync() {
  const s = clock.s, waiting = s.mode === "midi_clock" ? !follower.locked : s.mode === "step_advance" ? !s.stepPort || !midi.access : false;
  $("clockBtn").classList.toggle("waiting", waiting);
  $("clockBtn").title = `Clock: ${clock.label}. ${clock.describe()} Click for the clock settings (key c).`;
  if (panel.view === "clock" && panel.device) clock.refresh();
}
setInterval(showSync, 500);

async function connectMidi() {
  const note = text => { $("gearNote").textContent = text; $("gearNote").hidden = !text; };
  if (!WebMidi.supported) return note("This browser can't use MIDI gear. Chrome, Edge and Firefox on a computer can; Safari can't.");
  try {
    await midi.connect();
    $("connect").hidden = true;
    applyClock();
    note("");
    log("info", "page", midi.outputs.length
      ? "MIDI gear: your ports are in the lists of the mixer (midi5 ... midi8 play only MIDI). Click a track's name for its MIDI settings."
      : "MIDI: no outputs found. Plug one in and it appears in the lists.");
    tellOutputs();
  } catch (error) {
    note(`The browser did not allow MIDI (${error.message}).`);
  }
}

// ------------------------------------------------------------------ LivePy
let status = { playing: false, tempo: 96, subdivision: "1/16", beats: 4, files: {}, testing: null };
let waiting = "Starting Python", wantPlay = false, asked = null, failed = "", loaded = {};

const engine = new PythonEngine({
  stage(text) { waiting = text; showState(); },
  ready() {
    waiting = "";
    tellOutputs();
    clockSent = null;
    applyClock();
    for (const name of [FUNCTIONS, LIVECODE]) {            // saved while Python was still loading
      if (saved[name] !== loaded[name]) engine.send("save", name, saved[name]);
    }
    if (sequencing) sendSequence();
    if (wantPlay) { wantPlay = false; engine.send("play"); }
    if (pendingSounds !== null) engine.send("sounds", pendingSounds);
    for (const name of yoursMidi) engine.send("midifile", name, [...midiFiles[name]]);
    showState();
  },
  failed(text) { failed = text; showState(); log("error", "page", text); },
  fault(text) { log("error", "page", text); },
  stuck() {
    log("error", "page", "Your code got stuck, probably in an endless loop. LivePy starts again with the last version that worked.");
    if (sequencing) { sequencing = false; showSequence(); log("warn", "page", "The sequencer is off: one of its scripts may be the one that got stuck."); }
    wantPlay = status.playing;
    status.playing = false;
    Object.assign(saved, good);
    startEngine(good);
    showFiles();
  },
  report(r) {
    sound?.sync();
    sound?.delay.setTempo(r.status.tempo, sound.ctx.currentTime);
    sound?.setTempo(r.status.tempo);
    r.events.forEach(play);
    roll.add(r.events, r.steps);
    r.logs.forEach(line => log(...line));
    if ("hand" in r) gotHand(r.hand);
    showStatus(r.status);
    follower.report(r.status);
    if (JSON.stringify(r.status.sequence ?? null) !== JSON.stringify(seqStatus)) showSeqStatus(r.status.sequence ?? null);
  },
});

function startEngine(code) {
  for (const device of Object.keys(DEVICES)) patches.letGo(device);
  loaded = { ...code };
  const files = {};
  for (const [path, text] of Object.entries(LIVEPY.files)) files["/livepy/" + path] = text;
  for (const [name, data] of Object.entries(midiFiles)) files["/livepy/midifiles/" + name] = data;
  files["/livepy/" + LIVECODE] = code[LIVECODE];
  files["/livepy/" + FUNCTIONS] = code[FUNCTIONS];
  for (const [name, text] of Object.entries(LIVEPY.python)) files["/livepy-web/" + name] = text;
  files["/livepy-web/preset-names.json"] = JSON.stringify(presetNames());
  waiting = "Starting Python";
  failed = "";
  engine.start(files);
  showState();
}

function showStatus(now) {
  const before = status;
  status = now;
  const stepping = now.mode === "step_advance";
  if (now.playing !== before.playing || now.mode !== before.mode) {
    $("play").textContent = stepping ? "Steps" : now.playing ? "Stop" : "Play";
    $("play").disabled = stepping;
    $("play").title = stepping ? "Step advance: every trigger note plays one step (Clock button)" : "";
    $("play").setAttribute("aria-pressed", now.playing && !stepping);
    if (now.playing) roll.playing = true; else roll.stop();
  }
  const measured = now.measured;
  $("slower").disabled = $("faster").disabled = $("tempo").readOnly = Boolean(measured);
  $("tempo").title = measured ? (now.known ? "Measured from the outside clock" : "No outside clock yet") : "";
  $("tempo").classList.toggle("measured", Boolean(measured));
  if (document.activeElement !== $("tempo")) $("tempo").value = Math.round(now.tempo * 10) / 10;
  $("step").value = now.subdivision;
  $("beats").value = now.beats;
  if (asked && performance.now() - asked.at > 400) {
    if (now.playing && !measured && Math.abs(now.tempo - asked.bpm) > 0.5) {
      log("warn", "page", `Your code sets the tempo to ${now.tempo} itself: change tempo(...) in the code.`);
    }
    asked = null;
  }
  // The version that survived a whole bar is the one to go back to when something gets stuck.
  if (now.files.livecode?.[0] === "ok" && performance.now() - savedAt > 500) Object.assign(good, saved);
  showState();
}

function showState() {                     // the line under the editor: is this what you hear?
  const shown = isCode(file) ? file : LIVECODE;          // the doc and the scratchpad: say how livecode.py is
  const [state, message = ""] = status.files[shown === LIVECODE ? "livecode" : "functions"] ?? [];
  const [other, otherMessage] = status.files[shown === LIVECODE ? "functions" : "livecode"] ?? [];
  let kind = "ok", text;
  if (failed) [kind, text] = ["bad", "Python could not load. This page needs the internet to fetch it. Check your connection and reload."];
  else if (waiting) [kind, text] = ["busy", waiting === "Downloading Python"
    ? "Downloading Python: about 10 MB, only the first time. You can already edit." : waiting + "…"];
  else if (state === "rejected" || state === "error") [kind, text] = ["bad", message + (state === "rejected" ? "  (the previous version keeps playing)" : "")];
  else if (state === "reverted") [kind, text] = ["bad", `Went back to the last version that worked: ${message}`];
  else if (other === "rejected") [kind, text] = ["warn", `Not loaded: ${otherMessage}`];
  else if (draft[shown] !== saved[shown]) [kind, text] = ["warn", status.playing ? `Changed, not playing yet. ${CMD}+S saves and plays it.` : `Changed. ${CMD}+Enter saves and plays it.`];
  else if (!status.playing) text = "Ready. Press Play.";
  else if (status.testing) {
    const [done, all] = status.testing;
    [kind, text] = ["busy", `Playing your save, testing it for one bar ${"▰".repeat(Math.round(done / all * 8)).padEnd(8, "▱")}`];
  } else text = "Playing your latest save.";
  if (wantPlay && waiting && !failed) text += " Plays when ready.";
  if ($("state").textContent !== text) $("state").textContent = text;
  $("state").dataset.kind = kind;
  const wrong = kind === "bad" && message.match(new RegExp(`^${file}:? .*?line (\\d+)`));
  if (isCode(file) && (draft[file] === saved[file] || state === "reverted")) editor.mark(wrong ? +wrong[1] : 0);
}

function log(level, source, text) {
  const list = $("log"), atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
  const line = document.createElement("li");
  line.className = level === "info" ? source : level;
  line.textContent = text;
  list.append(line);
  if (level !== "info" && list.hidden) $("tab-log").classList.add("news");
  while (list.children.length > 200) list.firstChild.remove();
  if (atEnd) list.scrollTop = list.scrollHeight;
}

// ------------------------------------------------------------------ transport
async function togglePlay() {
  if (status.playing || wantPlay) {
    wantPlay = false;
    engine.send("pause");
    return showState();
  }
  makeSound();
  await sound.ctx.resume();
  await sound.loaded;
  sound.offset = null;
  for (const device of GEAR_OUTS) if (gearPort(device) && gear.get(device).when === "At Play") gear.sendProgram(device, gearPort(device));
  if (engine.ready) { if (!(follower.following && follower.play())) engine.send("play"); }
  else { wantPlay = true; showState(); }
}

function setTempo(bpm) {
  bpm = Math.min(999, Math.max(20, bpm || 0));
  $("tempo").value = bpm;
  status.tempo = bpm;
  asked = { bpm, at: performance.now() };
  engine.send("tempo", bpm);
}
const nudge = by => setTempo(Math.round(status.tempo) + by);
function changeStep(by) {
  engine.send("subdivision", STEPS[(STEPS.indexOf(status.subdivision) + by + STEPS.length) % STEPS.length]);
}

const roll = new Roll($("roll"), (slot, drum) => {        // a note sounds: MIDI gear has no meter, so it blinks
  const name = SLOTS[slot];
  if (GEAR_OUTS.includes(name) && gearPort(name) && !muted(name)) mixer.blink(name);
}, (slot, number) => {                     // the sample or slice that really plays: the numbers wrap around
  if (typeof number !== "number" || !sound) return number;
  const v = patches.values(SLOTS[slot]), loop = slot === 5 && sound.file(v.folder, v.loop);
  const count = slot === 4 ? sound.kits.get(v.folder)?.length : loop && sound.cuts(loop, sound.sliceCount(loop, v), v.mode).length;
  return count ? mod(Math.round(number), count) : number;
});
setInterval(() => {
  const at = status.playing && roll.where(performance.now() / 1000);
  if (at) $("where").textContent = `bar ${at.step[4]}, beat ${at.step[3]}`;     // counted from 0, as in the code
}, 50);

// ------------------------------------------------------------------ keys: those of the TUI
const KEYS = [                             // key(s), what, action
  [" ", "Play or stop", togglePlay], ["r", "Rewind to bar 0", () => engine.send("rewind")],
  ["+ =", "1 BPM faster", () => nudge(1)], ["-", "1 BPM slower", () => nudge(-1)],
  ["]", "10 BPM faster", () => nudge(10)], ["[", "10 BPM slower", () => nudge(-10)],
  ["d", "Next step size", () => changeStep(1)], ["D", "Previous step size", () => changeStep(-1)],
  ["p", "Panic: all notes off (MIDI and the built-in sounds)", () => engine.send("panic")], ["m", "Connect MIDI gear", connectMidi],
  ["e", "Back to the editor", () => $("source").focus()],
  ["c", "Clock: Internal, MIDI sync, Step advance", () => panel.toggle("clock", "clock")],
  ["x", "Expand the code editor (or back)", () => { $("expand").checked = !$("expand").checked; changeExpand(); }],
  ["1–9, 0", "Open a track: midi, midi2, midi3, midi4, drums, smp, brk, delay, reverb; 0 the master", () => {}],
  ["Shift+1–0", "Mute or unmute that track", () => {}],
  ["Escape", "Close the editor", () => panel.close()], ["?", "Cheatsheet", () => openDialog("cheat")],
];
const TYPING = [
  [`${CMD}+S`, "Save: it plays from the next step"], [`${CMD}+Enter`, "Save, and start playing if stopped"], [`${CMD}+.`, "Play or stop"],
  [`${CMD}+Shift+S`, "Save project: the sounds as code on top of every script, all settings, the sequence"],
  [`${CMD}+/`, "Turn lines into comments and back"], ["Tab, Shift+Tab", "Indent, unindent"],
  [`${CMD}+Z`, "Undo"], ["Esc", "Leave the editor, to use the keys below"],
];
const rows = list => list.map(([key, what]) =>
  `<div><dt>${escapeHtml(key === " " ? "Space" : key === "Escape" ? "Esc" : key.replaceAll(" ", " or "))}</dt><dd>${escapeHtml(what)}</dd></div>`).join("");
$("typing").innerHTML = TYPING.map(([key, what]) => `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(what)}</dd></div>`).join("");
$("outside").innerHTML = rows(KEYS);

addEventListener("keydown", event => {
  const command = event.metaKey || event.ctrlKey;
  if (command && event.shiftKey && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (!event.repeat) askSaveProject();
  } else if (command && (event.key.toLowerCase() === "s" || event.key === "Enter")) {
    event.preventDefault();
    if (event.repeat) return;
    save();
    if (event.key === "Enter" && !status.playing && !wantPlay) togglePlay();
  } else if (command && (event.key === "." || event.key === ";")) {     // ";" = the same key on azerty
    event.preventDefault();
    togglePlay();
  } else if (!command && !event.altKey && !document.querySelector("dialog[open]")
             && !event.target.closest("textarea, input:not([type=range]), select")
             && !(event.key === " " && event.target.closest("button"))) {
    const digit = event.code.match(/^(?:Digit|Numpad)([0-9])$/)?.[1];      // by place: AZERTY works too
    if (digit) {
      event.preventDefault();
      const track = KEY_TRACKS[(+digit + 9) % 10];                          // 1 = midi ... 9 = reverb, 0 = master
      return event.shiftKey ? mixer.toggle(track, "mute") : openTrack(track);
    }
    const found = KEYS.find(([keys]) => keys === event.key || keys.split(" ").includes(event.key) && event.key);
    if (found) { event.preventDefault(); found[2](event); }
  }
});

function openDialog(id) {
  $(id).showModal();
  if (id === "cheat") $("find").focus();
}

// ------------------------------------------------------------------ connect everything
$("step").innerHTML = STEPS.map(s => `<option>${s}</option>`).join("");
$("beats").innerHTML = [2, 3, 4, 5, 6, 7, 8, 9, 11, 13].map(n => `<option>${n}</option>`).join("");
$("step").value = "1/16";
$("beats").value = 4;

$("play").onclick = togglePlay;
$("rewind").onclick = () => engine.send("rewind");
$("panic").onclick = () => engine.send("panic");
$("slower").onclick = () => nudge(-1);
$("faster").onclick = () => nudge(1);
$("tempo").onchange = () => setTempo(+$("tempo").value);
$("tempo").onkeydown = event => { if (event.key === "Enter") $("tempo").blur(); };
$("step").onchange = () => engine.send("subdivision", $("step").value);
$("beats").onchange = () => engine.send("beats", +$("beats").value);
// the master volume was a slider (0-100) before it was a track of the mixer
if (memory.get("volume") !== undefined && patches.hand("mixer", "master.volume") === 100 && memory.get("volume") !== 70) {
  patches.byHand("mixer", "master.volume", Math.min(127, +(100 * Math.sqrt((memory.get("volume") / 100) ** 1.6 * 1.3 / MASTER_TRIM)).toFixed(1)));
}
localStorage.removeItem("livepy.volume");
$("save").onclick = save;
$("restore").onclick = () => { draft[FUNCTIONS] = original[FUNCTIONS]; remember(); openFile(FUNCTIONS); save(); };
$("tabs").onclick = event => { const tab = event.target.closest("[role=tab]"); if (tab) openFile(tab.dataset.file); };

/* Bottom right: Files (LivePy's docs) or the Log. */
function showBox(which) {
  const files = which === "files";
  $("docList").hidden = !files;
  $("log").hidden = files;
  $("tab-files").setAttribute("aria-selected", files);
  $("tab-log").setAttribute("aria-selected", !files);
  if (!files) { $("tab-log").classList.remove("news"); $("log").scrollTop = $("log").scrollHeight; }
  memory.set("box", which);
}
$("docList").innerHTML = Object.keys(docs).map(name =>
  `<li><button data-doc="${escapeHtml(name)}" title="Open ${escapeHtml(name)} in the third tab (read only)">${escapeHtml(name)}</button></li>`).join("")
  || "<li>No docs: build.py takes them from LivePy's docs folder.</li>";
$("docList").onclick = ({ target }) => { const name = target.closest("[data-doc]")?.dataset.doc; if (name) openDoc(name); };
$("doc").onclick = event => {             // a link to another doc, or to a part of one
  const link = event.target.closest("a[data-doc]");
  if (!link) return;
  event.preventDefault();
  const { doc, part } = link.dataset;
  if (doc && docs[doc] === undefined) return log("info", "page", `${doc} is not in the web version.`);
  if (doc && doc !== docName) openDoc(doc);
  if (part) document.getElementById(`doc-${part}`)?.scrollIntoView();
  else if (doc) editor.scroller.scrollTop = 0;
};
$("tab-files").onclick = () => showBox("files");
$("tab-log").onclick = () => showBox("log");
showBox(memory.get("box", "log"));

/* Expand: the code takes the piano roll's space, except while an editor window is open. */
function showExpand() {
  document.querySelector("main").classList.toggle("expanded", $("expand").checked && $("sound").hidden);
}
function changeExpand() { memory.set("expand", $("expand").checked); showExpand(); }
$("expand").checked = memory.get("expand", false);
$("expand").onchange = changeExpand;
showExpand();
$("clockBtn").onclick = () => panel.toggle("clock", "clock");
$("example").onchange = () => openMenu($("example").value);
$("saveProject").onclick = () => askSaveProject();
$("scriptFolder").onchange = async () => {
  try {
    const folder = await scripts.importFiles($("scriptFolder").files);
    await loadMedia(scripts.found);
    log("info", "page", `Loaded “${folder}”: ${plural(scripts.names(folder).length, "script")} (a copy in this browser).`);
    openFolder(folder);
  } catch (error) { log("warn", "page", `That didn't work: ${error.message}.`); }
  $("scriptFolder").value = "";
};
$("seqOn").onclick = () => {
  sequencing = !sequencing;
  if (sequencing && !scripts.sequence(current.folder).rows.length) changeSequence(rows => { rows.push([scripts.names(current.folder).indexOf(current.name), "4"]); });
  sendSequence();
  showSequence();
  log("info", "page", sequencing ? `The sequencer plays “${current.folder}”${status.playing ? " from the next bar" : " when you press Play"}.` : "The sequencer is off: the script that plays now plays on.");
};
$("seqAdd").onclick = () => changeSequence(rows => {
  const count = scripts.names(current.folder).length, last = rows.at(-1);
  rows.push([last ? (last[0] + 1) % Math.max(1, count) : Math.max(0, scripts.names(current.folder).indexOf(current.name)), last?.[1] ?? "4"]);
});
$("seqLoop").onchange = () => changeSequence(() => ({ loop: $("seqLoop").checked }));
$("seqFollow").checked = memory.get("seqFollow", false);
$("seqFollow").onchange = () => memory.set("seqFollow", $("seqFollow").checked);
$("seqRows").onchange = ({ target }) => {
  const i = +(target.dataset.script ?? target.dataset.length);
  changeSequence(rows => {
    if (target.dataset.script !== undefined) rows[i][0] = +target.value;
    else rows[i][1] = target.value.trim() || "4";
  });
};
$("seqRows").onclick = ({ target }) => {
  if (target.dataset.remove !== undefined) return changeSequence(rows => { rows.splice(+target.dataset.remove, 1); });
  if (target.dataset.cue === undefined) return;
  const i = +target.dataset.cue, [n] = scripts.sequence(current.folder).rows[i], names = scripts.names(current.folder);
  if (!sequencing) return openScript(current.folder, names[mod(n, names.length)], false);
  engine.send("cue", i, !status.playing);
  log("info", "page", `Row ${i} starts ${status.playing ? "at the next bar" : "when you press Play"}.`);
};
document.querySelector("aside").onchange = ({ target }) => {
  if (target.dataset.device) chooseOutput(target.dataset.device, target.value);
  if (target.dataset.channel) gear.set(target.dataset.channel, "channel", +target.value);
};
document.querySelector("aside").addEventListener("click", ({ target }) => {
  const device = target.closest("[data-clock]")?.dataset.clock;
  if (!device) return;
  const on = target.getAttribute("aria-pressed") !== "true";
  gear.set(device, "clock", on ? "On" : "Off");
  gear.set(device, "transport", on ? "On" : "Off");
  log("info", "page", on ? `${device} sends MIDI clock and start/stop${gearPort(device) ? "" : " once it has a port"}.` : `${device} sends no MIDI clock.`);
});
for (const id of ["audioFile", "folderFile", "loopFiles"]) {
  $(id).onchange = () => {
    const files = $(id).files, param = loading ?? panel.target();
    if (files.length && param === "library") loadFiles({ list: "folders", library: true }, files);
    else if (files.length && param?.into) loadFiles(param, files);
    else if (files.length && param) loadFiles(param, id === "audioFile" ? files[0] : files);
    $(id).value = "";
    loading = null;
  };
}
$("connect").onclick = connectMidi;
$("input").onchange = () => midi.listen($("input").value);
$("addFile").onclick = () => $("file").click();
$("file").onchange = async () => {
  const added = $("file").files[0];
  if (!added) return;
  const bytes = new Uint8Array(await added.arrayBuffer());
  midiFiles[added.name] = bytes;
  yoursMidi.add(added.name);
  if (engine.ready) engine.send("midifile", added.name, [...bytes]);
  let kept = true;
  try { await stored.put("midi", added.name, bytes.buffer); } catch { kept = false; }
  const text = `Added “${added.name}”${kept ? ": it stays in this browser (Library)" : " until you close the page"}. Use it with learn("${added.name}") or rhythm("${added.name}").`;
  log("info", "page", text);
  if ($("library").open) { library.say(text); library.draw(); }
  $("file").value = "";
};
stored.all("midi").then(files => {         // MIDI files added before, in this browser
  for (const [name, buffer] of Object.entries(files)) {
    midiFiles[name] = new Uint8Array(buffer);
    yoursMidi.add(name);
    if (engine.ready) engine.send("midifile", name, [...midiFiles[name]]);
  }
});
$("openCheat").onclick = () => openDialog("cheat");
$("openLibrary").onclick = () => openLibrary();
$("openKeys").onclick = () => openDialog("keys");
$("openAbout").onclick = () => openDialog("aboutBox");
$("resetAll").onclick = async () => {
  if (!confirm("Reset LivePy in this browser?\n\nThis deletes everything the page kept here: your scripts and folders, " +
    "presets, knobs, the mixer, MIDI settings, the scratchpad, loaded samples, impulse responses and MIDI files. " +
    "Files on your disk stay as they are.\n\nThe page then starts fresh, as on a first visit.")) return;
  memory.off = true;
  for (const name of memory.names()) localStorage.removeItem(name);
  try { (await stored.db)?.close(); } catch { /* never opened */ }
  await new Promise(done => {
    const request = indexedDB.deleteDatabase("livepy");
    request.onsuccess = request.onerror = request.onblocked = done;
  });
  location.reload();
};

/* about.md (in this folder), as readable text: js/markdown.js. */
$("aboutText").innerHTML = markdown(LIVEPY.about ?? "# LivePy") + `<p class="dim">${escapeHtml(LIVEPY.built)}</p>`;
$("find").oninput = () => showSheet($("find").value);
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
}

showSheet();
showHint("");
showOutputs();
showScripts();
showSequence();
if (firstTime && sequencing) log("info", "page", `Welcome! Press Play: the sequencer plays the ${plural(pieces.length, "example")}, 4 bars each, round and round. Click Sequence to stay on one.`);
openFile(LIVECODE);
scripts.relink().then(showScripts);
$("built").textContent = LIVEPY.built;
stored.names("irs").then(names => { lists.irs = [...new Set([...lists.irs, ...names])]; panel.news(panel.device); });
stored.migrate().catch(() => {}).then(() => stored.names("kits")).then(names => {
  for (const name of names) {
    const folder = name.slice(0, name.indexOf("/"));
    catalogue(folder, [name.slice(name.indexOf("/") + 1)]);
    yours.add(folder);
  }
  panel.news(panel.device);
});
startEngine(draft);
window.page = { get sound() { return sound; }, patches, panel, gear, midi, engine, scripts, follower, clock };     // for the browser's console
navigator.permissions?.query({ name: "midi" }).then(p => { if (p.state === "granted") connectMidi(); }).catch(() => {});
}
