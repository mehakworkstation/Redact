"""Render the bundled example twice and check that the text scan catches a missed mask."""
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import engine


def progress(*_):
    pass


def main():
    with tempfile.TemporaryDirectory(prefix='redact-check-') as tmp:
        folder = Path(tmp)
        shutil.copyfile(ROOT / 'samples' / 'Customers.mp4', folder / 'upload')
        meta = engine.prepare(folder, progress)
        tracks = engine.scan(folder / 'clip.mp4', meta, [], 6, progress)
        email = next((t for t in tracks if t['kind'] == 'Email'), None)
        if email is None:
            raise SystemExit('No email detected. Check the English Tesseract installation.')
        counts = []
        for enabled in (False, True):
            email['enabled'] = enabled
            report = engine.export(folder, meta, tracks, [], False, True, progress)
            matches = sum(hit['type'] == 'Email' for hit in report['ocrFindings'])
            counts.append(matches)
            print(json.dumps({
                'firstEmailCovered': enabled,
                'masks': report['masks'],
                'framesDecoded': report['framesDecoded'],
                'solidFrameChecks': report['solidFrameChecks'],
                'flaggedFrames': len(report['flaggedFrames']),
                'ocrSampleFrames': report['ocrSampleFrames'],
                'emailMatches': matches,
            }), flush=True)
            if report['flaggedFrames'] or report['framesDecoded'] != meta['frames']:
                raise SystemExit('One or more frames failed the export checks.')
        if counts[0] == 0 or counts[1] != 0:
            raise SystemExit('Unexpected results. Inspect the recording with the editor.')


if __name__ == '__main__':
    main()
