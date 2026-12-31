/** Pages, signing in, and opening the live line. Plain Node, nothing to install. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname } from 'node:path';
import { createAgents } from './agents.js';
import { readConfig } from './config.js';
import { createCore } from './core.js';
import { hash, need, Oops, openDb, token } from './db.js';
import { describeForge, issueBody, issueLink, real, tell, understand } from './forge.js';
import { createLive } from './live.js';
import { createLogin, describe } from './login.js';
import { createPeople } from './people.js';
import { createScim } from './scim.js';
import { accept, refuse, wants } from './socket.js';
import * as say from './words.js';

const FILES = ['app.js', 'home.js', 'login.js', 'admin.js', 'kit.js', 'wall.js', 'line.js', 'qr.js', 'style.css', 'atkinson.woff2', 'atkinson-ext.woff2', 'favicon.svg'], PAGES = { '/': 'index.html', '/login': 'login.html', '/admin': 'admin.html' };
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;

/** This computer's address on the network, so that a phone can find it. */
export const lan = () => Object.values(networkInterfaces()).flat().find(a => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address ?? null;
export const language = c => { if (c.language === 'en') return c.words; const f = new URL(`../words/${c.language.replace(/[^a-z-]/gi, '')}.json`, import.meta.url); if (!existsSync(f)) throw new Error(`No texts for language "${c.language}". Add words/${c.language}.json, or use "words"`); return { ...JSON.parse(readFileSync(f)), ...c.words }; };

export function createWonderwall(settings = {}, { dev = false, agents = null, get = fetch, quiet } = {}) {
  const c = { ...readConfig({}, ''), db: ':memory:', ...settings }, secure = c.url.startsWith('https:'), words = language(c);
  const log = (what, more = {}) => { if (c.log === 'json') console.log(JSON.stringify({ at: new Date().toISOString(), what, ...more })); else if (what === 'problem') console.error(`  ${more.message}`); }, problem = e => log('problem', { message: e?.stack ?? String(e) });
  const db = openDb(c.db), core = createCore(db, { nudges: c.nudges, joinIn: c.joinIn }), forges = c.forge.map(describeForge), providers = c.login.map(describe), closed = providers.length > 0;
  const people = createPeople(db, { admins: c.admins, hours: c.sessionHours, alone: providers.length === 1, log: e => log('audit', e) }), bots = agents ?? (c.agents === false ? [] : createAgents(c.agents ?? undefined, say.system(c.about)));
  const live = createLive({ core, agents: bots, aiPerHour: c.aiPerHour, quiet, log: e => log('problem', { message: e?.stack ?? String(e) }), audit: (what, seat, about) => closed && people.audit(what, { person: seat.person, name: seat.name }, about),
    onReady: (s, to, home) => { if (c.tell.length) tell(c.tell, `${to === 'live' ? 'Live' : 'Chosen'}: ${s.text}\n${s.cards.filter(x => x.picked).map(x => `• ${x.text}`).join('\n')}\n${home}/t/${s.tbl}/${s.id}`, m => log('problem', { message: m })); } });
  const login = createLogin({ providers, back: `${c.url}/login/back`, get }), scim = c.scim ? createScim(people, c.scim, () => c.url) : null; people.onGone(id => live.kick(x => x.seat.person === id));

  /* what the pages need to know, tucked into the page itself */
  const theme = `:root{${Object.entries(c.colors).filter(([k]) => !/^[0-7]$/.test(k)).map(([k, v]) => `--${k}:${v}`).join(';')}}${Object.entries(c.colors).filter(([k]) => /^[0-7]$/.test(k)).map(([k, v]) => `[data-hue="${k}"]{--c:${v}}`).join('')}`;
  const face = JSON.stringify({ name: c.name, logo: !!c.logo, words, asks: c.asks.map(a => a.label), ai: bots.length > 0, forges: forges.map(f => f.name), closed, guests: c.guests, login: providers.map((p, i) => ({ i, name: p.name, own: p.kind === 'accounts' })) }).replace(/</g, '\\u003c');
  const files = new Map(), file = f => { if (dev || !files.has(f)) { let d = readFileSync(new URL(`../public/${f}`, import.meta.url)); if (f.endsWith('.html')) d = Buffer.from(d.toString().replace('<html lang="en"', `<html lang="${c.language}" data-theme="${c.theme}"`).replace('</head>', `<link rel="stylesheet" href="/look.css"><script type="application/json" id="face">${face}</script></head>`)); files.set(f, { d, tag: `"${createHash('sha1').update(d).digest('base64url')}"` }); } return files.get(f); };

  const hits = new Map(), ip = req => (c.proxy && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim()) || req.socket.remoteAddress;
  const limit = (req, what, max) => { const k = `${what} ${ip(req)}`, n = (hits.get(k) ?? 0) + 1; hits.set(k, n); need(n <= max, 'That is a lot. Try again in an hour', 429); };
  const hour = () => { hits.clear(); people.sweep(c.keepDays); core.forget(c.keepDays); }, timers = [setInterval(() => live.beat(), 20_000), setInterval(hour, 3_600_000)]; timers.forEach(t => t.unref()); hour();

  /** The address to hand out. Names such as localhost mean nothing on a phone, and agents often cannot find .local names. */
  const address = req => {
    if (c.url) return c.url; const [, name, port = ''] = (req.headers.host ?? 'localhost').match(/^(\[[^\]]+\]|[^:]*)(:\d+)?$/) ?? [, 'localhost'];
    const open = ['0.0.0.0', '::'].includes(server.address()?.address), local = /^(localhost|127\.|\[::1\])|\.local$/i.test(name); return `http://${local ? (open && lan()) || '127.0.0.1' : name}${port}`;
  };
  const cookie = (req, name = 'wonderwall') => new RegExp(`(?:^|;\\s*)${name}=([\\w-]{20,64})`).exec(req.headers.cookie ?? '')?.[1];
  const bake = (name, value, age, more = 'Path=/; SameSite=Strict') => `${name}=${value}; HttpOnly; ${more}; Max-Age=${age}${secure ? '; Secure' : ''}`, stay = t => bake('wonderwall', t, closed ? c.sessionHours * 3600 : 31_536_000);
  /** Who is this, and which chair is theirs? Somebody who signed in has the same chair on every device. */
  const whois = req => { const s = cookie(req), p = closed ? people.who(s) : undefined; return { secret: s, person: p, key: p ? `p:${p.id}` : !closed || c.guests ? s : undefined }; };
  const seatAt = (req, tbl) => { const w = whois(req); if (w.person && core.theTable(tbl)) core.sit(tbl, w.key, w.person.name, { person: w.person.id }); return { ...w, seat: core.seatOf(tbl, w.key) }; };

  async function raw(req, max) { const parts = []; let size = 0; for await (const d of req) { size += d.length; if (size <= max) parts.push(d); else if (size > max * 4) break; } need(size <= max, 'That is too big', 413); return Buffer.concat(parts); }
  async function body(req, type = /^application\/(scim\+)?json\b/i) {
    if (!type.test(req.headers['content-type'] ?? '')) { req.resume(); need(!Number(req.headers['content-length'] ?? 0), 'Send JSON', 415); return {}; }
    let o; try { o = JSON.parse((await raw(req, 65_536)).toString() || '{}'); } catch (e) { if (e instanceof Oops) throw e; need(false, 'That is not valid JSON', 400); } need(o && typeof o === 'object' && !Array.isArray(o), 'Send a JSON object', 400); return o;
  }
  const send = (res, status, data, type = 'application/json; charset=utf-8', extra = {}) => { const out = data == null ? '' : typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data); res.writeHead(status, { ...SAFE, ...(secure ? { 'strict-transport-security': 'max-age=31536000' } : {}), 'content-type': type, 'cache-control': 'no-store', ...extra }).end(res.req.method === 'HEAD' ? undefined : out); };
  const plain = (res, status, s) => send(res, status, s, 'text/markdown; charset=utf-8');
  const page = (req, res, f) => { const { d, tag } = file(f), head = { etag: tag, 'cache-control': f.endsWith('.woff2') ? 'public, max-age=604800' : 'no-cache' }; if (req.headers['if-none-match'] === tag) return send(res, 304, null, TYPE[extname(f)], head); send(res, 200, d, TYPE[extname(f)], head); };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), path = url.pathname, look = req.method === 'GET' || req.method === 'HEAD', p = path.split('/').slice(1); let m;
    if (path.startsWith('/scim/v2')) { need(scim, 'Nothing here', 404); const b = look || req.method === 'DELETE' ? {} : await body(req), [status, o] = scim(req.method, path.slice(8).replace(/\/$/, ''), url.searchParams, b, req.headers.authorization); return send(res, status, o, 'application/scim+json; charset=utf-8'); }
    need(look || req.method === 'POST', 'Not that way', 405);
    if (path === '/health') return send(res, 200, { ok: !!db.one(`SELECT 1 ok`), version: VERSION });
    if (path === '/metrics') { need(c.metrics && hash(/^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '') === hash(c.metrics), 'Nothing here', 404); return send(res, 200, metrics(), 'text/plain; version=0.0.4; charset=utf-8'); }
    if (look && PAGES[path]) return page(req, res, PAGES[path]); if (look && FILES.includes(path.slice(1))) return page(req, res, path.slice(1));
    if (look && path === '/look.css') return send(res, 200, theme, TYPE['.css'], { 'cache-control': 'no-cache' }); if (look && path === '/logo' && c.logo) return send(res, 200, readFileSync(c.logo), TYPE[extname(c.logo).toLowerCase()] ?? 'application/octet-stream', { 'cache-control': 'max-age=3600' });
    if (look && p[0] === 't' && p[1] && p.length <= 3) return page(req, res, 'table.html'); if (look && p[0] === 'join' && p.length === 2) return page(req, res, 'login.html');

    /* signing in somewhere else */
    if (look && (m = /^\/login\/(\d)$/.exec(path))) { limit(req, 'login', 300); const next = url.searchParams.get('next') ?? '/', { state, url: to } = await login.begin(Number(m[1]), /^\/(t\/[\w-]+(\/[\w-]+)?|admin)?$/.test(next) ? next : '/'); return send(res, 302, null, undefined, { location: to, 'set-cookie': bake('wonderwall_state', state, 600, 'Path=/login; SameSite=Lax') }); }
    if (look && path === '/login/back') {
      const wipe = bake('wonderwall_state', 'x', 0, 'Path=/login; SameSite=Lax'); try { const { who, next } = await login.finish(url.searchParams, cookie(req, 'wonderwall_state')), person = people.welcome(who, ip(req)); need(person, 'Your account is switched off', 403); return send(res, 200, '<!doctype html><title>wonderwall</title>', TYPE['.html'], { refresh: `0; url=${next}`, 'set-cookie': [stay(people.session(person)), wipe] }); }
      catch (e) { if (!(e instanceof Oops)) throw e; people.audit('sign-in failed', null, e.message, ip(req)); return send(res, 302, null, undefined, { location: `/login?why=${encodeURIComponent(e.message)}`, 'set-cookie': wipe }); }
    }
    /* builders: the address is the key */
    if ((m = /^\/b\/([\w-]{20,64})(\.md|\/start|\/live)?$/.exec(path))) {
      if (m[2] === '/start' || m[2] === '/live') { need(!look, 'Send this with POST', 405); req.resume(); const s = core.report(m[1], m[2] === '/live' ? 'live' : 'build'); if (closed) people.audit('clock', null, `${s.step}: ${s.text}`, ip(req)); return plain(res, 200, m[2] === '/live' ? 'Live. The clock has stopped.\n' : 'Started. The clock knows.\n'); }
      return plain(res, 200, say.brief(`${address(req)}/b/${m[1]}`, core.byBrief(m[1])));
    }
    if (path === '/hook') { need(!look && c.forgeSecret, 'Nothing here', 404); const d = await raw(req, 5_000_000); need(real(req.headers, d, c.forgeSecret), 'Wrong signature', 403); let b; try { b = JSON.parse(d); } catch { need(false, 'Send JSON', 400); } const u = understand(req.headers, b); let done = 'nothing to do'; if (u) { try { const s = core.byBrief(u.brief); if (u.issue) core.issue(s.id, u.issue); if (u.to) core.report(u.brief, u.to); done = u.to ?? 'issue'; } catch (e) { if (!(e instanceof Oops)) throw e; done = e.message; } } return send(res, 200, { done }); }

    /* people */
    need(p[0] === 'api', 'Nothing here', 404); need(look || (req.headers['sec-fetch-site'] ?? 'same-origin') === 'same-origin', 'Not from another site', 403);
    const b = look ? {} : await body(req), me = whois(req);
    if (p[1] === 'signin' && !look) { limit(req, 'signin', 60); limit(req, `signin ${String(b.email).toLowerCase().slice(0, 254)}`, 12); need(providers.some(x => x.kind === 'accounts'), 'Nothing here', 404); return send(res, 200, {}, undefined, { 'set-cookie': stay(people.session(await people.signIn(b.email, b.password, ip(req)))) }); }
    if (p[1] === 'signup' && !look) { limit(req, 'signup', 60); need(providers.some(x => x.kind === 'accounts'), 'Nothing here', 404); return send(res, 200, {}, undefined, { 'set-cookie': stay(people.session(await people.signUp(b, ip(req)))) }); }
    if (p[1] === 'signout' && !look) { people.out(me.secret); live.kick(x => me.person && x.seat.person === me.person.id && !x.valid()); return send(res, 200, {}, undefined, { 'set-cookie': bake('wonderwall', 'x', 0) }); }
    if (p[1] === 'invited' && look) { limit(req, 'invited', 300); const i = people.invited(url.searchParams.get('code')); need(i, 'This invitation is used or too old. Ask for a new one', 404); return send(res, 200, { name: i.who?.name ?? null, email: i.who?.email ?? null }); }
    if (p[1] === 'me' && look) return send(res, 200, { person: me.person ? { name: me.person.name, email: me.person.email, role: me.person.role } : null, tables: me.key ? db.all(`SELECT t.id, t.name, (SELECT text FROM storms WHERE tbl=t.id ORDER BY created_at DESC LIMIT 1) last FROM seats s JOIN tables t ON t.id=s.tbl WHERE s.secret=? ORDER BY t.created_at DESC LIMIT 50`, hash(me.key)) : [] });
    if (p[1] === 'admin') return admin(req, res, p.slice(2), look, b, me.person, url);
    if (path === '/api/tables' && !look) { need(!closed || me.person, 'Sign in first', 401); limit(req, 'table', closed ? 200 : 60); const id = core.newTable(b.name, me.person?.id); core.seatAgents(id, bots); if (closed) people.audit('new table', me.person, id, ip(req)); return send(res, 200, { id }); }
    need(p[1] === 't' && p[2], 'Nothing here', 404); const tbl = p[2]; need(core.theTable(tbl), 'This table does not exist', 404);
    if (p[3] === 'sit' && !look) { need(!closed || me.person || c.guests, 'Sign in first', 401); limit(req, 'sit', 600); if (me.person) { seatAt(req, tbl); return send(res, 200, {}); } const s = me.secret ?? token(24); core.sit(tbl, s, b.name); return send(res, 200, {}, undefined, { 'set-cookie': stay(s) }); }
    const { seat, person } = seatAt(req, tbl); if (!seat) return send(res, 401, { error: closed && !c.guests ? 'Sign in first' : 'Take a seat first', login: closed && !c.guests });
    if (look && !p[3]) { core.seatAgents(tbl, bots); return send(res, 200, { me: seat.id }); }
    if (look && p[3] === 'export.json') { if (closed) people.audit('exported', person, tbl, ip(req)); return send(res, 200, JSON.stringify(core.everything(tbl), null, 2), undefined, { 'content-disposition': 'attachment; filename="wonderwall.json"' }); }
    if (look && p[3] === 'issue') { const s = core.view(core.get(seat, p[4]).id), f = forges[Number(url.searchParams.get('to')) || 0]; need(f, 'Nothing here', 404); return send(res, 302, null, undefined, { location: issueLink(f, s.meta.text, issueBody({ ...s.meta, cards: s.cards }, `${address(req)}/b/${core.get(seat, p[4]).brief}`)) }); }
    if (!look && p[3] === 'drop') { const t = core.theTable(tbl), first = db.one(`SELECT id FROM seats WHERE tbl=? AND agent IS NULL ORDER BY created_at, rowid LIMIT 1`, tbl); need(person ? person.role === 'admin' || t.owner === person.id : first?.id === seat.id, 'Only whoever started this table can delete it', 403); core.dropTable(tbl); if (closed) people.audit('deleted a table', person, tbl, ip(req)); return send(res, 200, {}); }
    need(false, 'Nothing here', 404);
  }
  async function admin(req, res, [what, id], look, b, me, url) {
    need(closed && me?.role === 'admin', 'Only for admins', 403); const link = t => `${address(req)}/join/${t}`, own = providers.some(x => x.kind === 'accounts');
    if (look && !what) return send(res, 200, { me: me.id, people: people.list(), log: people.history(200), agents: bots.map(a => ({ name: a.name, model: a.model, locked: a.locked, missing: a.missing })), now: { ...live.count(), version: VERSION }, own, scim: !!scim, keepDays: c.keepDays });
    if (look && what === 'log.jsonl') { people.audit('exported the log', me, null, ip(req)); return send(res, 200, people.history(100_000).map(x => JSON.stringify(x)).join('\n'), 'application/x-ndjson; charset=utf-8', { 'content-disposition': 'attachment; filename="wonderwall-log.jsonl"' }); }
    need(!look, 'Nothing here', 404); if (what === 'invite') { need(own, 'People sign in elsewhere', 409); return send(res, 200, { link: link(people.invite(me, b.role)) }); }
    if (what === 'reset') { const p = people.get(id); need(p?.source === 'accounts', 'This person signs in elsewhere'); return send(res, 200, { link: link(people.invite(me, p.role, p.id)) }); }
    if (what === 'role') people.setRole(me, id, b.role); else if (what === 'active') people.setActive(me, id, b.on === true); else if (what === 'erase') people.erase(me, id); else need(false, 'Nothing here', 404); return send(res, 200, {});
  }
  const metrics = () => { const n = live.count(), k = t => db.one(`SELECT count(*) n FROM ${t}`).n; return Object.entries({ wonderwall_people_online: n.people, wonderwall_walls_open: n.rooms, wonderwall_ai_writing: n.writing, wonderwall_tables: k('tables'), wonderwall_brainstorms: k('storms'), wonderwall_ideas: k('cards'), wonderwall_memory_bytes: process.memoryUsage().rss }).map(([a, v]) => `# TYPE ${a} gauge\n${a} ${v}\n`).join(''); };

  const server = createServer((req, res) => handle(req, res).catch(e => {
    if (!(e instanceof Oops)) problem(e); if (res.headersSent) return res.end(); const status = e instanceof Oops ? e.status : 500, message = e instanceof Oops ? e.message : 'Something broke on our side';
    if (req.url.startsWith('/b/')) plain(res, status, `${message}.\n`); else send(res, status, { error: message });
  }));
  server.requestTimeout = 60_000; let count = 0;
  server.on('upgrade', (req, socket, rest) => {
    socket.on('error', () => socket.destroy());
    try {
      const m = /^\/api\/t\/([\w-]+)\/live$/.exec(new URL(req.url, 'http://x').pathname); if (!m || !wants(req)) return refuse(socket, 400, 'Bad Request');
      const from = req.headers.origin; let host; try { host = from && new URL(from).host; } catch { return refuse(socket, 403, 'Forbidden'); } if (from && host !== req.headers.host && !(c.url && host === new URL(c.url).host)) return refuse(socket, 403, 'Forbidden');
      const w = seatAt(req, m[1]); if (!w.seat) return refuse(socket, 401, 'Unauthorized'); if (count >= 5000 || live.size(m[1]) >= 400) return refuse(socket, 503, 'Full'); count++;
      let h; const line = accept(req, socket, rest, { onMessage: t => h?.hear(t), onClose: () => { count--; h?.bye(); } }); h = live.connect(line, w.seat, address(req), w.person ? () => !!people.who(w.secret) : undefined);
    } catch (e) { problem(e); socket.destroy(); }
  });
  const close = () => { timers.forEach(clearInterval); live.close(); const end = new Promise(r => server.close(() => { db.close(); r(); })); setTimeout(() => server.closeAllConnections(), 300).unref(); return end; };
  return { server, core, people, live, bots, providers, close, config: c };
}
