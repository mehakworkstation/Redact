"""Build the public, device-only editor. No private media enters the output."""
import hashlib
import json
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"
WEB = """common.css home.css home.js wave.js ui.js icon.svg editor.css editor.js
DMMono_400Regular.ttf DMSans_400Regular.ttf DMSans_700Bold.ttf
dm-mono-OFL.txt dm-sans-OFL.txt""".split()
DEMO = "Customers.mp4 Redacted.mp4 Compare.mp4 Motion.json Checks.json Tracks.json".split()


def build():
    assets = {name: ROOT / "web" / name for name in WEB}
    assets.update({"demo/" + name: ROOT / "samples" / name for name in DEMO})
    assets.update({name: ROOT / "browser" / name for name in ("studio.js", "ocr.js")})
    modules = ROOT / "node_modules"
    assets["media.js"] = modules / "mediabunny/dist/bundles/mediabunny.min.mjs"
    for package in ("mediabunny", "tesseract.js", "tesseract.js-core"):
        assets[f"licenses/{package}.txt"] = modules / package / ("LICENSE.md" if package == "tesseract.js" else "LICENSE")
    for name in ("tesseract.min.js", "worker.min.js"):
        for suffix in ("", ".LICENSE.txt"):
            assets["ocr/" + name + suffix] = modules / "tesseract.js/dist" / (name + suffix)
    for variant in ("", "simd-"):
        name = f"tesseract-core-{variant}lstm.wasm.js"
        assets["ocr/" + name] = modules / "tesseract.js-core" / name
    assets["ocr/eng.traineddata.gz"] = modules / "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"
    report = json.loads(assets["demo/Checks.json"].read_bytes())
    if report["sha256"] != hashlib.sha256(assets["demo/Redacted.mp4"].read_bytes()).hexdigest():
        raise ValueError("The sample export differs from the file in its report.")
    if len(json.loads(assets["demo/Tracks.json"].read_bytes())) != report["masks"]:
        raise ValueError("Regenerate the sample tracks with scripts/example_tracks.py")
    home = (ROOT / "web/index.html").read_text(encoding="utf-8")
    home = home.replace("Launch Redact", "Go to dashboard").replace("Runs locally", "Runs in your browser")
    home = home.replace("The editor sends the file to a local service on this computer. Media → Close recording removes its temporary working files.",
                        "Your recording stays in this browser tab. Closing or refreshing the page clears the workspace.")
    home = home.replace("Keep original audio includes", "When supported, Keep original audio includes")
    editor = (ROOT / "web/editor.html").read_text(encoding="utf-8")
    editor = editor.replace('<script src="/editor.js">',
                            '<script src="/ocr/tesseract.min.js"></script><script src="/ocr.js"></script>'
                            '<script src="/studio.js"></script><script src="/editor.js">')
    editor = editor.replace("MP4, MOV, WebM, MKV or AVI", "MP4 or WebM · Chrome or Edge")
    editor = editor.replace('accept="video/*,.mkv,.avi,.mov,.webm,.mp4"', 'accept="video/mp4,video/webm,.mp4,.webm"')
    if home.count('href="/editor">Go to dashboard') != 2 or '/studio.js' not in editor:
        raise ValueError("Check the dashboard links and script entry point")
    if OUT.exists():
        shutil.rmtree(OUT)
    for name, source in assets.items():
        dest = OUT / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(source, dest)
    for name, html in [("index.html", home), ("editor.html", editor)]:
        (OUT / name).write_text(html, encoding="utf-8")
    print(f"Built {len(assets) + 2} public files, including /editor.")


if __name__ == "__main__":
    build()
