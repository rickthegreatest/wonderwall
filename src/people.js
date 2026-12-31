/** Who may come in: people, sessions, invitations and the log. Only used when the host asks for signing in. */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { hash, need, text, token } from './db.js';

const COST = { N: 65_536, r: 8, p: 2, maxmem: 160 * 1024 * 1024 }, slow = promisify(scrypt), HOUR = 3_600_000;
export const seal = async pass => { const salt = randomBytes(16); return `${salt.toString('base64url')}.${(await slow(pass.normalize('NFKC'), salt, 32, COST)).toString('base64url')}`; };
const fits = async (pass, sealed) => { const [salt, key] = sealed.split('.').map(x => Buffer.from(x, 'base64url')); return timingSafeEqual(await slow(String(pass ?? '').normalize('NFKC'), salt, 32, COST), key); };
export const email = s => { s = String(s ?? '').trim().toLowerCase(); need(/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s) && s.length < 255, 'That is not an email address', 400); return s; };
const password = s => { s = String(s ?? ''); need(s.length >= 10, 'Use a password of 10 characters or more', 400); need(s.length <= 200, 'That password is too long', 400); return s; };

export function createPeople(db, { now = Date.now, admins = [], hours = 12, alone = true, log = () => {} } = {}) {
  const { one, all, run, tx } = db, boss = new Set(admins.map(a => String(a).toLowerCase())), ears = new Set(); let nobody;
  const audit = (what, who = null, about = null, ip = null) => { const e = [now(), who?.person ?? who?.id ?? null, who?.name ?? null, what, about == null ? null : String(about).slice(0, 300), ip]; run(`INSERT INTO audit VALUES(?,?,?,?,?,?)`, ...e); log({ at: e[0], what, who: e[1], about: e[4], ip }); };
  const get = id => one(`SELECT * FROM people WHERE id=?`, String(id ?? '')), known = id => { const p = get(id); need(p, 'Nobody by that name', 404); return p; }, gone = id => ears.forEach(f => f(id));

  /* ---- sessions ---- */
  const session = p => { const t = token(24); run(`INSERT INTO sessions VALUES(?,?,?)`, hash(t), p.id, now() + hours * HOUR); run(`UPDATE people SET seen_at=? WHERE id=?`, now(), p.id); return t; };
  const who = secret => (secret ? one(`SELECT p.* FROM sessions s JOIN people p ON p.id=s.person WHERE s.hash=? AND s.ends_at>? AND p.active=1`, hash(secret), now()) : undefined);
  const out = secret => { const p = who(secret); run(`DELETE FROM sessions WHERE hash=?`, hash(secret)); if (p) audit('signed out', p); };
  const signOut = id => { run(`DELETE FROM sessions WHERE person=?`, id); gone(id); };

  /* ---- from elsewhere: Okta, GitHub, GitLab and others tell us who this is ---- */
  function welcome({ source, sub, name, email: mail = null, sure = false }, ip) {
    return tx(() => {
      mail = mail ? String(mail).toLowerCase().slice(0, 254) : null; name = String(name || mail?.split('@')[0] || 'Someone').replace(/\s+/g, ' ').trim().slice(0, 40);
      let p = one(`SELECT * FROM people WHERE source=? AND sub=?`, source, sub);
      if (!p) { /* with several services, a number from one may be somebody else in the directory: then only a confirmed address counts */
        const waiting = one(`SELECT * FROM people WHERE source='scim' AND ((ext=? AND ?) OR (email=? AND ?))`, sub, alone ? 1 : 0, mail, sure ? 1 : 0); if (waiting) { run(`UPDATE people SET source=?, sub=? WHERE id=?`, source, sub, waiting.id); p = get(waiting.id); } }
      const role = sure && mail && boss.has(mail) ? 'admin' : p?.role ?? 'member';
      if (p) { if (!p.active) { audit('refused', p, 'account is switched off', ip); return null; } run(`UPDATE people SET name=?, email=?, role=? WHERE id=?`, name, mail, role, p.id); }
      else { const id = token(9); run(`INSERT INTO people(id,name,email,role,source,sub,created_at) VALUES(?,?,?,?,?,?,?)`, id, name, mail, role, source, sub, now()); p = { id, name }; audit('joined', p, source, ip); }
      audit('signed in', p, source, ip); return get(p.id);
    });
  }
  /* ---- accounts of our own ---- */
  const invite = (by, role = 'member', person = null) => { need(role === 'member' || role === 'admin', 'Unknown role', 400); const t = token(24); run(`DELETE FROM invites WHERE ends_at<?`, now()); run(`INSERT INTO invites VALUES(?,?,?,?,?)`, hash(t), role, person, by?.id ?? null, now() + (person ? 24 : 7 * 24) * HOUR); audit(person ? 'made a new password link' : 'invited', by, person ? get(person)?.name : role); return t; };
  const invited = t => { const i = one(`SELECT * FROM invites WHERE hash=? AND ends_at>?`, hash(t ?? ''), now()); return i && { ...i, who: i.person ? get(i.person) : null }; };
  async function signUp({ invite: t, name, email: mail, password: pass }, ip) {
    let i = invited(t); need(i, 'This invitation is used or too old. Ask for a new one', 403); const sealed = await seal(password(pass)); i = invited(t); need(i, 'This invitation is used or too old. Ask for a new one', 403);
    return tx(() => {
      run(`DELETE FROM invites WHERE hash=?`, i.hash);
      if (i.person) { run(`UPDATE people SET pass=? WHERE id=?`, sealed, i.person); run(`DELETE FROM sessions WHERE person=?`, i.person); const p = known(i.person); need(p.active, 'This account is switched off', 403); audit('chose a new password', p, null, ip); return p; }
      mail = email(mail); name = text(name, 40, 'Your name'); need(!one(`SELECT 1 FROM people WHERE source='accounts' AND sub=?`, mail), 'There is already an account with this address');
      const id = token(9); run(`INSERT INTO people(id,name,email,role,source,sub,pass,created_at) VALUES(?,?,?,?,'accounts',?,?,?)`, id, name, mail, i.role, mail, sealed, now()); const p = get(id); audit('joined', p, 'accounts', ip); return p;
    });
  }
  async function signIn(mail, pass, ip) {
    const p = one(`SELECT * FROM people WHERE source='accounts' AND sub=?`, String(mail ?? '').trim().toLowerCase()), ok = await fits(String(pass ?? '').slice(0, 200), p?.pass ?? (nobody ??= await seal(token())));   // just as slow for an address we do not know
    if (!p?.pass || !ok || !p.active) { audit('sign-in failed', p ?? null, p ? null : 'unknown address', ip); need(false, 'That email address and password do not match', 403); } audit('signed in', p, 'accounts', ip); return p;
  }
  /* ---- for admins ---- */
  const lastAdmin = id => one(`SELECT count(*) n FROM people WHERE role='admin' AND active=1 AND id<>?`, id).n === 0;
  const setRole = (by, id, role) => { const p = known(id); need(role === 'member' || role === 'admin', 'Unknown role', 400); need(role === 'admin' || !lastAdmin(id), 'Somebody has to be admin'); run(`UPDATE people SET role=? WHERE id=?`, role, id); audit('changed a role', by, `${p.name}: ${role}`); };
  const setActive = (by, id, on) => { const p = known(id); if (!!p.active === !!on) return; need(on || by == null || p.role !== 'admin' || !lastAdmin(id), 'Somebody has to be admin'); run(`UPDATE people SET active=? WHERE id=?`, on ? 1 : 0, id); if (!on) signOut(id); audit(on ? 'switched on' : 'switched off', by ?? { name: 'directory' }, p.name); };
  const erase = (by, id) => { const p = known(id); need(p.role !== 'admin' || !lastAdmin(id), 'Somebody has to be admin'); signOut(id); run(`UPDATE seats SET name='Someone' WHERE person=?`, id); run(`UPDATE audit SET name=NULL WHERE who=?`, id); run(`DELETE FROM people WHERE id=?`, id); audit('erased a person', by); return p; };
  const list = () => all(`SELECT id, name, email, role, source, active, created_at created, seen_at seen FROM people ORDER BY active DESC, name COLLATE NOCASE LIMIT 5000`).map(p => ({ ...p, active: !!p.active }));
  const history = (limit = 200, before = Number.MAX_SAFE_INTEGER) => all(`SELECT a.at, coalesce(p.name, a.name) name, a.what, a.about, a.ip FROM audit a LEFT JOIN people p ON p.id=a.who WHERE a.at<? ORDER BY a.at DESC, a.rowid DESC LIMIT ?`, before, limit);
  const sweep = (days = 0) => { run(`DELETE FROM sessions WHERE ends_at<?`, now()); run(`DELETE FROM invites WHERE ends_at<?`, now()); if (days) run(`DELETE FROM audit WHERE at<?`, now() - Math.max(days, 90) * 24 * HOUR); };
  return { db, audit, get, session, who, out, signOut, welcome, invite, invited, signUp, signIn, setRole, setActive, erase, list, history, sweep, empty: () => !one(`SELECT 1 FROM people LIMIT 1`), onGone: f => ears.add(f) };
}
