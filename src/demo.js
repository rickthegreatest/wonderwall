/** A made-up team with questions in every stage, to see a full table. */
const D = 86_400_000;
export function demo(core, bots = []) {
  const { one, run } = core.db, old = one(`SELECT id FROM tables ORDER BY created_at LIMIT 1`); if (old) return old.id;
  const t = core.newTable('Corner shop'), now = Date.now(), chair = (n, i) => { core.sit(t, `demo-${t}-${i}`, n); return core.seatOf(t, `demo-${t}-${i}`); }, [noor, sam, alex] = ['Noor', 'Sam', 'Alex'].map(chair);
  core.seatAgents(t, bots.length ? bots : [{ id: 'claude', name: 'Claude' }]); const claude = core.agents(t)[0];
  /* [who, idea, backed by, [[who, and…]], chosen] */
  const storm = (question, ago, ideas, sparks, { start = null, live = null, step = null, plan = null, agreed = [] } = {}) => {
    const id = core.newStorm(noor, question), at = d => now - ago * D + d * D;
    for (const [by, text, likes = [], kids = [], picked] of ideas) { const c = core.add(by, id, text).id; likes.forEach(s => core.like(s, id, c, true)); kids.forEach(([s, k]) => core.add(s, id, k, c)); if (picked) core.pick(noor, id, c, true); }
    [noor, sam, alex, claude].forEach(s => run(`INSERT OR IGNORE INTO here VALUES(?,?)`, id, s.id)); run(`DELETE FROM events WHERE storm=?`, id); sparks.forEach((d, i) => run(`INSERT INTO events VALUES(?,?,?)`, id, [noor, sam, alex, claude][(i * 7 + (i >> 1)) % 4].id, at(d)));
    run(`UPDATE storms SET created_at=?, ready_at=?, start_at=?, live_at=?, step=?, was='open', plan=? WHERE id=?`, at(0), (start && at(start - .2)) ?? (step === 'ready' ? at(sparks.at(-1)) : null), start && at(start), live && at(live), step ?? (live ? 'live' : start ? 'build' : 'open'), plan, id); agreed.forEach(s => run(`INSERT INTO agreed VALUES(?,?)`, id, s.id)); return id;
  };
  storm('Keep selling when the internet is down', 120, [[sam, 'Take the order, charge the card later', [noor, alex], [[claude, 'only up to $100, so a failed card never hurts']], 1], [noor, 'Paper slips']], [0, .2, 11, 30, 30.1, 31, 55, 57], { start: 58, live: 71 });
  storm('What may an agent do with refunds?', 66, [[noor, 'Up to $50 by itself, above that it asks', [sam, alex], [[alex, 'and it always says sorry first']], 1], [claude, 'Let the customer choose the amount']], [0, .1, 6, 13, 13.1, 27, 34, 34.2, 35], { start: 36, live: 40 });
  storm('Order again with one tap', 51, [[alex, 'A button in the parcel email', [noor, sam], [], 1]], [0, 8, 8.1, 19, 20], { start: 20.4, live: 23 });
  storm('An app for the watch', 30, [[sam, 'Show the queue number']], [0, 3], { step: 'gone' });
  storm('Can the shop stay open at night, without staff?', 19, [[sam, 'Members open the door with their phone', [noor, alex], [[noor, 'and the lights follow you'], [claude, 'and the door says good night by name']], 1], [alex, 'A vending wall outside', [sam]]], [0, .1, .3, 9, 9.1, 16, 16.8], { step: 'ready', agreed: [noor, sam], plan: 'Members can walk in at night, take what they need and pay by walking out.\n- A door that opens with the member’s phone\n- Lights that follow whoever is inside\n- A number to call that a person answers\n? Is a member anybody with an account, or only people we have met in the shop?' });
  storm('Nobody reads our release notes', 3, [[alex, 'One sentence, at the moment you first meet the new thing', [noor, sam]], [noor, 'Stop writing them', [alex]], [claude, 'Hide one false entry in each release and reward whoever spots it', [sam]]], [0, .1, 1.9, 2]);
  storm('How do you book something for a friend?', 5 / 24, [[noor, 'Pay now, the friend picks the time', [sam, alex], [[sam, 'and they get a day to change their mind']]], [sam, 'Send a card with your budget on it', [noor]], [claude, 'A mystery slot: they find out on the day itself', [alex, noor], [[alex, 'and you get a picture of their face']]], [alex, 'Book for “a friend”, fill in the name at the door'], [noor, 'Share your screen while you book together'], [claude, 'One link that both of you can still change until the day before']], [0, .02, .16, .17]);
  return t;
}
