/**
 * Everything that happens at once. One line per browser; what one person does, the others see within the same blink.
 *
 *   kept      cards, backing, choices: changed in the core, then sent as the difference with what everybody already has
 *   passing   letters while somebody types, where they point, what they drag, what the AI is writing: sent on, never stored
 */
import { randomUUID } from 'node:crypto';
import { need, Oops, token } from './db.js';
import { HELP, planRequest, request } from './words.js';

const QUIET = 7_000, ID = /^[\w-]{12}$/, clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
const tidy = s => s.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').replace(/^["“”']+|["“”']+$/g, '').replace(/\*\*/g, '').trim();

/** Keeps the host's own details off the wall, also when somebody asks for them in a clever way. */
export function guard(secrets) {
  const flat = s => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, ''), bad = secrets.flatMap(s => { const a = flat(s), b = flat(s.split('@')[0]); return [a, b, [...a].reverse().join(''), [...b].reverse().join('')]; }).filter(s => s.length > 4);
  return line => { const f = flat(line); return !bad.some(b => f.includes(b)); };
}

export function createLive({ core, agents, aiPerHour = 200, audit = () => {}, onReady = () => {}, quiet = QUIET, log = console.error }) {
  const lines = new Map(), rooms = new Map(), used = new Map(), dirty = new Set(), lists = new Set();   // table -> connections, storm -> room
  const at = tbl => lines.get(tbl) ?? new Set(), awake = tbl => new Set([...at(tbl)].map(c => c.seat.id)), engine = seat => agents.find(a => a.id === seat.agent);
  const send = (c, o) => c.line.send(JSON.stringify(o)), all = (r, o, not) => { const s = JSON.stringify(o); for (const c of r.who) if (c !== not) c.line.send(s); };

  /* ---- the difference: every browser in a room always has the same wall, so everybody gets the same change ---- */
  const cards = v => new Map(v.cards.map(c => [c.id, JSON.stringify(c)]));
  function flush(id) {
    const r = rooms.get(id); if (!r) return; const v = core.view(id, awake(r.tbl)); if (!v) { all(r, { storm: id, gone: true }); return; }
    const next = cards(v), meta = JSON.stringify(v.meta), order = [...next.keys()].join(), o = { storm: id };
    if (meta !== r.meta) o.meta = v.meta; const set = v.cards.filter(c => next.get(c.id) !== r.cards.get(c.id)); if (set.length) o.set = set; if (order !== r.order) o.order = [...next.keys()];
    r.cards = next; r.meta = meta; r.order = order; for (const k of r.drafts.keys()) if (next.has(k) || v.cards.some(c => c.kids.some(x => x.id === k))) r.drafts.delete(k);
    if (o.meta || o.set || o.order) all(r, o);
  }
  const later = id => { if (!dirty.has(id)) { dirty.add(id); setImmediate(() => { dirty.delete(id); try { flush(id); } catch (e) { log(e); } }); } };
  const listing = tbl => { if (lists.has(tbl)) return; lists.add(tbl); setTimeout(() => { lists.delete(tbl); const who = [...at(tbl)].filter(c => !c.room); if (!who.length) return; if (!core.theTable(tbl)) return who.forEach(c => send(c, { gone: true })); const t = JSON.stringify({ now: Date.now(), table: core.table(tbl, awake(tbl)) }); who.forEach(c => c.line.send(t)); }, 60).unref(); };
  const stop = core.onChange((tbl, storm) => { if (storm) later(storm); else for (const [id, r] of rooms) if (r.tbl === tbl) later(id); listing(tbl); });

  /* ---- coming and going ---- */
  function enter(c, id) {
    leave(c); const s = core.arrive(c.seat, id), v = core.view(id, awake(c.seat.tbl));
    const r = rooms.get(id) ?? rooms.set(id, { id, tbl: s.tbl, who: new Set(), cards: cards(v), meta: JSON.stringify(v.meta), order: v.cards.map(x => x.id).join(), drafts: new Map(), held: new Map(), runs: new Map(), fresh: 0, timer: null }).get(id);
    flush(id); const now = core.view(id, awake(c.seat.tbl)); r.who.add(c); c.room = r; core.agents(s.tbl).filter(a => !a.away).forEach(a => engine(a)?.warm());
    send(c, { storm: id, now: Date.now(), full: true, me: c.seat.id, meta: now.meta, set: now.cards, order: now.cards.map(x => x.id), drafts: [...r.drafts.values()], held: [...r.held], busy: busy(r), link: `${c.home}/t/${s.tbl}/${id}`, brief: `${c.home}/b/${s.brief}` });
  }
  function leave(c) {
    const r = c.room; if (!r) return; r.who.delete(c); c.room = null; const still = [...r.who].some(x => x.seat.id === c.seat.id);
    if (!still) { for (const [k, d] of r.drafts) if (d.seat === c.seat.id) { r.drafts.delete(k); all(r, { draft: { id: k, seat: c.seat.id, gone: true } }); } r.held.delete(c.seat.id); all(r, { left: c.seat.id }); }
    if (!r.who.size) { clearTimeout(r.timer); r.runs.forEach(x => x.stop.abort()); rooms.delete(r.id); }
  }
  /** A browser is on the line. `home` is the address it should hand out. */
  function connect(line, seat, home, valid = () => true) {
    const c = { line, seat, home, valid, room: null, budget: 200, at: Date.now() }, set = lines.get(seat.tbl) ?? lines.set(seat.tbl, new Set()).get(seat.tbl), fresh = !awake(seat.tbl).has(seat.id); set.add(c);
    send(c, { now: Date.now(), me: seat.id, link: `${home}/t/${seat.tbl}`, table: core.table(seat.tbl, awake(seat.tbl)) }); if (fresh) core.changed(seat.tbl);
    return { c, hear: raw => hear(c, raw), bye: () => { leave(c); set.delete(c); if (!set.size) lines.delete(seat.tbl); setTimeout(() => { if (!awake(seat.tbl).has(seat.id)) core.changed(seat.tbl); }, 2500).unref(); } };
  }

  /* ---- what people do ---- */
  const passing = {
    draft(c, r, m) {   // letters, as they come
      if (!ID.test(m.id)) return; const text = clip(m.text, 240); clearTimeout(r.timer);
      if (!text) { if (r.drafts.delete(m.id)) all(r, { draft: { id: m.id, seat: c.seat.id, gone: true } }, c); return; }
      const old = r.drafts.get(m.id); if (old && old.seat !== c.seat.id) return; for (const [k, d] of r.drafts) if (d.seat === c.seat.id && k !== m.id) { r.drafts.delete(k); all(r, { draft: { id: k, seat: c.seat.id, gone: true } }, c); }
      const d = { id: m.id, seat: c.seat.id, text, on: ID.test(m.on) ? m.on : null }; r.drafts.set(m.id, d); all(r, { draft: d }, c);
    },
    at(c, r, m) { if (Number.isFinite(m.x) && Number.isFinite(m.y)) all(r, { at: [c.seat.id, ID.test(m.card) ? m.card : null, Math.round(m.x * 1e3) / 1e3, Math.round(m.y * 1e3) / 1e3] }, c); },
    hold(c, r, m) { if (ID.test(m.card)) r.held.set(c.seat.id, m.card); else r.held.delete(c.seat.id); all(r, { hold: [c.seat.id, ID.test(m.card) ? m.card : null, ID.test(m.over) ? m.over : null] }, c); },
    pen(c, r, m) { all(r, { pen: { what: 'plan', seat: c.seat.id, text: String(m.text ?? '').slice(0, 4000) } }, c); },
  };
  const lasting = {
    open(c, m) { if (m.storm) enter(c, String(m.storm)); else { leave(c); send(c, { now: Date.now(), table: core.table(c.seat.tbl, awake(c.seat.tbl)) }); } },
    storm: (c, m) => ({ id: core.newStorm(c.seat, m.text) }), table: (c, m) => core.nameTable(c.seat, m.name), agent: (c, m) => core.agent(c.seat, m.seat, m.on === true),
    add(c, m, s) { const r = core.add(c.seat, s, m.text, m.on ?? null, m.id); drop(c, m.id, r.twice); if (r.twice) all(c.room, { shout: r.id }); fresh(c.room); return r; },
    edit: (c, m, s) => { core.edit(c.seat, s, m.card, m.text); drop(c, m.id, true); }, reword: (c, m, s) => core.reword(c.seat, s, m.text), remove: (c, m, s) => core.remove(c.seat, s, m.card), join: (c, m, s) => core.join(c.seat, s, m.card, m.onto ?? null),
    like: (c, m, s) => core.like(c.seat, s, m.card, m.on === true), pick: (c, m, s) => core.pick(c.seat, s, m.card, m.on === true), theme: (c, m, s) => core.group(c.seat, s, m.name, [m.card]), ungroup: (c, m, s) => core.ungroup(c.seat, s),
    nudge: (c, m, s) => core.nudge(c.seat, s, m.on === false ? null : undefined), joins: (c, m, s) => core.joins(c.seat, s, m.on === true), timer: (c, m, s) => core.timer(c.seat, s, Number(m.minutes) || 0),
    plan: (c, m, s) => core.plan(c.seat, s, m.text), agree: (c, m, s) => core.agree(c.seat, s, m.on === true),
    clock(c, m, s) { const x = core.clock(c.seat, s, String(m.to)); audit('clock', c.seat, `${x.step}: ${x.text}`); if (m.to === 'ready') { c.room.runs.forEach(r => r.stop.abort()); writePlan(c.room); } if (m.to === 'ready' || m.to === 'live') onReady(core.byBrief(x.brief), m.to, c.home); },
    ai: (c, m, s) => help(c.room, c.seat, String(m.kind), m), hush: c => { c.room.runs.forEach(r => r.stop.abort()); }, rewrite: (c, m, s) => { core.get(c.seat, s); writePlan(c.room); },
  };
  const FREE = new Set(['open', 'storm', 'table', 'agent']);
  const drop = (c, id, tell) => { if (c.room?.drafts.delete(id) && tell) all(c.room, { draft: { id, seat: c.seat.id, gone: true } }, c); };
  function hear(c, raw) {
    const t = Date.now(); c.budget = Math.min(200, c.budget + (t - c.at) * .08); c.at = t; if (--c.budget < -400) return c.line.close(1008);
    let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
    if (Object.hasOwn(passing, m.do)) { if (c.room && c.budget > 0) passing[m.do](c, c.room, m); return; }
    if (!Object.hasOwn(lasting, m.do)) return send(c, { n: m.n, error: 'Unknown' });
    try { need(c.budget > 0, 'A bit slower', 429); if (!FREE.has(m.do)) need(c.room, 'Open a brainstorm first'); send(c, { n: m.n, ok: lasting[m.do](c, m, c.room?.id) ?? {} }); }
    catch (e) { if (!(e instanceof Oops)) log(e); send(c, { n: m.n, error: e instanceof Oops ? e.message : 'Something broke on our side' }); }
  }

  /* ---- the AI at the table ---- */
  const busy = r => [...r.runs.values()].map(x => ({ seat: x.seat.id, kind: x.kind, on: x.on })), tellBusy = r => all(r, { busy: busy(r) });
  const allow = tbl => { const h = Math.floor(Date.now() / 3_600_000), u = used.get(tbl); if (u?.h !== h) used.set(tbl, { h, n: 0 }); const x = used.get(tbl); need(x.n < aiPerHour, 'The AI needs a break. Try again in an hour', 429); x.n++; };
  /** The agents that are in. Asking for ideas goes to all of them; the rest is work for one. */
  const present = r => core.agents(r.tbl).filter(a => !a.away && engine(a));
  function help(r, seat, kind, { card = null, text = '' } = {}) {
    need(Object.hasOwn(HELP, kind) && kind !== 'join', 'Unknown', 400); const s = core.get(seat, r.id); need(s.step === 'open', 'This one is wrapped up');
    const here = present(r); need(here.length, 'No AI at the table'); need(!(['gap', 'sort'].includes(kind) && [...r.runs.values()].some(x => x.kind === kind)), 'It is already on it');
    const team = ['more', 'flip', 'ask', 'and'].includes(kind) ? here : [here[Math.floor(Math.random() * here.length)]], free = team.filter(a => ![...r.runs.values()].some(x => x.seat.id === a.id && x.kind === kind && x.on === card)); need(free.length && r.runs.size < 8, 'It is already on it'); if (kind === 'ask') need(clip(text, 240).trim(), 'Ask something');
    allow(r.tbl); free.forEach(a => run(r, a, kind, { on: card, text: clip(text, 240), by: seat.id }));
  }
  /** One answer: letters go out as they come, and each finished line becomes something on the wall. */
  async function run(r, seat, kind, { on = null, text = '', by = null } = {}) {
    const id = randomUUID(), stop = new AbortController(), a = engine(seat), job = HELP[kind], x = { seat, kind, on, stop }; r.runs.set(id, x); tellBusy(r); const late = setTimeout(() => stop.abort(), 90_000);
    const wall = core.wall(r.id), s = core.view(r.id).meta, card = on ? wall.find(c => c.id === on) : null; let buf = '', made = 0, key = token(9), shown = '';
    const passes = guard(await a.secrets()), wipe = () => { if (shown) { r.drafts.delete(key); all(r, { draft: { id: key, seat: seat.id, gone: true } }); } shown = ''; key = token(9); };
    const place = l => { const m = kind === 'join' && /^\s*(\d+)\s*:\s*(.*)$/.exec(l); return m ? { t: tidy(m[2]), on: wall[m[1] - 1]?.id ?? null } : { t: tidy(l), on: job.out === 'kids' ? on : null }; };
    const part = l => { if (job.out === 'groups' || made >= job.max || (kind === 'join' && /^\s*\d*\s*:?\s*$/.test(l)) || !passes(l)) return; const p = place(l), t = clip(p.t, 240); if (!t || t === shown) return; shown = t; if (job.out === 'nudge') return all(r, { pen: { what: 'nudge', seat: seat.id, text: t } }); const d = { id: key, seat: seat.id, text: t, on: p.on }; r.drafts.set(key, d); all(r, { draft: d }); };
    const whole = l => {
      if (!l.trim() || made >= job.max || !passes(l)) return wipe(); made++;
      if (job.out === 'groups') { const m = /^\s*(.+?)\s*:\s*([\d,\s]+)\.?\s*$/.exec(l); if (m) { const ids = m[2].split(',').map(n => wall[parseInt(n, 10) - 1]?.id).filter(Boolean); if (ids.length) core.group(seat, r.id, tidy(m[1]).slice(0, 40), ids); } return; }
      const p = place(l), t = clip(p.t, 240).trim(); if (!t) return wipe(); if (job.out === 'nudge') return core.nudge(seat, r.id, t.slice(0, 200));
      const c = core.add(seat, r.id, t, p.on, key); if (c.twice) { wipe(); return; } r.drafts.delete(key); shown = ''; key = token(9);
    };
    try {
      need(!on || card, 'That idea is gone', 404); await a.run(request(kind, s, wall, { card, text }), t => { if (stop.signal.aborted) return; buf += t; let i; while ((i = buf.indexOf('\n')) >= 0) { whole(buf.slice(0, i)); buf = buf.slice(i + 1); } if (buf) part(buf); }, stop.signal);
      if (!stop.signal.aborted && buf.trim()) whole(buf);
    } catch (e) { if (!(e instanceof Oops)) log(`${a.name}: ${e.message}`); tellWhy(r, by, e instanceof Oops ? e.message : `${a.name} did not answer`); }
    finally { clearTimeout(late); wipe(); if (job.out === 'nudge') all(r, { pen: { what: 'nudge', seat: seat.id, gone: true } }); r.runs.delete(id); tellBusy(r); }
  }
  const tellWhy = (r, by, message) => { for (const c of r.who) if (!by || c.seat.id === by) send(c, { oops: message }); };
  /** The table went quiet after people added something: the AI says one thing by itself. */
  function fresh(r) {
    r.fresh++; clearTimeout(r.timer); r.timer = setTimeout(() => {
      const v = core.view(r.id), here = present(r); if (!v || !v.meta.joins || v.meta.step !== 'open' || !here.length || r.runs.size || r.fresh < 2 || v.cards.length < 3 || [...r.drafts.values()].length) return;
      try { allow(r.tbl); } catch { return; } r.fresh = 0; run(r, here[Math.floor(Math.random() * here.length)], 'join');
    }, quiet); r.timer.unref();
  }
  /** What did we agree on? One AI writes it down while everybody watches; people change it until they are all in. */
  async function writePlan(r) {
    const seat = present(r)[0]; if (!seat || [...r.runs.values()].some(x => x.kind === 'plan')) return; const a = engine(seat), id = randomUUID(), stop = new AbortController(), late = setTimeout(() => stop.abort(), 90_000); r.runs.set(id, { seat, kind: 'plan', on: null, stop }); tellBusy(r); let buf = '';
    try { allow(r.tbl); const s = core.view(r.id), passes = guard(await a.secrets()); await a.run(planRequest(s.meta, s.cards), t => { if (stop.signal.aborted) return; buf = (buf + t).slice(0, 4000); if (passes(buf)) all(r, { pen: { what: 'plan', seat: seat.id, text: buf.trimStart() } }); }, stop.signal);
      if (!stop.signal.aborted && buf.trim() && passes(buf)) core.plan(seat, r.id, buf); }
    catch (e) { if (!(e instanceof Oops)) { log(`${a.name}: ${e.message}`); tellWhy(r, null, `${a.name} did not answer`); } }
    finally { clearTimeout(late); r.runs.delete(id); all(r, { pen: { what: 'plan', seat: seat.id, gone: true } }); tellBusy(r); }
  }

  /** Lines that went silent are closed, and so are people whose session has ended. */
  function beat() { for (const set of lines.values()) for (const c of set) { if (!c.valid()) c.line.close(4401); else if (Date.now() - c.line.heard > 60_000) c.line.close(1001); else c.line.ping(); } }
  const kick = f => { for (const set of lines.values()) for (const c of set) if (f(c)) c.line.close(4401); };
  const count = () => ({ tables: lines.size, rooms: rooms.size, people: [...lines.values()].reduce((n, s) => n + s.size, 0), writing: [...rooms.values()].reduce((n, r) => n + r.runs.size, 0) });
  return { connect, beat, kick, count, awake, size: tbl => at(tbl).size, close: () => { stop(); for (const r of rooms.values()) { clearTimeout(r.timer); r.runs.forEach(x => x.stop.abort()); } for (const set of lines.values()) for (const c of set) c.line.close(1001); agents.forEach(a => a.close()); } };
}
