/** Coming in: with the company account, or with one of our own. */
import { call, face, h, logo, t, toast } from '/kit.js';
const app = document.getElementById('app'), q = new URLSearchParams(location.search), code = /^\/join\/([\w-]+)$/.exec(location.pathname)?.[1], next = /^\/(t\/[\w-]+(\/[\w-]+)?|admin)?$/.test(q.get('next') ?? '') ? q.get('next') : '/';
const input = (name, hint, type, more = {}) => h('input', { name, placeholder: hint, 'aria-label': hint, type, required: true, ...more }), show = (...x) => app.replaceChildren(h('header.top', {}, logo()), h('section.hello', {}, h('div.meet', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div.ways', {}, ...x), q.get('why') ? h('p.why', {}, h('mark', {}, t(q.get('why')))) : null));
const form = (label, path, kids, more = {}) => h('form', { onsubmit: async e => { e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true; try { await call('POST', path, { ...Object.fromEntries(new FormData(e.target)), ...more }); location.href = next; } catch (x) { toast(x.message); b.disabled = false; } } }, kids, h('button.btn', {}, label));

if (code) {
  try { const i = await call('GET', `invited?code=${encodeURIComponent(code)}`);
    show(form(t(i.name ? 'Save' : 'Join'), 'signup', [i.name ? h('h3', {}, i.name) : [input('name', t('Your name'), 'text', { maxlength: 40, autocomplete: 'name' }), input('email', t('Email'), 'email', { autocomplete: 'username' })], i.name ? h('input', { type: 'hidden', name: 'email', value: i.email, autocomplete: 'username' }) : null, input('password', t(i.name ? 'New password' : 'Password, 10 characters or more'), 'password', { minlength: 10, maxlength: 200, autocomplete: 'new-password' })], { invite: code })); app.querySelector('input:not([type=hidden])').focus();
  } catch (e) { show(h('p', {}, e.message)); }
} else {
  const away = face.login.filter(l => !l.own), own = face.login.some(l => l.own), to = l => `/login/${l.i}?next=${encodeURIComponent(next)}`;
  if (away.length === 1 && !own && !q.get('why') && !q.has('stay')) location.replace(to(away[0]));
  else { show(...away.map(l => h('a.btn', { href: to(l) }, t('Continue with %', l.name))), away.length && own ? h('div.or') : null, own ? form(t('Sign in'), 'signin', [input('email', t('Email'), 'email', { autocomplete: 'username' }), input('password', t('Password'), 'password', { autocomplete: 'current-password' })]) : null); app.querySelector('input')?.focus(); }
}
