/*
  editor.js  -  a small Python editor
  ===================================
  A normal text field (so undo, selection and any keyboard layout just work) with a
  coloured copy of the text behind it. Tab / Shift+Tab indent, Enter keeps the
  indentation, Cmd+/ or Ctrl+/ turns lines into comments and back.
  midi ... midi8, smp and brk get the colour they have in the piano roll.
  Three modes: python (livecode.py, functions.py), markdown (LivePy's docs: shown as readable text by
  js/markdown.js, instead of the text field) and
  text (the scratchpad: no colours).
*/
const KEYWORDS = new Set(("and as assert break class continue def del elif else except False finally for from " +
  "global if import in is lambda None nonlocal not or pass raise return True try while with yield").split(" "));
const TOKENS = /(#[^\n]*)|("""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(\b\d[\d_.]*\b)|([A-Za-z_]\w*)/g;
const escapeHtml = text => String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function colour(code, known) {
  let html = "", from = 0;
  for (const m of code.matchAll(TOKENS)) {
    html += escapeHtml(code.slice(from, m.index));
    from = m.index + m[0].length;
    const [text, comment, string, number, name] = m;
    const kind = comment ? "c" : string ? "s" : number ? "n" : KEYWORDS.has(name) ? "k"
      : /^(midi[2-8]?|smp|brk)$/.test(name) ? name : known.has(name) ? "f" : "";
    html += kind ? `<i class="${kind}">${escapeHtml(text)}</i>` : escapeHtml(text);
  }
  return html + escapeHtml(code.slice(from)) + "\n";
}

class Editor {
  /* host holds: pre.lines (line numbers), pre.paint (colours), textarea, article (a doc) */
  constructor(host, known, onChange, onCaret) {
    this.lines = host.querySelector(".lines");
    this.paint = host.querySelector(".paint");
    this.area = host.querySelector("textarea");
    this.doc = host.querySelector("article");
    this.scroller = host;
    this.known = known;
    this.badLine = 0;
    this.mode = "python";
    this.area.addEventListener("input", () => { this.badLine = 0; this.draw(); onChange(this.text); });
    this.area.addEventListener("keydown", event => this.key(event));
    for (const what of ["keyup", "click", "focus"]) this.area.addEventListener(what, () => onCaret(this.word()));
  }

  get text() { return this.area.value; }

  /* how: { keep: the same text with a few lines changed (Save project), mode, readOnly, top: where a doc opens } */
  show(text, how = {}) {
    if (typeof how === "boolean") how = { keep: how };
    const { keep = false, mode = this.mode, readOnly = false, top: place = 0 } = how;
    const [top, left, from, to, before] = [this.scroller.scrollTop, this.scroller.scrollLeft, this.area.selectionStart, this.area.selectionEnd, this.area.value.length];
    this.mode = mode;
    this.area.readOnly = readOnly;
    this.scroller.classList.toggle("readonly", readOnly);
    this.doc.hidden = mode !== "markdown";
    for (const part of [this.lines, this.paint, this.area]) part.hidden = mode === "markdown";
    this.area.setAttribute("aria-label", { python: "Python code", text: "Scratchpad" }[mode] ?? "");
    this.area.value = text;
    this.badLine = 0;
    this.draw();
    if (keep) {
      const moved = text.length - before;           // the block is above the cursor, mostly
      this.scroller.scrollTop = top;
      this.scroller.scrollLeft = left;
      this.area.setSelectionRange(Math.max(0, from + moved), Math.max(0, to + moved));
      return;
    }
    this.scroller.scrollTop = place;
    this.scroller.scrollLeft = 0;
    this.area.setSelectionRange(0, 0);
  }

  mark(line) {                             // show where the error is
    if (line === this.badLine) return;
    this.badLine = line;
    this.draw();
  }

  draw() {
    if (this.mode === "markdown") { this.doc.innerHTML = markdown(this.text, this.known); return; }
    this.paint.innerHTML = this.mode === "python" ? colour(this.text, this.known) : escapeHtml(this.text) + "\n";
    const count = this.text.split("\n").length;
    this.lines.innerHTML = Array.from({ length: count }, (_, i) =>
      i + 1 === this.badLine ? `<b>${i + 1}</b>` : i + 1).join("\n") + "\n";
  }

  word() {                                 // the name at the caret, or the function we are inside of
    const text = this.text, at = this.area.selectionStart;
    const before = text.slice(0, at).match(/(fx\.)?[A-Za-z_]\w*$/)?.[0] ?? "";
    const name = before + text.slice(at).match(/^\w*/)[0];
    if (this.known.has(name)) return name;
    let depth = 0;
    for (let i = at - 1; i >= 0 && text[i] !== "\n"; i--) {
      if (text[i] === ")") depth++;
      else if (text[i] === "(" && depth-- === 0) {
        const call = text.slice(0, i).match(/(fx\.)?[A-Za-z_]\w*$/)?.[0];
        if (this.known.has(`${call}(${name}`)) return `${call}(${name}`;      // a parameter: sound(cutoff
        if (this.known.has(call)) return call;
        depth = 0;
      }
    }
    return "";
  }

  replace(from, to, text) {                // through the browser's own editing, so undo works
    this.area.setSelectionRange(from, to);
    const done = text ? document.execCommand("insertText", false, text)
      : from === to || document.execCommand("delete");
    if (!done) {
      this.area.setRangeText(text, from, to, "end");
      this.area.dispatchEvent(new Event("input"));
    }
  }

  eachLine(change) {                       // change every selected line
    const { selectionStart: a, selectionEnd: b } = this.area, text = this.text;
    const from = text.lastIndexOf("\n", a - 1) + 1;
    const last = b > a && text[b - 1] === "\n" ? b - 1 : b;
    const to = text.indexOf("\n", last) < 0 ? text.length : text.indexOf("\n", last);
    const old = text.slice(from, to), fresh = change(old.split("\n")).join("\n");
    if (fresh === old) return;
    this.replace(from, to, fresh);
    if (a === b) {
      const at = Math.max(from, a + fresh.length - old.length);
      this.area.setSelectionRange(at, at);
    } else {
      this.area.setSelectionRange(from, from + fresh.length);
    }
  }

  key(event) {
    const { selectionStart: a, selectionEnd: b } = this.area;
    const line = this.text.slice(this.text.lastIndexOf("\n", a - 1) + 1, a);
    const command = event.metaKey || event.ctrlKey;
    if (this.area.readOnly && event.key !== "Escape") return;
    if (event.key === "Escape") {
      this.area.blur();
    } else if (event.key === "Tab" && !command && !event.altKey) {
      event.preventDefault();
      if (event.shiftKey) this.eachLine(lines => lines.map(l => l.replace(/^ {1,4}/, "")));
      else if (a !== b) this.eachLine(lines => lines.map(l => l && "    " + l));
      else this.replace(a, a, " ".repeat(4 - line.length % 4));
    } else if (event.key === "Enter" && !command && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      const indent = line.match(/^ */)[0], opens = /:\s*(#.*)?$/.test(line);
      this.replace(a, b, "\n" + indent + (opens ? "    " : ""));
    } else if (event.key === "Backspace" && a === b && !command && !event.altKey && line && !line.trim()) {
      event.preventDefault();
      this.replace(a - ((line.length - 1) % 4 + 1), a, "");
    } else if (command && (event.key === "/" || event.key === ":")) {    // ":" = the same key on azerty
      event.preventDefault();
      this.eachLine(lines => {
        const full = lines.filter(l => l.trim());
        if (full.every(l => /^\s*#/.test(l))) return lines.map(l => l.replace(/^(\s*)# ?/, "$1"));
        const indent = Math.min(...full.map(l => l.match(/^ */)[0].length));
        return lines.map(l => l.trim() ? l.slice(0, indent) + "# " + l.slice(indent) : l);
      });
    }
  }
}
