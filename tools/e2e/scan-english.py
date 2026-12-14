# Usage: python3 tools/e2e/scan-english.py parachute surf …   (plays /tmp/<name>.y4m as the camera; serve the app on :8765)
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from playwright.async_api import async_playwright
from scan_helper import scan_one
async def run(k):
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture=/tmp/{k}.y4m'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera'])
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/index.html'); await pg.evaluate("localStorage.clear()"); await pg.reload()
        await pg.wait_for_function("document.getElementById('ocrStatus').textContent.includes('ready')", timeout=120000)
        it = await scan_one(pg)
        print(k, f"shutter→read {it.pop('ms') / 1000:.1f}s", it, '| reader:', await pg.evaluate('__shelfscan.mode()'), '| errors', errs[:3])
        await pg.screenshot(path=f'/tmp/e2e_{k}.png'); await b.close()
for k in sys.argv[1:]: asyncio.run(run(k))
