import asyncio, json, re
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/index.html'
DRIVE = {}          # fileId → content (fake Drive shared by both "phones")
LOG = []

GIS_STUB = """
window.google={accounts:{oauth2:{
  initTokenClient:(c)=>({requestAccessToken:(o)=>{window.__gisCalls=(window.__gisCalls||0)+1;setTimeout(()=>c.callback({access_token:'tok-'+Math.random().toString(36).slice(2),expires_in:3600}),50)}}),
  revoke:(t,cb)=>cb&&cb()}}};
"""

async def drive(route):
    r = route.request; url = r.url; auth = r.headers.get('authorization', '')
    LOG.append((r.method, re.sub(r'\?.*', '', url), auth[:12]))
    if not auth.startswith('Bearer tok-'): return await route.fulfill(status=401, body='')
    if r.method == 'GET' and '/drive/v3/files?' in url:
        files = [{'id': k, 'modifiedTime': '2026-12-14T00:00:00Z'} for k in DRIVE]
        assert 'spaces=appDataFolder' in url
        return await route.fulfill(json={'files': files})
    m = re.search(r'/drive/v3/files/([^/?]+)\?alt=media', url)
    if m and r.method == 'GET': return await route.fulfill(json=DRIVE[m.group(1)]) if m.group(1) in DRIVE else await route.fulfill(status=404, body='')
    if r.method == 'POST' and 'uploadType=multipart' in url:
        body = r.post_data; meta = json.loads(body.split('\r\n\r\n')[1].split('\r\n--')[0])
        assert meta['parents'] == ['appDataFolder'], meta
        content = json.loads(body.split('\r\n\r\n')[2].split('\r\n--')[0])
        DRIVE['f1'] = content; return await route.fulfill(json={'id': 'f1'})
    m = re.search(r'/upload/drive/v3/files/([^/?]+)\?uploadType=media', url)
    if m and r.method == 'PATCH': DRIVE[m.group(1)] = json.loads(r.post_data); return await route.fulfill(json={'id': m.group(1)})
    await route.fulfill(status=400, body='unexpected')

async def phone(p, name):
    b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width': 390, 'height': 844})
    await ctx.add_init_script(GIS_STUB)
    await ctx.route('https://www.googleapis.com/**', drive)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.evaluate("localStorage.clear(); localStorage.setItem('cartTotal.gcid','123-test.apps.googleusercontent.com')"); await pg.reload()
    await pg.wait_for_timeout(800)
    return b, pg, errs

async def add(pg, n, price, mrp, qty=1):
    await pg.evaluate("addBtn.click()"); await pg.fill('#fName', n); await pg.fill('#fPrice', str(price)); await pg.fill('#fMrp', str(mrp)); await pg.fill('#fQty', str(qty)); await pg.evaluate("saveBtn.click()")

async def main():
    async with async_playwright() as p:
        bA, A, eA = await phone(p, 'A')
        await add(A, 'Tata Salt 1 kg', 25, 28); await add(A, 'Amul Butter 500 g', 270, 285, 2)
        await A.evaluate("budgetBtn.click()"); await A.fill('#bVal', '2000'); await A.evaluate("document.querySelector('#bForm .pri').click()")
        await A.evaluate("setBtn.click()"); await A.click('#drvConn'); await A.wait_for_timeout(1500)
        print('A connected:', await A.inner_text('#drvState'), '| drive items:', [i['name'] for i in DRIVE.get('f1', {}).get('items', [])], '| budget', DRIVE.get('f1', {}).get('budget'))
        print('   key in drive?', 'aiKey' in json.dumps(DRIVE) or 'cartTotal.ai' in json.dumps(DRIVE))

        bB, B, eB = await phone(p, 'B')
        await add(B, 'Tata Sampann Toor Dal 1 kg', 189, 199)
        await B.evaluate("setBtn.click()"); await B.click('#drvConn'); await B.wait_for_timeout(1500); await B.evaluate("setSheet.close()")
        print('B after connect:', (await B.inner_text('#list')).replace('\n', ' | ')[:160], '| total', await B.inner_text('#total'), '| budget', await B.inner_text('#budgetBtn'))
        # B removes salt (−), changes butter qty, finishes shopping → trip
        await B.evaluate("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Salt')).querySelector('[data-d=\"-1\"]').click()")
        await B.evaluate("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Butter')).querySelector('[data-d=\"1\"]').click()")
        await B.wait_for_timeout(300)
        await B.evaluate("DriveSync.syncNow()"); await B.wait_for_timeout(1200)
        await A.evaluate("DriveSync.syncNow()"); await A.wait_for_timeout(1200)
        print('A after B edits:', (await A.inner_text('#list')).replace('\n', ' | ')[:200], '| total', await A.inner_text('#total'))
        await A.evaluate("doneBtn.click()"); await A.evaluate("document.querySelector('#mRow .pri').click()"); await A.wait_for_timeout(300)
        await A.evaluate("DriveSync.syncNow()"); await A.wait_for_timeout(1200)
        await B.evaluate("DriveSync.syncNow()"); await B.wait_for_timeout(1200)
        await B.evaluate("histBtn.click()"); await B.wait_for_timeout(200)
        print('B history:', (await B.inner_text('#mBody')).replace('\n', ' | ')[:200], '| B cart empty:', 'Cart is empty' in (await B.inner_text('#list')))
        await B.screenshot(path='/tmp/drive_hist.png')
        print('drive calls:', sorted(set(m + ' ' + u.split('googleapis.com')[1] for m, u, a in LOG)))
        print('errors', eA, eB)
        await bA.close(); await bB.close()
asyncio.run(main())
