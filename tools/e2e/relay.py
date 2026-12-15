# Relay test: start the relay locally first (cd relay && npx wrangler@4 dev --port 8787 --ip 127.0.0.1) and serve the app on :8765.
# Checks forwarding, room isolation, peer counts, ping, size/room limits and origin refusal. Exit code 0 = all passed.
import asyncio, sys, os
from playwright.async_api import async_playwright
HTTP=os.environ.get('RELAY','http://127.0.0.1:8787').rstrip('/')   # RELAY=https://… to check the deployed one
R=HTTP.replace('http','ws',1)+'/r/'; A='a'*64; B='b'*64
fails=[]
def ok(c,n,g=''):
    print(('PASS ' if c else 'FAIL ')+n+('' if c else f'  (got {g})'));
    if not c: fails.append(n)
JS="""(room)=>new Promise((res,rej)=>{const w=new WebSocket('"""+R+"""'+room);w.binaryType='arraybuffer';window.W=window.W||[];window.IN=window.IN||[];
  const k=W.length;W.push(w);IN.push([]);w.onmessage=e=>IN[k].push(typeof e.data==='string'?e.data:'bin:'+new TextDecoder().decode(e.data));
  w.onopen=()=>res(k);w.onerror=()=>res(-1);w.onclose=e=>IN[k].push('close:'+e.code)})"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch();ctx=await b.new_context()
        pgs=[await ctx.new_page() for _ in range(4)]
        for pg in pgs: await pg.goto('http://localhost:8765/tools/pair-test/')
        k=[await pgs[i].evaluate(JS,A if i<3 else B) for i in range(4)]
        ok(all(x==0 for x in k),'4 phones connect (3 in room A, 1 in room B)',k)
        await asyncio.sleep(.5)
        await pgs[0].evaluate("W[0].send(new TextEncoder().encode('sealed-1'))")
        await pgs[0].evaluate("W[0].send('plain text')")
        await pgs[0].evaluate("W[0].send('ping')")
        await asyncio.sleep(.6)
        ins=[await pg.evaluate('IN[0]') for pg in pgs]
        ok('bin:sealed-1' in ins[1] and 'bin:sealed-1' in ins[2],'binary message reaches the other phones in the room',ins)
        ok('bin:sealed-1' not in ins[0],'sender does not get its own message',ins[0])
        ok(not any(x.startswith('bin:') for x in ins[3]),'other room gets nothing',ins[3])
        ok(not any('plain text' in x for x in sum(ins,[])),'plain text from a phone is dropped (sealed binary only)')
        ok('pong' in ins[0],'ping → pong',ins[0])
        ok('{"peers":2}' in ins[0] and '{"peers":0}' in ins[3],'peer counts sent on join',[ins[0],ins[3]])
        await pgs[2].evaluate('W[0].close()');await asyncio.sleep(.6)
        ok((await pgs[0].evaluate('IN[0]'))[-1]=='{"peers":1}','peer count drops when a phone leaves',await pgs[0].evaluate('IN[0]'))
        await pgs[1].evaluate("W[0].send(new Uint8Array(300*1024))");await asyncio.sleep(.6)
        ok(any(x=='close:1009' for x in await pgs[1].evaluate('IN[0]')),'message over 256 KB closes that socket',await pgs[1].evaluate('IN[0]'))
        # room full: 8 max
        ks=[await pgs[3].evaluate(JS,'c'*64) for _ in range(9)]
        ok(ks[:8]==list(range(1,9)) and ks[8]==-1,'9th phone in one room is refused',ks)
        bad=await pgs[3].evaluate(JS,'not-a-room');ok(bad==-1,'invalid room name refused',bad)
        # other site
        o=await ctx.new_page();await o.goto(HTTP+'/')
        r=await o.evaluate(JS,A);ok(r==-1,'page from another site is refused',r)
        await b.close()
    print('\nALL PASSED' if not fails else f'\n{len(fails)} FAILED');sys.exit(1 if fails else 0)
asyncio.run(main())
