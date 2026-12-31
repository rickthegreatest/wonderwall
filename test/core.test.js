import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { createCore, same, span } from '../src/core.js';
import { openDb } from '../src/db.js';
import { assert } from './help.js';

function team(more) { let t = 1e12; const db = openDb(), core = createCore(db, { now: () => t, ...more }), id = core.newTable(), sit = n => { core.sit(id, n, n); return core.seatOf(id, n); }, [noor, sam] = ['Noor', 'Sam'].map(sit); core.seatAgents(id, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]); const storm = core.newStorm(noor, 'Why wait?'); return { db, core, id, noor, sam, storm, bot: core.agents(id)[0], later: ms => { t += ms; }, wall: () => core.wall(storm) }; }

test('two people with the same idea: one card with both of them', () => {
  const { core, noor, sam, storm, bot, wall } = team(); const a = core.add(noor, storm, 'Send a photo of the parcel'); assert.equal(a.twice, false);
  assert.deepEqual(core.add(sam, storm, 'Send photos of the parcel!'), { id: a.id, twice: true }); assert.equal(wall().length, 1); assert.deepEqual(wall()[0].likes.toSorted(), [noor.id, sam.id].toSorted()); assert.equal(wall()[0].twice, true);
  assert.equal(core.add(bot, storm, 'Send a photo of the parcel').twice, true); assert.equal(wall()[0].kids.length, 0, 'an AI that repeats somebody adds nothing'); assert.equal(same('Call them', 'Mail them'), false);
});
test('sending the same idea twice does no harm, and nobody can take over a card by its id', () => {
  const { core, noor, sam, storm, wall } = team(), id = 'abcdefghijkl'; core.add(noor, storm, 'Free coffee', null, id); core.add(noor, storm, 'Free coffee', null, id); assert.equal(wall().length, 1); assert.throws(() => core.add(sam, storm, 'Something else', null, id), /taken/); assert.throws(() => core.add(sam, storm, 'x', null, '../../etc'), /not an id/);
});
test('build on ideas, put one under another, pull it out, and what was built stays when an idea goes', () => {
  const { core, noor, sam, storm, wall } = team(), a = core.add(noor, storm, 'Lockers').id, b = core.add(sam, storm, 'Night delivery').id; core.add(sam, storm, 'and they light up', a); core.join(noor, storm, b, a); assert.equal(wall().length, 1); assert.equal(wall()[0].kids.length, 2); assert.equal(wall()[0].likes.length, 2);
  core.join(noor, storm, b, null); assert.equal(wall().length, 2); assert.throws(() => core.remove(sam, storm, a), /not yours/); core.remove(noor, storm, a); assert.deepEqual(wall().map(c => c.text), ['Night delivery', 'and they light up']);
});
test('people decide, an AI does not', () => {
  const { core, noor, storm, bot } = team(), a = core.add(bot, storm, 'Lockers').id; for (const f of [() => core.like(bot, storm, a, true), () => core.pick(bot, storm, a, true), () => core.join(bot, storm, a, null), () => core.clock(bot, storm, 'ready'), () => core.agree(bot, storm, true)]) assert.throws(f, /for people/);
  assert.equal(core.wall(storm)[0].likes.length, 0); core.edit(noor, storm, a, 'Lockers at the station'); core.remove(noor, storm, a); assert.equal(core.wall(storm).length, 0, 'anybody may tidy up after an AI');
});
test('a changed plan asks everybody again', () => {
  const { core, noor, sam, storm } = team(); core.pick(noor, storm, core.add(noor, storm, 'Lockers').id, true); assert.throws(() => core.plan(noor, storm, 'x'), /Choose first/); core.clock(noor, storm, 'ready'); core.plan(noor, storm, 'Lockers.\n? Which'); core.agree(noor, storm, true); core.agree(sam, storm, true); assert.equal(core.view(storm).meta.agreed.length, 2);
  core.plan(sam, storm, 'Lockers.\n? Which'); assert.equal(core.view(storm).meta.agreed.length, 2, 'the same words change nothing'); core.plan(sam, storm, 'Lockers at the station.'); assert.equal(core.view(storm).meta.agreed.length, 0);
});
test('the clock runs from the question to live, and can go back', () => {
  const { core, noor, storm, later, id } = team(), H = 3_600_000; assert.throws(() => core.clock(noor, storm, 'ready'), /at least one/); core.pick(noor, storm, core.add(noor, storm, 'Lockers').id, true); later(5 * H); core.clock(noor, storm, 'ready'); later(H); const { brief } = core.get(noor, storm); core.report(brief, 'build'); later(2 * H); core.report(brief, 'live');
  assert.deepEqual(core.table(id).lead, { count: 1, total: 8 * H, before: 6 * H }); core.report(brief, 'live'); core.clock(noor, storm, 'back'); assert.equal(core.table(id).lead, null); assert.throws(() => core.report('nope', 'live'), /does not exist/); assert.throws(() => core.report(brief, 'gone'), /Unknown/); assert.equal(span(26 * H), '1d');
});
test('old brainstorms leave when the host wants that, busy ones stay', () => {
  const { core, noor, storm, later, id } = team(), D = 86_400_000; later(40 * D); const fresh = core.newStorm(noor, 'New one'); assert.equal(core.forget(0), 0); assert.equal(core.forget(30), 1); assert.deepEqual(core.table(id).storms.map(s => s.id), [fresh]); assert.notEqual(storm, fresh);
});
test('the first AI is at the table, the others wait to be asked', () => { const { core, id, noor } = team(); assert.deepEqual(core.agents(id).map(a => !a.away), [true, false]); core.agent(noor, core.agents(id)[1].id, true); assert.deepEqual(core.agents(id).map(a => !a.away), [true, true]); });
test('settings: file, environment, secrets, and clear words when something is wrong', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'wonderwall-')), 'wonderwall.json'), read = (o, env = {}) => { writeFileSync(f, JSON.stringify(o)); return readConfig(env, f); };
  const c = read({ port: 80, forge: 'https://github.example.com/a/b', scim: '$TOKEN', url: 'https://wonderwall.example.com/' }, { TOKEN: 's3', WONDERWALL_NAME: 'Ideas', WONDERWALL_KEEP_DAYS: '30', WONDERWALL_AGENTS: '["claude"]', PORT: '99' }); assert.equal(c.port, 99); assert.equal(c.scim, 's3'); assert.equal(c.name, 'Ideas'); assert.equal(c.keepDays, 30); assert.deepEqual(c.agents, ['claude']); assert.deepEqual(c.forge, ['https://github.example.com/a/b']); assert.equal(c.url, 'https://wonderwall.example.com');
  assert.throws(() => read({ prot: 1 }), /Unknown setting "prot"/); assert.throws(() => read({ port: 'x' }), /"port" should be a number/); assert.throws(() => read({ scim: '$NOPE' }), /needs NOPE/); assert.throws(() => read({ colors: { bg: 'red;}' } }), /colour/); assert.throws(() => read({ login: 'https://acme.okta.com' }), /needs "url"/); assert.equal(read({ name: 'Costs $5' }).name, 'Costs $5');
});
