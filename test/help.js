/** Shared by the tests: a Wonderwall on a free port, people with a live line, and an AI that says what we tell it to. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createWonderwall } from '../src/server.js';

export const wait = ms => new Promise(r => setTimeout(r, ms));
/** An AI whose answers we decide: `says[kind of question]`, in pieces. */
export const puppet = (id = 'bot', name = 'Bot', answer = () => 'An idea\n') => { const heard = []; return { id, name, model: null, locked: true, heard, stopped: 0, warm() {}, close() {}, secrets: async () => ['host.person@example.com'], async run(prompt, say, stop) { heard.push(prompt); for (const piece of [].concat(await answer(prompt))) { if (stop.aborted) { this.stopped++; return; } say(piece); await wait(3); } } }; };
export async function wonderwall(settings = {}, more = {}) {
  const j = createWonderwall({ host: '127.0.0.1', agents: false, ...settings }, more); await new Promise(r => j.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${j.server.address().port}`;
  const http = async (method, path, { body, cookie, headers = {} } = {}) => { const r = await fetch(base + path, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }), text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* words */ } const set = r.headers.getSetCookie(); return { status: r.status, text, json, headers: r.headers, cookies: set, cookie: set.map(c => c.split(';')[0]).join('; ') }; };
  const table = async () => (await http('POST', '/api/tables', { body: {} })).json.id;
  /** Somebody with a name at a table, on the live line. */
  async function sit(t, name) { const { cookie } = await http('POST', `/api/t/${t}/sit`, { body: { name } }); return line(t, cookie); }
  async function line(t, cookie, headers = {}) {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/api/t/${t}/live`, { headers: { cookie, ...headers } }), got = [], ears = new Set(), pending = new Map(); let n = 0;
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.n !== undefined) { const p = pending.get(m.n); pending.delete(m.n); return m.error ? p?.no(new Error(m.error)) : p?.ok(m.ok); } got.push(m); ears.forEach(f => f()); };
    const closed = new Promise(r => { ws.onclose = e => r(e.code); }); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('refused')); });
    const until = (test, what = 'something', ms = 2000) => new Promise((ok, no) => { const look = () => { const x = got.find(test); if (x) { ears.delete(look); clearTimeout(t); ok(x); } }, t = setTimeout(() => { ears.delete(look); no(new Error(`never saw ${what}; got ${JSON.stringify(got.slice(-4)).slice(0, 600)}`)); }, ms); ears.add(look); look(); });
    return { ws, got, closed, cookie, until, pass: (what, o = {}) => ws.send(JSON.stringify({ do: what, ...o })), send: (what, o = {}) => new Promise((ok, no) => { pending.set(++n, { ok, no }); ws.send(JSON.stringify({ do: what, n, ...o })); }), clear: () => { got.length = 0; } };
  }
  return { ...j, base, http, table, sit, line };
}
/** A server that answers like somebody else's. */
export async function pretend(answer) { const s = createServer(async (q, r) => { let b = ''; for await (const d of q) b += d; const url = new URL(q.url, 'http://x'); await answer({ method: q.method, path: url.pathname, q: url.searchParams, headers: q.headers, body: b, json: (o, status = 200) => r.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(o)), res: r }); }); await new Promise(r => s.listen(0, '127.0.0.1', r)); return { url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } }; }
export { assert };
