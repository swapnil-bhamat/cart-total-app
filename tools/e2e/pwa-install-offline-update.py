import asyncio, json, re, time, shutil
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
SW = '/home/claude/cart-app/sw.js'

async def main():
    async with async_playwright() as p:
        ud = '/tmp/pwa-profile'; shutil.rmtree(ud, ignore_errors=True)
        ctx = await p.chromium.launch_persistent_context(ud, viewport={'width': 390, 'height': 844},
            args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/parachute.y4m'], permissions=['camera'])
        pg = ctx.pages[0] if ctx.pages else await ctx.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        reloads = []; pg.on('framenavigated', lambda f: reloads.append(f.url) if f == pg.main_frame else None)

        # 1) first visit: installable, SW takes over, reader downloaded for offline with progress
        t0 = time.time(); await pg.goto(URL)
        cdp = await ctx.new_cdp_session(pg)
        print('1 installability errors:', (await cdp.send('Page.getInstallabilityErrors'))['installabilityErrors'])
        man = await cdp.send('Page.getAppManifest'); print('  manifest errors:', man['errors'])
        progress = []
        for _ in range(240):
            st = await pg.inner_text('#offStatus'); progress.append(st)
            if 'ready offline' in st: break
            await pg.wait_for_timeout(500)
        uniq = [x for i, x in enumerate(progress) if x and (i == 0 or x != progress[i - 1])]
        print(f'  offline download: {uniq[:3]} … {uniq[-1]!r} in {time.time() - t0:.0f}s | controlled:', await pg.evaluate('!!navigator.serviceWorker.controller'),
              '| page reloads on first visit:', len(reloads) - 1)
        print('  caches:', await pg.evaluate("caches.keys()"), '| ocr files cached:', await pg.evaluate("caches.open('cart-ocr-v1').then(c=>c.keys()).then(k=>k.length)"))
        print('  storage persisted request ok:', await pg.evaluate("navigator.storage.persisted()"))

        # 2) airplane mode: reload, scan a label, Hindi reader loads from cache
        await ctx.set_offline(True)
        print('  navigator.onLine right after going offline:', await pg.evaluate('navigator.onLine'), '| chip:', await pg.evaluate('!offChip.hidden'))
        await pg.reload(); await pg.wait_for_function("ocrStatus.textContent.includes('ready')", timeout=120000)
        print('2 offline reload ok | offline chip shown:', await pg.evaluate("!offChip.hidden"), '|', await pg.inner_text('.note'))
        await pg.wait_for_timeout(3000)
        await pg.evaluate("scanBtn.click()"); await pg.wait_for_selector('#sheet[open]', timeout=60000)
        print('  offline scan:', await pg.evaluate("({n:fName.value,p:fPrice.value,m:fMrp.value,why:whyLine.textContent})"))
        print('  Tesseract (Hindi/Marathi) loaded offline:', await pg.evaluate("typeof Tesseract!=='undefined'"))
        await pg.evaluate("saveBtn.click()"); await pg.wait_for_timeout(300); await pg.evaluate("closeScan.click()")
        await ctx.set_offline(False)

        # 3) app update: new release keeps the 48 MB reader, asks before reloading
        print('  navigator.onLine while offline:', await pg.evaluate('navigator.onLine'))
        src = open(SW).read(); open(SW, 'w').write(src.replace("const VERSION = '7';", "const VERSION = '8';"))
        mark = len(open('/tmp/http.log').read().splitlines())
        ocr_fetches = []
        pg.on('request', lambda r: ocr_fetches.append(r.url) if '/ocr/' in r.url and r.frame is None else None)
        ctx.on('request', lambda r: ocr_fetches.append(r.url) if '/ocr/' in r.url else None)
        try:
            await pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())")
            await pg.wait_for_function("!pwaBar.hidden && pwaMsg.textContent.includes('new version')", timeout=30000)
            print('3 update bar:', await pg.inner_text('#pwaBar'))
            await pg.screenshot(path='/tmp/pwa_update.png')
            n0 = len(reloads)
            await pg.click('#pwaGo'); await pg.wait_for_timeout(3000)
            ver = await pg.evaluate("new Promise(r=>{const ch=new MessageChannel();ch.port1.onmessage=e=>r(e.data.version);navigator.serviceWorker.controller.postMessage({type:'version'},[ch.port2])})")
            print('  reloaded:', len(reloads) > n0, '| now running version', ver, '| caches:', await pg.evaluate("caches.keys()"))
            await pg.wait_for_function("ocrStatus.textContent.includes('ready')", timeout=120000); await pg.wait_for_timeout(3000)
            hits = [l for l in open('/tmp/http.log').read().splitlines()[mark:] if '/ocr/' in l]
            print('  OCR files fetched from the server after update:', len(hits), '| cart kept:', await pg.inner_text('#total'))
        finally:
            open(SW, 'w').write(src)

        # 4) home-screen shortcut
        await pg.goto(URL + '?action=history'); await pg.wait_for_timeout(1500)
        print('4 shortcut ?action=history opens:', await pg.evaluate("mSheet.open && mTitle.textContent"), '| url cleaned:', pg.url)
        print('errors:', errs)
        await ctx.close()

asyncio.run(main())
