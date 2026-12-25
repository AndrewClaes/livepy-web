"""
tools/sounds_json.py  -  read and write py/sounds.json in its own layout
=========================================================================
One parameter, drum, track or preset per line, so a diff shows exactly what changed.

    from tools.sounds_json import load, save
    table = load()
    table["delay"]["presets"]["Mine"] = {"time": 0.25}
    save(table)
"""
import json
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "py" / "sounds.json"


def load(path=PATH):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def dumps(table):
    one = lambda value: json.dumps(value, ensure_ascii=False)
    parts = []
    for device, part in table.items():
        lines = []
        for key, value in part.items():
            if isinstance(value, list):
                body = ",\n".join("      " + one(item) for item in value)
                lines.append(f'    {one(key)}: [\n{body}\n    ]')
            elif isinstance(value, dict):
                body = ",\n".join(f"      {one(name)}: {one(item)}" for name, item in value.items())
                lines.append(f'    {one(key)}: {{\n{body}\n    }}' if value else f'    {one(key)}: {{}}')
            else:
                lines.append(f"    {one(key)}: {one(value)}")
        parts.append(f"  {one(device)}: {{\n" + ",\n".join(lines) + "\n  }")
    return "{\n" + ",\n".join(parts) + "\n}\n"


def save(table, path=PATH):
    text = dumps(table)
    assert json.loads(text) == table
    Path(path).write_text(text, encoding="utf-8")
