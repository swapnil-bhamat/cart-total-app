#!/bin/sh
# Copy only the files the site serves into dist/ (GitHub Pages: .github/workflows/pages.yml publishes dist/ from main).
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist
cp index.html ocr-worker.js lang.js parser.js hybrid.js devarec.js aim.js ai.js list.js family.js sw.js manifest.webmanifest \
   icon.svg icon-maskable.svg icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon.png favicon-32.png dist/
cp -r ocr screens vendor dist/
rm -rf dist/ocr/test-images   # local test photos: never publish
mkdir -p dist/pair-test && cp -r tools/pair-test/. dist/pair-test/   # phone pairing test page (dev tool): /pair-test/
mkdir -p dist/gpu-test && cp -r tools/gpu-test/. dist/gpu-test/     # WebGPU speed test page (dev tool): /gpu-test/
