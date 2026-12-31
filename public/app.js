/** The table and the wall. The server says what changed, this page shows it, and what you do shows at once. */
import { call, code, face, field, h, logo, mark, newId, span, store, t, toast } from '/kit.js';
import { openLine } from '/line.js';
import { air, card, carry, crew, draft, flow, light, planOf, strip, together, write } from '/wall.js';
import { qr } from '/qr.js';

const app = document.getElementById('app'), T = location.pathname.split('/')[2], mouse = matchMedia('(hover:hover)').matches, now = () => Date.now() + skew;
let line, skew = 0, list = null, W = null, id = location.pathname.split('/')[3] ?? '', view = {}, choosing = false, on = null, editing = null, mine = null, due = 0, links = { link: location.href };
const oops = e => toast(e.message), send = (what, o) => line.send(what, o).catch(e => { oops(e); line.send('open', { storm: id || null }).catch(() => {}); });
const set = (k, v) => { document.body.classList.toggle(k, !!v); };

/* ---- getting around ---- */
function go(to, back) { if (!back) history.pushState(null, '', `/t/${T}${to ? `/${to}` : ''}`); scrollTo(0, 0); id = to; W = null; choosing = false; on = editing = mine = null; view = {}; app.replaceChildren(); document.body.className = document.body.classList.contains('off') ? 'off' : ''; line.send('open', { storm: id || null }).catch(e => { oops(e); if (id) go(''); }); }
addEventListener('popstate', () => { if (line) go(location.pathname.split('/')[3] ?? '', true); });
const link = (to, cls, ...kids) => h(`a${cls}`, { href: `/t/${T}${to ? `/${to}` : ''}`, onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(to); } }, ...kids);
const nothing = (title, a) => { set('storming', false); app.replaceChildren(h('header.top', {}, logo()), h('section.empty', {}, h('h1', {}, title), a)); };

async function begin() {
  try { await call('GET', `t/${T}`); } catch (e) {
    if (e.login) return void (location.href = `/login?next=${encodeURIComponent(location.pathname)}`); if (e.status === 401) return hello(); if (e.status === 404) return nothing(t('Nothing here.'), h('a.btn', { href: '/' }, t('Start a new one'))); oops(e); return setTimeout(begin, 2000);
  }
  store.set('wonderwall', T); if (line) return; line = openLine(`/api/t/${T}/live`, { hear, state: up => set('off', !up), ended: () => begin() });
  let first = null; try { first = sessionStorage.getItem('wonderwall-q'); sessionStorage.removeItem('wonderwall-q'); } catch { /* private window */ }
  if (first && !id) setTimeout(() => line.send('storm', { text: first }).then(r => go(r.id)).catch(oops), line.up() ? 0 : 400); else line.send('open', { storm: id || null }).catch(e => { oops(e); if (id) go(''); });
}
function hello() {
  const f = field(t('Your name'), 40, async name => { try { await call('POST', `t/${T}/sit`, { name }); store.set('wonderwall-name', name); app.replaceChildren(); begin(); } catch (e) { oops(e); } }, { value: store.get('wonderwall-name') ?? '', key: 'go' });
  app.replaceChildren(h('header.top', {}, logo()), h('section.hello', {}, h('div.meet', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), f)); f.querySelector('input').focus();
}

/* ---- what the server says ---- */
function hear(m) {
  if (m.now) skew = m.now - Date.now(); if (m.link) links = { link: m.link, brief: m.brief ?? links.brief };
  if (m.oops) return toast(t(m.oops)); if (m.gone && !m.storm) return nothing(t('This table is gone.'), h('a.btn', { href: '/' }, t('Start a new one')));
  if (m.table) { list = { ...m.table, me: m.me ?? list?.me }; if (!id) paint(); return; }
  if (m.storm) {
    if (m.storm !== id) return; if (m.gone) { toast(t('This one is gone')); return go(''); }
    if (m.full) W = { me: m.me, meta: m.meta, cards: new Map(m.set.map(c => [c.id, c])), order: m.order, drafts: new Map(m.drafts.map(d => [d.id, d])), busy: m.busy, pen: {} };
    else if (W) { if (m.meta) { if (m.meta.plan !== W.meta.plan) delete W.pen.plan; if (m.meta.nudge !== W.meta.nudge) delete W.pen.nudge; W.meta = m.meta; } for (const c of m.set ?? []) W.cards.set(c.id, c); if (m.order) { W.order = m.order; for (const k of W.cards.keys()) if (!m.order.includes(k)) W.cards.delete(k); } for (const c of m.set ?? []) for (const k of [c.id, ...c.kids.map(x => x.id)]) W.drafts.delete(k); }
    if (m.full) { paint(true); m.held.forEach(([s, c]) => view.air?.hold(s, c)); } else paint(); return;
  }
  if (!W) return;
  if (m.draft) { const d = m.draft; if (d.gone) W.drafts.delete(d.id); else { for (const [k, x] of W.drafts) if (x.seat === d.seat && k !== d.id && !seat(d.seat)?.agent) W.drafts.delete(k); W.drafts.set(d.id, d); } paint(); }
  else if (m.at) view.air?.move(...m.at); else if (m.hold) view.air?.hold(...m.hold); else if (m.left) view.air?.drop(m.left);
  else if (m.busy) { W.busy = m.busy; paint(); } else if (m.pen) { if (m.pen.gone) { if (m.pen.what === 'nudge') delete W.pen.nudge; else delete W.pen.plan; } else W.pen[m.pen.what] = m.pen; paint(); } else if (m.shout) shout();
}
const paint = first => { if (first) { cancelAnimationFrame(due); due = 0; return draw(); } if (!due) due = requestAnimationFrame(() => { due = 0; draw(); }); };
const seat = s => W?.meta.seats.find(x => x.id === s), all = () => ({ ...W.meta, me: W.me, cards: W.order.map(k => W.cards.get(k)).filter(Boolean) });
function draw() { if (!id) return list && table(list); if (!W) return; const d = all(); document.title = `${d.text} · ${face.name}`; set('storming', d.step === 'open'); d.step === 'open' ? storm(d) : done(d); }

const people = d => h('button.people', { type: 'button', onclick: invite, 'aria-label': `${t('Invite')}. ${d.seats.map(s => s.name).join(', ')}` }, d.seats.filter(s => s.awake).slice(0, 8).map(light), h('b', {}, '+'));
const top = (d, ...right) => h('header.top', {}, link('', '.logo', mark(), face.name), ...right, people(d));

/* ---- the table: every brainstorm, and how long ago the question came up ---- */
const STATE = { open: 'brainstorm', ready: 'ready', build: 'building', live: 'live', gone: 'let go' };
function table(d) {
  document.title = d.name ?? face.name; const some = d.storms.filter(i => i.step !== 'gone'), gone = d.storms.filter(i => i.step === 'gone'), max = Math.max(36e5, ...some.map(i => (i.live ?? now()) - i.created));
  const row = i => link(i.id, `.row.${i.step}`, h('div.say', {}, h('b', {}, i.text), h('span', {}, i.step === 'open' ? t(i.count === 1 ? '% idea' : '% ideas', i.count) : t(STATE[i.step])), h('time', {}, span((i.live ?? now()) - i.created))), i.step === 'gone' ? null : strip(i, now(), max));
  if (!view.new?.isConnected) { view = { new: h('div.new', {}, field(t('What do we need ideas for?'), 200, (v, i) => line.send('storm', { text: v }).then(r => { i.value = ''; go(r.id); }).catch(oops), { key: 'go' })), top: h('div'), rest: h('div') }; app.replaceChildren(view.top, view.new, view.rest); if (mouse) view.new.querySelector('input').focus({ preventScroll: true }); }
  view.top.replaceChildren(top(d, d.name ? h('span.place', {}, d.name) : null)); const open = view.rest.querySelector('details')?.open;
  view.rest.replaceChildren(...[d.lead ? h('section.lead', { 'aria-label': t('From idea to live') }, h('div.huge', {}, span(d.lead.total)), h('div', {}, h('div.bar', { 'aria-hidden': 'true' }, h('i', { style: { 'flex-grow': d.lead.before } }), h('i.b', { style: { 'flex-grow': Math.max(d.lead.total - d.lead.before, d.lead.total * .02) } })), h('div.key', {}, h('span', {}, h('b', {}, span(d.lead.before)), ` ${t('from idea to building')}`), h('span', {}, h('b', {}, span(d.lead.total - d.lead.before)), ` ${t('building')}`)))) : null,
    h('nav.rows', { 'aria-label': t('Brainstorms') }, some.map(row)), gone.length ? h('details.gone', { open }, h('summary', {}, t('% let go', gone.length)), gone.map(row)) : null].filter(Boolean));
}

/* ---- the wall ---- */
const mend = (c, f) => { const x = structuredClone(W.cards.get(c)); f(x); W.cards.set(c, x); paint(); };   // show it now, the server confirms it a blink later
const acts = {
  like: (c, yes) => { mend(c.id, x => { x.likes = yes ? [...x.likes, W.me] : x.likes.filter(s => s !== W.me); }); send('like', { card: c.id, on: yes }); }, pick: c => { mend(c.id, x => { x.picked = !x.picked; }); send('pick', { card: c.id, on: !c.picked }); },
  remove: c => { if (W.cards.has(c.id)) { W.cards.delete(c.id); paint(); } send('remove', { card: c.id }); }, and: c => aim(c.id, null), edit: c => aim(null, c), ai: c => ai('and', { card: c.id }),
};
if (!face.ai) delete acts.ai;
const ai = (kind, more) => send('ai', { kind, ...more });
function aim(c, e) { on = c; editing = e?.id ?? null; view.input.value = e?.text ?? ''; typed(); view.input.focus(); }
function typed() { const v = view.input.value; if (!mine) mine = newId(); if (!editing) { if (v.trim()) W.drafts.set(mine, { id: mine, seat: W.me, text: v, on }); else W.drafts.delete(mine); clearTimeout(view.t); const say = () => { view.said = Date.now(); line.pass('draft', { id: mine, text: view.input.value, on }); }; if (Date.now() - (view.said ?? 0) > 60) say(); else view.t = setTimeout(say, 60); } paint(); }
function say(v) {
  clearTimeout(view.t); view.input.value = ''; const e = editing, o = on, key = mine ?? newId(); on = editing = mine = null; W.drafts.delete(key);
  if (e) { if (W.cards.has(e)) mend(e, x => { x.text = v; }); return send('edit', { card: e, text: v, id: key }); }
  if (o) { if (W.cards.has(o)) mend(o, x => { x.kids.push({ id: key, text: v, by: W.me }); }); } else { W.cards.set(key, { id: key, text: v, by: W.me, theme: null, twice: false, picked: false, likes: [W.me], kids: [] }); W.order = [...W.order, key]; paint(true); view.wall.had.get(key)?.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  line.send('add', { id: key, text: v, on: o }).then(r => { if (r.twice && !o && r.id !== key) { W.cards.delete(key); W.order = W.order.filter(k => k !== key); paint(); shout(); toast(t('Somebody already said that. One idea now')); } }).catch(x => { oops(x); W.cards.delete(key); line.send('open', { storm: id }).catch(() => {}); });
}
function build() {
  const form = field(t('Type an idea'), 240, say), input = form.querySelector('input'); input.addEventListener('input', typed);
  form.addEventListener('keydown', e => { if (e.key === 'Escape' && (on || editing || input.value)) { input.value = ''; on = editing = null; typed(); } if (e.key === 'Enter' && e.shiftKey && face.ai) { e.preventDefault(); askAI(); } });
  view = { input, head: h('div.head'), wall: h('div.wall'), aim: h('div.aim'), help: h('div.help'), box: h('div.box'), finish: h('div.finish') }; view.box.append(view.aim, view.help, form); view.room = h('div.room', {}, view.wall); app.replaceChildren(view.head, view.room, h('footer.dock', {}, view.box, view.finish));
  view.air = air(view.room, view.wall, seat); view.carry = carry(view.room, view.wall, { pass: (w, o) => line.pass(w, o), busy: () => choosing || W?.meta.step !== 'open', drop });
  if (mouse) input.focus({ preventScroll: true });
}
function drop(c, onto, head) {
  const kid = !W.cards.has(c); if (onto && onto !== c) return send('join', { card: c, onto }); if (kid) return send('join', { card: c, onto: null }); if (head !== undefined) { mend(c, x => { x.theme = head || null; }); send('theme', { card: c, name: head || null }); }
}
function askAI() { const v = view.input.value.trim(); if (!v) return; view.input.value = ''; const o = on; on = editing = null; typed(); ai('ask', { text: v, card: o }); }

const NAMES = { more: 'more ideas', flip: 'turn it around', gap: 'what’s missing?', sort: 'group' };
function helpers(d) {
  const bots = d.seats.filter(s => s.agent && s.awake), dots = bots.map(light), typing = view.input.value.trim() && !editing, chip = (label, f, busy, ...pre) => h(`button.chip${busy ? '.busy' : ''}`, { type: 'button', onclick: f, disabled: busy }, ...pre, h('span', {}, label)), has = k => W.busy.some(b => b.kind === k);
  const left = d.timer ? Math.max(0, d.timer - now()) : 0, clock = h('button.chip.time', { type: 'button', 'aria-label': t(d.timer ? 'Stop the timer' : 'Five minutes'), onclick: () => send('timer', { minutes: d.timer ? 0 : 5 }) }, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('circle', { cx: 12, cy: 13, r: 8 }), h('path', { d: 'M12 9v4l2.5 2M9.5 2h5' })), h('span', {}, d.timer ? `${Math.floor(left / 6e4)}:${String(Math.floor(left / 1e3) % 60).padStart(2, '0')}` : '5:00')); if (d.timer && left < 1) clock.classList.add('over-time');
  if (!bots.length) return [chip(t('nudge'), () => send('nudge')), h('span.gap'), clock];
  if (typing) return [chip(t(on ? 'ask the AI about this' : 'ask the AI'), askAI, false, dots), h('kbd', {}, '⇧⏎')];
  if (on) return [chip(t('let the AI build on this'), () => { const c = on; aim(null, null); ai('and', { card: c }); }, false, dots)];
  return [...Object.entries(NAMES).filter(([k]) => (k !== 'sort' || d.cards.length > 3) && (k !== 'flip' || d.cards.length)).map(([k, v], i) => chip(t(v), () => ai(k), has(k), i ? null : dots)), ...face.asks.map(a => chip(a, () => ai('ask', { text: a }))), d.cards.some(c => c.theme) ? chip(t('ungroup'), () => send('ungroup')) : null, W.busy.length ? h('button.chip.stop', { type: 'button', onclick: () => send('hush') }, h('i'), h('span', {}, t('stop'))) : null, h('span.gap'), clock,
    h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(d.joins), onclick: () => { W.meta.joins = !d.joins; paint(); send('joins', { on: !d.joins }); } }, h('span', {}, t('AI joins in')), h('i'))].filter(Boolean);
}
function storm(d) {
  if (!view.wall?.isConnected) build(); const who = crew(d), about = d.cards.find(c => c.id === (on ?? editing)); if (!about) on = editing = null; const pen = W.pen.nudge, nudge = pen?.text ?? d.nudge;
  const title = JSON.stringify([d.text, d.seats, choosing, !!d.cards.length, !!nudge, span(now() - d.created), pen?.seat]); if (title !== view.title) { view.title = title; view.nudge = h('mark', {}, nudge ?? '');
    view.head.replaceChildren(top(d, h('time', { title: t('since the question') }, span(now() - d.created)), h('button', { type: 'button', class: choosing ? 'btn small ghost' : 'btn small', disabled: !d.cards.length, onclick: () => { choosing = !choosing; paint(); scrollTo(0, 0); } }, t(choosing ? 'Back' : 'Choose'))), h('h1', {}, d.text), nudge && !choosing ? h('p.nudge', {}, pen ? light(seat(pen.seat)) : null, view.nudge, h('button.x', { type: 'button', 'aria-label': t('Put this away'), onclick: () => send('nudge', { on: false }) }, '×')) : ''); }
  if (nudge && view.nudge.textContent !== nudge) pen ? write(view.nudge, nudge) : view.nudge.textContent = nudge;

  /* cards, headings and words that are still being written, in one list */
  const themes = [...new Set(d.cards.map(c => c.theme).filter(Boolean))], crowd = who.join(), held = view.carry.card(), items = [], faces = JSON.stringify(d.seats.map(s => [s.id, s.name, s.agent && s.awake])), kids = Map.groupBy([...W.drafts.values()].filter(x => x.on && !choosing), x => x.on);
  const one = c => ({ id: c.id, key: JSON.stringify([c, choosing, crowd, faces, c.id === (on ?? editing)]), keep: c.id === held, make: () => card(c, d, { acts, choosing, all: who, aimed: c.id === (on ?? editing) }), after: el => below(el, kids.get(c.id) ?? []) });
  const some = choosing ? [...d.cards].sort((a, b) => b.likes.length - a.likes.length) : d.cards;
  if (themes.length) { for (const x of themes) items.push({ id: `#${x}`, key: x, make: () => h('h2.theme', { 'data-theme': x }, x) }, ...some.filter(c => c.theme === x).map(one)); const rest = some.filter(c => !c.theme); if (rest.length || W.drafts.size) items.push({ id: '#', key: '', make: () => h('h2.theme.none', { 'data-theme': '', 'aria-hidden': 'true' }) }, ...rest.map(one)); } else items.push(...some.map(one));
  if (!choosing) for (const x of W.drafts.values()) if (!x.on) items.push({ id: x.id, key: `draft ${x.seat}`, make: () => draft(seat(x.seat), x.seat === W.me), after: el => write(el.querySelector('span'), x.text, !seat(x.seat)?.agent) });
  flow(view.wall, items); view.wall.classList.toggle('choosing', choosing); view.air.place(); view.wall.classList.toggle('blank', !items.length);

  view.aim.replaceChildren(...(about ? [h('span', {}, t(editing ? 'edit' : 'and…')), h('b', {}, about.text), h('button.x', { type: 'button', 'aria-label': t('Never mind'), onclick: () => aim(null, null) }, '×')] : []));
  const h0 = JSON.stringify([d.seats.filter(s => s.agent), W.busy, !!view.input.value.trim(), on, editing, d.joins, d.timer && Math.ceil((d.timer - now()) / 1000), themes.length, Math.min(4, d.cards.length)]); if (h0 !== view.h0) { view.h0 = h0; view.help.replaceChildren(...helpers(d)); }
  const picked = d.cards.filter(c => c.picked).length; view.box.hidden = choosing; view.finish.replaceChildren(...(choosing ? [h('span', {}, picked ? t('% chosen', picked) : ''), h('button.quiet', { type: 'button', onclick: () => send('clock', { to: 'gone' }) }, t('let it go')), h('button.btn', { type: 'button', disabled: !picked, onclick: () => { choosing = false; send('clock', { to: 'ready' }); } }, t('Do this'))] : []));
}
/** Additions that are still being written, under their card. */
function below(el, list) {
  const ul = el.querySelector('ul'), have = new Map([...ul.querySelectorAll('.drafting')].map(x => [x.dataset.draft, x])); for (const x of list) { let li = have.get(x.id); have.delete(x.id); if (!li) { li = h('li.drafting', { 'data-draft': x.id }, light(seat(x.seat)), h('span')); ul.append(li); } write(li.lastChild, x.text, !seat(x.seat)?.agent); } have.forEach(x => x.remove());
  el.querySelector('.spark')?.classList.toggle('busy', W.busy.some(b => b.on === el.dataset.id));
}
function shout() { if (document.querySelector('.shout')) return; const e = h('div.shout', { 'aria-hidden': 'true' }, h('i'), h('i'), h('b', {}, t('Same!'))); document.body.append(e); setTimeout(() => e.remove(), 1500); }

/* ---- chosen: say what we mean until everybody is in, hand it over, and let the clock run ---- */
function done(d) {
  const who = d.seats.filter(s => !s.agent && crew(d).includes(s.id)), next = { ready: ['Started', 'build'], build: ['It’s live', 'live'] }[d.step], to = s => () => send('clock', { to: s }), pen = W.pen.plan, text = pen?.text ?? d.plan ?? '', busy = W.busy.some(b => b.kind === 'plan'), am = d.agreed.includes(W.me);
  if (!view.done?.isConnected) { view = { done: h('div'), plan: h('section.plan'), rest: h('div'), dock: h('footer.dock.end') }; app.replaceChildren(view.done, view.plan, view.rest, view.dock); }
  view.done.replaceChildren(top(d, h('time', {}, span((d.live ?? now()) - d.created))), h('p.from', {}, d.text), h('div.wall.won', {}, d.cards.filter(c => c.picked).map(c => card(c, d, { all: who.map(s => s.id), acts: { still: true } }))));
  if (!view.pen) { const words = h('div.words', {}, planOf(text, busy || pen || !['ready', 'build'].includes(d.step) ? null : answer)); view.plan.hidden = d.step === 'gone' || (!text && !busy && d.step === 'live');
    view.plan.replaceChildren(...[text || busy ? words : null, h('div.tools', {}, busy ? light(seat(pen?.seat) ?? { agent: true }) : pen ? light(seat(pen.seat)) : null, busy || pen || d.step === 'live' ? null : h('button.quiet', { type: 'button', onclick: () => editPlan(d.plan ?? '') }, t(text ? 'edit' : 'write what we mean')), !busy && !pen && face.ai && d.step === 'ready' ? h('button.quiet', { type: 'button', onclick: () => send('rewrite') }, t('write it again')) : null)].filter(Boolean));
  }
  const still = d.step === 'ready' || d.step === 'build'; view.rest.replaceChildren(...[text && !busy && who.length && still ? h('section.yes', {}, together(who, d.agreed), h('button.btn', { type: 'button', class: am ? 'btn ghost' : 'btn', 'aria-pressed': String(am), onclick: () => send('agree', { on: !am }) }, t(am ? 'You’re in' : 'I’m in'))) : null,
    still ? h('section.give', {}, code(`${t('Build this')}: curl -sS ${links.brief}.md`), d.issue ? h('a.quiet', { href: d.issue, target: '_blank', rel: 'noopener' }, t('see the issue')) : face.forges.map((f, i) => h('a.btn.ghost', { href: `/api/t/${T}/issue/${id}?to=${i}`, target: '_blank', rel: 'noopener' }, t('Issue in %', f)))) : null,
    h('section.run', {}, strip(d, now(), Math.max(1, (d.live ?? now()) - d.created)), h('div.key', {}, h('span', {}, t(STATE[d.step])), d.start ? h('span', {}, h('b', {}, span(d.start - d.created)), ` ${t('from idea to building')}`) : null, d.live ? h('span', {}, h('b', {}, span(d.live - d.start)), ` ${t('building')}`) : null))].filter(Boolean));
  view.dock.replaceChildren(...[h('button.quiet', { type: 'button', onclick: to('back') }, t('undo')), next ? h('button.btn', { type: 'button', onclick: to(next[1]) }, t(next[0])) : null].filter(Boolean));
}
/** One tap on what is still open: say what we mean, and it is part of the plan. */
function answer(li, question, at) {
  const f = field(t('We mean…'), 200, v => { const l = (W.meta.plan ?? '').split('\n').map(x => x.trim()).filter(Boolean); l[at] = `- ${question} ${v}`; view.pen = null; W.meta.plan = l.join('\n'); send('plan', { text: W.meta.plan }); paint(); }); if (li.querySelector('form')) return;
  view.pen = f; f.addEventListener('keydown', e => { if (e.key === 'Escape') { view.pen = null; paint(); } }); li.append(f); f.querySelector('input').focus();
}
function editPlan(text) {
  const a = h('textarea', { value: text, maxlength: 4000, rows: Math.max(6, text.split('\n').length + 2), 'aria-label': t('The plan') }), stop = keep => { view.pen = null; if (keep && a.value.trim() !== text.trim()) { W.meta.plan = a.value.trim(); send('plan', { text: a.value }); } paint(); };
  view.pen = a; a.addEventListener('input', () => line.pass('pen', { text: a.value })); a.addEventListener('keydown', e => { if (e.key === 'Escape') stop(false); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) stop(true); }); view.plan.replaceChildren(a, h('div.tools', {}, h('button.btn.small', { type: 'button', onclick: () => stop(true) }, t('Done')), h('button.quiet', { type: 'button', onclick: () => stop(false) }, t('never mind')))); a.focus();
}

/* ---- people and AI at this table ---- */
function invite() {
  const d = id && W ? W.meta : list, url = links.link, m = qr(url), n = m?.length, bots = d.seats.filter(s => s.agent), box = h('ul.seats', {}, bots.map(s => { const b = h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(s.awake), 'aria-label': s.name, onclick: () => { s.awake = !s.awake; b.setAttribute('aria-checked', String(s.awake)); send('agent', { seat: s.id, on: s.awake }); } }, h('i')); return h('li', {}, light(s), h('span', {}, s.name), b); }));
  const x = h('dialog.invite', { onclick: e => { if (e.target === x) x.close(); }, onclose: () => x.remove(), 'aria-label': t('Invite') }, m ? h('svg.qr', { viewBox: `-2 -2 ${n + 4} ${n + 4}`, role: 'img', 'aria-label': t('Scan to join') }, h('path', { d: m.map((r, y) => r.map((v, c) => v ? `M${c} ${y}h1v1h-1z` : '').join('')).join('') })) : null, code(url), bots.length ? box : null,
    id ? null : h('form.name', { onsubmit: e => { e.preventDefault(); send('table', { name: e.target.querySelector('input').value }); x.close(); } }, h('input', { value: list.name ?? '', placeholder: t('Name of this table'), 'aria-label': t('Name of this table'), maxlength: 60 }), h('button.quiet', {}, t('save'))),
    h('footer', {}, h('a.quiet', { href: `/api/t/${T}/export.json`, download: 'wonderwall.json' }, t('download')), face.closed ? h('button.quiet', { type: 'button', onclick: () => call('POST', 'signout', {}).then(() => { location.href = '/'; }).catch(oops) }, t('sign out')) : null, id ? null : h('button.quiet', { type: 'button', onclick: e => { if (e.target.dataset.sure) call('POST', `t/${T}/drop`, {}).then(() => { store.set('wonderwall', ''); location.href = '/'; }).catch(oops); else { e.target.dataset.sure = 1; e.target.textContent = t('delete everything?'); } } }, t('delete'))));
  document.body.append(x); x.showModal();
}
let rang = 0; setInterval(() => { if (document.hidden) return; if (id && W) { const x = W.meta.timer; if (x && W.meta.step === 'open') { paint(); if (now() > x && rang !== x && now() - x < 5000) { rang = x; toast(t('Time! What do we choose?')); } } } }, 500); setInterval(() => { if (!document.hidden) paint(); }, 60_000);   // clocks keep running
addEventListener('resize', () => view.air?.place()); addEventListener('scroll', () => view.air?.place(), { passive: true });
begin();
