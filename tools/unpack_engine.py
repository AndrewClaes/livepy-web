"""
tools/unpack_engine.py  -  get LivePy's engine out of livepy-web.html
======================================================================
    python3 tools/unpack_engine.py            writes livepy-engine/ (core/, functions.py, extensions/)
    python3 tools/unpack_engine.py --force    again, over what is there

build.py needs LivePy's Python files. Without the LivePy folder (a clone of this repository, for
example) take them from the built page, which holds exact copies. build.py finds livepy-engine/ by itself.
"""
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
FOLDER = HERE / "livepy-engine"


def engine():
    """{"core/api.py": text, ...} from the page."""
    page = (HERE / "livepy-web.html").read_text(encoding="utf-8")
    start = page.index('"files":', page.index("window.LIVEPY = {")) + len('"files":')
    return json.JSONDecoder().raw_decode(page[start:].lstrip())[0]     # "<\/script" is plain JSON for "</script"


def main():
    if FOLDER.exists():
        if "--force" not in sys.argv:
            sys.exit(f"{FOLDER.name}/ is already there. Your changes in it would be lost: use --force to unpack again.")
        shutil.rmtree(FOLDER)
    files = engine()
    for name, text in files.items():
        path = FOLDER / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    print(f"{FOLDER.name}/: {len(files)} files. Now: python3 build.py --no-commit")


if __name__ == "__main__":
    main()
