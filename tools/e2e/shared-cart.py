# Shared cart (family / team) through a fake Google Drive: create, invite, join by link (with the file-picker step
# that drive.file needs), live updates both ways, simultaneous adds, deletes, finishing the trip, an uninvited account.
# Self-contained, pass/fail + exit code. Serve this folder on :8765 (or set URL), then: python3 tools/e2e/shared-cart.py
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright
URL = os.environ.get('URL', 'http://localhost:8765/index.html')
FILES = {}   # id → {content, version, owner, perms:set(emails), picked:set(emails)}
USERS = {'A': ('Asha Patil', 'asha@example.com'), 'B': ('Bhavesh Rao', 'bhavesh@example.com'), 'C': ('Chitra N', 'chitra@example.com')}
FAILS = []
SHOTS = os.environ.get('SHOTS')   # folder for screenshots (optional)
async def shot(pg, n):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); await pg.screenshot(path=f'{SHOTS}/{n}.png')
def ok(c, msg): print(('PASS ' if c else 'FAIL ') + msg, flush=True); c or FAILS.append(msg)

def gis(who): return """
window.google={accounts:{oauth2:{
  initTokenClient:(c)=>({requestAccessToken:()=>setTimeout(()=>c.callback({access_token:'tok-%s-'+Math.random().toString(36).slice(2),expires_in:3600}),30)}),
  revoke:(t,cb)=>cb&&cb()}},
 picker:{ViewId:{DOCS:'docs'},DocsViewMode:{LIST:'list'},Action:{PICKED:'picked',CANCEL:'cancel'},
  DocsView:function(){this.setFileIds=id=>{this.id=id;return this};this.setMode=()=>this},
  PickerBuilder:function(){const b=this;let v,cb,t;b.addView=x=>{v=x;return b};b.setOAuthToken=x=>{t=x;return b};b.setTitle=()=>b;b.setAppId=x=>{window.__pickerApp=x;return b};b.setDeveloperKey=()=>b;
   b.setCallback=f=>{cb=f;return b};b.build=()=>({setVisible:()=>{window.__picked=(window.__picked||0)+1;
     fetch('https://www.googleapis.com/__picked/'+v.id,{headers:{authorization:'Bearer '+t}}).then(()=>cb({action:'picked'}))}});}}};
""" % who

async def drive(route):
    r = route.request; url = r.url; auth = r.headers.get('authorization', '')
    m = re.match(r'Bearer tok-(\w)-', auth)
    if not m: return await route.fulfill(status=401, body='')
    name, email = USERS[m.group(1)]
    def can(f): return email == f['owner'] or (email in f['perms'] and email in f['picked'])
    if '/__picked/' in url:
        fid = url.rsplit('/', 1)[1]
        if fid in FILES: FILES[fid]['picked'].add(email)
        return await route.fulfill(json={})
    if '/drive/v3/about' in url: return await route.fulfill(json={'user': {'displayName': name, 'emailAddress': email}})
    if r.method == 'POST' and '/upload/drive/v3/files?uploadType=multipart' in url:
        meta = json.loads(r.post_data.split('\r\n\r\n')[1].split('\r\n--')[0])
        assert 'parents' not in meta, meta          # a shared cart lives in My Drive, not the hidden app folder
        fid = 's%d' % (len(FILES) + 1)
        FILES[fid] = {'content': json.loads(r.post_data.split('\r\n\r\n')[2].split('\r\n--')[0]), 'version': 1, 'owner': email, 'perms': set(), 'picked': set(), 'name': meta['name'], 'msgs': []}
        return await route.fulfill(json={'id': fid, 'version': '1'})
    m = re.search(r'/drive/v3/files/([^/?]+)/permissions\?(.*)', url)
    if m and r.method == 'POST':
        f = FILES[m.group(1)]
        if email != f['owner']: return await route.fulfill(status=403, body='')
        f['perms'].add(json.loads(r.post_data)['emailAddress']); f['msgs'].append(m.group(2))
        return await route.fulfill(json={'id': 'p1'})
    m = re.search(r'/upload/drive/v3/files/([^/?]+)\?uploadType=media', url)
    if m and r.method == 'PATCH':
        f = FILES.get(m.group(1))
        if not f or not can(f): return await route.fulfill(status=404, body='')
        f['content'] = json.loads(r.post_data); f['version'] += 1
        return await route.fulfill(json={'version': str(f['version'])})
    m = re.search(r'/drive/v3/files/([^/?]+)\?(.*)', url)
    if m and r.method == 'GET':
        f = FILES.get(m.group(1))
        if not f or not can(f): return await route.fulfill(status=404, body='')
        q = m.group(2)
        if 'alt=media' in q: return await route.fulfill(json=f['content'])
        if 'permissions' in q:
            ps = [{'displayName': n, 'emailAddress': e, 'role': 'owner' if e == f['owner'] else 'writer'} for n, e in USERS.values() if e == f['owner'] or e in f['perms']]
            return await route.fulfill(json={'name': f['name'], 'permissions': ps})
        return await route.fulfill(json={'name': f['name'], 'version': str(f['version'])})
    await route.fulfill(status=400, body='unexpected ' + r.method + ' ' + url)

async def phone(p, who, url=URL):
    b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width': 390, 'height': 844})
    await ctx.add_init_script(gis(who)); await ctx.route('https://www.googleapis.com/**', drive)
    await ctx.route('https://accounts.google.com/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.evaluate("localStorage.clear(); localStorage.setItem('cartTotal.gcid','123456-test.apps.googleusercontent.com')")
    await pg.reload()
    if url != URL: await pg.goto(url)   # an invite link opened in the running app
    await pg.wait_for_timeout(600)
    return b, pg, errs

async def add(pg, n, price, mrp=0, qty=1):
    await pg.evaluate("addBtn.click()"); await pg.wait_for_timeout(150)   # the sheet focuses the name field after 60 ms
    await pg.fill("#fName", n); await pg.fill("#fPrice", str(price))
    if mrp: await pg.fill('#fMrp', str(mrp))
    await pg.fill('#fQty', str(qty)); await pg.evaluate("saveBtn.click()")
names = lambda pg: pg.evaluate("__shelfscan.S.items.map(i=>i.name).sort()")
async def until(pg, js, t=15000): await pg.wait_for_function(js, timeout=t)

async def main():
    async with async_playwright() as p:
        bA, A, eA = await phone(p, 'A')
        await add(A, 'Tata Salt 1 kg', 25, 28); await add(A, 'Amul Butter 500 g', 270, 285)
        await A.evaluate("setBtn.click()"); await A.fill('#shName', 'Family'); await A.click('#shCreate')
        await until(A, "DriveSync.share.state.id")
        f = FILES['s1']; ok(sorted(i['name'] for i in f['content']['items']) == ['Amul Butter 500 g', 'Tata Salt 1 kg'], 'create: the cart goes into a shared file in the owner\'s Drive ' + str([i['name'] for i in f['content']['items']]))
        ok('memory' not in f['content'] and 'tune' not in f['content'], 'only the cart is shared (no learned names / tuning data)')
        ok(await A.is_visible('#shChip') and 'Family' in await A.inner_text('#shChip'), 'header shows the shared cart: ' + await A.inner_text('#shChip'))
        await A.fill('#shEmail', 'bhavesh@example.com'); await A.click('#shInvite'); await A.wait_for_timeout(300)
        ok('bhavesh@example.com' in f['perms'] and '%23join%3Ds1' in f['msgs'][0], 'invite: Drive permission + email with the join link')
        await shot(A, 'sh1_settings')
        ok('Bhavesh' in await A.inner_text('#shMem'), 'member list: ' + (await A.inner_text('#shMem')).replace('\n', ' | '))
        await A.evaluate("setSheet.close()")

        # B: has an item already, opens the invite link
        bB, B, eB = await phone(p, 'B')
        await add(B, 'Toor Dal 1 kg', 189, 199)
        await B.goto(URL + '#join=s1'); await B.wait_for_selector('#mSheet[open]')   # app already open: the link still asks
        ok('Join a shared cart' in await B.inner_text('#mTitle'), 'invite link asks to join')
        await B.click('#mRow .pri'); await until(B, "DriveSync.share.state.id==='s1' && __shelfscan.S.items.length===3")
        ok(await B.evaluate('window.__picked') == 1 and await B.evaluate('window.__pickerApp') == '123456', 'joining goes through Google\'s file picker once (drive.file), app id from the client id')
        ok(await names(B) == ['Amul Butter 500 g', 'Tata Salt 1 kg', 'Toor Dal 1 kg'], 'B sees the shared items + keeps its own')
        await until(A, "__shelfscan.S.items.length===3", 12000)
        ok(True, 'A sees B\'s item within a poll')
        row = await A.evaluate("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Toor')).textContent")
        ok('Bhavesh' in row, 'A sees who added it')

        # both add at the same moment → nobody's item is lost
        await asyncio.gather(add(A, 'Surf Excel 1 kg', 140), add(B, 'Maggi 4 pack', 56))
        want = ['Amul Butter 500 g', 'Maggi 4 pack', 'Surf Excel 1 kg', 'Tata Salt 1 kg', 'Toor Dal 1 kg']
        js = "JSON.stringify(__shelfscan.S.items.map(i=>i.name).sort())===%r" % json.dumps(want, separators=(",", ":"))
        try: await until(A, js, 25000); await until(B, js, 25000)
        except Exception:
            print('A', await names(A), await A.evaluate('DriveSync.share.state'), '\nB', await names(B), await B.evaluate('DriveSync.share.state'), '\nfile', FILES['s1']['version'], [i['name'] for i in FILES['s1']['content']['items']]); raise
        ok(True, 'simultaneous adds on two phones: both end up with all 5 items')
        ok(sorted(i['name'] for i in FILES['s1']['content']['items']) == want, 'shared file converged')

        # the same product added by both: flagged on both phones, "Keep both" clears it everywhere
        await add(B, 'TATA SALT 1kg', 25)
        await until(A, "document.querySelectorAll('.dupflag').length===2", 15000)
        fl = await A.inner_text('.dupflag'); await shot(B, 'sh2_duplicate')
        ok('Bhavesh' in fl or 'you' in fl, 'same item added on two phones is flagged: ' + fl.replace('\n', ' '))
        ok('already added' in await A.inner_text('#toastMsg') or 'already added' in await B.inner_text('#toastMsg'), 'and a message says who already added it')
        await A.click('.dupflag [data-dupok]')
        await until(B, "!document.querySelector('.dupflag') && __shelfscan.S.items.filter(i=>/salt/i.test(i.name)).length===2", 15000)
        ok(True, '"Keep both" clears the flag on both phones, both items stay')
        await B.evaluate("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('TATA SALT')).querySelector('[data-d=\"-1\"]').click()")
        await until(A, "__shelfscan.S.items.filter(i=>/salt/i.test(i.name)).length===1", 15000)
        # B removes the salt, raises butter; A sees it
        await B.evaluate("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Salt')).querySelector('[data-d=\"-1\"]').click()")
        await B.evaluate("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Butter')).querySelector('[data-d=\"1\"]').click()")
        await until(A, "!__shelfscan.S.items.some(i=>/Salt/.test(i.name)) && __shelfscan.S.items.find(i=>/Butter/.test(i.name)).qty===2", 15000)
        ok(True, 'B\'s delete and quantity change reach A')
        tA, tB = await A.inner_text('#total'), await B.inner_text('#total')
        ok(tA == tB, f'same total on both phones: {tA} / {tB}')

        # an item A is still reading must not be marked "interrupted" when B reloads
        # (it arrives in the shared file from a third phone, as the reader's first sync would put it there)
        now = await A.evaluate('Date.now()'); f = FILES['s1']
        f['content']['items'].insert(0, {'id': 'rd1', 'name': '', 'price': None, 'mrp': 0, 'qty': 1, 'qu': 'pc', 'unit': 'pc', 'offer': '0', 'status': 'reading', 'dev': 'phone3', 'by': 'Chitra', 'added': now, 'u': now}); f['version'] += 1
        await until(B, "__shelfscan.S.items.some(i=>i.id==='rd1')", 15000)
        await B.reload(); await B.wait_for_timeout(800)
        st = await B.evaluate("(__shelfscan.S.items.find(i=>i.id==='rd1')||{}).status")
        ok(st == 'reading', f'another phone\'s label still being read stays "reading" after a reload ({st})')
        if await B.is_visible('#mSheet[open]'): await B.click('#mRow .pri')
        await until(A, "__shelfscan.S.items.some(i=>i.id==='rd1')", 15000)
        await A.evaluate("document.querySelector('.item[data-id=\"rd1\"] [data-d=\"-1\"]').click()")   # remove it, like a shopper would
        await A.evaluate("doneBtn.click()"); ok('everyone' in await A.inner_text('#mBody'), 'finish warns it clears the cart for everyone')
        await A.click('#mRow .pri')
        try: await until(B, "__shelfscan.S.items.length===0 && __shelfscan.S.trips.length===1", 15000)
        except Exception:
            print('A', await names(A), len(await A.evaluate('__shelfscan.S.trips')), await A.evaluate('DriveSync.share.state.error'), '\nB', await names(B), len(await B.evaluate('__shelfscan.S.trips')), await B.evaluate('DriveSync.share.state'), '\nfile', FILES['s1']['version'], [i['name'] for i in FILES['s1']['content']['items']], len(FILES['s1']['content']['trips']), eA, eB); raise
        ok(True, 'A finishes: B\'s cart empties and the trip is in B\'s history')

        # C was never invited
        bC, C, eC = await phone(p, 'C', URL + '#join=s1')
        await C.wait_for_selector('#mSheet[open]'); await C.click('#mRow .pri')
        await C.wait_for_function("document.getElementById('mTitle').textContent==='Shared cart'", timeout=8000)
        msg = await C.inner_text('#mBody')
        ok(not await C.evaluate("DriveSync.share.state.id") and 'not invited' in msg, 'uninvited account cannot join, and is told why: ' + msg)

        ok(not (eA or eB or eC), f'no page errors {eA + eB + eC}')
        for b in (bA, bB, bC): await b.close()
    print('\n' + ('ALL PASSED' if not FAILS else f'{len(FAILS)} FAILED'))
    sys.exit(1 if FAILS else 0)
asyncio.run(main())
