"""Build the static showcase and the downloadable local app using only Python."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"
REPO = "https://github.com/mehakworkstation/Redact"
WEB = """common.css home.css home.js wave.js ui.js icon.svg
DMMono_400Regular.ttf DMSans_400Regular.ttf DMSans_700Bold.ttf
dm-mono-OFL.txt dm-sans-OFL.txt""".split()
DEMO = "Customers.mp4 Redacted.mp4 Compare.mp4 Motion.json Checks.json".split()
# Explicit list so private recordings, scratch files and credentials stay out.
APP = """README.md TESTING.md docs/guide.md docs/comparison.gif
Start-Redact.cmd start.sh server.py engine.py requirements.txt
web/index.html web/editor.html web/editor.js web/editor.css
tests/test_redact.py tests/example.py tests/verify_example.py
tests/blank.mp4 tests/header12.mp4 tests/header14.mp4 tests/header15.mp4
scripts/build_site.py vercel.json""".split()
APP += ["web/" + name for name in WEB] + ["samples/" + name for name in DEMO]


def landing():
    html = (ROOT / "web/index.html").read_text(encoding="utf-8")
    replacements = {
        'href="/editor">Launch Redact': 'href="/download/Redact.zip" download>Download Redact',
        'href="/editor?example">Explore example': 'href="#preview">Explore example',
        'href="/editor?example" aria-label="Edit all eight sample masks"':
            'href="#preview" aria-label="Compare the eight masks in the sample"',
        'href="/editor?example">Open example': 'href="/demo/Customers.mp4" download>Download sample',
        'Runs locally': 'Local editor',
        'Fictional contacts</small>': 'Fictional contacts</small>'
            '<div class="downloads"><a href="/demo/Customers.mp4" download>Original MP4 ↓</a>'
            '<a href="/demo/Redacted.mp4" download>Redacted MP4 ↓</a></div>',
        'Try each edit on the same customer recording.':
            'Download the sample and try each edit in the local app.',
        'The editor sends the file to a local service on this computer.':
            'This demo uses fictional contacts. Download Redact to process your own files locally.',
        'Ready for a closer look?</h2>': 'Edit on your computer.</h2>'
            '<p>On Windows with WSL Ubuntu, extract the ZIP and run Start-Redact.cmd. '
            'See the setup guide for Linux instructions.</p>',
        'href="#preview">Explore example</a></div></section>':
            f'href="{REPO}#try-it-locally">Setup guide ↗</a></div></section>',
        '<a href="#privacy">Privacy</a>': f'<a href="{REPO}">GitHub ↗</a><a href="#privacy">Privacy</a>'
    }
    for source, replacement in replacements.items():
        if source not in html:
            raise ValueError(f"Check the landing page template for {source}")
        html = html.replace(source, replacement)
    return html


def build():
    assets = {name: (ROOT / "web" / name).read_bytes() for name in WEB}
    for name in DEMO:
        assets["demo/" + name] = (ROOT / "samples" / name).read_bytes()
    report = json.loads(assets["demo/Checks.json"])
    if report["sha256"] != hashlib.sha256(assets["demo/Redacted.mp4"]).hexdigest():
        raise ValueError("The sample export differs from the file in its report.")
    html = landing()
    assets["index.html"] = html.encode()
    assets["home.css"] += b"""
.downloads{display:flex;justify-content:center;gap:24px;margin-top:18px;font-size:14px}
.downloads a:hover{color:var(--red)}
@media(max-width:440px){.btn{font-size:14px;padding:0 11px}.actions{flex-wrap:wrap}
footer{flex-wrap:wrap;gap:10px;font-size:13px}footer .brand{font-size:16px}}
"""
    # Only the local editor uses the API and modal functions.
    assets["ui.js"] = assets["ui.js"].split(b"function modal(")[0]
    archive = "download/Redact.zip"
    expected = set(assets) | {archive}
    for url in re.findall(r'(?:href|src)="([^"]+)"', html):
        if url.startswith("#") and f'id="{url[1:]}"' in html:
            continue
        if url in ("/", REPO, REPO + "#try-it-locally"):
            continue
        if not url.startswith("/") or url[1:] not in expected:
            raise ValueError(f"Unresolved site link {url}")
    extras = {p.relative_to(OUT).as_posix() for p in OUT.rglob("*") if p.is_file()} - expected
    if extras:
        raise ValueError(f"Unexpected files in dist, move them before rebuilding: {extras}")
    for name, contents in assets.items():
        dest = OUT / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(contents)
    (OUT / "download").mkdir(exist_ok=True)
    with ZipFile(OUT / archive, "w", ZIP_DEFLATED) as output:
        for name in sorted(APP):
            data = (ROOT / name).read_bytes()
            if name.endswith(".cmd"):
                data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            output.writestr("Redact/" + name, data)
    print(f"Built {len(expected)} public files including a local app with {len(APP)} files.")


if __name__ == "__main__":
    build()
