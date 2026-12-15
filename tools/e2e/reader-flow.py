# Reader helpers regression test (Playwright, no camera): a price far from last trip's is flagged with one-tap
# choices, a blurry shot falls back to the second frame, an unreadable frame falls back to the second one,
# torch/zoom buttons appear only when the camera offers them.
# Serve the app on :8765 (python3 -m http.server 8765), then: python3 tools/e2e/reader-flow.py  → exit code 0 = all passed.
import asyncio, sys
from playwright.async_api import async_playwright

URL = 'http://localhost:8765/'
fails = []
def check(name, cond, got=''):
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else f'  (got: {got})'))
    if not cond: fails.append(name)

# window.lab(rows, blur?) draws a shelf label on a 960×540 canvas; window.noise() a sharp frame with no label
HELP = """()=>{
  window.lab=(rows,blur,dim)=>{const c=document.createElement('canvas');c.width=960;c.height=540;const x=c.getContext('2d');
    x.fillStyle='#faf8f0';x.fillRect(0,0,960,540);x.fillStyle='#0b6b3a';x.fillRect(0,0,960,70);x.fillStyle='#141414';let y=95;
    for(const [t,b,s] of rows){x.font=`${b?'bold ':''}${s}px DejaVu Sans, Arial, sans-serif`;x.fillText(t,40,y+s*.85);y+=s*1.25}
    if(dim){x.fillStyle=`rgba(0,0,0,${dim})`;x.fillRect(0,0,960,540)}
    if(!blur)return c;const d=document.createElement('canvas');d.width=960;d.height=540;const z=d.getContext('2d');z.filter=`blur(${blur}px)`;z.drawImage(c,0,0);return d};
  window.noise=()=>{const c=document.createElement('canvas');c.width=960;c.height=540;const x=c.getContext('2d'),im=x.createImageData(960,540);
    for(let i=0;i<im.data.length;i+=4){const v=Math.random()*255;im.data[i]=im.data[i+1]=im.data[i+2]=v;im.data[i+3]=255}x.putImageData(im,0,0);return c};
  window.shot=async(c,c2)=>{await __shelfscan.shootCanvas(c,c2);document.getElementById('confirmBtn').click();
    const id=__shelfscan.S.items[0].id;for(let k=0;k<600&&__shelfscan.S.items.find(i=>i.id===id).status;k++)await new Promise(r=>setTimeout(r,100));
    return __shelfscan.S.items.find(i=>i.id===id)};
}"""
PARA = "[['Parachute Coconut Oil 200 ml',1,44],['MRP ₹ 145',0,40],['₹ 134',1,150],['Only',1,44]]"
SALT = "[['Tata Salt 1 kg',1,48],['MRP ₹ 30',0,40],['₹ 28',1,150]]"
TRIP = """()=>{const S=JSON.parse(localStorage.getItem('cartTotal.v1')||'{}');S.trips=[{id:'t1',at:Date.now()-864e5,total:72,items:[
  {name:'Parachute Coconut Oil 200 ml',price:45,qty:1,qu:'pc',unit:'pc',offer:'0',cost:45},
  {name:'Tata Salt 1 kg',price:27,qty:1,qu:'pc',unit:'pc',offer:'0',cost:27}]}];localStorage.setItem('cartTotal.v1',JSON.stringify(S))}"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 390, 'height': 844})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.evaluate(TRIP); await pg.reload()
        await pg.wait_for_function("ocrStatus.textContent.includes('ready')", timeout=120000)
        await pg.evaluate(HELP)

        # 1) price far from last trip's (₹134 vs ₹45): flagged, one-tap choices on the row
        it = await pg.evaluate(f"shot(lab({PARA})).then(i=>({{p:i.price,c:!!i.check,a:i.alts,why:i.why}}))")
        check('label read ₹134', it['p'] == 134, it)
        check('₹134 vs ₹45 last trip → flagged "check"', it['c'] and 'last time ₹45' in (it['why'] or ''), it)
        chips = await pg.eval_on_selector_all('.item >> nth=0 >> .pchips button[data-pp]', 'e=>e.map(x=>x.innerText.replace(/\\s+/g," "))')
        check('row shows one-tap prices: read ₹134, MRP ₹145, last time ₹45', len(chips) == 3 and chips[0].startswith('₹134') and any('145' in c and 'MRP' in c for c in chips) and any('45 last time' in c for c in chips), chips)
        check('…and "Type it"', await pg.locator('.item >> nth=0 >> .pchips button.ty').count() == 1)
        await pg.click('.item >> nth=0 >> .pchips button.ty'); await pg.wait_for_timeout(200)
        check('"Type it" opens the item to type the price', await pg.evaluate("sheet.open"))
        await pg.evaluate("sheet.close()")
        await pg.click('.item >> nth=0 >> .pchips button >> text=last time')
        it = await pg.evaluate("(i=>({p:i.price,c:!!i.check,u:i.user}))(__shelfscan.S.items[0])")
        check('tap "last time" → ₹45, flag cleared, kept as typed', it['p'] == 45 and not it['c'] and it['u'] and it['u'].get('price'), it)
        check('flag gone from the row', await pg.locator('.item >> nth=0 >> .pchips').count() == 0)

        # 2) close to last trip's price (₹28 vs ₹27): not flagged
        it = await pg.evaluate(f"shot(lab({SALT})).then(i=>({{p:i.price,c:!!i.check,a:i.alts}}))")
        check('₹28 vs ₹27 last trip → not flagged', it['p'] == 28 and not it['c'], it)
        check('…but last trip\'s price is offered in the item sheet', any(a.get('why') == 'last time' and a['price'] == 27 for a in it['a'] or []), it)

        # 3) blurry shot, sharp second frame → second frame used
        bl = await pg.evaluate(f"__shelfscan.sharpness(lab({PARA},5))")
        check('test frame is blurry (below BLUR_MIN 250)', bl < 250, bl)
        it = await pg.evaluate(f"shot(lab({PARA},5),lab({PARA})).then(i=>({{p:i.price,s:i.status,e:i.err}}))")
        check('blurry first frame → read from the sharp second frame', it['p'] == 134 and not it['s'], it)
        it = await pg.evaluate(f"shot(lab({PARA},5)).then(i=>({{p:i.price,s:i.status,e:i.err}}))")
        print('   (control) blurry, no second frame:', it)

        # 4) sharp but unreadable first frame (hand in the way), label in the second → second frame used
        it = await pg.evaluate(f"shot(noise(),lab({SALT})).then(i=>({{p:i.price,s:i.status,n:i.name}}))")
        check('unreadable first frame → read from the second frame', it['p'] == 28 and not it['s'], it)
        it = await pg.evaluate("shot(noise()).then(i=>({p:i.price,s:i.status}))")
        check('(control) unreadable, no second frame → failed', it['s'] == 'failed', it)

        # 5) dark photo: warning on the capture panel (sharp, so not "not clear")
        br = await pg.evaluate(f"[__shelfscan.brightness(lab({PARA})),__shelfscan.brightness(lab({PARA},0,.85))]")
        check('brightness: normal label bright, dimmed one below DARK_MIN 60', br[0] > 150 and br[1] < 60, br)
        await pg.evaluate(f"__shelfscan.shootCanvas(lab({PARA},0,.85))"); await pg.wait_for_timeout(300)
        w = await pg.evaluate("capWarn.hidden?'':capWarn.textContent")
        check('dark photo → "Too dark" hint on the capture', w.startswith('Too dark'), w)
        await pg.evaluate("confirmBtn.click()")
        await pg.evaluate(f"__shelfscan.shootCanvas(lab({PARA}))"); await pg.wait_for_timeout(300)
        check('normal photo → no warning', await pg.evaluate("capWarn.hidden"))
        await pg.evaluate("confirmBtn.click()")

        # 6) torch / zoom: hidden without camera support, shown and working with it
        check('no torch/zoom buttons before the camera reports support', await pg.evaluate("torchBtn.hidden&&zoomBtn.hidden"))
        await pg.evaluate("window.TR={got:[],applyConstraints:async c=>TR.got.push(JSON.stringify(c))};__shelfscan.camTools(TR,{torch:true,zoom:{min:1,max:5}})")
        check('camera with torch + zoom → both buttons shown', await pg.evaluate("!torchBtn.hidden&&!zoomBtn.hidden"))
        z = []
        for _ in range(3): await pg.evaluate("zoomBtn.click()"); await pg.wait_for_timeout(50); z.append(await pg.evaluate("zoomBtn.textContent"))
        check('zoom cycles 2× → 3× → 1×', z == ['2×', '3×', '1×'], z)
        await pg.evaluate("torchBtn.click()"); await pg.wait_for_timeout(50)
        check('torch on', await pg.evaluate("torchBtn.getAttribute('aria-pressed')") == 'true' and await pg.evaluate("TR.got.some(g=>g.includes('\"torch\":true'))"))
        await pg.evaluate("__shelfscan.camTools(TR,{zoom:{min:1,max:1}})")
        check('camera without torch / zoom → buttons hidden', await pg.evaluate("torchBtn.hidden&&zoomBtn.hidden"))

        check('no page errors', not errs, errs)
        await b.close()
    print('\nALL PASSED' if not fails else f'\n{len(fails)} FAILED')
    sys.exit(1 if fails else 0)

asyncio.run(main())
