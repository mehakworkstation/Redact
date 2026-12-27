# Redact

**Find private text in screen recordings, cover it as the screen moves, and check the exported MP4.**

Redact runs on your computer. Open a recording, review the email addresses and phone numbers it finds, and draw boxes over anything else. You can search for a name or a phrase without sending the recording to a cloud service.

![A fictional customer list scrolls. Six email addresses and two phone numbers are covered in the exported video on the right.](docs/comparison.gif)

[Original recording](samples/Customers.mp4) · [Redacted MP4](samples/Redacted.mp4) · [Verification report](samples/Checks.json) · [User guide](docs/guide.md) · [Tests](TESTING.md)

## Use the dashboard

On the hosted site, select **Go to dashboard → Choose video** or drop an MP4 or WebM into the player. Use a current desktop Chrome or Edge browser. Review the tracks, adjust the masks and select **Export**. Save the video before you close or refresh the tab.

**Explore example** opens the fictional recording with eight editable masks from the [saved scan](samples/Tracks.json). Select **Rescan video** to run recognition again on your device. A recording you choose always gets a new scan.

The [browser engine](browser/studio.js) decodes video with Mediabunny and WebCodecs. The [text scanner](browser/ocr.js) runs English Tesseract.js locally, including a second pass on small text. The site serves the recognition model and worker itself. Editors share the same timeline, mask geometry and rendering controls.

## Try it locally

The optional desktop version uses the Python engine below. It supports additional formats and can be used offline after installation.

### Windows 11 with WSL Ubuntu

Download the repository ZIP and extract it. Open the folder containing **Start-Redact.cmd**, double-click the file and keep the terminal open. On the first run, the launcher can install missing dependencies in the WSL distribution named `Ubuntu`.

### Ubuntu or Debian

From the repository root, run

```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends python3 python3-numpy python3-pil ffmpeg tesseract-ocr tesseract-ocr-eng
bash start.sh
```

Open [Redact](http://127.0.0.1:8765/) and select **Explore example**. The included recording uses fictional contacts. For a different port, run `bash start.sh --port 8770`.

## Try leaving one email visible

A mask can render perfectly while an address elsewhere stays readable. Redact checks for both problems.

1. Open the example. Under **Detect → Emails**, turn off the eye beside **Email 01**.
2. Select **Export**, leave the text scan at four frames per second and choose **Render MP4**.
3. Open a reported timestamp. The first address is still visible.
4. Turn **Email 01** back on, export again and compare the reports.

| Five-second example | One email uncovered | All masks enabled |
| --- | ---: | ---: |
| Enabled masks | 7 | 8 |
| Frames decoded | 120 | 120 |
| Solid mask checks | 780 | 900 |
| Frames flagged by the solid mask check | 0 | 0 |
| Frames sampled for text | 21 | 21 |
| Remaining email matches | 21 | 0 |

The 21 matches are repeated sightings of the same address. These results describe one controlled recording. Recognition can vary by video quality and software version. [Reproduce both exports](tests/verify_example.py) with `python3 tests/verify_example.py`.

## Editing a recording

| Task | Control |
| --- | --- |
| Review matches | Open **Detect**, select a track and step through the video with the arrow keys. |
| Find small sender addresses | Choose **Rescan video → Detailed**. For brief appearances, **Every frame** scans all 24 editing frames per second and takes longer. |
| Find names and identifiers | Open **Custom text** and enter one phrase per line. A rescan replaces automatic tracks and keeps manual masks. |
| Cover another region | Choose **Manual → Draw mask**. Move or resize the box at another time to create a keyframe, or use **Track region** to follow a visual pattern. |
| Check the result | Use **Solid** for private text, inspect the mask edges, then render and review the finished MP4. Download the report for timestamps and a file checksum. |

## How the desktop version works

1. **Prepare.** [The local server](server.py) accepts a recording on the loopback interface. FFmpeg creates a 24 fps editing copy and a timeline strip.
2. **Recognize.** [The media engine](engine.py) reads text with English Tesseract OCR. A second pass enlarges small lines and adjusts their contrast. The matcher can associate nearby tokens when recognition splits an address around the `@` sign.
3. **Track.** Detections become timed rectangles. [The editor](web/editor.js) interpolates keyframes, supports manual corrections and keeps undo history. Region tracking compares a selected patch in both directions.
4. **Render and inspect.** The engine writes masks into the video pixels, reopens the MP4 and checks the interiors of solid masks. An optional OCR pass searches the result for remaining text. The report lists findings by frame and type without including recognized addresses.

## Privacy and limits

- The dashboard processes recordings in the tab. Refreshing loses unsaved work. Video processing can take several minutes on slower devices. Browser codec support varies. The dashboard offers WebM if H.264 encoding is unavailable.
- Input is limited to **200 MiB**, **two minutes** and **9 megapixels per frame**. The editor uses a 24 fps timeline with up to 1080p output. A brief detail can fall between sampled frames.
- On the Python version, temporary files include an unredacted editing copy and thumbnails. Use **Media → Close recording → Close & delete** after saving your export. A crash can leave temporary files behind. [Storage and cleanup](docs/guide.md#local-files-and-limits)
- Audio is removed by default. Keeping audio preserves all speech. Blur can leave text legible.
- **Review every export before sharing.** Text recognition can miss small, fast-moving or partially visible details. A clean report cannot establish that every private detail was covered.

## Development

The desktop version uses Python 3.9+, NumPy, Pillow, FFmpeg with H.264 encoding, ffprobe and English Tesseract. The browser interface uses HTML, CSS, JavaScript and Canvas. The local server serves these files directly.

```bash
bash start.sh --check
bash start.sh --test
```

The [19-test suite](TESTING.md) covers video import, recognition, tracking, rendering, verification, cancellation and cleanup. It includes compressed message headers, a three-frame address and pixel comparisons against a matching recording with the private text omitted.

## Deploy the dashboard

Import the repository root into Vercel. [vercel.json](vercel.json) installs pinned dependencies, builds the site into `dist` and maps `/editor` to the dashboard. No API keys, hosted video server or environment variables are required.

To preview the same build with Node.js, npm and Python 3, run

```bash
npm ci --ignore-scripts
npm run build
python3 scripts/preview.py
```

Open [the preview](http://127.0.0.1:8080/) or [the dashboard](http://127.0.0.1:8080/editor). The build publishes only the selected web assets, recognition files and fictional sample media. To regenerate the example masks with the desktop engine, run `python3 scripts/example_tracks.py`.

## Acknowledgments

The dashboard uses [Mediabunny](https://github.com/Vanilagy/mediabunny), [Tesseract.js](https://github.com/naptha/tesseract.js) and [English language data](https://github.com/naptha/tessdata). The build includes the library licenses under `/licenses/`.

[Python](https://www.python.org/), [NumPy](https://numpy.org/), [Pillow](https://python-pillow.org/), [FFmpeg and ffprobe](https://ffmpeg.org/) and [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) are installed separately. [Inkscape](https://inkscape.org/) and Inter are used to regenerate the fictional customer recording. The bundled [DM Sans](web/dm-sans-OFL.txt) and [DM Mono](web/dm-mono-OFL.txt) fonts include their SIL Open Font Licenses.

Built with assistance from OpenAI Codex. Early interface concepts used OpenAI image generation. The comparison above uses the included source video and the MP4 rendered by Redact.
