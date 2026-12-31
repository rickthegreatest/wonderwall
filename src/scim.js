/** The company directory tells us who works there (SCIM 2.0). Somebody leaves: their account is off and their screen closes at once. */
import { hash, need, Oops, token } from './db.js';
const USER = 'urn:ietf:params:scim:schemas:core:2.0:User', LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse', FAIL = 'urn:ietf:params:scim:api:messages:2.0:Error', yes = v => v === true || String(v).toLowerCase() === 'true';

export function createScim(people, secret, home) {
  const { one, all, run } = people.db, show = p => ({ schemas: [USER], id: p.id, externalId: p.ext ?? undefined, userName: p.login ?? p.email ?? p.sub, displayName: p.name, name: { formatted: p.name }, emails: p.email ? [{ value: p.email, primary: true }] : [], active: !!p.active, meta: { resourceType: 'User', created: new Date(p.created_at).toISOString(), location: `${home()}/scim/v2/Users/${p.id}` } });
  const name = b => [b.displayName, b.name?.formatted, [b.name?.givenName, b.name?.familyName].filter(Boolean).join(' '), b.userName].find(x => typeof x === 'string' && x.trim())?.trim().slice(0, 40), mail = b => { const m = String((b.emails?.find?.(e => e.primary) ?? b.emails?.[0])?.value ?? b.userName ?? '').trim().toLowerCase().slice(0, 254); return m.includes('@') ? m : null; };
  const get = id => { const p = people.get(id); need(p, 'No such user', 404); return p; };
  const change = (id, b) => { const p = get(id), word = (v, old) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 254) : old); run(`UPDATE people SET name=?, email=?, login=?, ext=? WHERE id=?`, name({ ...b, userName: null }) ?? p.name, mail(b) ?? p.email, word(b.userName, p.login), word(b.externalId, p.ext), id); if (b.active !== undefined) people.setActive(null, id, yes(b.active)); return show(get(id)); };
  /** Answers `[status, body]`. */
  function answer(method, path, q, b, auth) {
    if (hash(/^Bearer (.+)$/i.exec(auth ?? '')?.[1] ?? '') !== hash(secret)) return [401, { schemas: [FAIL], status: '401', detail: 'Wrong token' }];
    try {
      if (method === 'GET' && path === '/ServiceProviderConfig') return [200, { schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'], patch: { supported: true }, bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 }, filter: { supported: true, maxResults: 200 }, changePassword: { supported: false }, sort: { supported: false }, etag: { supported: false }, authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Bearer token', description: 'The "scim" setting' }] }];
      if (method === 'GET' && path === '/ResourceTypes') return [200, { schemas: [LIST], totalResults: 1, Resources: [{ schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'], id: 'User', name: 'User', endpoint: '/Users', schema: USER }] }];
      if (path === '/Groups' && method === 'GET') return [200, { schemas: [LIST], totalResults: 0, startIndex: 1, itemsPerPage: 0, Resources: [] }];
      const m = /^\/Users(?:\/([\w-]+))?$/.exec(path); need(m, 'Nothing here', 404);
      if (!m[1] && method === 'GET') { const f = /^\s*(userName|externalId|emails\.value|emails\[type eq "work"\]\.value)\s+eq\s+"([^"]*)"\s*$/i.exec(q.get('filter') ?? ''); need(f || !q.get('filter'), 'This filter is not supported', 400); const start = Math.max(1, Number(q.get('startIndex')) || 1), n = Math.min(200, Number(q.get('count') ?? 100) || 0);
        const rows = f ? (/^ext/i.test(f[1]) ? all(`SELECT * FROM people WHERE ext=?`, f[2]) : /^user/i.test(f[1]) ? all(`SELECT * FROM people WHERE lower(coalesce(login, email))=?`, f[2].toLowerCase()) : all(`SELECT * FROM people WHERE email=?`, f[2].toLowerCase())) : all(`SELECT * FROM people ORDER BY created_at, id LIMIT ? OFFSET ?`, n, start - 1); return [200, { schemas: [LIST], totalResults: f ? rows.length : one(`SELECT count(*) n FROM people`).n, startIndex: start, itemsPerPage: rows.length, Resources: rows.map(show) }]; }
      if (!m[1] && method === 'POST') { need(typeof b.userName === 'string' && b.userName.trim(), 'userName is missing', 400); const login = b.userName.trim().slice(0, 254), address = mail(b), ext = b.externalId == null ? null : String(b.externalId).slice(0, 254), old = one(`SELECT 1 FROM people WHERE lower(coalesce(login, email))=? OR email=?`, login.toLowerCase(), address); if (old) return [409, { schemas: [FAIL], status: '409', scimType: 'uniqueness', detail: 'This user exists' }];
        const id = token(9); run(`INSERT INTO people(id,name,email,source,sub,ext,login,active,created_at) VALUES(?,?,?,'scim',?,?,?,?,?)`, id, name(b), address, login.toLowerCase(), ext, login, b.active === undefined || yes(b.active) ? 1 : 0, Date.now()); people.audit('added by the directory', get(id)); return [201, show(get(id))]; }
      if (method === 'GET') return [200, show(get(m[1]))]; if (method === 'PUT') return [200, change(m[1], b)]; if (method === 'DELETE') { get(m[1]); people.setActive(null, m[1], false); return [204, null]; }
      if (method === 'PATCH') { const o = {}; for (const x of b.Operations ?? []) { if (!/^(add|replace|remove)$/i.test(x.op ?? '')) throw new Oops(400, 'Unknown operation'); if (x.path) o[/^emails/i.test(x.path) ? 'mail' : /^name\.formatted$/i.test(x.path) ? 'displayName' : x.path] = x.value; else Object.assign(o, x.value); } if (typeof o.mail === 'string') o.emails = [{ value: o.mail, primary: true }]; return [200, change(m[1], o)]; }
      need(false, 'Not that way', 405);
    } catch (e) { if (!(e instanceof Oops)) throw e; return [e.status, { schemas: [FAIL], status: String(e.status), detail: e.message }]; }
  }
  return answer;
}
