/** Signing in somewhere else. One flow for every OpenID Connect service (Okta, Entra, Google, GitLab, Keycloak, Auth0), one for GitHub and GitHub Enterprise. */
import { createHash, createPublicKey, verify } from 'node:crypto';
import { need, Oops, token } from './db.js';

const HASH = { RS256: 'sha256', RS384: 'sha384', RS512: 'sha512', PS256: 'sha256', PS384: 'sha384', PS512: 'sha512', ES256: 'sha256', ES384: 'sha384', EdDSA: null };
const bare = s => String(s).replace(/\/+$/, ''), b64 = s => JSON.parse(Buffer.from(s, 'base64url').toString()), OUTSIDE = /^https:\/\/(github\.com|gitlab\.com|accounts\.google\.com|login\.microsoftonline\.com\/(common|organizations|consumers))/;
const NAMES = [[/okta/, 'Okta'], [/github/, 'GitHub'], [/gitlab/, 'GitLab'], [/google/, 'Google'], [/microsoft|entra/, 'Microsoft'], [/auth0/, 'Auth0'], [/onelogin/, 'OneLogin'], [/ping/, 'Ping']];

export function describe(l) {
  const [, kind, at] = /^(github|gitlab|accounts)(?::(https?:\/\/.+))?$/.exec(l.with ?? '') ?? [null, 'oidc', l.with];
  if (kind === 'accounts') return { kind, name: l.name ?? 'Email' };
  if (kind === 'oidc' && !/^https?:\/\//.test(at ?? '')) throw new Error(`Cannot sign in with ${JSON.stringify(l.with)}. Use "accounts", "github", "gitlab" or the address of your sign-in service`);
  if (!l.client) throw new Error(`Signing in with ${l.with} needs "client", and usually "secret"`);
  const url = bare(at ?? `https://${kind}.com`), host = new URL(url).hostname, allow = (l.allow ?? []).map(String);
  const api = host === 'github.com' ? 'https://api.github.com' : host.endsWith('.ghe.com') ? `https://api.${host}` : `${url}/api/v3`;
  return { kind: kind === 'gitlab' ? 'oidc' : kind, url, api, client: String(l.client), secret: l.secret ?? '', scope: l.scope, trustEmail: l.trustEmail === true, allow, name: l.name ?? NAMES.find(([r]) => r.test(host))?.[1] ?? host, wide: !allow.length && OUTSIDE.test(url) };
}

export function createLogin({ providers, back, get = fetch, now = Date.now }) {
  const going = new Map(), known = new Map();
  const ask = async (url, o = {}, what = 'The sign-in service') => { let r; try { r = await get(url, { ...o, redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json', 'user-agent': 'wonderwall', ...o.headers } }); } catch { throw new Oops(502, `${what} does not answer`); } const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = null; } return { ok: r.ok && !!j, status: r.status, j }; };
  const cached = async (url, max, force) => { const c = known.get(url); if (c && now() - c.at < (force ? 30_000 : max)) return c.j; const { ok, j } = await ask(url); need(ok, 'The sign-in service gave no usable answer', 502); known.set(url, { at: now(), j }); return j; };
  const about = async p => { const d = await cached(`${p.url}/.well-known/openid-configuration`, 3_600_000); need(bare(d.issuer) === p.url, 'The sign-in service calls itself something else than in the settings', 502); return d; };

  /** Step 1: where to send this browser. `state` goes in a cookie, so that only this browser can come back with it. */
  async function begin(n, next) {
    const p = providers[n]; need(p && p.kind !== 'accounts', 'Nothing here', 404); for (const [k, g] of going) if (g.ends < now() || going.size > 5000) going.delete(k);
    const state = token(24), nonce = token(16), verifier = token(32), q = new URLSearchParams({ client_id: p.client, redirect_uri: back, response_type: 'code', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }); let url;
    if (p.kind === 'github') { q.set('scope', p.scope ?? (p.allow.some(a => !/[.@]/.test(a)) ? 'read:user user:email read:org' : 'read:user user:email')); url = `${p.url}/login/oauth/authorize?${q}`; }
    else { const d = await about(p); q.set('scope', p.scope ?? 'openid profile email'); q.set('nonce', nonce); url = `${d.authorization_endpoint}${d.authorization_endpoint.includes('?') ? '&' : '?'}${q}`; }
    going.set(state, { n, nonce, verifier, next, ends: now() + 600_000 }); return { state, url };
  }
  /** Step 2: they are back, with a code. Who is it? */
  async function finish(q, cookie) {
    const state = q.get('state') ?? '', g = going.get(state); going.delete(state); need(g && g.ends > now() && cookie === state, 'That took too long, or it started in another browser. Try again', 400);
    const p = providers[g.n]; if (q.get('error')) throw new Oops(403, q.get('error') === 'access_denied' ? 'You were not let in' : `${p.name} said no: ${(q.get('error_description') ?? q.get('error')).slice(0, 160)}`); need(q.get('code'), 'Something is missing. Try again', 400);
    const who = p.kind === 'github' ? await github(p, q.get('code'), g) : await oidc(p, q.get('code'), g); return { who, next: g.next, name: p.name };
  }
  const swap = async (p, url, code, g, basic) => { const f = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: back, code_verifier: g.verifier, client_id: p.client, ...(p.secret && !basic ? { client_secret: p.secret } : {}) }), enc = s => encodeURIComponent(s).replace(/%20/g, '+');
    const { ok, j } = await ask(url, { method: 'POST', body: f.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', ...(p.secret && basic ? { authorization: `Basic ${Buffer.from(`${enc(p.client)}:${enc(p.secret)}`).toString('base64')}` } : {}) } }, p.name); need(ok && !j.error, `${p.name} did not accept us. The host can check "client" and "secret"`, 502); return j; };

  async function github(p, code, g) {
    const t = await swap(p, `${p.url}/login/oauth/access_token`, code, g, false), h = { authorization: `Bearer ${t.access_token}`, accept: 'application/vnd.github+json' }, me = await ask(`${p.api}/user`, { headers: h }, p.name); need(me.ok && me.j.id, `${p.name} did not say who you are`, 502);
    const mails = await ask(`${p.api}/user/emails`, { headers: h }, p.name), mail = mails.ok && Array.isArray(mails.j) ? mails.j.find(m => m.primary && m.verified) : null, login = String(me.j.login);
    const inside = async a => { const [org, team] = a.replace(/^group:/, '').split('/'), e = encodeURIComponent, r = await ask(team ? `${p.api}/orgs/${e(org)}/teams/${e(team)}/memberships/${e(login)}` : `${p.api}/user/memberships/orgs/${e(org)}`, { headers: h }, p.name); return r.ok && r.j.state === 'active'; };
    await letIn(p, { mail: mail?.email, sure: !!mail, inside }); return { source: p.url, sub: String(me.j.id), name: me.j.name || login, email: mail?.email ?? null, sure: !!mail };
  }
  async function oidc(p, code, g) {
    const d = await about(p), ways = d.token_endpoint_auth_methods_supported ?? ['client_secret_basic'], t = await swap(p, d.token_endpoint, code, g, ways.includes('client_secret_basic')); need(t.id_token, `${p.name} did not say who you are`, 502);
    const c = await read(p, d, t.id_token, g.nonce); let more = {}; if (d.userinfo_endpoint && t.access_token && (!c.email || !c.name || !c.groups)) { const u = await ask(d.userinfo_endpoint, { headers: { authorization: `Bearer ${t.access_token}` } }, p.name); if (u.ok && u.j.sub === c.sub) more = u.j; }
    const all = { ...more, ...c }, mail = all.email, sure = !!mail && (all.email_verified === true || all.email_verified === 'true' || p.trustEmail), groups = [].concat(c.groups ?? [], more.groups ?? [], c.roles ?? []).map(String);
    await letIn(p, { mail, sure, inside: async a => groups.includes(a.replace(/^group:/, '')) }); return { source: p.url, sub: String(c.sub), name: all.name || all.preferred_username || all.nickname, email: mail ?? null, sure };
  }
  /** Is this really from them, for us, for this visit, and still fresh? */
  async function read(p, d, jwt, nonce) {
    const bad = why => { throw new Oops(502, `The answer from ${p.name} does not add up: ${why}`); }, part = String(jwt).split('.'); if (part.length !== 3) bad('no token'); let head, c; try { head = b64(part[0]); c = b64(part[1]); } catch { bad('unreadable'); }
    if (!Object.hasOwn(HASH, head.alg)) bad('unknown signature'); const pick = s => (s.keys ?? []).find(k => (!head.kid || k.kid === head.kid) && (k.use ?? 'sig') === 'sig' && (!k.alg || k.alg === head.alg) && k.kty === (head.alg === 'EdDSA' ? 'OKP' : head.alg.startsWith('ES') ? 'EC' : 'RSA'));
    const jwk = pick(await cached(d.jwks_uri, 600_000)) ?? pick(await cached(d.jwks_uri, 600_000, true)); if (!jwk) bad('unknown key');
    const key = createPublicKey({ key: jwk, format: 'jwk' }), how = head.alg.startsWith('PS') ? { key, padding: 6, saltLength: -1 } : head.alg.startsWith('ES') ? { key, dsaEncoding: 'ieee-p1363' } : key; if (!verify(HASH[head.alg], Buffer.from(`${part[0]}.${part[1]}`), how, Buffer.from(part[2], 'base64url'))) bad('wrong signature');
    const t = now() / 1000, aud = [].concat(c.aud); if (c.iss !== d.issuer) bad('wrong sender'); if (!aud.includes(p.client) || (aud.length > 1 && c.azp !== p.client)) bad('not for us'); if (!(c.exp > t - 60) || (c.iat && c.iat > t + 60) || (c.nbf && c.nbf > t + 60)) bad('too old'); if (c.nonce !== nonce) bad('not this visit'); if (!c.sub) bad('nobody'); return c;
  }
  /** "allow" holds email domains, addresses, organisations, teams or groups. Empty: everybody the service lets through. */
  async function letIn(p, { mail, sure, inside }) {
    if (!p.allow.length) return; for (const a of p.allow) { const l = a.toLowerCase(); if (!a.startsWith('group:') && /[.@]/.test(a) && !a.includes('/')) { if (sure && (l.includes('@') ? mail.toLowerCase() === l : mail.toLowerCase().split('@')[1] === l)) return; } else if (await inside(a)) return; }
    throw new Oops(403, mail && !sure ? `${p.name} did not confirm your email address` : 'You are signed in, but not on the list of this Wonderwall');
  }
  return { begin, finish };
}
