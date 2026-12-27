# Redact user guide

[Back to the project](../README.md)

## Open the hosted dashboard

1. In desktop Chrome or Edge, choose **Go to dashboard**, then **Choose video**. You can also drop an MP4 or WebM onto the player. The site loads the scanner into the browser and keeps the recording on your device.
2. Review each match. For a brief address try **Detect → Rescan video → Every frame**. Use a solid manual mask over anything the scanner missed.
3. Choose **Export**, check the rendered video and save it before closing or refreshing. This workspace lives in the current tab. If MP4 encoding is unavailable, the dashboard can offer WebM. Keeping audio depends on browser codec support.
4. To try the tools first, choose **Explore example** from the landing page. The example opens with a saved scan. You can edit it or run detection again.

## Optional desktop setup on Windows 11 with WSL Ubuntu

1. Extract the whole ZIP to a normal folder such as Downloads. Open the folder containing `Start-Redact.cmd`.
2. Double-click **Start-Redact.cmd**. It expects a WSL distribution named Ubuntu. If the first run offers to install packages, press **Y** to install the listed dependencies in Ubuntu. That step needs internet. Subsequent editing runs locally.
3. Leave the terminal running. If the browser does not open, go to [http://127.0.0.1:8765](http://127.0.0.1:8765) in Chrome or Edge.
4. Select **Explore example**. Wait for the sample scan. Press Play to see the masks follow the scroll.
5. Download any files you want to keep, then use **Media → Close recording → Close & delete**. Stop the server with Ctrl+C.

If WSL reports a different distribution name, open your Ubuntu terminal inside the extracted folder and follow the Linux instructions. If you use a different port, follow the address printed by the server.

## Run on Ubuntu or Debian

Use Ubuntu 22.04 or newer, or a comparable Debian release. From this folder run

```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends python3 python3-numpy python3-pil ffmpeg tesseract-ocr tesseract-ocr-eng
bash start.sh
```

For an alternate port run `bash start.sh --port 8770`. For a headless launch run `python3 server.py`. On other systems, install Python 3.9 or later, the modules in requirements.txt, FFmpeg with libx264, ffprobe and Tesseract with English data. Put the command line tools on PATH. Run `python server.py --open`.

The two pages are served at / and /editor. Opening the HTML directly from disk or dropping the folder on a static web host will not start the Python service. Keep the server on the loopback interface. This application is designed for one user on a trusted computer.

## Editing a real recording

Use **Launch Redact** and drop a clip or click **Choose video**. Clips are limited to 200 MiB, two minutes and up to 9 megapixels per input frame. The service reads standard MP4, MOV, AVI, MKV and WebM containers with a known duration. The editing copy and output are 24 fps and fit inside 1920 × 1080 without upscaling. Portrait clips are supported. The output is an H.264 MP4.

- **Detect** lists tracks. Expand a category or click a rectangle in the preview. The counts refer to separate tracks, so the same value can appear more than once.
- **Custom text** looks for names or phrases, one per line. Matching is case-insensitive against recognized English text on the same line. The scan frequency is adjustable. A rescan replaces automatic edits and keeps manual masks. Undo restores previous edits.
- **Detect → Rescan video** repeats the automatic scan. Leave Detailed selected for small addresses on a screen. For a brief popup in a short clip, choose Every frame to examine all 24 editing frames per second. Standard scans four frames per second and Detailed scans eight. Both the Detailed and Every frame modes run the extra line pass even on larger text. The every-frame option can be very slow. The refreshed results replace earlier automatic masks and keep manual ones. Undo restores the earlier list.
- An address must be visible in the video. A name alone does not reveal its email address. Use **Manual → Draw mask** on missing addresses. Review alert icons, scrolls, message transitions and each edge of every mask. Recognition can make mistakes. For a static Gmail header, cover the whole address, set the start and end to the visible interval and play that interval again.
- **Manual → Draw mask** starts a box at the playhead. Drag to cover a region. Seek to another frame and move or resize the box to set a new keyframe. Redact interpolates the positions in between. The selection tag and handles only appear while paused.
- In the right inspector under **Timing**, set a start and end in seconds or use the current frame. End here includes that frame. **Motion** includes previous and next keyframe buttons. Track region looks in both directions for a matching high-contrast pattern. Review the resulting movement. Repeated rows, cuts, changes in scale or rapid jumps can confuse tracking. Hold current position replaces movement with a static box.
- Use **Solid** for private text. Blur is for cosmetic use and may leave text legible. The color and padding controls apply to the selected mask. The editor approximates blur while FFmpeg and Pillow render the final file.
- Drag on the timeline to scrub. The filmstrip is a navigation aid. Each timeline lane combines overlapping times for its category. Use the eye in a lane label to toggle its whole group. Use the timeline slider to zoom in time. Select individual masks under Detect or use Review next. When zoomed in, drag the background or hold Shift and drag to pan.
- Hold the eye under the player or V to reveal the source in the editor. Use this only in private. Space plays or pauses, arrows step one frame, Shift + arrows skip a second. Ctrl+Z undoes and Ctrl+Shift+Z redoes. Delete removes the selection. Esc cancels drawing.
- **Export** removes sound by default. Selecting Keep original audio includes the unredacted sound. The tool does not detect speech. Choose sampled, every-frame or no follow-up text recognition. Every-frame scanning can take several minutes. Then click Render MP4, play the result and save the MP4 and optional JSON report. The working export is replaced on the next render.

## What the report proves

The renderer decodes the exported clip and checks patches inside solid masks on each frame. It records skipped interiors for small or covered masks. The text pass independently looks for remaining email addresses, phone numbers and requested phrases. Times are zero-based frames at 24 fps. A flagged time opens that point in the editor. The report includes the file SHA-256 for comparison with the downloaded copy.

A mask check tests the chosen area. It cannot prove that the right area was chosen. Blur is excluded from solid checks. Even a full text scan can miss tiny, stylized, partially clipped, non-English or fast-moving text. The report does not cover faces, speech or all kinds of private information. Always review the complete video, especially transitions, before sharing.

## Local files and limits

The server works under a private temporary directory with a random name. It discards the raw upload after preparing the edit copy. Local working files include the unredacted copy, timeline thumbnails and the latest export. Automatic edits are retained in memory and a project ID is stored in session storage to restore a tab on refresh. Allow an instant for edits to save before refreshing. There is no cloud storage or persistent login.

Working files expire after two hours without a server request. Normal server exit and Close & delete remove working files. Forced shutdown or a crash may leave temporary files. Deletion is ordinary file deletion. Export downloads and originals are never removed. Avoid untrusted uploads and keep FFmpeg and Tesseract updated. On a low-memory computer start with a 10–30 second 720p recording. Queueing keeps only one media job active at once. Cancellation is cooperative and may wait for the current FFmpeg or OCR step.
