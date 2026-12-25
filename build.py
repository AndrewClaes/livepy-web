#!/usr/bin/env python3
"""
build.py  -  make livepy-web.html from the LivePy folder
========================================================
    python3 build.py                      LivePy is found by itself if this folder is inside it
                                          or next to it, or if you gave it once before
    python3 build.py /path/to/LivePy
    python3 build.py --watch              build again after every change, here or in LivePy
    python3 build.py --force              write the page even if a piece fails
    python3 build.py --no-commit          don't commit livepy-web/ in git afterwards

What happens:
  1. Collect LivePy's own engine files, exactly as they are. LivePy is only read, never changed.
     New files in core/ and new include()s come along by themselves. Everything else the page shows
     comes from this folder: LivePy's examples/ and midifiles/ are not used.
  2. Check LivePy's docs/*.md (the parent folder): do they apply to the web version? If they do, they
     are copied to docs/ here. NOTE: web-docs.json has the answer for every doc: true (copy it),
     false (desktop only: don't), or a text (copy it, with this note on top). A new doc in LivePy that
     isn't in the list yet: the script asks you. So never edit the copies in docs/ here: edit LivePy's
     docs and build. README.md loses the lines about docs that aren't copied, and links to them.
     A doc that is only for the web (sample_credits.md) is left alone.
  3. Play 8 bars of every piece the way a browser would (py/check.py). If something fails,
     the old page stays and you see what is wrong.
  4. Write livepy-web.html: one file with everything in it. Upload that one.
  5. Commit livepy-web/ in LivePy's git repository (with --watch: once, when you stop it).

What you can add in this folder, for the web version only:
  pieces/*.py      the pieces ("Examples" in Open), in order of file name. The first one opens with
                   the page; the first time, the sequencer plays them all, 4 bars each, in a loop.
                   A line "# sounds: Lead, Warm pad, Bass, Organ" chooses the presets.
  docs/*.md        the Files tab (read only), copied from LivePy (see 2). docs/cheatsheet.md + py/web-cheatsheet.md = the Cheatsheet.
  midifiles/*.mid  MIDI files the pieces use: learn("tune.mid")
  about.md         the About window
  presets/*.json   presets for everyone: "Export" in the sound editor makes such a file
  irs/*.wav        impulse responses for the reverb (keep them short: they are inside the page)
  samples/<folder>/*.wav   a folder of the sample library, for everyone. Its files are numbered from 0
                   in order of name: smp.sound(folder="<folder>"), kit(folder="<folder>"),
                   midi2.sound(engine="Sampler", folder="<folder>", sample=3), brk.sound(folder=...).
  samples/*.wav    loose files: the folder "Samples".
  loops/*.wav      the folder "Loops" (for brk). A tempo in the name ("amen 136.wav") helps brk
                   guess how many beats a loop is.
                   Every visitor downloads all of these with the page, so keep the folders small.

Left out: main.py, tui/, livecode.py (your performance), and the parts of core/ that need a
real computer. A new file in core/ that can't run in a browser: add it to NOT_IN_A_BROWSER.
"""

import ast
import base64
import json
import re
import subprocess
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAGE = HERE / "livepy-web.html"
WEB_DOCS = HERE / "web-docs.json"           # which of LivePy's docs apply to the web version
REMEMBERED = HERE / ".livepy-folder"
NOT_IN_A_BROWSER = {"midi_io.py", "link_clock.py", "scheduler.py"}
AUDIO = {".wav", ".aif", ".aiff", ".flac", ".mp3", ".ogg"}

# The presets of midi, midi2, midi3, midi4 for a piece without a "# sounds:" line.
SOUNDS = ["Electric piano", "Warm pad", "Bass", "Lead"]


class Problem(Exception):
    """Something the person who runs this can fix."""


def text(path):
    return path.read_text(encoding="utf-8")


def find_livepy(given):
    places = [Path(given).expanduser()] if given else []
    if not given:
        if REMEMBERED.exists():
            places.append(Path(text(REMEMBERED).strip()))
        places += [HERE.parent, HERE.parent / "LivePy", HERE.parent.parent / "LivePy",
                   HERE / "livepy-engine"]            # made by tools/unpack_engine.py
    for place in places:
        if (place / "core" / "api.py").exists() and (place / "functions.py").exists():
            if given:
                REMEMBERED.write_text(str(place.resolve()), encoding="utf-8")
            return place.resolve()
    raise Problem(f"No LivePy in {places[0]}" if given else
                  "Where is LivePy? Say it once: python3 build.py /path/to/LivePy\n"
                  "No LivePy folder? python3 tools/unpack_engine.py takes its engine out of livepy-web.html")


# ----------------------------------------------------------------------
# LivePy's docs: which ones apply here?
# ----------------------------------------------------------------------
DESKTOP_WORDS = ["TUI", "terminal", "main.py", "settings.json", "Ableton Link", "pip install"]


def ask(question):
    """Yes or no, from the person at the keyboard. None when nobody is there (a script)."""
    if not sys.stdin.isatty():
        return None
    try:
        return input(f"  {question} [y/N] ").strip().lower() in ("y", "yes")
    except EOFError:
        return None


def web_copy(doc, applies):
    """A doc of LivePy as the web version shows it: no links to docs that aren't here, the note on top."""
    missing = [name for name, answer in applies.items() if answer is False]
    lines = text(doc).splitlines()
    if doc.name == "README.md":             # the index: only what is here
        lines = [line for line in lines if not line.startswith("`specs/`")
                 and not any(line.startswith(f"| [{name}]") for name in missing)]
    content = "\n".join(lines).rstrip() + "\n"
    for name in missing:
        content = re.sub(rf"\[([^\]]+)\]\({re.escape(name)}(#[^)]*)?\)", r"\1 (desktop version)", content)
    if isinstance(applies[doc.name], str):
        title, _, rest = content.partition("\n")
        content = f"{title}\n\n> **In the web version:** {applies[doc.name]}\n{rest}"
    return content


def update_docs(livepy):
    if not (livepy / "docs").is_dir():          # only the engine (tools/unpack_engine.py): keep the copies
        return
    applies = json.loads(text(WEB_DOCS))
    before = dict(applies)
    docs = sorted((livepy / "docs").glob("*.md"))
    for doc in docs:
        if doc.name in applies:
            continue
        found = [f"{word} ({text(doc).count(word)}×)" for word in DESKTOP_WORDS if word in text(doc)]
        about = f"about the desktop: {', '.join(found)}" if found else "it mentions nothing that is only on the desktop"
        answer = ask(f"docs/{doc.name} is new in LivePy ({about}). Does it apply to the web version?")
        if answer is None:
            print(f"  note      docs/{doc.name} is new in LivePy ({about}). Not copied: say in {WEB_DOCS.name} if it applies.")
        else:
            applies[doc.name] = answer
    if applies != before:
        WEB_DOCS.write_text(json.dumps(applies, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    (HERE / "docs").mkdir(exist_ok=True)
    for doc in docs:
        copy = HERE / "docs" / doc.name
        if applies.get(doc.name) is None:
            continue
        if applies[doc.name] is False:
            if copy.exists():
                if ask(f"livepy-web/docs/{doc.name} is only about the desktop. Delete this copy (LivePy keeps its own)?"):
                    copy.unlink()
                else:
                    print(f"  note      docs/{doc.name} is only about the desktop, but there is a copy here: delete it?")
            continue
        content = web_copy(doc, applies)
        if not copy.exists() or text(copy) != content:
            copy.unlink(missing_ok=True)    # the copies are read only, as a reminder
            copy.write_text(content, encoding="utf-8")
            copy.chmod(0o444)
            print(f"  doc       {doc.name} copied from LivePy")
    there = {doc.name for doc in docs}
    for name in applies:
        if name not in there and applies[name] is not False and (HERE / "docs" / name).exists():
            print(f"  note      docs/{name} is no longer in LivePy, but there is still a copy here.")


# ----------------------------------------------------------------------
# Collecting
# ----------------------------------------------------------------------
def livepy_files(livepy):
    files = {f"core/{p.name}": text(p) for p in sorted((livepy / "core").glob("*.py"))
             if p.name not in NOT_IN_A_BROWSER}
    files["functions.py"] = text(livepy / "functions.py")
    waiting = ["functions.py"]
    while waiting:                              # an included file can include another one
        for name in re.findall(r"""^include\(["']([^"']+)["']\)""", files[waiting.pop()], re.M):
            path = "extensions/" + name.removesuffix(".py") + ".py"
            if path not in files:
                files[path] = text(livepy / path)
                waiting.append(path)
    if "extensions/web.py" in files:            # the desktop stand-in: here the real ones exist
        files["extensions/web.py"] = "# The web version has the real sound(), kit() and fx.\n"
    return files


def collect_pieces(livepy):
    pieces = []
    for path in sorted((HERE / "pieces").glob("*.py")):
        code = text(path)
        if re.search(r"^#.*step[ -]advance mode", code, re.I | re.M):
            print(f"  left out  {path.name} (step advance needs a real clock input)")
            continue
        chosen = re.search(r"^# *sounds: *(.+)$", code, re.M)
        pieces.append({
            "name": path.name,
            "title": re.sub(r"^\d+[_ -]*", "", path.stem).replace("_", " ").capitalize(),
            "sounds": [s.strip() for s in chosen[1].split(",")] if chosen else SOUNDS,
            "code": code,
        })
    if not pieces:
        raise Problem("There are no pieces: put at least one .py file in the pieces folder.")
    return pieces


def midi_files(livepy, pieces):
    """The MIDI files the pieces really use, e.g. learn("example.mid")."""
    used = set()
    for piece in pieces:
        code = "\n".join(line.split("#")[0] for line in piece["code"].splitlines())
        used.update(re.findall(r"""["']([^"']+\.midi?)["']""", code))
    found = {}
    for name in sorted(used):
        path = HERE / "midifiles" / name
        if not path.exists():
            raise Problem(f"A piece uses {name}, but it is not in the midifiles folder here.")
        found[name] = base64.b64encode(path.read_bytes()).decode()
    return found


def audio(folder, label):
    """The audio files in a folder of this one: {name: base64}."""
    found = {}
    for path in sorted((HERE / folder).iterdir()) if (HERE / folder).is_dir() else []:
        if path.suffix.lower() in AUDIO:
            found[path.stem] = base64.b64encode(path.read_bytes()).decode()
            if label:
                print(f"  {label:9} {path.stem} ({path.stat().st_size // 1024} KB)")
    return found


def kits():
    """The folders inside samples/, for smp: {folder: {name: base64}}."""
    found = {}
    for folder in sorted(p for p in (HERE / "samples").iterdir() if p.is_dir()) if (HERE / "samples").is_dir() else []:
        files = audio(f"samples/{folder.name}", "")
        if files:
            found[folder.name] = files
            print(f"  folder    {folder.name}: {len(files)} samples, smp(0) to smp({len(files) - 1})")
    return found


def sounds():
    """py/sounds.json, plus the presets from the presets folder."""
    table = json.loads(text(HERE / "py" / "sounds.json"))
    drums = [d["id"] for d in table["drums"]["drums"]]
    for path in sorted((HERE / "presets").glob("*.json")):
        try:
            found = json.loads(text(path))
        except ValueError as exc:
            raise Problem(f"presets/{path.name} is not a preset file: {exc}") from None
        if found.pop("scale", None) != 127:
            raise Problem(f"presets/{path.name} is from before the values went from 0 to 127: "
                          "Import it in the sound editor of the page, then Export it again.")
        count = 0
        for kind, presets in found.items():
            if kind not in table:
                raise Problem(f"presets/{path.name}: unknown kind '{kind}'")
            known = {p["id"] for p in table[kind]["params"]}
            if kind == "drums":
                known = {f"{d}.{p}" for d in drums for p in known} | {f"kit.{p['id']}" for p in table[kind]["kit"]}
            for name, values in presets.items():
                table[kind]["presets"][name] = {k: v for k, v in values.items() if k in known}
                count += 1
        print(f"  presets   {path.name}: {count}")
    return table


def git(folder, *args):
    try:
        done = subprocess.run(["git", "-C", str(folder), *args], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return False, str(exc)
    return done.returncode == 0, (done.stdout if done.returncode == 0 else done.stderr).strip()


def version(livepy):
    """'Built on 2026-12-21 from LivePy 1a2b3c4.' so you can see what is online: the last commit of
    LivePy's engine (not of this folder, which gets a commit at every build)."""
    engine = ["--", "core", "functions.py", "extensions"]
    ok, commit = git(livepy, "log", "-1", "--format=%h", *engine)
    commit = commit if ok else ""
    changed = commit and git(livepy, "status", "--porcelain", *engine)[1]
    return f"Built on {date.today()} from LivePy{' ' + commit if commit else ''}{' with later changes' if changed else ''}."


def commit():
    """Commit this folder, and nothing else, in the repository it is in (LivePy's)."""
    if not git(HERE, "rev-parse", "--show-toplevel")[0]:
        return print("  note      not committed: this folder is not in a git repository")
    ok, answer = git(HERE, "add", "-A", "--", ".")
    if ok and git(HERE, "diff", "--cached", "--quiet", "--", ".")[0]:
        return None                             # nothing changed
    if ok:
        ok, answer = git(HERE, "commit", "-q", "-m", f"Auto-commit: livepy-web build {date.today()}", "--", ".")
    print("Committed livepy-web/ in git." if ok else f"  note      not committed: {answer}")


# ----------------------------------------------------------------------
# Checking
# ----------------------------------------------------------------------
def methods(source, name):
    for node in ast.parse(source).body:
        if isinstance(node, ast.ClassDef) and node.name == name:
            return {f.name for f in node.body if isinstance(f, ast.FunctionDef) and not f.name.startswith("_")}
    return set()


def compare_midi_out(livepy):
    """py/adapter.py stands in for core/midi_io.py: does it still have the same methods?"""
    path = livepy / "core" / "midi_io.py"
    adapter = text(HERE / "py" / "adapter.py")
    new = methods(text(path), "MidiOutputs") - methods(adapter, "MidiOutputs") if path.exists() else set()
    for name in sorted(new):
        print(f"  note      core/midi_io.py has MidiOutputs.{name}(), the web version doesn't. "
              "If live code needs it, add it to py/adapter.py.")


def check(bundle):
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        for name, content in bundle["files"].items():
            (folder / name).parent.mkdir(parents=True, exist_ok=True)
            (folder / name).write_text(content, encoding="utf-8")
        (folder / "midifiles").mkdir()
        for name, data in bundle["midifiles"].items():
            (folder / "midifiles" / name).write_bytes(base64.b64decode(data))
        (folder / "livecode.py").write_text("def livecode():\n    pass\n", encoding="utf-8")
        python = folder / "livepy-web"          # the web files, with your own presets in sounds.json
        python.mkdir()
        for name, content in bundle["python"].items():
            (python / name).write_text(content, encoding="utf-8")
        (python / "check.py").write_text(text(HERE / "py" / "check.py"), encoding="utf-8")
        done = subprocess.run([sys.executable, str(python / "check.py"), str(folder)], text=True, encoding="utf-8",
                              input=json.dumps({p["name"]: p["code"] for p in bundle["pieces"]}), capture_output=True)
    print(done.stdout, end="")
    if done.returncode not in (0, 1) or (done.returncode and not done.stdout.strip()) or "Traceback" in done.stderr:
        raise Problem("LivePy does not start in the web version:\n" + "\n".join(done.stderr.strip().splitlines()[-6:]))
    return done.returncode == 0


# ----------------------------------------------------------------------
# Building
# ----------------------------------------------------------------------
def build(livepy, force=False):
    print(f"LivePy: {livepy}")
    update_docs(livepy)
    if not (HERE / "docs" / "cheatsheet.md").exists():
        raise Problem("docs/cheatsheet.md is missing here: the Cheatsheet window is made from it (and py/web-cheatsheet.md).")
    pieces = collect_pieces(livepy)
    table, irs, folders = sounds(), audio("irs", "IR"), kits()
    for name, folder, label in (("Samples", "samples", "sample"), ("Loops", "loops", "loop")):
        loose = audio(folder, label)
        if loose:
            folders[name] = {**folders.get(name, {}), **loose}
    for piece in pieces:
        for name in piece["sounds"]:
            if name not in table["synth"]["presets"]:
                raise Problem(f"{piece['name']}: there is no preset '{name}'")
    bundle = {
        "built": version(livepy),
        "files": livepy_files(livepy),
        "python": {"adapter.py": text(HERE / "py" / "adapter.py"), "web.py": text(HERE / "py" / "web.py"),
                   "sounds.json": json.dumps(table, ensure_ascii=False)},
        "pieces": pieces,
        "midifiles": midi_files(livepy, pieces),
        "sounds": table,
        "irs": irs,
        "kits": folders,
        "cheatsheet": text(HERE / "docs" / "cheatsheet.md") + "\n" + text(HERE / "py" / "web-cheatsheet.md"),
        "docs": {p.name: text(p) for p in sorted((HERE / "docs").glob("*.md"))},       # the Files tab, read only
        "about": text(HERE / "about.md"),                                           # the About window
    }
    compare_midi_out(livepy)
    if not check(bundle) and not force:
        raise Problem(f"Not built: fix the pieces marked FAILED. {PAGE.name} is still the previous version.\n"
                      "(python3 build.py --force builds anyway)")

    lines = ",\n".join(f" {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in bundle.items())
    (HERE / "js" / "livepy.js").write_text(
        "// Made by build.py. Don't edit: change LivePy or this folder and run build.py again.\n"
        f"window.LIVEPY = {{\n{lines}\n}};\n", encoding="utf-8")

    page = text(HERE / "index.html")
    for name in re.findall(r'<script src="(js/[^"]+)"></script>', page):
        script = text(HERE / name).replace("</script", "<\\/script")
        page = page.replace(f'<script src="{name}"></script>', f"<script>\n{script}</script>")
    PAGE.write_text(page, encoding="utf-8")
    size = PAGE.stat().st_size
    print(f"{PAGE.name} is ready: {len(bundle['files'])} LivePy files, {len(pieces)} pieces, "
          f"{size // 1024} KB. {bundle['built']}")
    if size > 8_000_000:
        print(f"  note      the page is {size / 1e6:.0f} MB because of the files in samples/, loops/ and irs/: "
              "every visitor downloads all of it")


def changes(livepy):
    """Everything that can change the page, with its time."""
    watched = [*(livepy / "core").glob("*.py"), livepy / "functions.py", *(livepy / "extensions").rglob("*.py"),
               *(livepy / "docs").glob("*.md"), WEB_DOCS, HERE / "index.html", HERE / "about.md"]
    for folder in ("js", "py", "pieces", "presets", "irs", "samples", "samples/*", "loops", "docs", "midifiles"):
        watched += [p for p in HERE.glob(folder + "/*") if p.name != "livepy.js" and p.is_file()]
    return {p: p.stat().st_mtime for p in watched if p.exists()}


def main():
    args = sys.argv[1:]
    force, watch, commits = "--force" in args, "--watch" in args, "--no-commit" not in args
    folders = [a for a in args if not a.startswith("--")]
    if set(args) - set(folders) - {"--force", "--watch", "--no-commit"} or len(folders) > 1:
        sys.exit(__doc__)
    try:
        livepy = find_livepy(folders[0] if folders else None)
        if not watch:
            build(livepy, force)
            return commit() if commits else None
    except Problem as problem:
        sys.exit(f"\n{problem}")

    seen = None
    print("Watching. Ctrl+C stops.")
    try:
        while True:
            now = changes(livepy)
            if now != seen:
                time.sleep(0.2)                 # let the editor finish writing
                seen = changes(livepy)
                print(f"\n--- {time.strftime('%H:%M:%S')}")
                try:
                    build(livepy, force)
                except (Problem, OSError) as problem:
                    print(f"\n{problem}")
            time.sleep(0.7)
    except KeyboardInterrupt:
        print()
        if commits:
            commit()


if __name__ == "__main__":
    main()
