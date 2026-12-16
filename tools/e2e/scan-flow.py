# Scan flow, end to end (self-contained: draws its own labels).
#   shutter → preview with quantity/unit → add → read in the background, in order → cart;
#   edits while a label is being read are kept; unreadable photo → "retake"; loose items priced per kg;
#   reopening the app asks continue / start new.
# Needs: playwright (+ chromium), pillow, numpy, ffmpeg. Serve the app first: python3 -m http.server 8765
# Usage: python3 tools/e2e/scan-flow.py [out_dir]     exit code 1 if any check fails
import asyncio, sys, os, base64, subprocess, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright
URL = os.environ.get('URL', 'http://localhost:8765/index.html')
D = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='shelfscan-e2e-')
os.makedirs(D, exist_ok=True)
FAILS = []
def ok(c, m):
    print(('PASS ' if c else 'FAIL ') + m)
    if not c: FAILS.append(m)

def font(bold, size):
    for f in (['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/Library/Fonts/Arial Bold.ttf'] if bold else ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/Library/Fonts/Arial.ttf']):
        if os.path.exists(f): return ImageFont.truetype(f, size)
    return ImageFont.load_default(size)
def label(rows, w=900, h=520):
    im = Image.new('RGB', (w, h), (250, 248, 240)); d = ImageDraw.Draw(im); d.rectangle([0, 0, w - 1, 70], fill=(11, 107, 58)); y = 95
    for text, bold, size in rows: d.text((40, y), text, font=font(bold, size), fill=(20, 20, 20)); y += int(size * 1.25)
    a = np.asarray(im).astype(np.float32) + np.random.default_rng(1).normal(0, 4, (h, w, 3))   # camera noise
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
LABELS = {'loose': [('Sharbati Wheat', True, 52), ('Loose, per kg', False, 34), ('₹ 42 /kg', True, 150)],
          'packed': [('Parachute Coconut Oil 200 ml', True, 44), ('MRP ₹ 145', False, 40), ('₹ 134', True, 150), ('Only', True, 44)]}
for k, rows in LABELS.items():
    label(rows).save(f'{D}/{k}.png')
    # portrait fake-camera video with the label where the on-screen guide box is
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-loop', '1', '-i', f'{D}/{k}.png', '-vf',
                    'scale=480:-2,pad=720:1280:120:(1280*0.39-ih/2):color=0x463e3a,format=yuv420p', '-t', '2', '-r', '10', f'{D}/{k}.y4m'], check=True)
# two labels side by side (generated sheet page 2): the guide box shows both, the aim dot sits on the right one
SHEET = os.path.join(os.path.dirname(__file__), '..', '..', 'ocr', 'test-images', 'Gemini_Generated_Image_anlwq6anlwq6anlw (2).png')
HAVE_SHEET = os.path.exists(SHEET)
if HAVE_SHEET:
    sh = Image.open(SHEET).convert('RGB'); cx, cy, W = 1150, 601, 2300; H = round(W / 1.07)
    win = Image.new('RGB', (W, H), (70, 64, 58)); win.paste(sh, (-(cx - W // 2), -(cy - H // 2)))
    fr = Image.new('RGB', (720, 1280), (70, 64, 58)); fr.paste(win.resize((520, 487)), (99, 256))   # = the on-screen guide box
    fr.save(f'{D}/pair.png')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-loop', '1', '-i', f'{D}/pair.png', '-vf', 'format=yuv420p', '-t', '2', '-r', '10', f'{D}/pair.y4m'], check=True)
    LEFT = ((35 + 806 / 2 - (cx - W // 2)) / W, (296 + 611 / 2 - (cy - H // 2)) / H)   # left label centre, 0..1 of the photo
def img(k):
    return 'data:image/png;base64,' + base64.b64encode(open(f'{D}/{k}.png', 'rb').read()).decode()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={D}/loose.y4m'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera'], device_scale_factor=2)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.reload()
        await pg.wait_for_function("document.getElementById('ocrStatus').textContent.includes('ready')", timeout=120000)
        ok(not await pg.evaluate('mSheet.open'), 'empty cart: no continue prompt')
        ok('5,000' in await pg.text_content('#budgetBtn'), 'default budget ₹5,000: ' + await pg.text_content('#budgetBtn'))
        await pg.screenshot(path=f'{D}/s1_empty.png')
        # 1. scan loose wheat, pick 500 g, add before the read finishes
        await pg.click('#scanBtn'); await pg.wait_for_function("document.getElementById('video').readyState>=2", timeout=20000)
        await pg.wait_for_timeout(500)
        t0 = await pg.evaluate('performance.now()'); await pg.click('#shutter')
        await pg.wait_for_selector('#cap:not([hidden])'); t1 = await pg.evaluate('performance.now()')
        ok(t1 - t0 < 300, f'shutter → preview in {t1 - t0:.0f} ms')
        await pg.click('#qUnits [data-u=g]')
        ok(await pg.input_value('#qVal') == '500', 'switching to g sets 500 g')
        await pg.screenshot(path=f'{D}/s2_preview.png')
        await pg.click('#confirmBtn')
        ok(await pg.is_hidden('#cap'), 'preview closes at once; camera ready for the next label')
        # 2. second label straight away (queue), quantity 2 kg via unit + stepper
        await pg.click('#shutter'); await pg.wait_for_selector('#cap:not([hidden])')
        await pg.click('#qUnits [data-u=kg]'); await pg.click('#qPlus'); await pg.click('#confirmBtn')
        await pg.screenshot(path=f'{D}/s3_scanner_queue.png')
        await pg.click('#sDone')
        # 3. edit the newest (still reading?) item: type a price, it must survive the read
        st = await pg.evaluate('__shelfscan.S.items.map(i=>i.status||"done")'); print('   statuses right after adding:', st)
        await pg.click('.item >> nth=0 >> .body'); await pg.fill('#fPrice', '40'); await pg.click('#saveBtn')
        await pg.wait_for_function('__shelfscan.S.items.every(i=>!i.status)', timeout=60000)
        its = await pg.evaluate('__shelfscan.S.items.map(i=>({n:i.name,p:i.price,u:i.unit,q:i.qty,qu:i.qu}))'); print('   items:', its)
        ok(its[1]['p'] == 42 and its[1]['n'].lower().startswith('sharbati wheat') and its[1]['u'] == 'kg' and its[1]['qu'] == 'g' and its[1]['q'] == 500, 'first: ₹42/kg × 500 g')
        ok(its[0]['p'] == 40 and its[0]['q'] == 1.5 and its[0]['qu'] == 'kg', 'second: typed price ₹40 kept, 1.5 kg')
        tot = await pg.text_content('#total'); ok(tot == '₹81', f'total 21 + 60 = ₹81 (shows {tot})')
        # 4. a photo with no text → failed row with retake / type it
        await pg.click('#scanBtn'); await pg.wait_for_function("document.getElementById('video').readyState>=2", timeout=20000)
        await pg.evaluate("__shelfscan.shootCanvas((()=>{const c=document.createElement('canvas');c.width=960;c.height=540;const x=c.getContext('2d');x.fillStyle='#776';x.fillRect(0,0,960,540);return c})())")
        warn = await pg.is_visible('#capWarn'); ok(warn, 'blank photo flagged "Image not clear"')
        await pg.click('#confirmBtn'); await pg.click('#sDone')
        await pg.wait_for_selector('.item.failed', timeout=30000)
        ok(await pg.is_visible('.item.failed [data-retake]'), 'failed row offers Retake: ' + (await pg.text_content('.item.failed .st')))
        await pg.screenshot(path=f'{D}/s4_cart.png', full_page=True)
        # 5. +/- on a weighed item steps 250 g
        await pg.click('.item >> nth=2 >> [data-d="1"]')
        ok(await pg.evaluate('__shelfscan.S.items[2].qty') == 750, '+ on 500 g → 750 g')
        # 6. reload: continue / start new
        await pg.reload(); await pg.wait_for_selector('#mSheet[open]')
        ok('Continue shopping' in await pg.text_content('#mTitle'), 'reload asks: ' + (await pg.text_content('#mBody'))[:70])
        await pg.screenshot(path=f'{D}/s5_prompt.png')
        await pg.click('#mRow button:has-text("Start new")')
        ok(await pg.evaluate('__shelfscan.S.items.length') == 0 and await pg.evaluate('__shelfscan.S.trips.length') == 1, 'Start new: cart empty, trip in history')
        await pg.click('#histBtn'); await pg.screenshot(path=f'{D}/s6_history.png')
        print('page errors:', errs); ok(not errs, 'no page errors')
        await b.close()

        # several labels back to back, each added at once; one edited while it is still being read
        b = await p.chromium.launch(); pg = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.reload()
        await pg.wait_for_function("document.getElementById('ocrStatus').textContent.includes('ready')", timeout=120000)
        ok(await pg.evaluate('__shelfscan.mode()') == 'worker', 'label reader runs in a Web Worker')
        await pg.click('#list [data-paste]'); await pg.fill('#pTxt', 'Coconut oil - 5'); await pg.click('#pAdd')   # shopping list: a scan fills it
        await pg.evaluate("window.LT=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>LT.push(Math.round(e.duration)))).observe({type:'longtask'})")
        # three labels back to back, each confirmed instantly: they must be read in order while the UI stays usable
        st = await pg.evaluate("""async img=>{const im=new Image();im.src=img;await im.decode();const out=[];
          for(let k=0;k<3;k++){const c=document.createElement('canvas');c.width=960;c.height=540;c.getContext('2d').drawImage(im,30,0,900,520);
            await __shelfscan.shootCanvas(c);document.getElementById('confirmBtn').click();out.push(__shelfscan.S.items[0].status||'done')}
          return out}""", img('packed'))
        print('   statuses right after 3 instant adds:', st)
        ok(st.count('reading') >= 2, 'items are added before they are read')
        # edit the last-captured one while it is still queued: name + quantity typed by the shopper
        await pg.click('.item >> nth=0 >> .body')
        ok('reading' in (await pg.text_content('#sheetTitle')).lower(), 'sheet says the item is still being read')
        await pg.fill('#fName', 'Parachute 200ml (mine)'); await pg.fill('#fQty', '3'); await pg.click('#saveBtn')
        await pg.wait_for_function('__shelfscan.S.items.every(i=>!i.status)', timeout=60000)
        its = await pg.evaluate('__shelfscan.S.items.map(i=>({n:i.name,p:i.price,m:i.mrp,q:i.qty}))'); print('   items:', its)
        ok(its[0]['n'] == 'Parachute 200ml (mine)' and its[0]['q'] == 3 and its[0]['p'] == 134 and its[0]['m'] == 145, 'typed name/qty kept, price+MRP filled in by the reader')
        ok(all(i['p'] == 134 for i in its) and 'parachute' in its[1]['n'].lower(), 'all three read')
        ok(await pg.text_content('#total') == '₹1,206', 'total 134×3 + 134 + 134×5 = ₹1,206: ' + await pg.text_content('#total'))
        lk = await pg.evaluate("(()=>{const S=__shelfscan.S,e=S.list[0];return S.items.filter(i=>i.li===e.id).map(i=>i.qty)})()")
        ok(lk == [1, 5], f'first Parachute scan fills "Coconut oil - 5" with the planned ×5, the next one adds 1; the renamed one is an extra ({lk})')
        tb = await pg.evaluate("[...document.querySelectorAll('#list .li:not(.done) .lnm')].map(x=>x.textContent)")
        ok('Coconut oil' not in tb and 'for Coconut oil' in await pg.inner_text('#list'), f'Coconut oil left "To buy"; the scanned row says "for Coconut oil" ({tb})')
        lt = await pg.evaluate('LT'); ok(max(lt or [0]) < 200, f'UI thread never blocked >200 ms while reading (long tasks: {lt})')
        ok(not errs, f'no page errors {errs}')
        await b.close()
        # several labels in one photo: the aimed one is read and outlined; tapping the other one reads that instead
        if HAVE_SHEET:
            b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={D}/pair.y4m'])
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera'], device_scale_factor=2)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.reload()
            await pg.wait_for_function("document.getElementById('ocrStatus').textContent.includes('ready')", timeout=120000)
            await pg.click('#scanBtn'); await pg.wait_for_function("document.getElementById('video').readyState>=2", timeout=20000); await pg.wait_for_timeout(500)
            await pg.click('#shutter'); await pg.wait_for_function("document.getElementById('capName').textContent!=='Reading label…'", timeout=60000)
            st = await pg.text_content('#capSt'); ok('249' in st, f'aimed label read: {await pg.text_content("#capName")} · {st.strip()}')
            ok(await pg.is_visible('#capZoom .hl') and await pg.is_visible('#capHint'), 'the label being read is outlined on the photo')
            await pg.screenshot(path=f'{D}/s7_two_labels.png')
            z = await pg.locator('#capZoom .zin').bounding_box()
            await pg.mouse.click(z['x'] + LEFT[0] * z['width'], z['y'] + LEFT[1] * z['height']); await pg.wait_for_selector('#capPick:not([hidden])', timeout=2000)
            await pg.click('#capPick'); await pg.wait_for_function("document.getElementById('capName').textContent!=='Reading label…' && /370/.test(document.getElementById('capSt').textContent)", timeout=60000)
            ok(True, f'tap the other label → reads it: {await pg.text_content("#capName")} · {(await pg.text_content("#capSt")).strip()}')
            await pg.screenshot(path=f'{D}/s8_picked_other.png')
            await pg.click('#confirmBtn'); await pg.click('#sDone')
            await pg.wait_for_function('__shelfscan.S.items[0] && !__shelfscan.S.items[0].status', timeout=30000)
            ok(await pg.evaluate('__shelfscan.S.items[0].price') == 370, 'cart has the label the shopper picked (₹370)')
            # cart → item: full-size photo from this phone, zoomable, survives a reload
            await pg.reload(); await pg.wait_for_selector('#mSheet[open]'); await pg.click('#mRow .pri')
            await pg.click('.item .th'); await pg.wait_for_function("(()=>{const i=document.querySelector('#sZoom img');return i&&i.src.startsWith('blob:')&&i.naturalWidth>300})()", timeout=10000)
            ok(True, 'edit sheet shows the full-size photo (from IndexedDB, after a reload)')
            box = await pg.locator('#sZoom').bounding_box()
            await pg.mouse.dblclick(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); await pg.wait_for_timeout(200)
            tr = await pg.evaluate("document.querySelector('#sZoom .zin').style.transform"); ok('scale(2.5)' in tr, f'double-tap zooms in ({tr})')
            await pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); await pg.mouse.wheel(0, 300); await pg.wait_for_timeout(100)
            await pg.screenshot(path=f'{D}/s9_sheet_zoom.png')
            await pg.click('#sZoom .zbtn'); ok(await pg.evaluate("document.getElementById('sZoom').classList.contains('fs')"), 'full-screen photo button')
            await pg.screenshot(path=f'{D}/s10_fullscreen.png'); await pg.click('#sZoom .zbtn')
            ok(not errs, f'no page errors {errs}')
            await b.close()
    print(f"\n{'ALL PASSED' if not FAILS else f'{len(FAILS)} FAILED'} · screenshots in {D}")
    sys.exit(1 if FAILS else 0)
asyncio.run(main())
