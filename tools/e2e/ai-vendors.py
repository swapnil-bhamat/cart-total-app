import asyncio, json, re
from playwright.async_api import async_playwright

URL = 'http://localhost:8765/index.html'
SEEN = []

def reply(kind, obj):
    t = json.dumps(obj)
    if kind == 'gemini': return {'candidates': [{'content': {'parts': [{'text': t}]}}]}
    if kind == 'anthropic': return {'content': [{'type': 'text', 'text': t}]}
    return {'choices': [{'message': {'content': '```json\n' + t + '\n```'}}]}

async def mock_ai(ctx, answers):
    async def handle(route):
        req = route.request; url = req.url; h = req.headers
        body = req.post_data_json if req.method == 'POST' else None
        kind = 'gemini' if 'generativelanguage' in url else 'anthropic' if 'anthropic' in url else 'openai'
        SEEN.append({'url': url, 'kind': kind, 'headers': {k: v for k, v in h.items() if k in ('x-goog-api-key', 'x-api-key', 'authorization', 'anthropic-dangerous-direct-browser-access', 'anthropic-version')}, 'body': body})
        if 'api.openai.com' in url and 'blocked' in answers:
            return await route.abort('failed')
        if url.endswith('/models') or '/models?' in url:
            data = {'gemini': {'models': [{'name': 'models/gemini-3.5-flash-lite', 'supportedGenerationMethods': ['generateContent']}, {'name': 'models/embedding-x', 'supportedGenerationMethods': ['embedContent']}]},
                    'anthropic': {'data': [{'id': 'claude-haiku-5-5'}, {'id': 'claude-sonnet-5-5'}]},
                    'openai': {'data': [{'id': 'openai/gpt-5.4-mini', 'architecture': {'input_modalities': ['text', 'image']}}, {'id': 'some/text-only', 'architecture': {'input_modalities': ['text']}}]}}[kind]
            return await route.fulfill(status=200, json=data, headers={'access-control-allow-origin': '*'})
        await asyncio.sleep(0.4)
        has_img = 'inline_data' in json.dumps(body) or '"image"' in json.dumps(body) or 'image_url' in json.dumps(body)
        ans = answers.get('label') if has_img else {'ok': True}
        await route.fulfill(status=200, json=reply(kind, ans), headers={'access-control-allow-origin': '*'})
    for host in ['https://generativelanguage.googleapis.com/**', 'https://api.anthropic.com/**', 'https://api.openai.com/**', 'https://openrouter.ai/**']:
        await ctx.route(host, handle)

async def page_with(p, y4m, ai, answers):
    b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture=/tmp/{y4m}.y4m'])
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera'])
    await mock_ai(ctx, answers)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.evaluate("localStorage.clear()")
    await pg.evaluate(f"localStorage.setItem('cartTotal.ai.v1', {json.dumps(json.dumps(ai))})")
    await pg.reload(); await pg.wait_for_function("ocrStatus.textContent.includes('ready')", timeout=120000)
    await pg.wait_for_timeout(5000)
    return b, pg, errs

async def main():
    async with async_playwright() as p:
        # A) glare label (offline can't read price) + Gemini "only when unsure"
        SEEN.clear()
        b, pg, errs = await page_with(p, 'heater_bajaj', {'provider': 'gemini', 'key': 'G-KEY', 'model': '', 'mode': 'unsure'},
                                      {'label': {'name': 'Bajaj Immersion Heater 1000 W', 'price': 449, 'mrp': 890, 'buy': None, 'get': None, 'basis': 'Only price', 'confidence': 0.92}})
        await pg.evaluate("scanBtn.click()"); await pg.wait_for_selector('#sheet[open]', timeout=60000)
        v = await pg.evaluate("({n:fName.value,p:fPrice.value,m:fMrp.value,flag:fPrice.classList.contains('chk'),why:whyLine.textContent,chips:chips.textContent})")
        g = [s for s in SEEN if s['kind'] == 'gemini'][0]
        print('A gemini unsure →', v)
        print('   request:', g['url'], g['headers'], '| image part:', 'inline_data' in json.dumps(g['body']), '| json mode:', g['body']['generationConfig'].get('responseMimeType'))
        await pg.evaluate('saveBtn.click()'); await pg.wait_for_timeout(500)
        print('   tuning sample saved:', await pg.evaluate("JSON.parse(localStorage.getItem('cartTotal.tuning.v1')||'[]').map(t=>[t.truth.price,!!t.read.ai,t.img.length>1000])"), '| errors', errs)
        await pg.screenshot(path='/tmp/ai_A.png'); await b.close()

        # B) clear label, Claude "double-check every scan" disagrees → cart flag → use it
        SEEN.clear()
        b, pg, errs = await page_with(p, 'parachute', {'provider': 'anthropic', 'key': 'sk-ant-X', 'model': '', 'mode': 'always'},
                                      {'label': {'name': 'Parachute Coconut Oil 200 ml', 'price': 129, 'mrp': 145, 'basis': 'DMart Price', 'confidence': 0.9}})
        await pg.evaluate("scanBtn.click()"); await pg.wait_for_selector('#sheet[open]', timeout=60000)
        await pg.evaluate('saveBtn.click()'); await pg.wait_for_timeout(300); await pg.evaluate('closeScan.click()'); await pg.wait_for_timeout(2500)
        row = await pg.inner_text('.item'); a = [s for s in SEEN if s['kind'] == 'anthropic'][0]
        print('B claude always → row:', row.replace('\n', ' | '))
        print('   request:', a['url'], a['headers'], '| model:', a['body']['model'], '| image:', a['body']['messages'][0]['content'][0]['type'])
        await pg.screenshot(path='/tmp/ai_B.png')
        await pg.click('[data-ai]'); await pg.wait_for_timeout(300)
        print('   after "use it": total', await pg.inner_text('#total'), '| flag gone:', await pg.evaluate("!document.querySelector('[data-ai]')"), '| errors', errs)
        await b.close()

        # C) settings: OpenAI blocked by browser → test message; OpenRouter models filtered to vision
        SEEN.clear()
        b, pg, errs = await page_with(p, 'parachute', {'provider': 'openai', 'key': 'sk-X', 'mode': 'unsure'}, {'blocked': True})
        await pg.click('#setBtn'); await pg.click('#aiTest'); await pg.wait_for_timeout(1500)
        print('C openai test:', await pg.inner_text('#aiMsg'))
        await pg.select_option('#aiProv', 'openrouter'); await pg.fill('#aiKey', 'sk-or-X'); await pg.dispatch_event('#aiKey', 'change')
        await pg.click('#aiLoad'); await pg.wait_for_timeout(1000)
        print('   openrouter models:', await pg.inner_text('#aiMsg'), await pg.evaluate("[...aiModels.options].map(o=>o.value)"))
        await pg.click('#aiTest'); await pg.wait_for_timeout(1500)
        o = [s for s in SEEN if 'openrouter' in s['url'] and s['body']][0]
        print('   openrouter test:', await pg.inner_text('#aiMsg'), '| auth hdr:', o['headers'].get('authorization'), '| model:', o['body']['model'])
        await pg.screenshot(path='/tmp/ai_C.png', full_page=False); print('   errors', errs)
        await b.close()

asyncio.run(main())
