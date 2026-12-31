/** The wall: one card per idea. The more people back it, the bigger it gets. Everybody? Then it lights up. */
import { calm, h, span, t } from '/kit.js';
export const light = s => h(`i.light${s?.agent ? '.agent' : ''}`, { 'data-hue': s?.hue ?? -1, 'aria-hidden': 'true' });
const HEART = 'M12 20.6C5 15.8 2.8 12 2.8 8.6A4.8 4.8 0 0 1 12 6.7a4.8 4.8 0 0 1 9.2 1.9c0 3.4-2.2 7.2-9.2 12z', icon = d => h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d }));

/** People who take part: whoever is looking, wrote something or backed something. */
export const crew = d => { const did = new Set(d.cards.flatMap(c => [c.by, ...c.likes, ...c.kids.map(k => k.by)])); return d.seats.filter(s => !s.agent && (s.awake || did.has(s.id))).map(s => s.id); };
export const everyone = (c, all) => all.length > 1 && all.every(id => c.likes.includes(id));

/** `acts` makes it alive: like, and, ai, edit, remove, pick. Without it, it is a picture. */
export function card(c, d, { acts = {}, choosing = false, all = crew(d), aimed = false } = {}) {
  const by = id => d.seats.find(s => s.id === id), mine = c.likes.includes(d.me), own = id => id === d.me || by(id)?.agent, tap = (name, f) => ({ type: 'button', 'data-act': name, onclick: e => { e.stopPropagation(); f(); } });
  const el = h(`article.card.l${Math.min(3, Math.max(0, c.likes.length - 1))}`, { 'data-id': c.id }, h('p', {}, light(by(c.by)), h('span', {}, c.text), c.twice ? h('em', {}, t('same idea')) : null),
    h('ul', {}, c.kids.map(k => h('li', { 'data-kid': k.id }, light(by(k.by)), h('span', {}, k.text), acts.remove && !choosing && own(k.by) ? h('button.x', { ...tap(`x${k.id}`, () => acts.remove(k)), 'aria-label': `${t('Remove')}: ${k.text}` }, '×') : null))),
    h('footer', {}, choosing ? h('button.choose', { ...tap('pick', () => acts.pick(c)), 'aria-pressed': String(c.picked) }, t(c.picked ? 'chosen' : 'choose'))
      : acts.like ? h('button.like', { ...tap('like', () => acts.like(c, !mine)), 'aria-pressed': String(mine), 'aria-label': t('Back this idea. % so far', c.likes.length) }, icon(HEART)) : null,
      h('span.back', { title: c.likes.map(id => by(id)?.name).filter(Boolean).join(', ') }, c.likes.slice(0, 12).map(id => light(by(id))), c.likes.length > 12 ? h('small', {}, `+${c.likes.length - 12}`) : null),
      choosing ? null : [own(c.by) && acts.edit ? [h('button.quiet.own', tap('edit', () => acts.edit(c)), t('edit')), h('button.x.own', { ...tap('remove', () => acts.remove(c)), 'aria-label': `${t('Remove')}: ${c.text}` }, '×')] : null, acts.and ? h('button.quiet', tap('and', () => acts.and(c)), t('and…')) : null, acts.ai ? h('button.quiet.spark', { ...tap('ai', () => acts.ai(c)), 'aria-label': t('Let the AI build on this'), title: t('Let the AI build on this') }, light({ agent: true, hue: d.seats.find(s => s.agent && s.awake)?.hue })) : null]));
  if (everyone(c, all)) el.classList.add('all'); if (c.twice) el.classList.add('twice'); if (c.picked && (choosing || acts.still)) el.classList.add('picked'); if (aimed) el.classList.add('aimed'); if (choosing) el.addEventListener('click', () => acts.pick(c)); return el;
}
/** Somebody is writing: the words appear while they come. */
export const draft = (s, me) => h(`article.card.draft${me ? '.me' : ''}`, { 'aria-label': t('% is writing', s?.name ?? '') }, h('p', {}, light(s), h('span')));

/** Letters that arrive in lumps are written out one after the other. */
const writing = new Map(); let tick = 0;
export function write(el, text, at_once) {
  if (at_once || calm()) { writing.delete(el); el.textContent = text; return; }
  const now = el.textContent; if (!text.startsWith(now)) { let i = 0; while (i < now.length && now[i] === text[i]) i++; el.textContent = now.slice(0, i); }
  writing.set(el, text); if (!tick) tick = requestAnimationFrame(step);
}
function step() { tick = 0; for (const [el, text] of writing) { const n = el.textContent.length; if (n >= text.length || !el.isConnected) { writing.delete(el); continue; } el.textContent = text.slice(0, n + Math.max(1, Math.ceil((text.length - n) / 14))); } if (writing.size) tick = requestAnimationFrame(step); }

/**
 * Put things on the wall and let the rest glide to its new place. Only what changed is made again.
 * An item is { id, key, make(), after(el) }: the same id and key means the same element.
 */
export function flow(wall, items) {
  const had = wall.had ??= new Map(), old = new Map([...had].map(([id, x]) => [id, x.el.getBoundingClientRect()])), on = document.activeElement, spot = wall.contains(on) ? [on.closest('[data-id]')?.dataset.id, on.dataset.act] : null, next = new Map(), born = [];
  for (const i of items) { const was = had.get(i.id); if (was && (was.key === i.key || i.keep)) next.set(i.id, was); else { next.set(i.id, { el: i.make(), key: i.key }); if (!was) born.push(i.id); } }
  for (const [id, x] of had) if (next.get(id)?.el !== x.el) x.el.remove();
  let at = wall.firstElementChild; for (const { el } of next.values()) { if (el === at) at = at.nextElementSibling; else wall.insertBefore(el, at); }
  wall.had = next; for (const i of items) i.after?.(next.get(i.id).el); if (spot?.[0]) { const e = wall.querySelector(`[data-id="${spot[0]}"] [data-act="${spot[1]}"]`); if (e && e !== document.activeElement) e.focus({ preventScroll: true }); }
  if (calm()) return; const moved = [];
  for (const [id, { el }] of next) { el.glide?.cancel(); el.glide = null; moved.push([id, el, old.get(id), el.getBoundingClientRect()]); }
  for (const [id, el, a, b] of moved) {
    if (born.includes(id)) el.glide = el.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: .7 }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.3,1)' });
    else if (a && Math.abs(a.left - b.left) + Math.abs(a.top - b.top) > 2) el.glide = el.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.85,.25,1)' });
  }
}

/** Lights above the wall: where everybody is. A place is a spot on a card, so it fits every screen. */
export function air(room, wall, seatOf) {
  const box = h('div.air', { 'aria-hidden': 'true' }), all = new Map(); room.append(box); const find = id => id && (wall.had?.get(id)?.el ?? wall.querySelector(`[data-kid="${id}"]`));
  const place = () => { const r = room.getBoundingClientRect(); for (const [id, p] of all) { const b = (find(p.card) ?? room).getBoundingClientRect(), x = Math.max(0, Math.min(r.width - 14, b.left - r.left + p.x * b.width)), y = Math.max(-40, Math.min(r.height, b.top - r.top + p.y * b.height)); p.el.style.translate = `${x}px ${y}px`; p.now = [x, y]; const s = seatOf(id); p.el.lastChild.textContent = s?.name ?? '';
    const held = p.held && find(p.held); if (p.was && p.was !== held) { p.was.style.translate = ''; p.was.classList.remove('held'); p.was.removeAttribute('data-hue'); } p.was = held; if (held) { held.style.translate = ''; const g = held.getBoundingClientRect(); held.classList.add('held'); held.dataset.hue = s?.hue ?? -1; held.style.translate = `${x - (g.left - r.left) - Math.min(40, g.width / 3)}px ${y - (g.top - r.top) - 18}px`; } } };
  const get = id => all.get(id) ?? (all.set(id, { el: h('div.cursor', { 'data-hue': seatOf(id)?.hue ?? -1 }, light(seatOf(id)), h('b')), x: .5, y: .5, card: null }), box.append(all.get(id).el), all.get(id));
  return { place, move(id, card, x, y) { const p = get(id); Object.assign(p, { card, x, y }); p.el.classList.remove('still'); clearTimeout(p.t); p.t = setTimeout(() => p.el.classList.add('still'), 6000); place(); }, hold(id, card, over) { get(id).held = card; wall.querySelectorAll('.over').forEach(e => e.classList.remove('over')); find(over)?.classList.add('over'); place(); }, drop(id) { const p = all.get(id); if (!p) return; p.held = null; place(); p.el.remove(); all.delete(id); } };
}

/** Pick a card up with a mouse, or hold it with a finger. `drop(id, onto, heading)` */
export function carry(room, wall, { pass, drop, busy }) {
  let d = null, last = 0, hold; const target = (x, y) => { const e = document.elementFromPoint(x, y); return { card: e?.closest('.wall [data-id]')?.dataset.id ?? null, head: e?.closest('.wall [data-theme]')?.dataset.theme }; };
  const lift = e => { d.on = true; d.el.classList.add('mine-held'); d.rect = d.el.getBoundingClientRect(); getSelection()?.removeAllRanges(); navigator.vibrate?.(12); pass('hold', { card: d.id }); };
  const end = ok => { clearTimeout(hold); if (!d) return; const x = d; d = null; if (!x.on) return; wall.querySelectorAll('.over').forEach(e => e.classList.remove('over')); const a = x.el.getBoundingClientRect(); x.el.classList.remove('mine-held'); x.el.style.translate = ''; const b = x.el.getBoundingClientRect(); if (!calm()) x.el.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,.85,.25,1)' }); pass('hold', {}); if (ok && !x.over?.same) drop(x.id, x.over?.card ?? null, x.over?.head); addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true), 50); }, stop = e => { e.stopPropagation(); e.preventDefault(); };
  wall.addEventListener('pointerdown', e => { const el = e.target.closest('[data-kid]') ?? e.target.closest('[data-id]'); if (busy() || !el || e.button || e.target.closest('button') || el.classList.contains('draft')) return; d = { el, id: el.dataset.kid ?? el.dataset.id, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', on: false }; if (d.touch) hold = setTimeout(() => d && lift(e), 320); });
  addEventListener('pointermove', e => {
    if (d && !d.on) { const far = Math.hypot(e.clientX - d.x, e.clientY - d.y); if (d.touch ? far > 10 : far > 6) { if (d.touch) { clearTimeout(hold); d = null; } else lift(e); } }
    if (d?.on) { d.el.style.translate = `${e.clientX - d.x}px ${e.clientY - d.y}px`; const o = target(e.clientX, e.clientY), own = o.card && d.el.closest('[data-id]')?.dataset.id === o.card, over = own ? { same: true } : o; if (over.card !== d.over?.card) { wall.querySelectorAll('.over').forEach(x => x.classList.remove('over')); if (over.card) wall.had.get(over.card)?.el.classList.add('over'); pass('hold', { card: d.id, over: over.card }); } d.over = over; }
    if (e.pointerType === 'touch' && !d?.on) return; const now = performance.now(); if (now - last < 45) return; const r = room.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top - 60 || e.clientY > r.bottom + 60) return; last = now;
    let el = target(e.clientX, e.clientY).card, b; if (el === d?.id) el = null; b = el && wall.had.get(el)?.el.getBoundingClientRect(); if (!b) { el = null; b = r; } pass('at', { card: el, x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height });
  });
  addEventListener('pointerup', () => end(true)); addEventListener('pointercancel', () => end(false)); addEventListener('keydown', e => { if (e.key === 'Escape') end(false); }); wall.addEventListener('touchmove', e => { if (d?.on) e.preventDefault(); }, { passive: false }); wall.addEventListener('contextmenu', e => { if (d?.touch) e.preventDefault(); });
  return { id: () => (d?.on ? d.id : null), card: () => (d?.on ? d.el.closest('[data-id]')?.dataset.id : null) };
}

/** The plan: a promise in one line, what has to be there, and what is still open. */
export const planOf = (text, ask) => { const l = text.split('\n').map(x => x.trim()).filter(Boolean); return [h('h2', {}, l[0] ?? ''), h('ul', {}, l.slice(1).map((x, i) => (x.startsWith('?') ? h('li.open', {}, ask ? h('button', { type: 'button', onclick: e => ask(e.currentTarget.parentNode, x.replace(/^\?\s*/, ''), i + 1) }, h('mark', {}, x.replace(/^\?\s*/, ''))) : h('mark', {}, x.replace(/^\?\s*/, ''))) : h('li', {}, x.replace(/^[-*•]\s*/, '')))))]; };
/** Everybody is a light. Who is in moves to the middle; all together they make white. */
export const together = (people, ins) => h(`div.together${people.length && people.every(p => ins.includes(p.id)) ? '.all' : ''}`, { role: 'img', 'aria-label': t('% of % are in', people.filter(p => ins.includes(p.id)).length, people.length) }, people.toSorted((x, y) => ins.includes(y.id) - ins.includes(x.id)).map(p => h(`i${ins.includes(p.id) ? '.in' : ''}`, { 'data-hue': p.hue, title: p.name })));

/** The life of one question: a spark for each time somebody worked on it, a bright bar once building starts. */
export function strip(i, now, longest) {
  const end = i.live ?? now, all = Math.max(end - i.created, 1), w = x => Math.max(0, Math.min(100, (x - i.created) / all * 100)), start = w(i.start ?? end);
  return h('div.strip', { role: 'img', 'aria-label': `${span(all)}${i.start ? `, ${t('building after %', span(i.start - i.created))}` : ''}` }, h('div.life', { style: { width: `${Math.max(7, all / longest * 100)}%` } }, h('span.dark', { style: { width: `${start}%` } }), i.start ? h('span.build', { style: { left: `${start}%`, width: `${100 - start}%` } }) : null,
    i.sparks.filter(s => s.at <= (i.start ?? end)).map(s => h('i.spark', { 'data-hue': s.hue, style: { left: `${w(s.at)}%` } })), i.live ? null : h('i.head')));
}
