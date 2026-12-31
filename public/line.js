/** The live line to the server. It comes back by itself, and what you did meanwhile is sent again. */
import { t } from '/kit.js';
const ONCE = new Set(['storm', 'ai', 'clock', 'rewrite']);   // doing these twice would show

export function openLine(path, { hear, state, ended }) {
  let ws, n = 0, tries = 0, room = null, dead = false, again; const wait = new Map();
  const up = () => ws?.readyState === 1, raw = o => ws.send(JSON.stringify(o));
  function connect() {
    clearTimeout(again); ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`);
    ws.onopen = () => { tries = 0; if (room) raw({ do: 'open', storm: room }); for (const [id, w] of wait) if (w.o.do !== 'open') raw({ ...w.o, n: id }); state(true); };
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.n !== undefined) { const w = wait.get(m.n); wait.delete(m.n); if (w) m.error ? w.no(new Error(t(m.error))) : w.ok(m.ok); return; } hear(m); };
    ws.onclose = e => { if (dead) return; state(false); for (const [id, w] of wait) if (ONCE.has(w.o.do)) { wait.delete(id); w.no(new Error(t('No connection'))); } if (e.code === 4401 || ++tries === 4) ended(); again = setTimeout(connect, Math.min(8000, 250 * 2 ** tries) * (.7 + Math.random() * .6)); };
  }
  addEventListener('online', () => { if (!up() && !dead) { tries = 0; connect(); } }); connect();
  return {
    up, /** Something that must arrive. */ send: (what, o = {}) => new Promise((ok, no) => { if (what === 'open') room = o.storm ?? null; const id = ++n, m = { do: what, ...o }; if (!up() && ONCE.has(what)) return no(new Error(t('No connection'))); wait.set(id, { o: m, ok, no }); if (up()) raw({ ...m, n: id }); }),
    /** Something that is only true right now. */ pass: (what, o = {}) => { if (up() && ws.bufferedAmount < 50_000) raw({ do: what, ...o }); }, close: () => { dead = true; clearTimeout(again); ws.close(); },
  };
}
