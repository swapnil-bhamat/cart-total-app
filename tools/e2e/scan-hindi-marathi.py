# Usage: python3 tools/e2e/scan-hindi-marathi.py <name> …   (plays /tmp/<name>.y4m; Paddle's Devanagari model re-reads Devanagari lines)
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from playwright.async_api import async_playwright
from scan_helper import scan_one
async def run(p, k):
    b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture=/tmp/{k}.y4m'])
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera']); pg = await ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text[:150]) if m.type == 'error' else None)
    await pg.goto('http://localhost:8765/index.html'); await pg.evaluate("localStorage.clear()"); await pg.reload()
    await pg.wait_for_function("document.getElementById('ocrStatus').textContent.includes('ready')", timeout=120000)
    await pg.wait_for_timeout(6000)  # let the Devanagari reader warm up
    it = await scan_one(pg)
    print(k, f"{it.pop('ms') / 1000:.1f}s", it, '| errors', errs[:3])
    await pg.screenshot(path=f'/tmp/e2e_{k}.png'); await b.close()
async def main():
    async with async_playwright() as p:
        for k in sys.argv[1:]: await run(p, k)
asyncio.run(main())
