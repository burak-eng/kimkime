// v1.3: çekirdek hesaplar (bütçe, taksit, vade) ve veritabanı geçişi (migration)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const core = require('../public/shared/core.js');
const { mobileEnv } = require('./harness');

// ---------------------------------------------------------------- Çekirdek
test('bütçe dönemi: ay ve hafta (pazartesi) aralığı', () => {
  assert.deepEqual(core.periodRange('month', '2026-02-14'), { from: '2026-02-01', to: '2026-02-28', key: 'M2026-02' });
  assert.deepEqual(core.periodRange('month', '2028-02-29'), { from: '2028-02-01', to: '2028-02-29', key: 'M2028-02' });
  assert.deepEqual(core.periodRange('month', '2026-12-31').to, '2026-12-31');
  // 2026-12-17 perşembe → hafta 14 (pzt) – 20 (paz)
  assert.equal(core.periodRange('week', '2026-12-17').from, '2026-12-14');
  assert.equal(core.periodRange('week', '2026-12-17').to, '2026-12-20');
  assert.equal(core.periodRange('week', '2026-12-20').from, '2026-12-14', 'pazar haftanın son günü');
  assert.equal(core.periodRange('week', '2027-01-01').from, '2026-12-28', 'yıl dönümünde doğru hafta');
});

test('bütçe yüzdesi tam sayı aritmetiğiyle, eşikler doğru', () => {
  const b = { category: '*', period: 'month', limit: 300000, infoAt: 50, warnAt: 80 };
  const st = (amounts) => core.budgetStatus(b, amounts.map((a) => ({ amount: a, category: 'market', date: '2026-12-10' })), '2026-12-14');
  assert.equal(st([149999]).level, 'ok');
  assert.equal(st([150000]).level, 'info');
  assert.equal(st([239999]).percent, 79, '%79,99 → %79 (aşağı yuvarlanır)');
  assert.equal(st([239999]).level, 'info');
  assert.equal(st([240000]).level, 'warn');
  assert.equal(st([300000]).level, 'full');
  assert.equal(st([300001]).level, 'over');
  assert.equal(st([300001]).over, 1);
  assert.equal(st([100000, 100000, 100001]).spent, 300001);
  // 0,1 + 0,2 sorunu yok: her şey kuruş
  assert.equal(st([10, 20]).spent, 30);
  // İade negatif sayılır ama harcama sıfırın altına inmez
  assert.equal(core.budgetStatus(b, [{ amount: 500, category: 'x', date: '2026-12-10', refund: true }], '2026-12-14').spent, 0);
});

test('taksitler: toplam korunur, kuruş farkı ilk taksitlere, ay sonu doğru', () => {
  const it = core.makeInstallments(100000, 3, '2026-01-31');
  assert.deepEqual(it.map((i) => i.amount), [33334, 33333, 33333]);
  assert.equal(it.reduce((a, i) => a + i.amount, 0), 100000);
  assert.deepEqual(it.map((i) => i.dueDate), ['2026-01-31', '2026-02-28', '2026-03-31']);
  assert.deepEqual(core.makeInstallments(1000, 2, '2026-12-14', 'week').map((i) => i.dueDate), ['2026-12-14', '2026-12-21']);
  for (const [t, n] of [[1, 1], [7, 3], [99999, 7], [300000, 36]]) {
    assert.equal(core.makeInstallments(t, n, '2026-12-14').reduce((a, i) => a + i.amount, 0), t);
  }
  assert.throws(() => core.makeInstallments(1000, 0, '2026-12-14'));
  assert.throws(() => core.makeInstallments(1000, 37, '2026-12-14'));
  assert.throws(() => core.makeInstallments(10.5, 2, '2026-12-14'));
});

test('taksit dağıtımı: kısmi ödeme, ödeme tarihi, gecikme', () => {
  const inst = [{ no: 1, amount: 1000, dueDate: '2026-12-01' }, { no: 2, amount: 1000, dueDate: '2027-01-01' }, { no: 3, amount: 1000, dueDate: '2027-02-01' }];
  const a = core.allocateInstallments(inst, [{ amount: 600, date: '2026-11-20' }, { amount: 900, date: '2026-12-05' }], '2026-12-14');
  assert.deepEqual(a.map((x) => [x.paid, x.remaining, x.status]), [[1000, 0, 'odendi'], [500, 500, 'bekliyor'], [0, 1000, 'bekliyor']]);
  assert.equal(a[0].paidOn, '2026-12-05', 'taksit, tamamlandığı ödemenin tarihinde ödenmiş sayılır');
  assert.equal(a[1].partial, true);
  assert.equal(core.allocateInstallments(inst, [], '2026-12-14')[0].status, 'gecikmis');
  assert.equal(core.allocateInstallments(inst, [], '2026-12-29')[1].status, 'yaklasiyor');
});

test('vade durumu ve tekrarlayan masraf öngörüsü', () => {
  assert.equal(core.dueStatus('2026-12-13', '2026-12-14', false, false), 'gecikmis');
  assert.equal(core.dueStatus('2026-12-14', '2026-12-14', false, false), 'yaklasiyor');
  assert.equal(core.dueStatus('2026-12-17', '2026-12-14', false, false), 'yaklasiyor');
  assert.equal(core.dueStatus('2026-12-18', '2026-12-14', false, false), 'bekliyor');
  assert.equal(core.dueStatus('2026-12-01', '2026-12-14', true, false), 'odendi');
  assert.equal(core.dueStatus('2026-12-01', '2026-12-14', false, true), 'iptal');
  // Bugün ve öncesi öngörü olarak gösterilmez (onlar gerçek masrafa çevrilir)
  assert.deepEqual(core.recurringOccurrences('2026-12-14', 14, '2026-12-01', '2027-03-31', '2026-12-14'), ['2027-01-14', '2027-02-14', '2027-03-14']);
  assert.deepEqual(core.recurringOccurrences('2027-01-31', 31, '2027-01-01', '2027-04-30', '2026-12-14'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

test('iade bakiyeyi ters yönde etkiler, sadeleştirme bozulmaz', () => {
  const exp = [
    { payerId: 1, amount: 3000, shares: [{ userId: 1, amount: 1000 }, { userId: 2, amount: 1000 }, { userId: 3, amount: 1000 }] },
    { payerId: 1, amount: 600, refund: true, shares: [{ userId: 1, amount: 200 }, { userId: 2, amount: 200 }, { userId: 3, amount: 200 }] },
  ];
  const bal = core.netBalances([1, 2, 3], exp, []);
  assert.deepEqual([...bal.values()], [1600, -800, -800]);
  assert.deepEqual(core.simplifyDebts(bal), [{ fromId: 2, toId: 1, amount: 800 }, { fromId: 3, toId: 1, amount: 800 }]);
  assert.deepEqual(core.pairwiseDebts(exp, []), [{ fromId: 2, toId: 1, amount: 800 }, { fromId: 3, toId: 1, amount: 800 }]);
});

// ---------------------------------------------------------------- Geçiş (migration)
// v1.2 şemasıyla örnek veritabanı: 3 kişi, masraflar, ödeme, tekrarlayan masraf, liste
function seedV12(db) {
  db.exec(fs.readFileSync(path.join(__dirname, 'fixtures', 'v1.2-schema.sql'), 'utf8'));
  db.exec(`
    INSERT INTO users (id, name, email, pass_hash, pass_salt) VALUES (1, 'Ali', 'ali@ornek.com', 'x', 'y');
    INSERT INTO users (id, name, is_guest) VALUES (2, 'Can', 1), (3, 'Deniz', 1);
    INSERT INTO sessions (token, user_id) VALUES ('eski-oturum', 1);
    INSERT INTO groups_ (id, name, invite_code, created_by) VALUES (1, 'Ev', 'ABCDEFGH', 1);
    INSERT INTO members (group_id, user_id, role) VALUES (1, 1, 'yonetici'), (1, 2, 'uye'), (1, 3, 'uye');
    INSERT INTO expenses (id, group_id, payer_id, amount, description, category, date, split_type, split_json, created_by, orig_amount, orig_currency)
      VALUES (1, 1, 1, 30000, 'Migros', 'market', '2026-11-02', 'equal', '[{"userId":1},{"userId":2},{"userId":3}]', 1, NULL, NULL),
             (2, 1, 2, 10000, 'Müze', 'eglence', '2026-11-05', 'equal', '[{"userId":1},{"userId":2}]', 1, 300, 'EUR');
    INSERT INTO expense_shares VALUES (1, 1, 10000), (1, 2, 10000), (1, 3, 10000), (2, 1, 5000), (2, 2, 5000);
    INSERT INTO payments (id, group_id, from_id, to_id, amount, date, created_by) VALUES (1, 1, 3, 1, 4000, '2026-11-10', 1);
    INSERT INTO recurring (group_id, payer_id, amount, description, category, split_json, day_of_month, next_date, created_by)
      VALUES (1, 1, 120000, 'Kira', 'kira', '[{"userId":1},{"userId":2},{"userId":3}]', 1, '2099-01-01', 1);
    INSERT INTO shopping (group_id, text, added_by) VALUES (1, 'Süt', 1);
    INSERT INTO activity (group_id, user_id, kind, text) VALUES (1, 1, 'group', 'kuruldu');
  `);
}
const COUNTS = ['users', 'sessions', 'groups_', 'members', 'expenses', 'expense_shares', 'payments', 'recurring', 'shopping', 'activity'];
const counts = (db) => Object.fromEntries(COUNTS.map((t) => [t, db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));

async function checkMigrated(env, before) {
  const db = env.db;
  assert.equal(db.one('PRAGMA user_version').user_version, 3);
  assert.deepEqual(counts(db), before, 'eski veriler korunmalı, kopyalanmamalı');
  const pCols = db.all('PRAGMA table_info(payments)').map((c) => c.name);
  assert.ok(['canceled_at', 'canceled_by', 'plan_id'].every((c) => pCols.includes(c)));
  const eCols = db.all('PRAGMA table_info(expenses)').map((c) => c.name);
  assert.ok(['is_refund', 'template_id', 'receipt', 'orig_currency'].every((c) => eCols.includes(c)));
  for (const t of ['budgets', 'budget_alerts', 'debt_plans', 'installments', 'templates', 'reminders']) {
    assert.ok(db.one("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t), `${t} tablosu olmalı`);
  }
  // Eski kayıtlar iade değil, ödeme iptal değil
  assert.equal(db.one('SELECT COUNT(*) n FROM expenses WHERE is_refund = 0').n, 2);
  assert.equal(db.one('SELECT COUNT(*) n FROM payments WHERE canceled_at IS NULL').n, 1);
  assert.equal(db.one('SELECT orig_currency c FROM expenses WHERE id = 2').c, 'EUR');
}

test('geçiş: v1.2 veritabanı (node:sqlite dosyası) veri kaybetmeden yükseltilir, iki kez çalışabilir', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kimkime-'));
  const file = path.join(dir, 'eski.db');
  const old = new DatabaseSync(file);
  seedV12(old);
  const before = counts(old);
  old.close();

  const { openDb } = require('../lib/db');
  const { createApp } = require('../lib/app');
  for (let i = 0; i < 2; i++) {
    const db = openDb(file);
    await checkMigrated({ db }, before);
    db.close();
  }
  // Yükseltilmiş veritabanıyla uygulama çalışır, bakiyeler eskisiyle aynı
  const db = openDb(file);
  const app = createApp(db);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/groups/1`, { headers: { Cookie: 'kk_session=eski-oturum' } });
  const data = await res.json();
  server.close();
  db.close();
  assert.equal(res.status, 200);
  // Ali: +30000 -10000 -5000 +(-4000 alındı) = 11000; Can: -10000 +10000 -5000 = -5000; Deniz: -10000 +4000 = -6000
  assert.deepEqual(data.members.map((m) => m.balance), [11000, -5000, -6000]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('geçiş: telefondaki v1.2 yedeği (sql.js) yükseltilir, iki kez açılabilir', async () => {
  const SQL = await require('sql.js')();
  const raw = new SQL.Database();
  const shimDb = { exec: (s) => raw.exec(s), prepare: (s) => ({ get: () => { const r = raw.exec(s)[0]; return { n: r.values[0][0] }; } }) };
  seedV12(shimDb);
  const before = counts(shimDb);
  let bytes = raw.export();
  raw.close();
  for (let i = 0; i < 2; i++) {
    const env = await mobileEnv(bytes);
    await checkMigrated(env, before);
    bytes = env.db.export();
  }
});

test('telefon modu gerçekten sunucusuz katmanla çalışır', async () => {
  const env = await mobileEnv();
  assert.equal(typeof env.db.export, 'function', 'sql.js veritabanı');
  const me = await env.user('Burak');
  const r = await me('GET', '/api/meta');
  assert.equal(r.status, 200);
});
