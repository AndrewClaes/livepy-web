/*
  library.js  -  the Library window: samples, impulse responses and MIDI files
  ============================================================================
  Samples. Left: the folders (built in, in the page, or yours: loaded in this browser). Right: the
  files of the chosen folder with their numbers; click one to hear it. New folder, Add files (to a
  folder of yours), Load a folder (a folder from your disk becomes a folder here), Load files
  (into "My samples"). Yours can be deleted, file by file or the whole folder.
  Impulse responses (the reverb): load and delete yours.
  MIDI files (for learn(), rhythm(), midifile()): add and delete yours.
  Everything you load stays in this browser (IndexedDB) until you delete it here; the files on
  your disk stay as they are. Built-in ones, and those built into the page, can't be deleted.
*/
class Library {
  /* on: { folders() -> Map(folder -> names), kind(folder) -> "built-in" | "page" | "yours",
           irs() -> [[name, yours?]], midi() -> [[name, yours?]], play(folder, n),
           removeFolder(folder), removeFile(folder, name), removeIr(name), removeMidi(name),
           load(how, folder?)  how: "folder" | "files" | "into" | "ir" | "midi" } */
  constructor(dialog, on) {
    Object.assign(this, { dialog, on, folder: null });
    const $ = selector => dialog.querySelector(selector);
    this.$ = $;
    $("#libFolders").onclick = ({ target }) => {
      const button = target.closest("[data-folder]");
      if (button) { this.folder = button.dataset.folder; this.draw(); }
    };
    $("#libFiles").onclick = async ({ target }) => {
      const button = target.closest("button");
      if (!button) return;
      if (button.dataset.play !== undefined) this.on.play(this.folder, +button.dataset.play);
      if (button.id === "libAdd") this.on.load("into", this.folder);
      if (button.dataset.remove !== undefined) {
        const name = button.dataset.remove, count = this.on.folders().get(this.folder).length;
        const later = this.on.folders().get(this.folder).indexOf(name) < count - 1 ? " The files after it move up one number." : "";
        if (confirm(`Delete “${name}” from “${this.folder}”? It is deleted from this browser and can't be brought back.${later}`)) {
          await this.on.removeFile(this.folder, name);
          this.say(`Deleted “${name}”.`);
          this.draw();
        }
      }
      if (button.id === "libRemoveFolder") {
        const count = this.on.folders().get(this.folder).length;
        if (confirm(`Delete the folder “${this.folder}” and its ${count} file${count === 1 ? "" : "s"} from this browser? This can't be undone. The files on your disk stay.`)) {
          const gone = this.folder;
          await this.on.removeFolder(gone);
          this.folder = null;
          this.say(`Deleted the folder “${gone}”.`);
          this.draw();
        }
      }
    };
    $("#libIrs").onclick = async ({ target }) => {
      const name = target.closest("[data-ir]")?.dataset.ir;
      if (name && confirm(`Delete the impulse response “${name}” from this browser? This can't be undone.`)) {
        await this.on.removeIr(name);
        this.say(`Deleted “${name}”.`);
        this.draw();
      }
    };
    $("#libMidi").onclick = async ({ target }) => {
      const name = target.closest("[data-midi]")?.dataset.midi;
      if (name && confirm(`Delete the MIDI file “${name}” from this browser? Code that uses it stops finding it.`)) {
        await this.on.removeMidi(name);
        this.say(`Deleted “${name}”.`);
        this.draw();
      }
    };
    $("#libNewFolder").onclick = () => {
      const name = prompt("The name of the new folder. Then choose its audio files.", "My folder")?.trim().replace(/[\\/]/g, "-");
      if (!name) return;
      if (this.on.folders().has(name) && this.on.kind(name) !== "yours") return this.say(`“${name}” is built in: choose another name.`);
      this.on.load("into", name);
    };
    $("#libLoadFolder").onclick = () => this.on.load("folder");
    $("#libLoadFiles").onclick = () => this.on.load("files");
    $("#libLoadIr").onclick = () => this.on.load("ir");
    $("#libAddMidi").onclick = () => this.on.load("midi");
  }

  open(folder) {
    if (folder) this.folder = folder;
    this.draw();
    if (!this.dialog.open) this.dialog.showModal();
  }

  say(text) { this.$("#libSay").textContent = text; }

  draw() {
    if (!this.dialog.open && !this.dialog.isConnected) return;
    const folders = this.on.folders(), names = [...folders.keys()];
    if (!folders.has(this.folder)) this.folder = names.find(n => this.on.kind(n) === "yours") ?? names[0];
    const tag = { "built-in": "built in", page: "in the page", yours: "" };
    this.$("#libFolders").innerHTML = names.map(name => `<li><button data-folder="${escapeHtml(name)}" aria-pressed="${name === this.folder}">
      <span>${escapeHtml(name)}</span><small>${folders.get(name).length}${tag[this.on.kind(name)] ? " · " + tag[this.on.kind(name)] : ""}</small></button></li>`).join("");
    const files = folders.get(this.folder) ?? [], yours = this.on.kind(this.folder) === "yours";
    this.$("#libFiles").innerHTML = `<div class="libhead"><h3>${escapeHtml(this.folder ?? "")}</h3>
        ${yours ? '<span><button id="libAdd" title="Add audio files to this folder: they get the next numbers, in order of name">Add files</button> <button id="libRemoveFolder">Delete this folder</button></span>'
          : `<small>${this.on.kind(this.folder) === "page" ? "Built into the page: remove it from samples/ and build again." : "Built in."}</small>`}</div>
      <ol class="libfiles" start="0">${files.map((name, i) => `<li><button data-play="${i}" title="Listen: ${escapeHtml(name)}"><b>${i}</b> ${escapeHtml(name.replace(/^\d+[\s_.-]+(?=\S)/, ""))}</button>${
        yours ? `<button data-remove="${escapeHtml(name)}" aria-label="Delete ${escapeHtml(name)}" title="Delete">×</button>` : ""}</li>`).join("")}</ol>`;
    const list = (items, attribute, none, use) => items.length ? items.map(([name, mine]) => `<li><span>${escapeHtml(name)}${use ? ` <code>${escapeHtml(use(name))}</code>` : ""}</span>${
      mine ? `<button data-${attribute}="${escapeHtml(name)}" aria-label="Delete ${escapeHtml(name)}">Delete</button>` : "<small>in the page</small>"}</li>`).join("") : `<li><small>${none}</small></li>`;
    this.$("#libIrs").innerHTML = list(this.on.irs(), "ir", "None loaded yet.");
    this.$("#libMidi").innerHTML = list(this.on.midi(), "midi", "None added yet.", name => `learn(${JSON.stringify(name)})`);
  }
}
