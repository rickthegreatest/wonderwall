/** From wall to work: open a filled-in issue in GitHub, GitHub Enterprise, GitLab, Gitea, Forgejo or Azure DevOps, and let their webhooks run the clock. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { hash } from './db.js';

const e = encodeURIComponent;
export const describeForge = f => { const o = typeof f === 'string' ? { url: f } : f, url = String(o.url ?? '').replace(/\/+$|\.git$/g, ''), u = new URL(url), kind = o.kind ?? (/gitlab/.test(u.host) ? 'gitlab' : /dev\.azure\.com|visualstudio\.com/.test(u.host) ? 'azure' : 'github'); if (!['github', 'gitlab', 'gitea', 'azure'].includes(kind)) throw new Error(`Unknown kind of forge: ${kind}`); return { url, kind, name: o.name ?? u.pathname.slice(1) }; };
/** No key needed: the page opens with everything filled in, in the browser where people are signed in already. */
export function issueLink(f, title, body) {
  const [path, t, b] = { github: ['/issues/new', 'title', 'body'], gitea: ['/issues/new', 'title', 'body'], gitlab: ['/-/issues/new', 'issue[title]', 'issue[description]'], azure: ['/_workitems/create/Issue', '[System.Title]', '[System.Description]'] }[f.kind];
  let text = body; const make = () => `${f.url}${path}?${e(t)}=${e(title)}&${e(b)}=${e(text)}`; while (make().length > 7000) text = `${text.slice(0, Math.floor(text.length * .8)).trimEnd()}…`; return make();
}
export const issueBody = (s, url) => `${s.plan ? `${s.plan}\n\n` : ''}${s.cards.filter(c => c.picked).map(c => `**${c.text}**${c.kids.map(k => `\n- ${k.text}`).join('')}`).join('\n\n')}`.slice(0, 5000).replace(/^/, `Everything the team said, for people and agents: ${url}.md\n\n`);

const equal = (a, b) => { const x = Buffer.from(hash(a)), y = Buffer.from(hash(b)); return timingSafeEqual(x, y); };
/** Is this webhook really from our forge? */
export function real(headers, raw, secret) {
  if (!secret) return false; if (headers['x-gitlab-token']) return equal(String(headers['x-gitlab-token']), secret);
  const sig = String(headers['x-hub-signature-256'] ?? '').replace(/^sha256=/, '') || String(headers['x-gitea-signature'] ?? ''); return !!sig && equal(sig, createHmac('sha256', secret).update(raw).digest('hex'));
}
/** What does it mean for the clock? `{ brief, to, issue }`, or nothing. */
export function understand(headers, b) {
  const pr = b.pull_request ?? (b.object_kind === 'merge_request' ? b.object_attributes : null), is = !pr && (b.issue ?? (b.object_kind === 'issue' ? b.object_attributes : null)), it = pr || is; if (!it || b.comment) return null;
  const brief = /\/b\/([\w-]{20,64})/.exec(`${it.body ?? it.description ?? ''}`)?.[1]; if (!brief) return null; const act = b.action ?? b.object_attributes?.action, link = it.html_url ?? it.url;
  if (is) return { brief, issue: /^(opened|open|edited|update)$/.test(act) ? link : undefined, to: (act === 'closed' && it.state_reason !== 'not_planned' && it.state_reason !== 'duplicate') || act === 'close' ? 'live' : undefined };
  const into = it.base?.ref ?? it.target_branch, main = b.repository?.default_branch ?? b.project?.default_branch, merged = act === 'merge' || (act === 'closed' && it.merged === true);
  return { brief, to: merged ? (!main || !into || into === main ? 'live' : undefined) : /^(opened|open|reopened|reopen|ready_for_review|edited|update|synchronize)$/.test(act) ? 'build' : undefined };
}
/** Tell Slack, Mattermost, Google Chat or anything else that takes { "text": "…" }. */
export function tell(urls, text, log = () => {}) { const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return Promise.all(urls.map(u => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: safe }), signal: AbortSignal.timeout(5000) }).then(r => { if (!r.ok) log(`${new URL(u).host} said ${r.status}`); }, () => log(`${new URL(u).host} did not answer`)))); }
