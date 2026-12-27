# Redact verification

## Hosted dashboard

Build and start the static preview as described in the [README](README.md#deploy-the-dashboard). In a second terminal with a local Chrome or Chromium executable, run

```bash
npm install --no-save --package-lock=false --ignore-scripts playwright-core@1.53.2
CHROME_BIN=/path/to/chrome node tests/browser.cjs
```

The browser test follows the dashboard link and selects a synthetic email-header clip. It checks automatic detection, a drawn mask, undo and redo, deletion, export, decoded-frame checks, OCR, the downloaded file checksum, closing a project, opening the example and cancelling a rescan. The test fails on page errors, requests to the local Python API, ZIP requests, external requests or non-GET requests.

For additional coverage, import `tests/header12.mp4` for the dark header and `tests/header15.mp4` for an address visible on only three frames. The latter requires **Rescan video → Every frame**. The fixture names refer to text size.

## Desktop reproduction

Run `python3 tests/test_redact.py` in the extracted project folder. The tests launch a disposable server on loopback, import the sample via HTTP, process the media and remove their projects. They use the installed OCR and media binaries, so exact timings, match counts and compressed MP4 bytes can differ across installations.

## Recorded tests

The development environment used Linux, Python 3.12, FFmpeg 7.1.6, Tesseract 5.5, NumPy 2.3.5 and Pillow 13. The suite covers 19 tests.

| Test area | Evidence |
| --- | --- |
| Input | Upload, seek range, invalid bytes, duration limit, vertical video, MP4, MOV, WebM, MKV, AVI |
| Editing | Keyframe interpolation, bounded padding, invalid mask data, blurred rectangles, motion tracking, uniform region rejection |
| Recognition | Light and dark fixtures, custom name matching, email and phone tracks, detailed rescan preserving a manual mask |
| Export | Decode and audit the MP4, deliberately missing solid mask, alternate audio settings, metadata stripping, full OCR on a six-frame negative control |
| Server | Origin and token rejection, cancellation, saving, input removal, export checksum and deleting working copies |
| Email regression | Split punctuation and distant column controls, two compressed open-message layouts at 1280 × 720, plus one three-frame address at 1366 × 768. Header tests check the exported pixels against the source glyph locations independently of OCR. |
| Showcase | Eight sections, working asset URLs, embedded fonts, ranged comparison playback, sample report checksum and motion coordinates |
| Regression | Compare all 120 output frames against both the original and a matched blank fixture. Check high-contrast text pixels in the email and phone column, including partial numbers at the lower edge. |

The automatic example run found six email tracks and two phone tracks. It decoded 120 output frames and made 900 solid-mask interior checks. No frames were flagged and the sampled second pass returned no matches in 21 sampled frames. See samples/Checks.json and samples/Redacted.mp4. The test fixture is 5 seconds at 1280 × 720. A controlled fixture does not establish correctness for every screen recording.

## Sender header fixtures

The three header files in tests contain only fictional addresses, rendered with FFmpeg using DM Sans at 10 to 12 pixels. The controls and body copy are synthetic. header14.mp4 is a light message view, header12.mp4 is dark, and header15.mp4 shows the address only on frames 2–4. The every-frame rescan test goes through the local HTTP API. These clips exercise a message layout and do not contain any user recordings. The tests establish mask placement on these particular clips. They do not measure recall on other recordings.

## Interface checks

In an isolated Chromium preview of this redesign, the phone example jumped to frame 93. Switching from tracking to a fixed box exposed the first synthetic email during the scroll. The support example displayed the custom phrase instructions.

The editor opened the local example, displayed eight masks and offered 21 keyframes on the first email. Timeline magnification changed to 1.5×. Next keyframe moved to 0.25 seconds. After disabling the first email and undoing that change, a manual box was drawn over a name from 0.25 seconds onward. The resulting nine-mask export decoded all 120 frames and made 1,014 solid-mask checks with zero flagged frames. The text scan found no matches in 21 sampled frames. A reload restored the manual track and export report.

The dashboard layout was inspected at 1280 × 720 and 390 × 844 in addition to the full preview. Upload was tested separately through the loopback API. The Windows .cmd launcher and an actual mobile device were not available for testing. The interface test is a smoke test. It does not certify every combination of browser, codec, zoom, duration and hardware.
