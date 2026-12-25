/*
  clock.js  -  where time comes from: the Clock window
  ====================================================
  LivePy's clock modes (its docs/clock.md), as far as a browser allows:
    Internal      LivePy is the master: the tempo buttons, tempo() in the code, Play and Stop.
    MIDI sync     follow another device's MIDI clock. js/sync.js predicts the master's grid,
                  because LivePy plays 0.15 s ahead.
    Step advance  every trigger note (a chosen port, note and channel) plays one step, at once.
                  No pulses then: pulses() isn't called, as on the desktop.
    Link          Ableton Link talks over the network (UDP), which a web page can't: not here.
  Opens in the editor window (the Clock button in the top row). Kept in this browser and in a project.
*/
const CLOCK_MODES = [
  ["internal", "Internal", "LivePy is the master: set the tempo with − and + or tempo() in your code; Play and Stop here."],
  ["midi_clock", "MIDI sync", "Follow the MIDI clock of another device: its tempo, Start, Stop and Song position."],
  ["step_advance", "Step advance", "Every trigger note plays one step: drive LivePy from a sequencer, a pad or a foot switch."],
  ["link", "Link", "Ableton Link needs network connections a web page can't make: use LivePy on the desktop for Link."],
];
// noteName() comes from js/midiout.js

class ClockWindow {
  /* on: { inputs(), connected(), connect(), changed(settings), describe() -> text, close() } */
  constructor(memory, on) {
    this.memory = memory;
    this.on = on;
    this.s = { mode: "internal", syncPort: "", follow: true, stepPort: "", stepNote: 60, stepChannel: 0, ...memory.get("clock", {}) };
    if (this.s.mode === "link") this.s.mode = "internal";
    this.learning = false;
    this.last = null;                      // the last trigger note: [note, channel]
    this.host = null;
  }

  get mode() { return this.s.mode; }
  get label() { return { internal: "Internal", midi_clock: "MIDI sync", step_advance: "Step advance" }[this.s.mode]; }

  set(changes) {
    Object.assign(this.s, changes);
    this.memory.set("clock", this.s);
    this.on.changed(this.s);
    this.refresh();
  }

  /* From a project: the same, without asking. */
  restore(settings) { this.set({ ...settings, mode: settings?.mode === "link" ? "internal" : settings?.mode ?? "internal" }); }

  draw(host) {
    this.host = host;
    const $ = selector => host.querySelector(selector);
    const select = (id, label, title) => `<label title="${title}">${label} <select id="${id}"></select></label>`;
    host.innerHTML = `
      <div class="bar">
        <h2>Clock</h2>
        <span class="space"></span>
        <button id="closePanel" title="Close (Esc)" aria-label="Close">×</button>
      </div>
      <div class="groups clockwin">
        <fieldset><legend>Where time comes from</legend>
          <div class="modes" role="radiogroup" aria-label="Clock mode">${CLOCK_MODES.map(([id, name, what]) =>
            `<button role="radio" data-mode="${id}" aria-checked="false" ${id === "link" ? "disabled" : ""} title="${what}">${name}</button>`).join("")}</div>
          <p class="what"></p>
        </fieldset>
        <fieldset data-for="midi_clock"><legend>MIDI sync</legend>
          ${select("syncPort", "Clock from", "The MIDI input whose clock LivePy follows")}
          <label title="On: the master's Start, Stop, Continue and Song position move LivePy. Off: press Play here, it starts at the master's next clock"><input type="checkbox" id="follow"> Follow Start/Stop</label>
        </fieldset>
        <fieldset data-for="step_advance"><legend>Step advance</legend>
          ${select("stepPort", "Trigger port", "The MIDI input whose notes play the steps")}
          ${select("stepNote", "Note", "Only this note plays a step (any = every note)")}
          <button id="learn" aria-pressed="false" title="The next note you play on the trigger port becomes the note">Learn</button>
          ${select("stepChannel", "Channel", "Only notes on this channel")}
        </fieldset>
        <fieldset data-for="any"><legend>Clock out</legend>
          <p>To make other gear follow LivePy: <b>clk</b> in the mixer (midi5 … midi8), or Clock in the MIDI settings of midi … midi4.</p>
        </fieldset>
        <button id="connectClock" hidden>Connect MIDI gear</button>
      </div>
      <p class="help" role="status"></p>`;
    $("#stepNote").innerHTML = `<option value="any">any</option>` +
      Array.from({ length: 128 }, (_, n) => `<option value="${n}">${n} ${noteName(n)}</option>`).join("");
    $("#stepChannel").innerHTML = `<option value="0">any</option>` +
      Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("");
    host.querySelector(".modes").onclick = ({ target }) => {
      const mode = target.closest("[data-mode]")?.dataset.mode;
      if (mode && mode !== "link") this.set({ mode });
    };
    $("#syncPort").onchange = () => this.set({ syncPort: $("#syncPort").value });
    $("#follow").onchange = () => this.set({ follow: $("#follow").checked });
    $("#stepPort").onchange = () => this.set({ stepPort: $("#stepPort").value });
    $("#stepNote").onchange = () => this.set({ stepNote: $("#stepNote").value === "any" ? null : +$("#stepNote").value });
    $("#stepChannel").onchange = () => this.set({ stepChannel: +$("#stepChannel").value });
    $("#learn").onclick = () => { this.learning = !this.learning; this.refresh(); };
    $("#connectClock").onclick = () => this.on.connect();
    $("#closePanel").onclick = () => this.on.close();
    this.refresh();
  }

  refresh() {
    const host = this.host;
    if (!host?.isConnected || !host.querySelector(".clockwin")) return;
    const $ = selector => host.querySelector(selector), s = this.s, connected = this.on.connected();
    for (const button of host.querySelectorAll("[data-mode]")) button.setAttribute("aria-checked", button.dataset.mode === s.mode);
    $(".what").textContent = CLOCK_MODES.find(([id]) => id === s.mode)[2];
    for (const box of host.querySelectorAll("[data-for]")) box.hidden = box.dataset.for !== "any" && box.dataset.for !== s.mode;
    const inputs = this.on.inputs(), options = chosen => '<option value="">choose an input</option>' +
      inputs.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("") +
      (chosen && !inputs.some(p => p.id === chosen) ? `<option value="${escapeHtml(chosen)}">Input not connected</option>` : "");
    for (const [id, value] of [["syncPort", s.syncPort], ["stepPort", s.stepPort]]) {
      const html = options(value);
      if ($("#" + id).dataset.html !== html) { $("#" + id).innerHTML = html; $("#" + id).dataset.html = html; }
      $("#" + id).value = value;
    }
    $("#follow").checked = s.follow;
    $("#stepNote").value = s.stepNote === null ? "any" : s.stepNote;
    $("#stepChannel").value = s.stepChannel;
    $("#learn").setAttribute("aria-pressed", this.learning);
    $("#learn").textContent = this.learning ? "Play a note…" : "Learn";
    $("#connectClock").hidden = connected || s.mode === "internal";
    this.say(this.describe());
  }

  /* One line under the window: what the clock does now. */
  describe() {
    const s = this.s;
    if (s.mode !== "internal" && !this.on.connected()) return "Connect MIDI gear first: then choose the input here.";
    if (s.mode === "midi_clock") return s.syncPort ? this.on.describe() || "Waiting for MIDI clock." : "Choose the input that sends the clock.";
    if (s.mode === "step_advance") {
      if (!s.stepPort) return "Choose the input whose notes play the steps.";
      const which = s.stepNote === null ? "any note" : `note ${s.stepNote} (${noteName(s.stepNote)})`;
      const last = this.last ? ` Last trigger: ${this.last[0]} (${noteName(this.last[0])}), channel ${this.last[1] + 1}.` : "";
      return `Every ${which}${s.stepChannel ? ` on channel ${s.stepChannel}` : ""} plays one step.${last}`;
    }
    return "LivePy is the clock.";
  }

  say(text) { const help = this.host?.querySelector(".help"); if (help && help.textContent !== text) help.textContent = text; }

  /* A note on the trigger port: true if it plays a step. Learn takes the next note. */
  trigger(note, channel) {
    if (this.learning) {
      this.learning = false;
      this.set({ stepNote: note, stepChannel: channel + 1 });
      return false;
    }
    const s = this.s;
    if (s.stepNote !== null && note !== s.stepNote) return false;
    if (s.stepChannel && channel + 1 !== s.stepChannel) return false;
    this.last = [note, channel];
    return true;
  }
}
