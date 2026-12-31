import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { readConfig } from './config.js';
import { openDb } from './db.js';
import { createPeople } from './people.js';
import { createWonderwall, lan, VERSION } from './server.js';

const env = process.env, [what, more] = process.argv.slice(2).filter(a => !a.startsWith('-')), has = (...f) => f.some(x => process.argv.includes(x)), stop = m => { console.error(`\n  ${m}\n`); process.exit(1); };
if (has('--help', '-h')) { console.log(`\n  wonderwall                   start, and open it\n  wonderwall --demo            start with a made-up team at the table\n  wonderwall check             try the settings and every AI, then stop\n  wonderwall admin <email>     a link to become admin, or to choose a new password\n  wonderwall backup <file>     copy the database, also while Wonderwall runs\n\n  Settings live in wonderwall.json or in the environment. All of them: https://github.com/rickthegreatest/wonderwall#settings\n`); process.exit(); }
if (has('--version', '-v')) { console.log(VERSION); process.exit(); }
let c; try { c = readConfig(); } catch (e) { stop(e.message); }
const demo = has('--demo'); if (demo) c.db = join(c.data, 'demo.db'); mkdirSync(c.data, { recursive: true, mode: 0o700 });
if (what === 'backup') { if (!more) stop('Where to? wonderwall backup wonderwall-backup.db'); if (existsSync(more)) stop(`${more} exists already`); if (!existsSync(c.db)) stop(`No database at ${c.db}`); mkdirSync(dirname(resolve(more)), { recursive: true }); const db = openDb(c.db); db.copy(resolve(more)); db.close(); console.log(`\n  saved ${more}\n`); process.exit(); }
const web = c.url || `http://localhost:${c.port}`;
if (what === 'admin') { if (!c.login.some(l => l.with === 'accounts')) stop('This is for "login": "accounts". For other services, put the address in "admins"'); const db = openDb(c.db), people = createPeople(db), p = more && db.one(`SELECT * FROM people WHERE source='accounts' AND sub=?`, more.toLowerCase()); if (p) people.setRole({ name: 'host' }, p.id, 'admin'); console.log(`\n  ${p ? `${p.name} is admin. A new password` : 'Become admin'}:\n  ${web}/join/${people.invite({ name: 'host' }, 'admin', p?.id)}\n`); db.close(); process.exit(); }
if (what && what !== 'check') stop(`Unknown: ${what}. Try wonderwall --help`);

let j; try { j = createWonderwall(what === 'check' ? { ...c, db: ':memory:' } : c, { dev: env.DEV === '1' }); } catch (e) { stop(e.message); }
const { server, core, bots, people, providers, close } = j;
if (what === 'check') {
  console.log(`\n  settings   ${c.file || 'defaults and environment'}\n  sign in    ${providers.map(p => p.name).join(', ') || 'nobody has to'}`); let bad = 0;
  await Promise.all(bots.map(async a => { const t = Date.now(), stop = new AbortController(), late = setTimeout(() => stop.abort(), 45_000); let got = '', first = 0; try { if (a.missing) throw new Error(`${a.missing} is not installed`); await a.run('The question: "Is anybody there?"\n\nThe wall:\n(empty)\n\nGive 1 idea.', x => { first ||= Date.now() - t; got += x; }, stop.signal); if (!got.trim()) throw new Error('no answer'); console.log(`  ${a.name.padEnd(10)} answers in ${(first / 1000).toFixed(1)}s${a.locked ? '' : ', named by you: only for tables you trust'}`); } catch (e) { bad = 1; console.log(`  ${a.name.padEnd(10)} ${e.message}`); } clearTimeout(late); a.close(); }));
  if (!bots.length) console.log('  no AI      install Claude Code or opencode, or name one in "agents"'); console.log(''); process.exit(bad);
}
const path = demo ? `/t/${(await import('./demo.js')).demo(core, bots)}` : '/';
server.on('error', e => stop(e.code === 'EADDRINUSE' ? `Port ${c.port} is taken. Try: PORT=${c.port + 1} wonderwall` : e.message));
server.listen(c.port, c.host, () => {
  const net = !c.url && c.host === '0.0.0.0' ? lan() : null, first = providers.some(p => p.kind === 'accounts') && people.empty() ? `${web}/join/${people.invite({ name: 'host' }, 'admin')}` : null, here = first ?? `${web}${path}`, row = (a, b) => console.log(`  ${a.padEnd(9)}${b}`);
  console.log(`\n  wonderwall ${VERSION}\n`); row('you', here); if (first) row('', 'the first account is admin; this link works once'); if (net) row('others', `http://${net}:${c.port}${path}`); row('AI', bots.map(b => (b.missing ? `${b.name} (not installed)` : b.name)).join(', ') || 'none yet. Install Claude Code or opencode, or name one in wonderwall.json');
  for (const b of bots) if (!b.locked) row('', `${b.name} is an agent you named: it may do more than write. Only for tables you trust`); for (const p of providers) if (p.wide) row('', `anybody with a ${p.name} account can sign in. Use "allow" to choose who`); console.log('');
  if (process.stdout.isTTY && !env.CI) spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [here], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => close().then(() => process.exit()));
