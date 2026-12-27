"""Regenerate the editable example from the bundled fictional recording."""
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import engine


def progress(*args):
    pass


with tempfile.TemporaryDirectory() as temp:
    folder = Path(temp)
    shutil.copyfile(ROOT / "samples/Customers.mp4", folder / "upload")
    meta = engine.prepare(folder, progress)
    tracks = engine.scan(folder / "clip.mp4", meta, [], 6, progress)
    print(meta, len(tracks))
    (ROOT / "samples/Tracks.json").write_text(json.dumps(tracks, separators=(",", ":")) + "\n")
