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

-- v1.3: grup bütçeleri. category '*' = toplam bütçe. Aynı grup+kategori+dönem için tek bütçe.
CREATE TABLE IF NOT EXISTS budgets (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  category    TEXT NOT NULL DEFAULT '*',
  period      TEXT NOT NULL DEFAULT 'month' CHECK (period IN ('month', 'week')),
  limit_amount INTEGER NOT NULL CHECK (limit_amount > 0),
  info_at     INTEGER NOT NULL DEFAULT 50 CHECK (info_at BETWEEN 1 AND 99),
  warn_at     INTEGER NOT NULL DEFAULT 80 CHECK (warn_at BETWEEN 1 AND 99),
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_budgets ON budgets(group_id, category, period);

-- Aynı dönemde aynı uyarı bir kez gönderilir
CREATE TABLE IF NOT EXISTS budget_alerts (
  budget_id   INTEGER NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
  period_key  TEXT NOT NULL,
  level       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (budget_id, period_key, level)
);

-- v1.3: taksitli borç kapatma. Plan borç YARATMAZ, var olan borcun ödeme takvimidir.
CREATE TABLE IF NOT EXISTS debt_plans (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  from_id     INTEGER NOT NULL REFERENCES users(id),
  to_id       INTEGER NOT NULL REFERENCES users(id),
  total       INTEGER NOT NULL CHECK (total > 0),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'canceled')),
  note        TEXT,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_debt_plans_active ON debt_plans(group_id, from_id, to_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS installments (
  id          INTEGER PRIMARY KEY,
  plan_id     INTEGER NOT NULL REFERENCES debt_plans(id) ON DELETE CASCADE,
  no          INTEGER NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  due_date    TEXT NOT NULL,
  UNIQUE (plan_id, no)
);
CREATE INDEX IF NOT EXISTS ix_installments_due ON installments(due_date);

-- v1.3: masraf şablonları (grup üyeleri ortak kullanır)
CREATE TABLE IF NOT EXISTS templates (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'diger',
  amount      INTEGER CHECK (amount IS NULL OR amount > 0),
  currency    TEXT,
  payer_id    INTEGER REFERENCES users(id),
  split_type  TEXT NOT NULL DEFAULT 'equal',
  split_json  TEXT NOT NULL DEFAULT '[]',
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT
);
CREATE INDEX IF NOT EXISTS ix_templates_group ON templates(group_id, name);

-- v1.3: ödeme takvimi için elle eklenen hatırlatmalar / planlanan masraflar.
-- Henüz gerçekleşmediği için bakiyeye ETKİ ETMEZ; masrafa çevrilince expense_id dolar.
CREATE TABLE IF NOT EXISTS reminders (
  id             INTEGER PRIMARY KEY,
  group_id       INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  amount         INTEGER CHECK (amount IS NULL OR amount > 0),
  category       TEXT NOT NULL DEFAULT 'diger',
  due_date       TEXT NOT NULL,
  responsible_id INTEGER REFERENCES users(id),
  note           TEXT,
  status         TEXT NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor', 'odendi', 'iptal')),
  expense_id     INTEGER REFERENCES expenses(id) ON DELETE SET NULL,
  done_at        TEXT,
  created_by     INTEGER NOT NULL REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_reminders_group_due ON reminders(group_id, due_date);
`;

const SCHEMA_VERSION = 3; // 1: v1.0, 2: v1.2 (döviz, kalem, fiş), 3: v1.3 (bütçe, taksit, şablon, takvim)

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  // Sonradan eklenen sütunlar (eski veritabanları da çalışsın). Her adım tekrar çalıştırılabilir:
  // sütun zaten varsa atlanır, veri silinmez ya da kopyalanmaz.
  const addColumns = (table, cols) => {
    const have = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    for (const [col, type] of cols) if (!have.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  addColumns('expenses', [['receipt', 'TEXT'], ['orig_amount', 'INTEGER'], ['orig_currency', 'TEXT'], ['items_json', 'TEXT'],
    ['is_refund', 'INTEGER NOT NULL DEFAULT 0'], ['template_id', 'INTEGER']]);
  // Ödeme geri alma artık kaydı silmez, iptal olarak işaretler (denetim izi)
  addColumns('payments', [['canceled_at', 'TEXT'], ['canceled_by', 'INTEGER'], ['plan_id', 'INTEGER']]);
  db.exec('CREATE INDEX IF NOT EXISTS ix_payments_group ON payments(group_id, from_id, to_id)');
  db.exec('CREATE INDEX IF NOT EXISTS ix_payments_plan ON payments(plan_id)');
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);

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

module.exports = { openDb, SCHEMA_VERSION };
