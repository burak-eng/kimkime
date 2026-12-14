// Örnek verilerle bir demo hesabı oluşturur (ekran görüntüsü ve deneme için).
// Kullanım: npm run demo   →   giriş: demo@kimkime.app / demo1234
const path = require('node:path');
const { openDb } = require('../lib/db');
const { computeShares } = require('../lib/split');
const U = require('../lib/util');

const db = openDb(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kimkime.db'));

if (db.one("SELECT 1 FROM users WHERE email = 'demo@kimkime.app'")) {
  console.log('Demo hesabı zaten var: demo@kimkime.app / demo1234');
  process.exit(0);
}

const daysAgo = (n) => U.todayISO(new Date(Date.now() - n * 86400000));

db.tx(() => {
  const { salt, hash } = U.hashPassword('demo1234');
  const me = Number(db.run("INSERT INTO users (name, email, pass_hash, pass_salt, avatar, color, iban) VALUES ('Burak', 'demo@kimkime.app', ?, ?, '😎', '#5b7cfa', 'TR330006100519786457841326')", hash, salt).lastInsertRowid);
  const guest = (name, avatar, color) => Number(db.run('INSERT INTO users (name, is_guest, avatar, color) VALUES (?, 1, ?, ?)', name, avatar, color).lastInsertRowid);

  function group(name, type, emoji, people) {
    const gid = Number(db.run('INSERT INTO groups_ (name, type, emoji, invite_code, created_by) VALUES (?, ?, ?, ?, ?)', name, type, emoji, U.inviteCode(), me).lastInsertRowid);
    db.run("INSERT INTO members (group_id, user_id, role, joined_at) VALUES (?, ?, 'yonetici', datetime('now', '-40 days'))", gid, me);
    for (const p of people) db.run("INSERT INTO members (group_id, user_id, joined_at) VALUES (?, ?, datetime('now', '-39 days'))", gid, p);
    db.run('INSERT INTO activity (group_id, user_id, kind, text, created_at) VALUES (?, ?, ?, ?, datetime(\'now\', \'-40 days\'))', gid, me, 'group', `${emoji} Burak "${name}" grubunu kurdu.`);
    return gid;
  }
  function expense(gid, payer, amount, desc, days, people, { type = 'equal', values, note } = {}) {
    const entries = people.map((u, i) => (type === 'equal' ? { userId: u } : { userId: u, value: values[i] }));
    const shares = computeShares(amount, type, entries);
    const id = Number(db.run(
      `INSERT INTO expenses (group_id, payer_id, amount, description, category, date, split_type, split_json, note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,
      gid, payer, amount, desc, U.guessCategory(desc), daysAgo(days), type, JSON.stringify(entries), note || null, payer, `-${days} days`).lastInsertRowid);
    for (const s of shares) db.run('INSERT INTO expense_shares VALUES (?, ?, ?)', id, s.userId, s.amount);
    const pname = db.one('SELECT name FROM users WHERE id = ?', payer).name;
    db.run("INSERT INTO activity (group_id, user_id, kind, text, ref_id, created_at) VALUES (?, ?, 'expense', ?, ?, datetime('now', ?))",
      gid, payer, `🧾 ${pname} "${desc}" ekledi: ${(amount / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' })}`, id, `-${days} days`);
    return id;
  }

  // Ev grubu
  const ece = guest('Ece', '🦊', '#e0607e');
  const can = guest('Can', '🐻', '#2bb3a3');
  const deniz = guest('Deniz', '🐧', '#d4a12a');
  const ev = group('Bornova Ev', 'ev', '🏠', [ece, can, deniz]);
  const all = [me, ece, can, deniz];
  expense(ev, me, 2000000, 'Kasım kirası', 44, all);
  expense(ev, ece, 84550, 'Elektrik faturası', 38, all);
  expense(ev, can, 125000, 'Migros alışverişi', 33, all);
  expense(ev, me, 49900, 'İnternet faturası', 30, all);
  expense(ev, deniz, 36000, 'Pizza gecesi', 26, [me, can, deniz]);
  expense(ev, me, 2000000, 'Aralık kirası', 13, all);
  expense(ev, ece, 97500, 'Doğalgaz faturası', 9, all, { type: 'shares', values: [1, 1, 1, 2] , note: 'Deniz kışın evde daha çok kalıyor, 2 pay' });
  expense(ev, can, 61240, 'A101 market', 5, all);
  expense(ev, me, 28000, 'Temizlik malzemesi', 3, all);
  expense(ev, deniz, 45000, 'Netflix + Spotify', 1, all, { type: 'percent', values: [25, 25, 25, 25] });
  db.run("INSERT INTO payments (group_id, from_id, to_id, amount, date, note, created_by, created_at) VALUES (?, ?, ?, 500000, ?, 'Havale', ?, datetime('now', '-20 days'))", ev, can, me, daysAgo(20), me);
  db.run("INSERT INTO activity (group_id, user_id, kind, text, created_at) VALUES (?, ?, 'payment', '💸 Can, Burak kişisine ₺5.000,00 ödedi.', datetime('now', '-20 days'))", ev, me);
  db.run(`INSERT INTO recurring (group_id, payer_id, amount, description, category, split_type, split_json, day_of_month, next_date, created_by)
          VALUES (?, ?, 2000000, 'Kira', 'kira', 'equal', ?, 1, ?, ?)`, ev, me, JSON.stringify(all.map((u) => ({ userId: u }))), U.nextMonthly(`${U.todayISO().slice(0, 8)}01`, 1), me);
  for (const [t, q, done] of [['Süt', '2', 0], ['Deterjan', '', 0], ['Ekmek', '', 1], ['Yumurta', '30\'lu', 1], ['Bulaşık süngeri', '', 0]]) {
    db.run('INSERT INTO shopping (group_id, text, qty, done, added_by, done_by) VALUES (?, ?, ?, ?, ?, ?)', ev, t, q || null, done, ece, done ? me : null);
  }

  // Tatil grubu
  const selin = guest('Selin', '🌻', '#b86bd6');
  const tatil = group('Kaş Tatili', 'tatil', '🏖️', [ece, selin]);
  const tt = [me, ece, selin];
  expense(tatil, selin, 1260000, 'Pansiyon (3 gece)', 60, tt);
  expense(tatil, me, 340000, 'Benzin + otoyol', 61, tt);
  expense(tatil, ece, 285000, 'Balık restoranı', 59, tt);
  expense(tatil, me, 90000, 'Tekne turu', 58, tt);
});

console.log('Demo hazır → giriş: demo@kimkime.app / demo1234');
