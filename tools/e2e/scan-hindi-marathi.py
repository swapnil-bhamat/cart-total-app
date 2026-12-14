import asyncio,sys
from playwright.async_api import async_playwright
async def run(p,k):
    b=await p.chromium.launch(args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',f'--use-file-for-fake-video-capture=/tmp/{k}.y4m'])
    ctx=await b.new_context(viewport={'width':390,'height':844},permissions=['camera']);pg=await ctx.new_page()
    errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m: errs.append(m.text[:150]) if m.type=='error' else None)
    await pg.goto('http://localhost:8765/index.html');await pg.evaluate("localStorage.clear()")
    await pg.wait_for_function("ocrStatus.textContent.includes('ready')",timeout=120000)
    await pg.wait_for_timeout(6000)  # let Tesseract pre-load
    await pg.evaluate("scanBtn.click()"); t=await pg.evaluate("performance.now()")
    await pg.wait_for_timeout(9000)
    if not await pg.evaluate("sheet.open"): await pg.evaluate("shutter.click()")
    await pg.wait_for_selector('#sheet[open]',timeout=60000)
    print(k,await pg.evaluate("({n:fName.value,p:fPrice.value,m:fMrp.value,flag:fPrice.classList.contains('chk'),why:whyLine.textContent})"),'| errors',errs[:3])
    await pg.screenshot(path=f'/tmp/e2e_{k}.png');await b.close()
async def main():
    async with async_playwright() as p:
        for k in sys.argv[1:]: await run(p,k)
asyncio.run(main())
