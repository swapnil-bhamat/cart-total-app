import asyncio,sys
from playwright.async_api import async_playwright
async def run(k):
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',f'--use-file-for-fake-video-capture=/tmp/{k}.y4m'])
        ctx=await b.new_context(viewport={'width':390,'height':844},permissions=['camera'])
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto('http://localhost:8765/index.html')
        await pg.evaluate("localStorage.clear()")
        await pg.reload()
        await pg.wait_for_function("document.getElementById('ocrStatus').textContent.includes('ready')",timeout=120000)
        await pg.wait_for_timeout(7000)   # steady state: Tesseract already loaded in background
        await pg.click('#scanBtn'); t=await pg.evaluate('performance.now()')
        await pg.wait_for_selector('#sheet[open]',timeout=60000)
        t2=await pg.evaluate('performance.now()')
        vals=await pg.evaluate("({name:fName.value,price:fPrice.value,mrp:fMrp.value,why:whyLine.textContent})")
        print(k,'scan->sheet %.1fs'%((t2-t)/1000),vals)
        await pg.screenshot(path=f'/tmp/e2e_{k}.png')
        await pg.click('#saveBtn'); await pg.wait_for_timeout(2500)
        print('  dbg',await pg.evaluate("({open:sheet.open,on:scanner.classList.contains('on'),st:sstat.textContent})"))
        print('  scanner reopened:',await pg.evaluate("scanner.classList.contains('on')"),'| total',await pg.inner_text('#total'),'| errors',errs)
        await pg.evaluate("closeScan.click()"); await pg.wait_for_timeout(300); await pg.screenshot(path=f'/tmp/e2e_{k}_cart.png')
        await b.close()
for k in sys.argv[1:]: asyncio.run(run(k))
