/*
  sync.js  -  MIDI sync: follow the clock of other gear
  =====================================================
  A master (a drum machine, a DAW) sends 24 clock messages per beat, and Start, Stop, Continue and
  Song position. LivePy renders ahead of time (py/adapter.py, Page.render: 150 ms ahead), so playing a
  pulse when its clock arrives would always be late. Instead this file predicts the master's grid
  and keeps LivePy's own pulses on it:

    tempo   a straight line through the times of the last 24 clocks (one beat): its slope is the time of one
            pulse. LivePy gets that tempo (Page.sync_tempo); tempo() in the code is ignored meanwhile.
    phase   every report, LivePy says which pulse comes next and when (status.clock = [count, time]).
            The line says when the master's clock for that pulse comes. A quarter of the difference
            is corrected at most every 100 ms (Page.nudge); a big difference (more than 80 ms) at once.
    Start   LivePy starts from the top at the master's next clock (Page.sync_start), Continue from
            where it is, Stop stops it, Song position moves it.

  Which LivePy pulse belongs to which clock is decided once after every start ("base"): the clock
  nearest to LivePy's next pulse. From then on, each clock is one pulse.
  Times are in seconds of performance.now(), like everything LivePy schedules.
*/
class ClockFollower {
  static WINDOW = 24;                      // clocks in the straight line (one beat)
  static LOST = 0.5;                       // no clock for this long: the master stopped sending

  /* on: { send(what, ...args), inputs(), log(level, text), changed() } */
  constructor(on) {
    this.on = on;
    this.port = "";                        // the input port id we follow ("" = internal clock)
    this.follow = true;                    // obey Start, Stop, Continue and Song position (off: Play on the page)
    this.reset();
  }

  reset() {
    this.times = [];                       // [clock number, seconds]
    this.received = 0;                     // clocks so far
    this.base = null;                      // clock number of LivePy's pulse 0 (count), once known
    this.running = false;                  // the master is playing (after Start or Continue)
    this.pending = null;                   // Start or Continue that waits for the first clock
    this.sentTempo = 0;
    this.lastNudge = 0;
  }

  get following() { return Boolean(this.port); }

  /* Choose the input to follow, or "" for LivePy's own clock. */
  listen(port) {
    if (port === this.port) return;
    this.port = port;
    this.reset();
    this.on.changed();
  }

  /* The line through the recent clocks: { gap: seconds per pulse, at(clock number) -> seconds }. */
  fit() {
    const n = this.times.length;
    if (n < 6) return null;
    const [x0, t0] = this.times[0];
    let sx = 0, st = 0, sxx = 0, sxt = 0;
    for (const [x, t] of this.times) {
      const dx = x - x0, dt = t - t0;
      sx += dx; st += dt; sxx += dx * dx; sxt += dx * dt;
    }
    const gap = (n * sxt - sx * st) / (n * sxx - sx * sx), a = (st - gap * sx) / n;
    return gap > 0.001 ? { gap, at: x => t0 + a + gap * (x - x0) } : null;
  }

  get bpm() { const f = this.fit(); return f ? 60 / (f.gap * 24) : null; }

  /* When the master's next clock after `time` will come, or null if it isn't sending. */
  nextClock(time) {
    const f = this.fit(), last = this.times.at(-1);
    if (!f || !last || time - last[1] > ClockFollower.LOST) return null;
    let x = this.received + 1;
    while (f.at(x) < time - 0.001) x++;
    return f.at(x);
  }

  /* A message from the input port: [status, data...] at `time` (seconds). */
  message(data, time) {
    const kind = data[0];
    if (kind === 0xF8) return this.clock(time);
    if (!this.follow) return;                                   // "Follow Start/Stop" is off
    if (kind === 0xFA || kind === 0xFB) {                       // Start, Continue
      const fromTop = kind === 0xFA, at = this.nextClock(time);
      this.running = true;
      this.base = null;
      if (at === null) this.pending = { fromTop };
      else this.on.send("sync_start", performance.now() / 1000, at, fromTop);
      this.on.log("info", `MIDI sync: ${fromTop ? "Start" : "Continue"} from the master.`);
    } else if (kind === 0xFC) {                                 // Stop
      this.running = false;
      this.pending = null;
      this.on.send("sync_stop");
      this.on.log("info", "MIDI sync: Stop from the master.");
    } else if (kind === 0xF2) {                                 // Song position, in 16ths
      this.on.send("sync_position", ((data[2] << 7) | data[1]) * 6);
    }
  }

  clock(time) {
    const last = this.times.at(-1);
    if (last && time - last[1] > ClockFollower.LOST) this.times = [];   // it stopped sending for a while
    this.received++;
    this.times.push([this.received, time]);
    if (this.times.length > ClockFollower.WINDOW) this.times.shift();
    if (this.pending) {                                         // this clock is the first pulse
      this.on.send("sync_start", performance.now() / 1000, time, this.pending.fromTop);
      this.pending = null;
    }
    if (this.received % 6 === 0) {
      const bpm = this.bpm;
      if (bpm && Math.abs(bpm - this.sentTempo) > 0.02) {
        this.sentTempo = bpm;
        this.on.send("sync_tempo", bpm);
      }
    }
  }

  /* LivePy's report: keep its next pulse on the master's grid. */
  report(status) {
    if (!this.port || !status.playing || !status.clock) { this.base = null; return; }
    const f = this.fit(), now = performance.now() / 1000;
    const last = this.times.at(-1);
    if (!f || !last || now - last[1] > ClockFollower.LOST) return;
    const [count, next] = status.clock;
    if (this.base === null) {                                   // which clock is LivePy's next pulse: the nearest
      const x = this.times[0][0] + (next - f.at(this.times[0][0])) / f.gap;
      this.base = Math.round(x) - count;
      return;
    }
    if (now - this.lastNudge < 0.1) return;
    const error = next - f.at(this.base + count);
    if (Math.abs(error) > 0.08) { this.on.send("nudge", -error); this.lastNudge = now; }
    else if (Math.abs(error) > 0.0015) { this.on.send("nudge", -error * 0.25); this.lastNudge = now; }
  }

  /* Play pressed on the page while following: start at the master's next clock, from where it is. */
  play() {
    const at = this.nextClock(performance.now() / 1000 + 0.03);
    if (at === null) return false;
    this.base = null;
    this.on.send("sync_start", performance.now() / 1000, at, false);
    return true;
  }

  /* Clocks are coming in. */
  get locked() {
    const last = this.times.at(-1);
    return Boolean(this.fit() && last && performance.now() / 1000 - last[1] <= ClockFollower.LOST);
  }

  /* For the page: what the sync is doing now. */
  describe(portName) {
    if (!this.port) return "";
    const bpm = this.bpm;
    if (!this.locked) return `Waiting for MIDI clock from ${portName}.`;
    return `Following ${portName}: ${bpm.toFixed(1)} BPM${this.running ? "" : ", waiting for Start (or press Play)"}.`;
  }
}
