/*
  engine.js  -  Python in the background
  ======================================
  LivePy runs in a worker, so a slow line of live code can never freeze the page.
  Every 20 ms the worker asks py/adapter.py for the music up to AHEAD seconds from
  now. Each event has a time in seconds on the page's own performance.now() clock.

  An endless loop in live code blocks the worker. The page notices, stops it and
  starts a new one with the last version that worked.
*/
/* Pyodide 0.29 = Python 3.13. Newer versions (314 and up) only run in a "module" worker, and
   Chrome refuses those when you open the page as a file on your computer. Only on a website you
   can use a newer one: change the address, and add { type: "module" } to new Worker(...) below. */
const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.29.0/full/";
const AHEAD = 0.15;            // seconds of music made in advance: also how late a save is heard
const STUCK_AFTER = 3000;      // ms without a sign of life
const LOAD_TIME = 30000;       // ms LivePy may take to load (longer = an endless loop in the code)

// This function runs inside the worker (its text is copied there), so it uses nothing from outside.
function workerMain() {
  let handle, origin, ahead, last = "", spoke = 0;
  const now = () => (performance.timeOrigin + performance.now() - origin) / 1000;

  function ask(what, ...args) {
    const reply = JSON.parse(handle(JSON.stringify({ do: what, args })));
    const status = JSON.stringify(reply.status);
    const news = reply.events.length || reply.steps.length || reply.logs.length || "hand" in reply || status !== last;
    if (news || performance.now() - spoke > 500) {        // every half second at least: "still alive"
      last = status;
      spoke = performance.now();
      self.postMessage({ type: "report", ...reply });
    }
  }

  function guarded(work) {
    try { work(); } catch (error) { self.postMessage({ type: "fault", text: String(error.message || error) }); }
  }

  self.onmessage = async ({ data }) => {
    if (data.type === "load") {
      ({ origin, ahead } = data);
      try {
        self.postMessage({ type: "stage", text: "Downloading Python" });
        const { loadPyodide } = await import(data.url + "pyodide.mjs");
        const python = await loadPyodide({ indexURL: data.url });
        self.postMessage({ type: "stage", text: "Loading LivePy" });
        for (const [path, content] of Object.entries(data.files)) {
          python.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
          python.FS.writeFile(path, content);
        }
        python.runPython('import sys; sys.path.insert(0, "/livepy-web")');
        const adapter = python.pyimport("adapter");
        handle = text => adapter.handle(text);
        ask("start");
        self.postMessage({ type: "ready" });
        setInterval(() => guarded(() => ask("render", now(), now() + ahead)), 20);
      } catch (error) {
        self.postMessage({ type: "failed", text: String(error.message || error) });
      }
    } else if (handle) {
      guarded(() => {
        // functions.py takes a moment to load: make two seconds of music first, so nothing drops out
        if (data.do === "save" && data.args[0] === "functions.py") ask("render", now(), now() + 2);
        ask(data.do, ...(data.do === "play" ? [now()] : data.args));
      });
    }
  };
}

class PythonEngine {
  /* on: { report(r), stage(text), ready(), failed(text), fault(text), stuck() } */
  constructor(on) {
    this.on = on;
    this.ready = false;
    setInterval(() => this.watch(), 1000);
  }

  start(files) {
    if (this.worker) this.worker.terminate();
    this.ready = false;
    this.quiet = 0;
    this.loading = 0;
    const source = new Blob([`(${workerMain})();`], { type: "text/javascript" });
    this.worker = new Worker(URL.createObjectURL(source));
    this.worker.onmessage = ({ data }) => {
      this.heard = performance.now();
      if (data.type === "ready") this.ready = true;
      if (data.text === "Loading LivePy") this.loading = this.heard;
      this.on[data.type](data.type === "report" ? data : data.text);
    };
    this.worker.onerror = error => this.on.failed(error.message || "the worker could not start");
    this.worker.postMessage({
      type: "load", url: PYODIDE_URL, origin: performance.timeOrigin, ahead: AHEAD, files,
    });
  }

  send(what, ...args) {
    if (this.ready) this.worker.postMessage({ do: what, args });
  }

  watch() {
    if (!this.ready) {
      if (this.loading && performance.now() - this.loading > LOAD_TIME) { this.loading = 0; this.on.stuck(); }
      return;
    }
    // twice in a row, so waking up from sleep doesn't count as stuck
    this.quiet = performance.now() - this.heard > STUCK_AFTER ? this.quiet + 1 : 0;
    if (this.quiet >= 2) {
      this.ready = false;
      this.on.stuck();
    }
  }
}
