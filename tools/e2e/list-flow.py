# Shopping list regression test (Playwright, no camera needed). One list for the whole trip: To buy · In cart · Extras.
# Paste or type items at home (general names), estimate from history, a scan/typed item fills its list item with the
# planned amount, unsure match asks, extras, manual tick, edit, Finish carries what wasn't bought to the next list.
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
TOBUY = "()=>[...document.querySelectorAll('#list .li:not(.done) .lnm')].map(x=>x.textContent)"
SECT = "()=>[...document.querySelectorAll('#list .secth span, #list .xhead span:first-child')].map(x=>x.textContent)"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 390, 'height': 844})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(800)
        check('empty: "Make your shopping list" with Add item / Paste a list', 'Make your shopping list' in await pg.inner_text('#list') and await pg.locator('#list [data-paste]').count() == 1)
        await pg.evaluate(TRIP); await pg.reload(); await pg.wait_for_timeout(600)

        await pg.click('#list [data-paste]'); await pg.fill('#pTxt', 'Butter - 500gm\nWheat - 10kg\nShampoo - 2\nSoap - 5\nMilk\nसाखर 1 किलो')
        await pg.click('#pAdd'); await pg.wait_for_timeout(300)
        names = await pg.evaluate(TOBUY)
        check('pasted 6 lines → 6 items to buy', names == ['Butter', 'Wheat', 'Shampoo', 'Soap', 'Milk', 'साखर'], names)
        left = await pg.inner_text('#left')
        check('header: list estimate from past prices (270 + 2×260 + 5×40 = ₹990)', 'List estimate ₹990' in left and '₹3,000' in left, left)
        tb = await pg.text_content('#list .secth')
        check('"To buy · 6 · about ₹990 · 3 no price yet"', 'To buy · 6' in tb and '₹990' in tb and '3 no price yet' in tb, tb)

        # the form: a general name with no price goes on the list
        await pg.click('#list [data-add]'); await pg.fill('#fName', 'Eggs'); await pg.fill('#fQty', '12')
        check('form without a price says "Add to list" and hides MRP/offer', await pg.inner_text('#saveBtn') == 'Add to list' and not await pg.is_visible('#fMrp'))
        await pg.click('#saveBtn'); await pg.wait_for_timeout(250)
        e = await pg.evaluate("__shelfscan.S.list.find(x=>x.name==='Eggs')")
        check('Eggs ×12 on the list (no price → to buy)', e and e['q'] == 12 and e['u'] == 'pc' and not await pg.evaluate('__shelfscan.S.items.length'), e)

        async def add(name, price, qty=1):
            await pg.click('#addBtn'); await pg.fill('#fName', name); await pg.fill('#fPrice', str(price)); await pg.fill('#fQty', str(qty))
            check(f'with a price the button says "Add to cart" ({name})', await pg.inner_text('#saveBtn') == 'Add to cart')
            await pg.click('#saveBtn'); await pg.wait_for_timeout(250)
        async def row(name): return pg.locator('.item', has_text=name).first
        def item(name): return pg.evaluate(f"__shelfscan.S.items.find(i=>i.name.startsWith({name!r}))")

        await add('Amul Buttr 500g', 275)
        r = await (await row('Amul Buttr')).inner_text()
        check('OCR-damaged "Amul Buttr" fills Butter: row shows "for Butter"', 'for Butter' in r, r)
        check('toast says Butter ticked', 'Butter ticked' in await pg.inner_text('#toastMsg'), await pg.inner_text('#toastMsg'))
        check('Butter left "To buy"', 'Butter' not in await pg.evaluate(TOBUY))
        await add('Aashirvaad Shudh Chakki Atta 5 kg', 255)
        it = await item('Aashirvaad')
        check('atta 5 kg fills "Wheat - 10kg" with the planned amount: ×2', it['qty'] == 2 and it['li'] == await pg.evaluate("__shelfscan.S.list.find(x=>x.name==='Wheat').id"), it)
        check('toast: "×2 as planned"', '×2 as planned' in await pg.inner_text('#toastMsg'), await pg.inner_text('#toastMsg'))
        await add('Lux Soap 100 g', 42, 3)
        check('a quantity the shopper typed (3) is kept, not the planned 5', (await item('Lux'))['qty'] == 3)
        sp = await pg.locator('.li', has_text='Soap').locator('.lp').inner_text()
        check('Soap stays in To buy with 3/5', sp == '3/5', sp)
        left = await pg.inner_text('#left')
        check('projected total: cart + about ₹84 (2 more soaps at today\'s ₹42) to buy = of budget', 'in cart + about ₹84' in left and 'of ₹3,000' in left, left)
        await add('Milk Bikis Biscuit', 30)
        r = await row('Milk Bikis')
        check('unsure match asks "For Milk on your list?"', 'For Milk on your list?' in await r.inner_text(), await r.inner_text())
        await r.locator('[data-ln]').click(); await pg.wait_for_timeout(200)
        check('"No" → it goes to Extras', 'Extras: 1 item' in await pg.inner_text('#list'))
        await add('Milk Bikis Biscuit 200g', 32)
        it = await item('Milk Bikis Biscuit 200g')
        check('learned: after "No", the next Milk Bikis pack does not ask again', it and not it.get('ask') and 'For Milk' not in await (await row('Milk Bikis Biscuit 200g')).inner_text(), it)
        check('learned answer is saved', await pg.evaluate("__shelfscan.S.links.length") == 1, await pg.evaluate("__shelfscan.S.links"))
        await add('Dove Cream Beauty Bathing Bar', 55)
        it = await item('Dove')
        check('bathing bar fills the rest of Soap: ×2 (3 + 2 = 5)', it['qty'] == 2 and 'Soap' not in await pg.evaluate(TOBUY), it)

        sec = await pg.evaluate(SECT)
        check('sections: To buy · 4, In cart · 4, Extras', sec[:2] == ['To buy · 4', 'In cart · 4'] and sec[2].startswith('Extras'), sec)
        check('one list: To buy above In cart above Extras', await pg.evaluate("(()=>{const L=[...document.querySelectorAll('#list > *')],i=s=>L.findIndex(x=>x.textContent.includes(s));return i('To buy')<i('In cart')&&i('In cart')<i('Extras')})()"))
        await pg.locator('.li', has_text='Milk').locator('[data-tick]').click(); await pg.wait_for_timeout(200)
        check('manual tick: Milk moves to In cart, ticked', 'Milk' not in await pg.evaluate(TOBUY) and 'done' in (await pg.locator('.li', has_text='Milk').get_attribute('class')))
        await pg.locator('.li', has_text='Shampoo').locator('[data-eedit]').click(); await pg.wait_for_timeout(200)
        check('tap a list item → "List item" form with its amount', await pg.inner_text('#sheetTitle') == 'List item' and await pg.input_value('#fQty') == '2' and await pg.inner_text('#delBtn') == 'Remove from list')
        await pg.fill('#fQty', '1'); await pg.click('#saveBtn'); await pg.wait_for_timeout(200)
        check('edit: Shampoo now 1', await pg.evaluate("__shelfscan.S.list.find(x=>x.name==='Shampoo').q") == 1)
        await pg.locator('.li', has_text='Eggs').locator('[data-eedit]').click(); await pg.wait_for_timeout(200)
        await pg.fill('#fPrice', '7'); await pg.click('#saveBtn'); await pg.wait_for_timeout(200)
        it = await item('Eggs')
        check('price typed on a list item → bought without a scan (12 × ₹7, fills Eggs)', it and it['qty'] == 12 and it['li'] and 'Eggs' not in await pg.evaluate(TOBUY), it)
        await pg.locator('.li', has_text='साखर').locator('[data-eedit]').click(); await pg.wait_for_timeout(200)
        check('साखर 1 किलो shows as 1 kg', await pg.input_value('#fQty') == '1' and await pg.input_value('#fQu') == 'kg')
        await pg.click('#cancelBtn')

        await pg.click('#finBtn'); await pg.wait_for_timeout(300)
        body = await pg.inner_text('#mBody')
        check('Finish says 2 list items move to the next list', '2 list items not bought move' in body, body)
        await pg.click('#mRow .pri'); await pg.wait_for_timeout(500)
        lst = await pg.evaluate("()=>__shelfscan.S.list.map(e=>e.name+':'+e.q+e.u)")
        check('next list keeps what is left: Shampoo, साखर', lst == ['Shampoo:1pc', 'साखर:1000g'], lst)
        check('cart empty → the list (To buy) is the home screen', await pg.evaluate(TOBUY) == ['Shampoo', 'साखर'] and 'In cart' not in await pg.inner_text('#list'))
        await pg.wait_for_timeout(3600)
        check('toast: items moved to the next list', 'moved to your next list' in await pg.inner_text('#toastMsg'), await pg.inner_text('#toastMsg'))
        trips = await pg.evaluate('__shelfscan.S.trips.length')
        check('trip saved to history', trips == 2, trips)
        await pg.reload(); await pg.wait_for_timeout(600)
        check('list survives a reload', await pg.evaluate(TOBUY) == ['Shampoo', 'साखर'])
        await pg.click('#list [data-lclear]'); await pg.click('#mRow .pri'); await pg.wait_for_timeout(200)
        check('Clear list → empty start screen', 'Make your shopping list' in await pg.inner_text('#list'))
        # dozen: "Bananas - 2 dozen" on the list; a ₹48/dozen banana fills it with 2 dozen, not ×24
        await pg.click('#list [data-paste]'); await pg.fill('#pTxt', 'Bananas - 2 dozen'); await pg.click('#pAdd'); await pg.wait_for_timeout(250)
        await pg.click('#addBtn'); await pg.fill('#fName', 'Banana Robusta'); await pg.fill('#fPrice', '48'); await pg.select_option('#fQu', 'dz')
        check('dozen: price label says "per dozen"', 'per dozen' in await pg.inner_text('#fPriceL'), await pg.inner_text('#fPriceL'))
        await pg.click('#saveBtn'); await pg.wait_for_timeout(250)
        it = await item('Banana')
        r = await (await row('Banana')).inner_text()
        check('dozen: fills Bananas with 2 dozen = ₹96', it and it['qty'] == 2 and it['qu'] == 'dz' and '₹96' in r and '/dozen' in r and 'Bananas' not in await pg.evaluate(TOBUY), [it, r])
        # a list written on paper: needs the AI reader (handwriting is beyond the offline reader)
        await pg.click('#list [data-paste]')
        check('paper list: without the AI reader the scan button is off and says why', await pg.is_disabled('#pScan') and await pg.is_visible('#pAi'), await pg.inner_text('#pAi'))
        await pg.click('#pCancel')
        import json, base64, tempfile, os
        seen = []
        async def gemini(route):
            body = route.request.post_data_json; seen.append({'url': route.request.url, 'key': route.request.headers.get('x-goog-api-key'), 'img': 'inline_data' in json.dumps(body)})
            if route.request.headers.get('x-goog-api-key') == 'BAD': return await route.fulfill(status=401, body='no', headers={'access-control-allow-origin': '*'})
            items = {'items': [{'name': 'Rice', 'qty': 5, 'unit': 'kg'}, {'name': 'Tea', 'qty': 250, 'unit': 'g'}, {'name': 'Soap', 'qty': 4, 'unit': 'pc'}, {'name': 'दूध', 'qty': 1, 'unit': 'l'}]}
            await route.fulfill(status=200, json={'candidates': [{'content': {'parts': [{'text': json.dumps(items, ensure_ascii=False)}]}}]}, headers={'access-control-allow-origin': '*'})
        await pg.context.route('https://generativelanguage.googleapis.com/**', gemini)
        await pg.evaluate("localStorage.setItem('cartTotal.ai.v1', JSON.stringify({provider:'gemini', key:'G-KEY', model:'old-model-the-user-picked', mode:'unsure'}))"); await pg.reload(); await pg.wait_for_timeout(800)
        if await pg.is_visible('#mSheet'): await pg.click('#mRow button.pri')
        png = await pg.evaluate("()=>{const c=document.createElement('canvas');c.width=600;c.height=800;const x=c.getContext('2d');x.fillStyle='#f6f2e6';x.fillRect(0,0,600,800);return c.toDataURL('image/png').split(',')[1]}")
        f = os.path.join(tempfile.mkdtemp(), 'list.png'); open(f, 'wb').write(base64.b64decode(png))
        await pg.click('#list [data-paste]')
        check('paper list: with the AI reader the scan button is on', await pg.is_enabled('#pScan') and not await pg.is_visible('#pAi'))
        await pg.set_input_files('#pFile', f)
        await pg.wait_for_function("/Read \\d+ line|Couldn/.test(document.getElementById('pMsg').textContent)", timeout=30000)
        txt = await pg.input_value('#pTxt'); msg = await pg.inner_text('#pMsg')
        check('paper list: the AI\'s items land in the box to check', txt.split('\n') == ['Rice - 5 kg', 'Tea - 250 g', 'Soap - 4', 'दूध - 1 l'] and 'Read 4 lines' in msg, [txt, msg])
        check('paper list: photo sent to the app\'s model (not the stored one) with the key', seen and seen[-1]['img'] and seen[-1]['key'] == 'G-KEY' and '/models/gemini-3.5-flash-lite:' in seen[-1]['url'], seen)
        await pg.click('#pAdd'); await pg.wait_for_timeout(300)
        lst = await pg.evaluate("()=>__shelfscan.S.list.map(e=>e.name+':'+e.q+e.u)")
        check('paper list: Add to list adds them', all(x in lst for x in ['Rice:5000g', 'Tea:250g', 'Soap:4pc', 'दूध:1000ml']), lst)
        await pg.evaluate("localStorage.setItem('cartTotal.ai.v1', JSON.stringify({provider:'gemini', key:'BAD', mode:'unsure'}))"); await pg.reload(); await pg.wait_for_timeout(800)
        if await pg.is_visible('#mSheet'): await pg.click('#mRow button.pri')
        await pg.click('#list [data-paste]'); await pg.set_input_files('#pFile', f)
        await pg.wait_for_function("document.getElementById('pMsg').classList.contains('warn')", timeout=30000)
        msg = await pg.inner_text('#pMsg')
        check('paper list: a rejected key says so, nothing added to the box', 'rejected' in msg and await pg.input_value('#pTxt') == '', msg)
        await pg.click('#pCancel')
        check('no page errors', not errs, errs)
        await b.close()
    print('\nALL PASSED' if not fails else f'\n{len(fails)} FAILED')
    sys.exit(1 if fails else 0)

asyncio.run(main())
