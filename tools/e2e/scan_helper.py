# Shared by the scan tests: one shutter → add → wait-for-read cycle through the real camera path.
FIELDS = "(({name,price,mrp,unit,qty,qu,offer,why,check,status,ai,err})=>({name,price,mrp,unit,qty,qu,offer,why,check,status,ai,err}))"

async def scan_one(pg, close=True, timeout=90000):
    """Open the camera (if needed), take one photo, add it, wait until the background read settles; returns the cart item."""
    if not await pg.evaluate("document.getElementById('scanner').classList.contains('on')"):
        await pg.click('#scanBtn')
    await pg.wait_for_function("document.getElementById('video').readyState>=2", timeout=30000)
    await pg.wait_for_timeout(400)
    t = await pg.evaluate('performance.now()')
    await pg.click('#shutter'); await pg.wait_for_selector('#cap:not([hidden])')
    await pg.click('#confirmBtn')
    if close: await pg.click('#sDone')
    await pg.wait_for_function("(()=>{const i=__shelfscan.S.items[0];return i&&i.status!=='reading'&&i.status!=='ai'})()", timeout=timeout)
    item = await pg.evaluate(FIELDS + '(__shelfscan.S.items[0])')
    item['ms'] = round(await pg.evaluate('performance.now()') - t)
    return item
