#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null || ! command -v tesseract >/dev/null || ! tesseract --list-langs 2>/dev/null | grep -qx eng || ! python3 -c 'import numpy, PIL; import sys; assert sys.version_info>=(3,9)' >/dev/null 2>&1; then
  echo 'Redact needs Python 3.9+, NumPy, Pillow, FFmpeg and English Tesseract.'
  if command -v apt-get >/dev/null; then
    echo 'To install on Ubuntu, run these two commands:'
    echo 'sudo apt-get update'
    echo 'sudo apt-get install -y --no-install-recommends python3 python3-numpy python3-pil ffmpeg tesseract-ocr tesseract-ocr-eng'
  fi
  exit 2
fi
if [ "$1" = "--check" ]; then echo "Redact dependencies are installed."; exit 0; fi
if [ "$1" = "--test" ]; then exec python3 tests/test_redact.py; fi
exec python3 server.py --open "$@"
