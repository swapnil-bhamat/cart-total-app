# Family sync regression test: two phones (separate browsers) pair once by QR (phone B's fake camera films phone A's
# code), then share list, cart, budget and trips through the relay; app closed / offline / back; stop sharing.
# Needs: app on :8765 (python3 -m http.server 8765) and a relay: cd relay && npx wrangler@4 dev --port 8787 --ip 127.0.0.1
# (or RELAY=https://… for the deployed one). Needs ffmpeg. Exit code 0 = all passed.
import asyncio, sys, os, subprocess, tempfile
from playwright.async_api import async_playwright

URL = 'http://localhost:8765/'
RELAY = os.environ.get('RELAY', 'http://127.0.0.1:8787')
D = tempfile.mkdtemp(prefix='shelfscan-family-')
fails = []
def ok(c, n, g=''):
    print(('PASS ' if c else 'FAIL ') + n + ('' if c else f'  (got: {g})'))
    if not c: fails.append(n)

async def fresh(pg):
    await pg.goto(URL); await pg.evaluate(f"localStorage.clear();localStorage.setItem('cartTotal.relay','{RELAY}')"); await pg.reload()
    await pg.wait_for_timeout(500)
    if await pg.evaluate('mSheet.open'): await pg.click('#mRow .pri')

async def add(pg, name, price, qty=1):
    await pg.click('#addBtn'); await pg.fill('#fName', name); await pg.fill('#fPrice', str(price)); await pg.fill('#fQty', str(qty))
    await pg.click('#saveBtn'); await pg.wait_for_timeout(200)

async def until(pg, js, what, t=10000):
    try: await pg.wait_for_function(js, timeout=t); return True
    except Exception: ok(False, 'timed out waiting: ' + what); return False

S = "__shelfscan.S"
async def paste(pg, text):   # "Paste a list" on the one list
    await pg.locator('#list [data-paste]').first.click(); await pg.fill('#pTxt', text); await pg.click('#pAdd'); await pg.wait_for_timeout(150)
async def main():
    async with async_playwright() as p:
        # ---- phone A: own list and cart, then "Share with family" ----
        ba = await p.chromium.launch(); A = await (await ba.new_context(viewport={'width': 390, 'height': 844})).new_page()
        errs = []; A.on('pageerror', lambda e: errs.append('A: ' + str(e)))
        await fresh(A)
        await paste(A, 'Butter - 500gm\nShampoo - 2')
        await add(A, 'Lux Soap 100 g', 40)
        await A.click('#setBtn'); await A.click('#famShare')
        await A.fill('#nmIn', 'Asha'); await A.click('#mRow .pri'); await A.wait_for_selector('#qrSheet[open]')
        ok(await A.is_visible('#famChip'), 'A: family chip shows after sharing')
        await A.locator('#qrCv').screenshot(path=f'{D}/qr.png'); await A.screenshot(path=f'{D}/f1_share.png')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-loop', '1', '-i', f'{D}/qr.png', '-vf',
                        'scale=640:640:force_original_aspect_ratio=decrease,pad=960:720:(ow-iw)/2:(oh-ih)/2:white',
                        '-t', '2', '-pix_fmt', 'yuv420p', f'{D}/qr.y4m'], check=True)

        # ---- phone B: own list, then "Join a family" and scan A's code with the camera ----
        bb = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={D}/qr.y4m'])
        ctxB = await bb.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera'])
        B = await ctxB.new_page(); B.on('pageerror', lambda e: errs.append('B: ' + str(e)))
        await fresh(B)
        await paste(B, 'Sugar 1 kg')
        await B.click('#setBtn'); await B.click('#famJoin')
        await B.fill('#nmIn', 'Ravi'); await B.click('#mRow .pri')
        await until(B, f"!!{S} && __shelfscan.fam.state().fam", 'B scans the code and joins', 20000)
        ok(True, 'B: camera read A\'s QR code and joined')
        await until(B, "__shelfscan.fam.state().peers===1", 'B sees A online')
        await until(A, "__shelfscan.fam.state().peers===1", 'A sees B online')
        await A.wait_for_timeout(800)
        ok('Connected to Ravi' in (await A.inner_text('#qrWho')) or not await A.evaluate('qrSheet.open'), 'A: code sheet says "Connected to Ravi" and closes')
        await until(B, f"{S}.list.length===3 && {S}.items.length===1", 'B gets A\'s list and cart')
        await until(A, f"{S}.list.length===3", 'A gets B\'s list item')
        lb = await B.evaluate(f"{S}.list.map(e=>e.name).sort().join()")
        ok(lb == 'Butter,Shampoo,Sugar', 'lists from both phones merged on both', lb)
        bu = await B.evaluate(f"(e=>e&&e.q+e.u)({S}.list.find(e=>e.name==='Butter'))")
        ok(bu == '500g', 'amounts arrive intact (Butter 500 g)', bu)
        await A.click('#qrDone') if await A.evaluate('qrSheet.open') else None
        await A.keyboard.press('Escape'); await B.keyboard.press('Escape')
        chip = await A.inner_text('#famChip'); ok('Ravi' in chip, 'A: chip shows "👥 Ravi"', chip)
        await B.screenshot(path=f'{D}/f2_joined_B.png')
        meta = await B.locator('.item', has_text='Lux Soap').inner_text(); ok('Asha' in meta, 'B: A\'s item shows "Asha"', meta)

        # ---- B picks the shampoo: A's list ticks, with B's name ----
        await add(B, 'Clinic Plus Shampoo 340 ml', 199, 2)
        await until(A, f"{S}.items.some(i=>/Clinic/.test(i.name))", 'A gets B\'s shampoo')
        await A.wait_for_timeout(300)
        ok('Shampoo picked by Ravi' in await A.inner_text('#toastMsg'), 'A: toast "✓ Shampoo picked by Ravi"', await A.inner_text('#toastMsg'))
        ent = await A.locator('.item', has_text='Clinic Plus').inner_text()
        ok('for Shampoo' in ent and 'Ravi' in ent, 'A: the list shows Ravi\'s shampoo "for Shampoo", by Ravi', ent)

        # ---- budget and removal sync ----
        await A.click('#budgetBtn'); await A.fill('#bVal', '3000'); await A.click('#bForm .pri')
        await until(B, f"{S}.budget===3000", 'B gets A\'s budget')
        ok('3,000' in await B.inner_text('#budgetBtn'), 'B: budget ₹3,000 from A')
        await A.locator('.item', has_text='Lux Soap').locator('[data-d="-1"]').click()
        await until(B, f"!{S}.items.some(i=>/Lux/.test(i.name))", 'removal reaches B')
        ok(True, 'A removes Lux Soap → gone on B')

        # ---- B's phone locked (page hidden, then frozen / closed): A says so calmly; A keeps working; B wakes and catches up ----
        await B.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'))")
        await B.wait_for_timeout(400)
        await B.close()
        await until(A, "__shelfscan.fam.state().peers===0", 'A notices B gone')
        await A.wait_for_timeout(200)
        await A.screenshot(path=f'{D}/f3_A_bar.png')
        ok(await A.is_visible('#famBar') and "Ravi's phone is locked" in await A.inner_text('#famBarMsg'), 'A: bar "Ravi\'s phone is locked…" (B said so before sleeping)', await A.inner_text('#famBarMsg'))
        ok('asleep' in await A.inner_text('#famChip'), 'A: chip "👥 Ravi · asleep"', await A.inner_text('#famChip'))
        ok('Last synced with Ravi today' in await A.inner_text('#famBarMsg'), 'A: bar says "Last synced with Ravi today …"', await A.inner_text('#famBarMsg'))
        # the next B page can have its socket silently killed, like a phone that slept: count sockets, swallow what old ones send
        await ctxB.add_init_script("""(()=>{const W=window.WebSocket;window.__ws=0;window.__deadUpTo=0;
          const F=function(u,p){const w=new W(u,p),id=++window.__ws,s=w.send.bind(w);w.send=d=>{if(id<=window.__deadUpTo)return;s(d)};return w};
          F.prototype=W.prototype;Object.assign(F,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3});window.WebSocket=F})()""")
        await paste(A, 'Eggs - 12')
        B = await ctxB.new_page(); B.on('pageerror', lambda e: errs.append('B: ' + str(e)))
        await B.goto(URL); await B.wait_for_timeout(400)
        if await B.evaluate('mSheet.open'): await B.click('#mRow .pri')
        await until(B, f"{S}.list.some(e=>e.name==='Eggs')", 'B catches up after reopening, without scanning')
        ok(True, 'B reopened: gets "Eggs" added while it was closed, no scanning')
        await until(A, "__shelfscan.fam.state().peers===1", 'A sees B back')
        ok(await A.is_hidden('#famBar'), 'A: bar gone when B is back')

        # ---- B wakes with a dead connection (looks open, nothing gets through): replaced within seconds, sync resumes ----
        n0 = await B.evaluate('__ws')
        await B.evaluate('window.__deadUpTo=__ws')   # the current socket now drops everything B sends (no pong comes back)
        await B.evaluate("document.dispatchEvent(new Event('visibilitychange'))")   # wake up (page is visible)
        ok(await until(B, f"__ws>{n0}", 'B replaces the dead socket', 6000), 'B: dead connection noticed on wake and replaced (≤ 3 s check)')
        await until(B, "__shelfscan.fam.state().peers===1", 'B back online with A after the new socket')
        await add(A, 'Tata Salt 1 kg', 28)
        ok(await until(B, f"{S}.items.some(i=>/Tata Salt/.test(i.name))", 'A\'s change reaches B over the new socket'), 'after the reconnect A\'s new item reaches B')

        # ---- B offline (no network), edits, back online ----
        await ctxB.set_offline(True); await B.wait_for_timeout(300)
        await add(B, 'Amul Butter 500 g', 275)
        await ctxB.set_offline(False); await B.evaluate("__shelfscan.fam.kick&&0"); await B.evaluate("dispatchEvent(new Event('online'))")
        got = await A.wait_for_function(f"{S}.items.some(i=>/Amul/.test(i.name))", timeout=40000) and True
        ok(got, 'B\'s offline edit reaches A when B is back online')

        # ---- Done shopping on A: trip on both, carts empty on both, list carries over ----
        await A.click('#finBtn'); body = await A.inner_text('#mBody'); await A.click('#mRow .pri')
        ok('every family phone' in body, 'Finish says the cart clears on every family phone', body)
        await until(B, f"{S}.items.length===0 && {S}.trips.length===1", 'B: cart cleared and trip in history')
        lb = await B.evaluate(f"{S}.list.map(e=>e.name).sort().join()")
        ok(lb == 'Eggs,Sugar', 'B: next list = what wasn\'t bought (Eggs, Sugar)', lb)

        # ---- B stops sharing ----
        await B.click('#setBtn'); await B.click('#famLeave'); await B.click('#mRow .pri'); await B.keyboard.press('Escape')
        await until(A, "__shelfscan.fam.state().peers===0", 'A sees B leave')
        ok(await B.is_hidden('#famChip') and await B.evaluate(f"{S}.list.length") == 2, 'B: sharing off, keeps its own copy')
        # ---- shopping day: A opens the app alone (Ravi's phone not online) → who's missing + when they last synced ----
        await A.reload(); await A.wait_for_timeout(400)
        if await A.evaluate('mSheet.open'): await A.click('#mRow .pri')
        ok(await A.is_hidden('#famBar'), 'A: no alarm in the first seconds while it connects')
        await A.wait_for_timeout(4500)
        msg = await A.inner_text('#famBarMsg') if await A.is_visible('#famBar') else ''
        ok('Ravi is not online' in msg and 'open ShelfScan' in msg and 'Last synced with Ravi today' in msg, 'A opened alone: "Ravi is not online. Ask them to open ShelfScan… Last synced with Ravi today …"', msg)
        ok(not errs, 'no page errors', errs)
        await ba.close(); await bb.close()
    print('screenshots in', D)
    print('\nALL PASSED' if not fails else f'\n{len(fails)} FAILED'); sys.exit(1 if fails else 0)

asyncio.run(main())
