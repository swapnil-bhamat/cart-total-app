// ShelfScan relay: passes sealed messages between phones paired with each other, and stores nothing.
//
// · A phone opens a WebSocket to /r/<room>. The room name is a hash of the family's pairing key (made on the phone),
//   so the relay never sees the key. One Durable Object per room holds the open sockets, nothing else.
// · Phones send only binary messages, encrypted on the phone with the pairing key (AES-GCM); the relay can't read them.
//   Each one goes straight to the other phones in the room. Nobody else connected? It's dropped: there is no storage.
// · The relay itself sends text: {"peers":n} when a phone joins or leaves, so phones know someone is there to sync with.
//   "ping" gets "pong" without waking the room (keep-alive).
// · Limits against abuse: allowed page origins only, MAX_PHONES per room, MAX_BYTES per message, MAX_PER_SEC per phone.
import { DurableObject } from 'cloudflare:workers';

const MAX_PHONES = 8, MAX_BYTES = 256 * 1024, MAX_PER_SEC = 30;

export default {
  async fetch(req, env) {
    const url = new URL(req.url), m = url.pathname.match(/^\/r\/([a-f0-9]{32,64})$/);
    if (!m) return new Response(url.pathname === '/' ? 'ShelfScan relay' : 'Not found', { status: url.pathname === '/' ? 200 : 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
    if (!env.ORIGINS.split(/\s+/).includes(req.headers.get('Origin') || '')) return new Response('Forbidden', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.rate = new Map();
  }
  open(except) { return this.ctx.getWebSockets().filter(w => w !== except && w.readyState === 1); }
  peers(except) { const n = this.open(except).length; for (const w of this.open(except)) try { w.send(JSON.stringify({ peers: n - 1 })); } catch (e) {} }
  async fetch() {
    if (this.open().length >= MAX_PHONES) return new Response('Room full', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    this.peers();
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    if (typeof msg === 'string') return;                                 // phones send sealed binary only
    if (msg.byteLength > MAX_BYTES) { ws.close(1009, 'Message too big'); return; }
    const now = Date.now(); let r = this.rate.get(ws);
    if (!r || now - r.t >= 1000) this.rate.set(ws, r = { t: now, n: 0 });
    if (++r.n > MAX_PER_SEC) return;
    for (const w of this.open(ws)) try { w.send(msg); } catch (e) {}
  }
  webSocketClose(ws) { this.rate.delete(ws); try { ws.close(1000, 'bye'); } catch (e) {} this.peers(ws); }
  webSocketError(ws) { this.rate.delete(ws); this.peers(ws); }
}
