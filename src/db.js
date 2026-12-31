/** The database: one file, built into Node. */
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export class Oops extends Error { constructor(status, message) { super(message); this.status = status; } }
export const need = (ok, message, status = 409) => { if (!ok) throw new Oops(status, message); };
export const token = (n = 16) => randomBytes(n).toString('base64url');
export const hash = s => createHash('sha256').update(String(s)).digest('hex');
export const text = (s, max, what) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); need(s, `${what} is empty`, 400); need(s.length <= max, `${what} is too long, ${max} characters at most`, 400); return s; };

const STEPS = [`
  CREATE TABLE people(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, role TEXT NOT NULL DEFAULT 'member', source TEXT NOT NULL, sub TEXT NOT NULL, pass TEXT, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, seen_at INTEGER, UNIQUE(source, sub));
  CREATE TABLE sessions(hash TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, ends_at INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE invites(hash TEXT PRIMARY KEY, role TEXT NOT NULL, person TEXT REFERENCES people ON DELETE CASCADE, made_by TEXT, ends_at INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE audit(at INTEGER NOT NULL, who TEXT, name TEXT, what TEXT NOT NULL, about TEXT, ip TEXT);
  CREATE TABLE tables(id TEXT PRIMARY KEY, name TEXT, owner TEXT REFERENCES people ON DELETE SET NULL, created_at INTEGER NOT NULL);
  CREATE TABLE seats(id TEXT PRIMARY KEY, tbl TEXT NOT NULL REFERENCES tables ON DELETE CASCADE, person TEXT REFERENCES people ON DELETE SET NULL, agent TEXT, away INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, hue INTEGER NOT NULL, secret TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(tbl, secret));
  CREATE TABLE storms(id TEXT PRIMARY KEY, tbl TEXT NOT NULL REFERENCES tables ON DELETE CASCADE, text TEXT NOT NULL, step TEXT NOT NULL DEFAULT 'open', was TEXT, nudge TEXT, joins INTEGER NOT NULL DEFAULT 1, timer INTEGER, plan TEXT, issue TEXT, brief TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, ready_at INTEGER, start_at INTEGER, live_at INTEGER);
  CREATE TABLE here(storm TEXT NOT NULL REFERENCES storms ON DELETE CASCADE, seat TEXT NOT NULL REFERENCES seats ON DELETE CASCADE, PRIMARY KEY(storm, seat)) WITHOUT ROWID;
  CREATE TABLE cards(id TEXT PRIMARY KEY, storm TEXT NOT NULL REFERENCES storms ON DELETE CASCADE, seat TEXT REFERENCES seats ON DELETE SET NULL, parent TEXT REFERENCES cards ON DELETE SET NULL, text TEXT NOT NULL, theme TEXT, twice INTEGER NOT NULL DEFAULT 0, picked INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
  CREATE TABLE likes(card TEXT NOT NULL REFERENCES cards ON DELETE CASCADE, seat TEXT NOT NULL REFERENCES seats ON DELETE CASCADE, PRIMARY KEY(card, seat)) WITHOUT ROWID;
  CREATE TABLE agreed(storm TEXT NOT NULL REFERENCES storms ON DELETE CASCADE, seat TEXT NOT NULL REFERENCES seats ON DELETE CASCADE, PRIMARY KEY(storm, seat)) WITHOUT ROWID;
  CREATE TABLE events(storm TEXT NOT NULL REFERENCES storms ON DELETE CASCADE, seat TEXT, at INTEGER NOT NULL);
  CREATE INDEX i1 ON storms(tbl); CREATE INDEX i2 ON cards(storm); CREATE INDEX i3 ON events(storm, at); CREATE INDEX i4 ON audit(at); CREATE INDEX i5 ON seats(person); CREATE INDEX i6 ON sessions(person);`,
  `ALTER TABLE people ADD COLUMN ext TEXT; ALTER TABLE people ADD COLUMN login TEXT;`];

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path); db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA synchronous=NORMAL;');
  const at = db.prepare('PRAGMA user_version').get().user_version; if (at > STEPS.length) throw new Error('This database belongs to a newer Wonderwall');
  STEPS.slice(at).forEach((sql, i) => db.exec(`BEGIN; ${sql} PRAGMA user_version=${at + i + 1}; COMMIT;`));
  const cache = new Map(), q = sql => cache.get(sql) ?? (cache.set(sql, db.prepare(sql)), cache.get(sql)); let deep = 0;
  return { one: (sql, ...a) => q(sql).get(...a), all: (sql, ...a) => q(sql).all(...a), run: (sql, ...a) => q(sql).run(...a), close: () => db.close(),
    copy: file => db.prepare('VACUUM INTO ?').run(file),
    tx: f => { if (deep) return f(); deep = 1; db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { deep = 0; } } };
}
