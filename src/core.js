/** The brainstorm: everyone adds ideas at the same time, builds on them, and backs the good ones. No web, no AI, no HTML in here. */
import { hash, need, openDb, text, token } from './db.js';
import { NUDGES } from './nudges.js';

export const HUES = 8;
export const span = ms => {
  const m = Math.max(0, ms) / 60_000, h = m / 60, d = h / 24;
  return m < 1 ? 'now' : h < 1 ? `${Math.floor(m)}m` : d < 1 ? `${Math.floor(h)}h` : d < 100 ? `${Math.floor(d)}d` : `${Math.round(d / 30.4)}mo`;
};
const words = s => new Set(s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length > 3).map(w => w.replace(/(ing|ed|s)$/, '')));
/** Did two people say the same thing? Compares words only, so it misses clever rephrasing. */
export const same = (a, b) => { const x = words(a), y = words(b), both = [...x].filter(w => y.has(w)).length; return both >= 2 && both / (x.size + y.size - both) >= .6; };
const median = l => { const s = [...l].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ID = /^[\w-]{12}$/;

export function createCore(db = openDb(), { now = Date.now, nudges = [], joinIn = true } = {}) {
  const { one, all, run, tx } = db, ears = new Set(), changed = (tbl, storm) => ears.forEach(f => f(tbl, storm)), extra = nudges.length ? nudges.map(String) : NUDGES;
  const touch = (s, seat) => {
    const last = one(`SELECT max(at) at FROM events WHERE storm=? AND seat IS ?`, s.id, seat?.id ?? null)?.at ?? 0;
    if (now() - last > 60_000) run(`INSERT INTO events VALUES(?,?,?)`, s.id, seat?.id ?? null, now());   // one spark a minute is plenty
    changed(s.tbl, s.id);
  };
  const person = seat => need(!seat.agent, 'That is for people', 403);

  /* ---- tables and seats ---- */
  const newTable = (name = null, owner = null) => { const id = token(); run(`INSERT INTO tables VALUES(?,?,?,?)`, id, name ? text(name, 60, 'The name') : null, owner, now()); return id; };
  const theTable = id => one(`SELECT * FROM tables WHERE id=?`, String(id));
  const nameTable = (seat, name) => { person(seat); run(`UPDATE tables SET name=? WHERE id=?`, String(name ?? '').trim() ? text(name, 60, 'The name') : null, seat.tbl); changed(seat.tbl); };
  const dropTable = id => { run(`DELETE FROM tables WHERE id=?`, id); changed(id); };
  const seatOf = (tbl, secret) => secret ? one(`SELECT * FROM seats WHERE tbl=? AND secret=?`, tbl, hash(secret)) : undefined;
  function sit(tbl, secret, name, { person: who = null, agent = null } = {}) {
    need(theTable(tbl), 'This table does not exist', 404); name = text(name, 40, 'Your name');
    const old = seatOf(tbl, secret);
    if (old) { if (old.name !== name) { run(`UPDATE seats SET name=? WHERE id=?`, name, old.id); changed(tbl); } return old.id; }
    const taken = all(`SELECT hue FROM seats WHERE tbl=?`, tbl).map(s => s.hue); need(taken.length < 300, 'This table is full');
    const often = h => taken.filter(t => t === h).length, hue = [...Array(HUES).keys()].sort((x, y) => often(x) - often(y) || x - y)[0], id = token(9);
    run(`INSERT INTO seats VALUES(?,?,?,?,0,?,?,?,?)`, id, tbl, who, agent, name, hue, hash(secret), now()); changed(tbl); return id;
  }
  /** Give each AI a seat. The first one is in, the others wait until somebody asks them to join. */
  const seatAgents = (tbl, agents) => agents.forEach((a, i) => { if (one(`SELECT 1 FROM seats WHERE tbl=? AND agent=?`, tbl, a.id)) return; const id = sit(tbl, `ai:${a.id}`, a.name, { agent: a.id }); if (i) run(`UPDATE seats SET away=1 WHERE id=?`, id); });
  const agent = (seat, id, on) => { person(seat); run(`UPDATE seats SET away=? WHERE id=? AND tbl=? AND agent IS NOT NULL`, on ? 0 : 1, String(id), seat.tbl); changed(seat.tbl); };
  const agents = tbl => all(`SELECT * FROM seats WHERE tbl=? AND agent IS NOT NULL ORDER BY created_at, rowid`, tbl);

  /* ---- the wall ---- */
  const get = (seat, id) => { const s = one(`SELECT * FROM storms WHERE id=? AND tbl=?`, String(id), seat.tbl); need(s, 'This brainstorm does not exist', 404); return s; };
  const open = (seat, id) => { const s = get(seat, id); need(s.step === 'open', 'This one is wrapped up'); return s; };
  const card = (s, id) => { const c = one(`SELECT * FROM cards WHERE id=? AND storm=?`, String(id ?? ''), s.id); need(c, 'That idea is gone', 404); return c; };
  function newStorm(seat, what) {
    person(seat); what = text(what, 200, 'The question'); need(one(`SELECT count(*) n FROM storms WHERE tbl=?`, seat.tbl).n < 2000, 'This table is full');
    const id = token(9); run(`INSERT INTO storms(id,tbl,text,joins,brief,created_at) VALUES(?,?,?,?,?,?)`, id, seat.tbl, what, joinIn ? 1 : 0, token(), now()); touch({ id, tbl: seat.tbl }, seat); return id;
  }
  const reword = (seat, id, what) => { const s = open(seat, id); person(seat); run(`UPDATE storms SET text=? WHERE id=?`, text(what, 200, 'The question'), id); touch(s, seat); };
  /** Add an idea, or build on one. Two people with the same idea: they become one. The page picks the id, so that sending twice does no harm. */
  const add = (seat, id, what, on = null, c = token(9)) => tx(() => {
    const s = open(seat, id); need(ID.test(c), 'That is not an id', 400); if (one(`SELECT 1 FROM cards WHERE id=? AND storm=? AND seat=?`, c, id, seat.id)) return { id: c, twice: false }; need(!one(`SELECT 1 FROM cards WHERE id=?`, c), 'That id is taken');
    what = text(what, 240, 'The idea'); need(one(`SELECT count(*) n FROM cards WHERE storm=?`, id).n < 500, 'This wall is full. Time to choose');
    let parent = on ? card(s, on) : null; if (parent?.parent) parent = card(s, parent.parent);
    const twin = parent ? null : all(`SELECT * FROM cards WHERE storm=? AND parent IS NULL AND seat IS NOT ?`, id, seat.id).find(x => same(x.text, what));
    if (twin && seat.agent) return { id: twin.id, twice: true };                       // an AI that repeats somebody adds nothing
    if (twin) { run(`UPDATE cards SET twice=1 WHERE id=?`, twin.id); run(`INSERT OR IGNORE INTO likes VALUES(?,?)`, twin.id, seat.id); parent = twin; }
    const known = twin && [...words(what)].every(w => words(twin.text).has(w));
    if (!known) run(`INSERT INTO cards(id,storm,seat,parent,text,at) VALUES(?,?,?,?,?,?)`, c, id, seat.id, parent?.id ?? null, what, now());
    if (!parent && !seat.agent) run(`INSERT INTO likes VALUES(?,?)`, c, seat.id);
    touch(s, seat); return { id: twin?.id ?? c, twice: !!twin };
  });
  const mine = (seat, c) => { need(c.seat === seat.id || one(`SELECT 1 FROM seats WHERE id=? AND agent IS NOT NULL`, c.seat ?? ''), 'That one is not yours', 403); return c; };   // anybody may tidy up after an AI
  const edit = (seat, id, c, what) => { const s = open(seat, id); mine(seat, card(s, c)); run(`UPDATE cards SET text=? WHERE id=?`, text(what, 240, 'The idea'), c); touch(s, seat); };
  const remove = (seat, id, c) => { const s = open(seat, id); mine(seat, card(s, c)); run(`DELETE FROM cards WHERE id=?`, c); touch(s, seat); };   // what others built on it stays, as ideas of their own
  /** Put one idea under another, or pull it out again. */
  const join = (seat, id, c, onto) => tx(() => {
    const s = open(seat, id), a = card(s, c); person(seat);
    if (!onto) run(`UPDATE cards SET parent=NULL, theme=(SELECT theme FROM cards WHERE id=?) WHERE id=?`, a.parent, a.id);
    else { let b = card(s, onto); if (b.parent) b = card(s, b.parent); need(a.id !== b.id, 'That is the same idea'); run(`UPDATE cards SET parent=? WHERE id=? OR parent=?`, b.id, a.id, a.id); run(`INSERT OR IGNORE INTO likes SELECT ?, seat FROM likes WHERE card=?`, b.id, a.id); run(`UPDATE cards SET twice=max(twice,?) WHERE id=?`, a.twice, b.id); }
    touch(s, seat);
  });
  const like = (seat, id, c, on) => { const s = open(seat, id); person(seat); need(!card(s, c).parent, 'Back the whole idea'); run(on ? `INSERT OR IGNORE INTO likes VALUES(?,?)` : `DELETE FROM likes WHERE card=? AND seat=?`, c, seat.id); touch(s, seat); };
  const pick = (seat, id, c, on) => { const s = open(seat, id); person(seat); need(!card(s, c).parent, 'Choose the whole idea'); run(`UPDATE cards SET picked=? WHERE id=?`, on ? 1 : 0, c); touch(s, seat); };
  /** Themes: a heading above ideas that belong together. No name takes them off again. */
  const group = (seat, id, name, cards) => tx(() => { const s = open(seat, id); name = name ? text(name, 40, 'The heading') : null; cards.forEach(c => run(`UPDATE cards SET theme=? WHERE id=? AND storm=?`, name, String(c), id)); touch(s, seat); });
  const ungroup = (seat, id) => { const s = open(seat, id); person(seat); run(`UPDATE cards SET theme=NULL WHERE storm=?`, id); touch(s, seat); };
  const nudge = (seat, id, what) => { const s = open(seat, id), rest = extra.filter(n => n !== s.nudge); run(`UPDATE storms SET nudge=? WHERE id=?`, what === null ? null : what ? text(what, 200, 'The question') : rest[Math.floor(Math.random() * rest.length)] ?? null, id); touch(s, seat); };
  const joins = (seat, id, on) => { const s = open(seat, id); person(seat); run(`UPDATE storms SET joins=? WHERE id=?`, on ? 1 : 0, id); changed(s.tbl, id); };
  const timer = (seat, id, minutes) => { const s = open(seat, id); person(seat); run(`UPDATE storms SET timer=? WHERE id=?`, minutes > 0 ? now() + Math.min(60, Number(minutes)) * 60_000 : null, id); changed(s.tbl, id); };

  /* ---- the plan: what we mean, in words, until everybody is in ---- */
  const plan = (seat, id, what) => tx(() => { const s = get(seat, id); need(s.step !== 'open' && s.step !== 'gone', 'Choose first'); what = String(what ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000); if (what === (s.plan ?? '')) return; run(`UPDATE storms SET plan=? WHERE id=?`, what || null, id); run(`DELETE FROM agreed WHERE storm=?`, id); touch(s, seat); });
  const agree = (seat, id, on) => { const s = get(seat, id); person(seat); need(s.step === 'ready' || s.step === 'build', 'Choose first'); run(on ? `INSERT OR IGNORE INTO agreed VALUES(?,?)` : `DELETE FROM agreed WHERE storm=? AND seat=?`, id, seat.id); touch(s, seat); };
  const issue = (id, link) => { run(`UPDATE storms SET issue=? WHERE id=?`, link, id); const s = one(`SELECT * FROM storms WHERE id=?`, id); if (s) changed(s.tbl, id); };

  /* ---- the clock: it started with the question ---- */
  function step(s, to, seat) {
    const t = now(), at = (...l) => need(l.includes(s.step), 'The table has already moved on'), move = (x, sql = '') => { run(`UPDATE storms SET step=?${sql} WHERE id=?`, x, s.id); s.step = x; };
    if (to === 'ready') { at('open'); need(one(`SELECT 1 FROM cards WHERE storm=? AND picked=1 AND parent IS NULL`, s.id), 'Choose at least one idea'); move('ready', `, ready_at=${t}, plan=NULL, timer=NULL`); run(`DELETE FROM agreed WHERE storm=?`, s.id); }
    else if (to === 'build') { if (s.step === 'build') return; at('ready'); move('build', `, start_at=${t}`); }
    else if (to === 'live') { if (s.step === 'live') return; at('ready', 'build'); move('live', `, start_at=coalesce(start_at,ready_at), live_at=${t}`); }
    else if (to === 'gone') { at('open', 'ready', 'build'); run(`UPDATE storms SET was=step WHERE id=?`, s.id); move('gone'); }
    else if (to === 'back') { at('ready', 'build', 'live', 'gone'); if (s.step === 'live') move('build', ', live_at=NULL'); else if (s.step === 'build') move('ready', ', start_at=NULL'); else if (s.step === 'ready') move('open', ', ready_at=NULL'); else move(s.was); }
    else need(false, 'Unknown step', 400);
    touch(s, seat); return s;
  }
  const clock = (seat, id, to) => { person(seat); return tx(() => step(get(seat, id), to, seat)); };
  /** Whoever has the brief may say that it started, and that it is live. Nothing else. */
  const report = (brief, to) => tx(() => { const s = one(`SELECT * FROM storms WHERE brief=?`, String(brief)); need(s, 'This brief does not exist', 404); need(to === 'build' || to === 'live', 'Unknown step', 400); return step(s, to, null); });
  /** Old brainstorms that nobody works on any more go away by themselves, when the host wants that. */
  const forget = days => { if (!days) return 0; const before = now() - days * 86_400_000, old = all(`SELECT id, tbl FROM storms s WHERE max(created_at, coalesce(live_at,0), coalesce((SELECT max(at) FROM events WHERE storm=s.id),0)) < ?`, before); old.forEach(s => { run(`DELETE FROM storms WHERE id=?`, s.id); changed(s.tbl, s.id); }); return old.length; };

  /* ---- what people see ---- */
  const wall = id => {
    const cards = all(`SELECT * FROM cards WHERE storm=? ORDER BY at, rowid`, id), back = Map.groupBy(all(`SELECT l.* FROM likes l JOIN cards c ON c.id=l.card WHERE c.storm=?`, id), l => l.card), kids = Map.groupBy(cards.filter(c => c.parent), c => c.parent);
    return cards.filter(c => !c.parent).map(c => ({ id: c.id, text: c.text, by: c.seat, theme: c.theme, twice: !!c.twice, picked: !!c.picked, likes: (back.get(c.id) ?? []).map(l => l.seat), kids: (kids.get(c.id) ?? []).map(k => ({ id: k.id, text: k.text, by: k.seat })) }));
  };
  const times = s => ({ created: s.created_at, ready: s.ready_at, start: s.start_at, live: s.live_at });
  const sparks = id => all(`SELECT e.at, coalesce(s.hue,-1) hue FROM events e LEFT JOIN seats s ON s.id=e.seat WHERE e.storm=? ORDER BY e.at DESC LIMIT 200`, id).map(e => ({ ...e }));
  const face = (s, awake) => ({ id: s.id, name: s.name, hue: s.hue, agent: !!s.agent, awake: s.agent ? !s.away : awake.has(s.id) });
  function table(tbl, awake = new Set()) {
    const t = theTable(tbl), list = all(`SELECT s.*, (SELECT count(*) FROM cards WHERE storm=s.id) n FROM storms s WHERE tbl=? ORDER BY (step='gone'), (step='live'), created_at DESC LIMIT 200`, tbl), live = list.filter(s => s.step === 'live');
    return { name: t.name, seats: all(`SELECT * FROM seats WHERE tbl=? ORDER BY (agent IS NOT NULL), created_at, rowid`, tbl).map(s => face(s, awake)), storms: list.map(s => ({ id: s.id, text: s.text, step: s.step, ...times(s), sparks: sparks(s.id), count: s.n })),
      lead: live.length ? { count: live.length, total: median(live.map(s => s.live_at - s.created_at)), before: median(live.map(s => s.start_at - s.created_at)) } : null };
  }
  const arrive = (seat, id) => { const s = get(seat, id); if (run(`INSERT OR IGNORE INTO here VALUES(?,?)`, id, seat.id).changes) changed(s.tbl, id); return s; };
  /** One brainstorm: `meta` for everything around the wall, `cards` for the wall. The same for everybody. */
  function view(id, awake = new Set()) {
    const s = one(`SELECT * FROM storms WHERE id=?`, id); if (!s) return null;
    const seats = all(`SELECT * FROM seats s WHERE tbl=? AND (agent IS NOT NULL OR EXISTS(SELECT 1 FROM here h WHERE h.storm=? AND h.seat=s.id)) ORDER BY (agent IS NOT NULL), created_at, rowid`, s.tbl, id);
    return { cards: wall(id), meta: { id, text: s.text, step: s.step, nudge: s.nudge, joins: !!s.joins, timer: s.timer, plan: s.plan, issue: s.issue, agreed: all(`SELECT seat FROM agreed WHERE storm=?`, id).map(a => a.seat), ...times(s), sparks: s.step === 'open' ? [] : sparks(id), seats: seats.map(x => face(x, awake)) } };
  }
  const whole = s => ({ ...s, cards: wall(s.id), names: Object.fromEntries(all(`SELECT id, name FROM seats WHERE tbl=?`, s.tbl).map(x => [x.id, x.name])) });
  const byBrief = brief => { const s = one(`SELECT * FROM storms WHERE brief=?`, String(brief)); need(s, 'This brief does not exist', 404); return whole(s); };
  const everything = tbl => ({ ...theTable(tbl), storms: all(`SELECT * FROM storms WHERE tbl=? ORDER BY created_at`, tbl).map(s => { const { names, ...w } = whole(s), n = id => names[id] ?? null; return { question: w.text, step: w.step, created: w.created_at, ready: w.ready_at, started: w.start_at, live: w.live_at, plan: w.plan, issue: w.issue, ideas: w.cards.map(c => ({ text: c.text, by: n(c.by), theme: c.theme, chosen: c.picked, twice: c.twice, backedBy: c.likes.map(n), and: c.kids.map(k => ({ text: k.text, by: n(k.by) })) })) }; }) });
  return { db, newTable, theTable, nameTable, dropTable, seatOf, sit, seatAgents, agent, agents, get, newStorm, reword, add, edit, remove, join, like, pick, group, ungroup, nudge, joins, timer, plan, agree, issue, clock, report, forget, wall, table, arrive, view, byBrief, everything, changed,
    onChange: f => { ears.add(f); return () => ears.delete(f); } };
}
