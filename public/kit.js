/** Small helpers: build elements, call the server, write time. */
export const face = (() => { try { return JSON.parse(document.getElementById('face').textContent); } catch { return { name: 'wonderwall', words: {}, asks: [], login: [], forges: [] }; } })();
/** Every text on screen goes through here, so that a host can translate or change it. `%` is filled in. */
export const t = (s, ...v) => { let i = 0; return (face.words[s] ?? s).replace(/%/g, () => v[i++] ?? '%'); };
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.'), svg = ['svg', 'path', 'circle'].includes(name), el = svg ? document.createElementNS('http://www.w3.org/2000/svg', name) : document.createElement(name);
  if (cls.length) el.setAttribute('class', cls.join(' '));
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style') for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b); else if (k === 'value') el.value = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter(k => k != null && k !== false)); return el;
}
export async function call(method, path, body) {
  let r; try { r = await fetch(`/api/${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); } catch { throw new Error(t('No connection')); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(t(d.error ?? 'Something broke')), { status: r.status, login: d.login }); return d;
}
export const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
export const newId = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(9)))).replace(/\+/g, '-').replace(/\//g, '_');
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const span = ms => { const m = Math.max(0, ms) / 6e4, u = m / 60, d = u / 24; return m < 1 ? t('now') : u < 1 ? `${Math.floor(m)}m` : d < 1 ? `${Math.floor(u)}h` : d < 100 ? `${Math.floor(d)}d` : `${Math.round(d / 30.4)}mo`; };
let hide; export function toast(text) { const e = document.getElementById('toast') ?? h('div', { id: 'toast', role: 'status' }); (document.querySelector('dialog[open]') ?? document.body).append(e); e.textContent = text; e.classList.add('on'); clearTimeout(hide); hide = setTimeout(() => e.classList.remove('on'), 2800); }
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); } catch { const a = h('textarea', { value: text }); (document.querySelector('dialog[open]') ?? document.body).append(a); a.select(); document.execCommand('copy'); a.remove(); }
  toast(t('Copied'));
}
export const code = text => h('button.code', { type: 'button', onclick: () => copy(text), 'aria-label': `${t('copy')}: ${text}` }, h('span', {}, text), h('small', {}, t('copy')));
export const mark = () => (face.logo ? h('img.brand', { src: '/logo', alt: '' }) : h('span.mark', { 'aria-hidden': 'true' }, h('i'), h('i')));
export const logo = () => h('a.logo', { href: '/' }, mark(), face.name);
/** One line to type on. `send` gets the words and the field. */
export const field = (hint, max, send, { type = 'text', value = '', key = 'send', ...more } = {}) => { const i = h('input', { placeholder: hint, 'aria-label': hint, maxlength: max, autocomplete: 'off', enterkeyhint: key, type, value, ...more }); return h('form.ask', { onsubmit: e => { e.preventDefault(); const v = i.value.trim(); if (v) send(v, i); } }, i, h('button.enter', { 'aria-label': t('Send') }, h('kbd', {}, '⏎'))); };
