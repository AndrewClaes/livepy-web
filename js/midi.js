/*
  midi.js  -  real MIDI gear through Web MIDI
  ===========================================
  Chrome, Edge and Firefox on a computer; not Safari. The browser asks for permission.
  Messages are sent ahead with a timestamp, so the browser plays them at the exact time.
  Three inputs can be listened to (or one for all): the note input; the clock for MIDI sync
  (js/sync.js gets its clock, start, stop and song position messages, with their time); and the
  trigger notes for step advance (js/clock.js decides which note counts).
*/
class WebMidi {
  constructor(onPorts, onNote) {
    this.onPorts = onPorts;                // called when ports appear or disappear
    this.onNote = onNote;                  // (note, velocity, channel 0-15) from the note input
    this.access = null;
    this.input = "";                       // the note input
    this.sync = "";                        // the input whose clock we follow (MIDI sync)
    this.step = "";                        // the input whose notes play steps (step advance)
    this.onClock = null;                   // (bytes, seconds) for MIDI sync
    this.onStep = null;                    // (note, velocity, channel, seconds) for step advance
  }

  static get supported() { return "requestMIDIAccess" in navigator; }

  async connect() {
    this.access = await navigator.requestMIDIAccess();
    this.access.onstatechange = () => { this.wire(); this.onPorts(); };
    this.onPorts();
  }

  get outputs() { return this.access ? [...this.access.outputs.values()] : []; }
  get inputs() { return this.access ? [...this.access.inputs.values()] : []; }

  /* NOTE INPUT: the notes key("follow"), snap() and canon("follow") listen to. */
  listen(id) { this.input = id; this.wire(); }

  /* MIDI SYNC: the port whose MIDI clock LivePy follows ("" = none). */
  follow(id) { this.sync = id; this.wire(); }

  /* STEP ADVANCE: the port whose notes play steps ("" = none). */
  trigger(id) { this.step = id; this.wire(); }

  wire() {
    for (const port of this.inputs) {
      const notes = port.id === this.input, clock = port.id === this.sync, step = port.id === this.step;
      port.onmidimessage = !notes && !clock && !step ? null : ({ data, timeStamp }) => {
        const time = (timeStamp || performance.now()) / 1000;
        if (clock && data[0] >= 0xF0) return this.onClock?.(data, time);
        if (data[0] >> 4 !== 9 || !data[2]) return;               // only note-ons (velocity 0 is a note-off)
        if (step) this.onStep?.(data[1], data[2], data[0] & 15, time);
        if (notes) this.onNote(data[1], data[2], data[0] & 15);
      };
    }
  }

  send(id, [time, kind, , channel, a, b]) {
    const port = this.access?.outputs.get(id);
    if (!port) return;
    const at = Math.max(performance.now(), time * 1000);
    const bend = Math.round((a + 1) * 8191.5);
    const bytes = {
      on: [0x90 | channel, a, b], off: [0x80 | channel, a, 0], cc: [0xB0 | channel, a, b],
      program: [0xC0 | channel, a], bend: [0xE0 | channel, bend & 127, bend >> 7],
      clock: [0xF8], start: [0xFA], continue: [0xFB], stop: [0xFC], songpos: [0xF2, a & 127, a >> 7],
    }[kind];
    if (bytes) port.send(bytes, at);
    if (kind === "panic") for (let c = 0; c < 16; c++) port.send([0xB0 | c, 123, 0]);
  }
}
