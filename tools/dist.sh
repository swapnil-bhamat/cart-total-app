#!/bin/sh
# Copy only the files the site serves into dist/ (Cloudflare Pages: build command `sh tools/dist.sh`, output `dist`;
# Netlify: see netlify.toml).
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist
cp index.html ocr-worker.js parser.js hybrid.js aim.js ai.js sync.js config.js sw.js manifest.webmanifest \
   icon.svg icon-maskable.svg icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon.png favicon-32.png _headers dist/
cp -r ocr screens dist/
rm -rf dist/ocr/test-images   # local test photos: never publish
