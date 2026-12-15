# Shopping list regression test (Playwright, no camera needed): paste a list, estimate from history, auto-tick,
# count up, unsure match asks, extras, manual tick, edit, Finish carries what wasn't bought to the next list.
# Serve the app on :8765 (python3 -m http.server 8765), then: python3 tools/e2e/list-flow.py  → exit code 0 = all passed.
import asyncio, sys
from playwright.async_api import async_playwright

URL = 'http://localhost:8765/'
fails = []
def check(name, cond, got=''):
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else f'  (got: {got})'))
    if not cond: fails.append(name)

TRIP = """()=>{const S=JSON.parse(localStorage.getItem('cartTotal.v1')||'{}');S.trips=[{id:'t1',at:Date.now()-864e5,total:570,items:[
  {name:'Amul Butter 500 g',price:270,qty:1,qu:'pc',unit:'pc',offer:'0',cost:270},
  {name:'Aashirvaad Atta 5 kg',price:260,qty:1,qu:'pc',unit:'pc',offer:'0',cost:260},
  {name:'Lux Soap 100 g',price:40,qty:1,qu:'pc',unit:'pc',offer:'0',cost:40}]}];S.budget=3000;S.budgetAt=1;
  localStorage.setItem('cartTotal.v1',JSON.stringify(S))}"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 390, 'height': 844})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(800)
        check('empty cart shows "Make your shopping list"', await pg.is_visible('#plan') and 'Make your' in await pg.inner_text('#lTitle'))
        await pg.evaluate(TRIP); await pg.reload(); await pg.wait_for_timeout(600)

        await pg.fill('#lAdd', 'Butter - 500gm\nWheat - 10kg\nShampoo - 2\nSoap - 5\nMilk\nसाखर 1 किलो')
        await pg.click('#lAddBtn'); await pg.wait_for_timeout(300)
        names = await pg.eval_on_selector_all('#lItems .lnm', 'e=>e.map(x=>x.textContent)')
        check('pasted 6 lines → 6 list items', names == ['Butter', 'Wheat', 'Shampoo', 'Soap', 'Milk', 'साखर'], names)
        left = await pg.inner_text('#left')
        check('header: list estimate from past prices (270 + 2×260 + 5×40 = ₹990)', 'List estimate ₹990' in left and '₹3,000' in left, left)

        async def add(name, price, qty=1):
            await pg.click('#addBtn'); await pg.fill('#fName', name); await pg.fill('#fPrice', str(price)); await pg.fill('#fQty', str(qty))
            await pg.click('#saveBtn'); await pg.wait_for_timeout(250)
        async def row(name): return pg.locator('.item', has_text=name).first

        await add('Amul Buttr 500g', 275)
        check('OCR-damaged "Amul Buttr" ticks Butter', '✓ Butter' in await (await row('Amul Buttr')).inner_text())
        check('toast says Butter ticked', 'Butter ticked' in await pg.inner_text('#toastMsg'), await pg.inner_text('#toastMsg'))
        check('home switches to the compact list bar', await pg.is_visible('#planBar') and not await pg.is_visible('#plan'))

        await add('Aashirvaad Shudh Chakki Atta 5 kg', 255)
        st = await pg.evaluate("()=>{const S=__shelfscan.S,e=S.list.find(x=>x.name==='Wheat');return S.items.filter(i=>i.li===e.id).length}")
        check('atta 5 kg linked to Wheat', st == 1, st)
        await add('Lux Soap 100 g', 42, 3)
        await add('Milk Bikis Biscuit', 30)
        r = await row('Milk Bikis')
        check('unsure match asks "For Milk on your list?"', 'For Milk on your list?' in await r.inner_text(), await r.inner_text())
        await r.locator('[data-ln]').click(); await pg.wait_for_timeout(200)
        check('"No" → it goes to Extras', 'Extras: 1 item' in await pg.inner_text('#list'))
        await add('Dove Cream Beauty Bathing Bar', 55)
        check('bathing bar ticks Soap (count goes 3 → 4)', '✓ Soap' in await (await row('Dove Cream')).inner_text())

        bar = await pg.inner_text('#planBar')
        check('list bar: 1 of 6 done', 'List 1/6' in bar, bar)
        left = await pg.inner_text('#left')
        check('projected total: cart + about still to buy = of budget', 'in cart + about' in left and 'of ₹3,000' in left, left)

        await pg.click('#planBar'); await pg.wait_for_timeout(300)
        prog = await pg.eval_on_selector_all('#lItems .li', 'e=>e.map(x=>x.querySelector(".lnm").textContent+"="+x.querySelector(".lp").textContent)')
        check('progress: Wheat 5 kg / 10 kg, Soap 4/5', 'Wheat=5 kg / 10 kg' in prog and 'Soap=4/5' in prog, prog)
        await pg.locator('.li', has_text='Milk').locator('[data-tick]').click(); await pg.wait_for_timeout(200)
        check('manual tick: Milk done', 'done' in (await pg.locator('.li', has_text='Milk').get_attribute('class')))
        await pg.locator('.li', has_text='Shampoo').locator('[data-eedit]').click(); await pg.wait_for_timeout(200)
        await pg.fill('#eTxt', 'Shampoo - 1'); await pg.click('#mRow .pri'); await pg.wait_for_timeout(200)
        meta = await pg.locator('.li', has_text='Shampoo').inner_text()
        check('edit: "Shampoo - 1" saved', 'pcs' not in meta, meta)
        await pg.click('#lDone'); await pg.wait_for_timeout(200)

        await pg.click('#finBtn'); await pg.wait_for_timeout(300)
        body = await pg.inner_text('#mBody')
        check('Finish says 4 list items move to the next list', '4 list items not bought move' in body, body)
        await pg.click('#mRow .pri'); await pg.wait_for_timeout(500)
        lst = await pg.evaluate("()=>__shelfscan.S.list.map(e=>e.name+':'+e.q+e.u)")
        check('next list keeps what is left: Wheat 5 kg, Shampoo, Soap 1, साखर', lst == ['Wheat:5000g', 'Shampoo:1pc', 'Soap:1pc', 'साखर:1000g'], lst)
        check('cart empty → list fills the home screen again', await pg.is_visible('#plan') and not await pg.is_visible('#planBar'))
        await pg.wait_for_timeout(3600)
        check('toast: items moved to the next list', 'moved to your next list' in await pg.inner_text('#toastMsg'), await pg.inner_text('#toastMsg'))
        trips = await pg.evaluate('__shelfscan.S.trips.length')
        check('trip saved to history', trips == 2, trips)
        await pg.reload(); await pg.wait_for_timeout(600)
        n = await pg.eval_on_selector_all('#lItems .li', 'e=>e.length')
        check('list survives a reload', n == 4, n)
        check('no page errors', not errs, errs)
        await b.close()
    print('\nALL PASSED' if not fails else f'\n{len(fails)} FAILED')
    sys.exit(1 if fails else 0)

asyncio.run(main())
