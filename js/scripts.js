/*
  scripts.js  -  folders of scripts, numbered like the samples
  ==============================================================
  "Examples" are the pieces built into the page: they can't change (Save as… keeps your version).
  Your folders live in this browser. In Chrome and Edge a folder can also be linked to a folder on
  your disk (File System Access): then every save writes the .py file there too. Elsewhere a folder
  can be read from your disk and saved as a .zip.

  The scripts of a folder are numbered from 0, in order of name: those numbers are what the script
  sequencer plays. Each folder has its own sequence, kept as sequence.txt:

      # LivePy sequence: a script number, then bars or a condition
      0 4
      2 8
      1 every(64)
      loop

  A folder saved as a project (Save project) also has project.json: every sound and knob, your
  presets, the mixer, where each output plays and its MIDI settings. Opening the folder brings
  them back. Its sounds (every preset, knob and the mixer) are in sounds.py, as code (see js/app.js).
*/
const EXAMPLES = "Examples";
const TEMPLATE = `from functions import *


def livecode():
    if every(4):
        midi(36, channel=10)
`;

class Scripts {
  constructor(memory, pieces) {
    this.memory = memory;
    this.pieces = pieces;
    this.all = memory.get("scripts", {});  // folder -> { files: { name: text }, sequence: [[number, "4"], ...], loop, project? }
    this.all[EXAMPLES] ??= { files: {}, sequence: [], loop: true };
    this.handles = new Map();              // folder -> the folder on your disk
    this.canLink = typeof window.showDirectoryPicker === "function";
  }

  store() { this.memory.set("scripts", this.all); }

  folders() { return [EXAMPLES, ...Object.keys(this.all).filter(f => f !== EXAMPLES).sort(byName)]; }

  has(folder) { return folder in this.all; }

  names(folder) {
    return folder === EXAMPLES ? this.pieces.map(p => p.title) : Object.keys(this.all[folder]?.files ?? {}).sort(byName);
  }

  text(folder, name) {
    return folder === EXAMPLES ? this.pieces.find(p => p.title === name)?.code : this.all[folder]?.files[name];
  }

  readOnly(folder) { return folder === EXAMPLES; }

  linked(folder) { return this.handles.has(folder); }

  /* A free name like "script 3" in a folder. */
  freeName(folder, base = "script") {
    const names = this.names(folder);
    let n = names.length;
    while (names.includes(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }

  // ---------------------------------------------------------------- change
  /* Returns where it went: "disk" or "browser". Throws if the disk said no (the browser has it). */
  async put(folder, name, text) {
    this.all[folder].files[name] = text;
    this.store();
    if (!this.linked(folder)) return "browser";
    await this.write(folder, `${name}.py`, text);
    return "disk";
  }

  async remove(folder, name) {
    delete this.all[folder].files[name];
    this.store();
    if (this.linked(folder) && await permitted(this.handles.get(folder), true)) {
      await this.handles.get(folder).removeEntry(`${name}.py`).catch(() => {});
    }
  }

  async rename(folder, name, to) {
    const text = this.all[folder].files[name];
    await this.put(folder, to, text);
    await this.remove(folder, name);
  }

  newFolder(name) {
    this.all[name] = { files: { start: TEMPLATE }, sequence: [[0, "4"]], loop: true };
    this.store();
  }

  /* Forget a folder here. Its folder on your disk stays as it is. */
  async forget(folder) {
    delete this.all[folder];
    this.handles.delete(folder);
    this.store();
    await stored.remove("handles", folder).catch(() => {});
  }

  sequence(folder) { const f = this.all[folder]; return { rows: f?.sequence ?? [], loop: f?.loop ?? true }; }

  setSequence(folder, rows, loop) {
    Object.assign(this.all[folder], { sequence: rows, loop });
    this.store();
    clearTimeout(this.writing);
    if (this.linked(folder)) this.writing = setTimeout(() => this.write(folder, "sequence.txt", sequenceText(rows, loop)).catch(() => {}), 800);
  }

  // ---------------------------------------------------------------- your disk
  async write(folder, file, text) {
    const dir = this.handles.get(folder);
    if (!await permitted(dir, true)) throw new Error("the browser may not write there now");
    const writable = await (await dir.getFileHandle(file, { create: true })).createWritable();
    await writable.write(text);
    await writable.close();
  }

  /* Chrome, Edge: choose a folder on your disk; its .py files become a folder here, linked.
     A project saved with its samples also has samples/<folder>/, irs/ and midifiles/: see found. */
  async openFromDisk() {
    const dir = await window.showDirectoryPicker({ id: "livepy-scripts", mode: "readwrite" });
    this.found = await readMedia(dir);
    return this.readDisk(dir);
  }

  async readDisk(dir, folder = dir.name) {
    const files = {};
    let sequence = null, project = null, sounds = null;
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind !== "file") continue;
      if (name === "sounds.py") sounds = await (await handle.getFile()).text();
      else if (name.endsWith(".py")) files[name.slice(0, -3)] = await (await handle.getFile()).text();
      if (name === "sequence.txt") sequence = parseSequence(await (await handle.getFile()).text());
      if (name === "project.json") project = parseProject(await (await handle.getFile()).text());
    }
    if (!Object.keys(files).length && !this.has(folder)) throw new Error(`there are no .py files in “${dir.name}”`);
    const before = this.all[folder] ?? {};
    this.all[folder] = { files, sequence: sequence?.rows ?? before.sequence ?? [[0, "4"]], loop: sequence?.loop ?? before.loop ?? true,
      project: project ?? before.project, sounds: sounds ?? before.sounds };
    this.handles.set(folder, dir);
    this.store();
    await stored.put("handles", folder, dir).catch(() => {});
    return folder;
  }

  /* After a reload: the folders that were linked. Read again only if the browser still allows it. */
  async relink() {
    for (const [folder, dir] of Object.entries(await stored.all("handles"))) if (this.has(folder)) this.handles.set(folder, dir);
  }

  async refresh(folder) {
    const dir = this.handles.get(folder);
    if (dir && await permitted(dir, false)) { await this.readDisk(dir, folder); return true; }
    return false;
  }

  /* Other browsers: the files of a folder from <input webkitdirectory>, copied in (not linked). */
  async importFiles(list) {
    this.found = { samples: [], irs: [], midi: [] };
    for (const file of list) {
      const [, sub, ...rest] = (file.webkitRelativePath || file.name).split("/");
      if (sub === "samples" && rest.length === 2) this.found.samples.push([rest[0], rest[1], await file.arrayBuffer()]);
      if (sub === "irs" && rest.length === 1) this.found.irs.push([rest[0], await file.arrayBuffer()]);
      if (sub === "midifiles" && rest.length === 1) this.found.midi.push([rest[0], await file.arrayBuffer()]);
    }
    const files = {};
    let folder = null, sequence = null, project = null, sounds = null;
    for (const file of list) {
      folder ??= (file.webkitRelativePath || "").split("/")[0] || "Loaded";
      if ((file.webkitRelativePath || file.name).split("/").length > 2) continue;     // a subfolder: see media()
      if (file.name === "sounds.py") sounds = await file.text();
      else if (file.name.endsWith(".py")) files[file.name.slice(0, -3)] = await file.text();
      if (file.name === "sequence.txt") sequence = parseSequence(await file.text());
      if (file.name === "project.json") project = parseProject(await file.text());
    }
    if (!Object.keys(files).length) throw new Error("there are no .py files in that folder");
    this.all[folder] = { files, sequence: sequence?.rows ?? [[0, "4"]], loop: sequence?.loop ?? true, project, sounds };
    this.store();
    return folder;
  }

  /* Every file of a folder: the scripts, sequence.txt and (a project) project.json and sounds.py. */
  filesOf(folder) {
    const { project, sounds } = this.all[folder] ?? {};
    return { ...Object.fromEntries(this.names(folder).map(n => [`${n}.py`, this.text(folder, n)])),
      "sequence.txt": sequenceText(this.sequence(folder).rows, this.sequence(folder).loop),
      ...(project ? { "project.json": JSON.stringify(project, null, 1) } : {}),
      ...(sounds ? { "sounds.py": sounds } : {}) };
  }

  /* Chrome, Edge: write the folder into a folder you choose, and link it. Others: a .zip. */
  async saveToDisk(folder) {
    if (!this.canLink) {
      download(zip(this.filesOf(folder)), `${folder}.zip`);
      return "zip";
    }
    const dir = await window.showDirectoryPicker({ id: "livepy-scripts", mode: "readwrite" });
    this.handles.set(folder, dir);
    await this.writeAll(folder);
    await stored.put("handles", folder, dir).catch(() => {});
    return dir.name;
  }

  /* A linked folder: write every file of it to your disk. */
  async writeAll(folder) {
    for (const [name, text] of Object.entries(this.filesOf(folder))) await this.write(folder, name, text);
  }
}

/* The files a project brought (Save project with its samples): samples/<folder>/<file>, irs/<file>,
   midifiles/<file>. { samples: [[folder, file, bytes]], irs: [[file, bytes]], midi: [[file, bytes]] } */
async function readMedia(dir) {
  const found = { samples: [], irs: [], midi: [] };
  const sub = async name => { try { return await dir.getDirectoryHandle(name); } catch { return null; } };
  const files = async folder => {
    const list = [];
    for await (const [name, handle] of folder.entries()) if (handle.kind === "file" && !name.startsWith(".")) list.push([name, await (await handle.getFile()).arrayBuffer()]);
    return list;
  };
  const samples = await sub("samples");
  if (samples) for await (const [name, handle] of samples.entries()) {
    if (handle.kind === "directory") for (const [file, bytes] of await files(handle)) found.samples.push([name, file, bytes]);
  }
  for (const [kind, folder] of [["irs", "irs"], ["midi", "midifiles"]]) {
    const handle = await sub(folder);
    if (handle) found[kind].push(...await files(handle));
  }
  return found;
}

async function permitted(handle, ask) {
  const mode = { mode: "readwrite" };
  if (!handle) return false;
  if (await handle.queryPermission?.(mode) === "granted") return true;
  return ask && await handle.requestPermission?.(mode) === "granted";
}

function sequenceText(rows, loop) {
  return "# LivePy sequence: a script number, then bars or a condition\n" +
    rows.map(([n, length]) => `${n} ${length}`).join("\n") + `\n${loop ? "loop" : "once"}\n`;
}

function parseSequence(text) {
  const rows = [];
  let loop = true;
  for (const line of text.split("\n").map(l => l.trim())) {
    if (/^(loop|once)$/.test(line)) loop = line === "loop";
    const found = line.match(/^(\d+)\s+(.+)$/);
    if (found && !line.startsWith("#")) rows.push([+found[1], found[2]]);
  }
  return { rows, loop };
}

function parseProject(text) {
  try { const project = JSON.parse(text); return project?.livepy ? project : null; } catch { return null; }
}

function download(blob, name) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

/* A .zip, not compressed: { "path/name": text or Uint8Array }. */
function zip(files) {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = bytes => { let c = ~0; for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const encoder = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const header = (size, fields) => { const view = new DataView(new ArrayBuffer(size)); fields.forEach(([at, value, bytes]) => bytes === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true)); return new Uint8Array(view.buffer); };
  for (const [name, text] of Object.entries(files)) {
    const path = encoder.encode(name), data = typeof text === "string" ? encoder.encode(text) : text, sum = crc(data);
    const local = header(30, [[0, 0x04034b50, 4], [4, 20], [6, 0x0800], [8, 0], [14, sum, 4], [18, data.length, 4], [22, data.length, 4], [26, path.length]]);
    parts.push(local, path, data);
    central.push(header(46, [[0, 0x02014b50, 4], [4, 20], [6, 20], [8, 0x0800], [10, 0], [16, sum, 4], [20, data.length, 4], [24, data.length, 4], [28, path.length], [42, offset, 4]]), path);
    offset += local.length + path.length + data.length;
  }
  const size = central.reduce((sum, part) => sum + part.length, 0), count = Object.keys(files).length;
  const end = header(22, [[0, 0x06054b50, 4], [8, count], [10, count], [12, size, 4], [16, offset, 4]]);
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}
