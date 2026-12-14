const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT UNIQUE,              -- misafir üyelerde NULL
  pass_hash   TEXT,
  pass_salt   TEXT,
  iban        TEXT,
  avatar      TEXT NOT NULL DEFAULT '🙂',
  color       TEXT NOT NULL DEFAULT '#5b7cfa',
  is_guest    INTEGER NOT NULL DEFAULT 0,
  deleted     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS groups_ (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'ev',
  emoji       TEXT NOT NULL DEFAULT '🏠',
  currency    TEXT NOT NULL DEFAULT 'TRY',
  invite_code TEXT NOT NULL UNIQUE,
  simplify    INTEGER NOT NULL DEFAULT 1,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS members (
  group_id    INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  role        TEXT NOT NULL DEFAULT 'uye',   -- yonetici | uye
  joined_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id           INTEGER PRIMARY KEY,
  group_id     INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  payer_id     INTEGER NOT NULL REFERENCES users(id),
  amount       INTEGER NOT NULL CHECK (amount > 0),
  description  TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT 'diger',
  date         TEXT NOT NULL,
  split_type   TEXT NOT NULL DEFAULT 'equal',
  split_json   TEXT NOT NULL DEFAULT '[]',
  note         TEXT,
  recurring_id INTEGER,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT
);
CREATE INDEX IF NOT EXISTS ix_expenses_group ON expenses(group_id, date DESC);

CREATE TABLE IF NOT EXISTS expense_shares (
  expense_id  INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  amount      INTEGER NOT NULL,
  PRIMARY KEY (expense_id, user_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  from_id     INTEGER NOT NULL REFERENCES users(id),
  to_id       INTEGER NOT NULL REFERENCES users(id),
  amount      INTEGER NOT NULL CHECK (amount > 0),
  date        TEXT NOT NULL,
  note        TEXT,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recurring (
  id           INTEGER PRIMARY KEY,
  group_id     INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  payer_id     INTEGER NOT NULL REFERENCES users(id),
  amount       INTEGER NOT NULL CHECK (amount > 0),
  description  TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT 'diger',
  split_type   TEXT NOT NULL DEFAULT 'equal',
  split_json   TEXT NOT NULL,
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  next_date    TEXT NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS shopping (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  qty         TEXT,
  done        INTEGER NOT NULL DEFAULT 0,
  added_by    INTEGER NOT NULL REFERENCES users(id),
  done_by     INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id          INTEGER PRIMARY KEY,
  expense_id  INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  text        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id),
  kind        TEXT NOT NULL,
  text        TEXT NOT NULL,
  ref_id      INTEGER,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_activity_group ON activity(group_id, id DESC);
`;

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  // Sonradan eklenen sütunlar (eski veritabanları da çalışsın)
  const expCols = db.prepare('PRAGMA table_info(expenses)').all().map((c) => c.name);
  for (const [col, type] of [['receipt', 'TEXT'], ['orig_amount', 'INTEGER'], ['orig_currency', 'TEXT'], ['items_json', 'TEXT']]) {
    if (!expCols.includes(col)) db.exec(`ALTER TABLE expenses ADD COLUMN ${col} ${type}`);
  }

  // Küçük yardımcılar
  db.one = (sql, ...p) => db.prepare(sql).get(...p);
  db.all = (sql, ...p) => db.prepare(sql).all(...p);
  db.run = (sql, ...p) => db.prepare(sql).run(...p);
  db.tx = (fn) => {
    db.exec('BEGIN');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return db;
}

module.exports = { openDb };
