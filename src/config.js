/** Settings: one optional file, wonderwall.json. Every setting can also come from the environment: "forge" is WONDERWALL_FORGE. */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

const str = v => typeof v === 'string', num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0, yes = v => typeof v === 'boolean', list = v => Array.isArray(v), obj = v => !!v && typeof v === 'object' && !Array.isArray(v), or = (...f) => v => f.some(x => x(v)), url = v => str(v) && /^https?:\/\/[^\s/]+/.test(v);
/* name: [what is allowed, the value when nobody says anything, how to say what is allowed] */
export const SETTINGS = {
  port: [num, 3500, 'a number'], host: [str, '0.0.0.0', 'an address'], url: [or(url, v => v === ''), '', 'your public web address'], proxy: [yes, false, 'true or false'], data: [str, '~/.wonderwall', 'a folder'],
  name: [str, 'wonderwall', 'a text'], logo: [str, '', 'an image file'], theme: [v => ['dark', 'light', 'auto'].includes(v), 'dark', 'dark, light or auto'], colors: [obj, {}, 'colours by name'], language: [str, 'en', 'a language'], words: [obj, {}, 'texts by name'],
  about: [str, '', 'a text'], agents: [or(list, v => v === false), null, 'a list of agents, or false'], asks: [list, [], 'a list of buttons'], nudges: [list, [], 'a list of questions'], joinIn: [yes, true, 'true or false'], aiPerHour: [num, 200, 'a number'],
  login: [or(list, obj, str), null, 'accounts, github, gitlab, or the address of your sign-in service'], guests: [yes, false, 'true or false'], admins: [list, [], 'a list of email addresses'], sessionHours: [num, 12, 'a number'], scim: [str, '', 'a secret'],
  forge: [or(url, list), null, 'the address of a repository'], forgeSecret: [str, '', 'a secret'], tell: [list, [], 'a list of web addresses'], keepDays: [num, 0, 'a number of days'], metrics: [str, '', 'a secret'], log: [v => ['text', 'json'].includes(v), 'text', 'text or json'],
};
const read = v => { try { return JSON.parse(v); } catch { return v; } };
/** "$NAME" becomes the value of NAME, so that secrets stay out of the file. */
const fill = (v, env, at) => {
  if (str(v)) { const m = /^\$([A-Z][A-Z0-9_]*)$/.exec(v); if (!m) return v; if (env[m[1]] === undefined) throw new Error(`"${at}" needs ${m[1]}, and that is not set`); return env[m[1]]; }
  if (list(v)) return v.map((x, i) => fill(x, env, `${at}[${i}]`)); if (obj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, env, `${at}.${k}`)])); return v;
};
export function readConfig(env = process.env, file = env.WONDERWALL_CONFIG || (existsSync('wonderwall.json') ? 'wonderwall.json' : '')) {
  let raw = {}; if (file) { try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Cannot read ${file}: ${e.message}`); } if (!obj(raw)) throw new Error(`${file} must hold { ... }`); }
  const envName = k => `WONDERWALL_${k.replace(/[A-Z]/g, c => `_${c}`).toUpperCase()}`, out = {};
  for (const k of Object.keys(raw)) if (!Object.hasOwn(SETTINGS, k) && k !== '$schema') throw new Error(`Unknown setting "${k}" in ${file}. Choose from ${Object.keys(SETTINGS).join(', ')}`);
  for (const [k, [ok, normal, say]] of Object.entries(SETTINGS)) {
    const given = env[envName(k)] ?? (k === 'port' ? env.PORT : k === 'host' ? env.HOST : undefined); let v = given !== undefined && given !== '' ? (ok(given) && !/^\s*[[{]/.test(given) ? given : read(given)) : raw[k];
    if (v === undefined || v === null) v = normal; else { v = fill(v, env, k); if (!ok(v)) throw new Error(`"${k}" should be ${say}`); } out[k] = v;
  }
  out.data = resolve(out.data.replace(/^~(?=$|\/)/, homedir())); out.url = out.url.replace(/\/+$/, '');
  if (out.logo && !isAbsolute(out.logo)) out.logo = file ? resolve(file, '..', out.logo) : resolve(out.logo);
  for (const [k, v] of Object.entries(out.colors)) if (!/^(bg|up|line|text|soft|accent|ink|[0-7])$/.test(k) || !/^#[0-9a-f]{3,8}$/i.test(v)) throw new Error(`"colors.${k}" should be a colour like #ff5a36. Names: bg, up, line, text, soft, accent, ink, and 0 to 7 for people`);
  out.asks = out.asks.map(a => { if (!str(a?.label) || !str(a?.say)) throw new Error('Each of "asks" needs a "label" and what to "say"'); return { label: a.label.slice(0, 30), say: a.say.slice(0, 500) }; });
  out.login = out.login == null ? [] : (list(out.login) ? out.login : [out.login]).map(l => (str(l) ? { with: l } : l)); out.forge = out.forge == null ? [] : list(out.forge) ? out.forge : [out.forge];
  if (out.login.length && out.login.some(l => l.with !== 'accounts') && !out.url) throw new Error('Signing in elsewhere needs "url", the address people use for Wonderwall, such as https://wonderwall.example.com');
  out.file = file ? resolve(file) : ''; out.db = join(out.data, 'wonderwall.db'); return out;
}
