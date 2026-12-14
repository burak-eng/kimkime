const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../lib/db');
const { createApp } = require('../lib/app');

let server;
let base;

test.before(async () => {
  const app = createApp(openDb(':memory:'));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
}

test('uçtan uca akış', async () => {
  const ali = client();
  const ayse = client();
  const yabanci = client();

  // Kayıt
  let r = await ali('POST', '/api/auth/register', { name: 'Ali', email: 'ali@ornek.com', password: '12345678', kvkk: true });
  assert.equal(r.status, 201);
  r = await ali('POST', '/api/auth/register', { name: 'Ali2', email: 'ali@ornek.com', password: '12345678', kvkk: true });
  assert.equal(r.status, 400, 'aynı e-posta reddedilmeli');
  r = await ayse('POST', '/api/auth/register', { name: 'Ayşe', email: 'ayse@ornek.com', password: 'kisa', kvkk: true });
  assert.equal(r.status, 400, 'kısa şifre reddedilmeli');
  await ayse('POST', '/api/auth/register', { name: 'Ayşe', email: 'ayse@ornek.com', password: '12345678', kvkk: true });
  await yabanci('POST', '/api/auth/register', { name: 'Yabancı', email: 'y@ornek.com', password: '12345678', kvkk: true });

  // Grup + misafir
  r = await ali('POST', '/api/groups', { name: 'Ev', type: 'ev', guests: ['Ayşe (misafir)', 'Mehmet'] });
  assert.equal(r.status, 201);
  const gid = r.data.id;
  r = await ali('GET', `/api/groups/${gid}`);
  const [aliM, ayseGuest, mehmet] = r.data.members;
  assert.equal(r.data.members.length, 3);
  assert.equal(ayseGuest.isGuest, true);

  // Yetki: yabancı grubu göremez
  r = await yabanci('GET', `/api/groups/${gid}`);
  assert.equal(r.status, 404);

  // JSON olmayan yazma isteği reddedilir
  const raw = await fetch(`${base}/api/groups`, { method: 'POST', body: 'x' });
  assert.equal(raw.status, 415);

  // Masraf: Ali 300 TL öder, üçe eşit
  r = await ali('POST', `/api/groups/${gid}/expenses`, {
    amount: 30000, description: 'Migros alışverişi', payerId: aliM.id, splitType: 'equal',
    split: [aliM, ayseGuest, mehmet].map((m) => ({ userId: m.id })),
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.expense.category, 'market', 'kategori otomatik tahmin edilmeli');
  const eid = r.data.expense.id;

  // Yüzdeli masraf: Mehmet 100 TL öder, Ali %50, Mehmet %50
  r = await ali('POST', `/api/groups/${gid}/expenses`, {
    amount: 10000, description: 'Pizza', payerId: mehmet.id, splitType: 'percent',
    split: [{ userId: aliM.id, value: 50 }, { userId: mehmet.id, value: 50 }],
  });
  assert.equal(r.status, 201);

  // Hatalı yüzde
  r = await ali('POST', `/api/groups/${gid}/expenses`, {
    amount: 10000, description: 'Hatalı', payerId: aliM.id, splitType: 'percent', split: [{ userId: aliM.id, value: 40 }],
  });
  assert.equal(r.status, 400);

  // Bakiyeler: Ali +200-50 = 150; Ayşe -100; Mehmet -100+50 = -50
  r = await ali('GET', `/api/groups/${gid}`);
  const bal = Object.fromEntries(r.data.members.map((m) => [m.id, m.balance]));
  assert.equal(bal[aliM.id], 15000);
  assert.equal(bal[ayseGuest.id], -10000);
  assert.equal(bal[mehmet.id], -5000);
  assert.equal(r.data.debts.length, 2);

  // Ayşe davetle katılır ve misafir kaydını üstlenir
  const code = r.data.group.inviteCode;
  r = await ayse('GET', `/api/invite/${code}`);
  assert.equal(r.data.guests.length, 2);
  r = await ayse('POST', `/api/invite/${code}/join`, { claimGuestId: ayseGuest.id });
  assert.equal(r.status, 200);
  r = await ayse('GET', `/api/groups/${gid}`);
  const me = await ayse('GET', '/api/me');
  const ayseNow = r.data.members.find((m) => m.id === me.data.user.id);
  assert.equal(ayseNow.balance, -10000, 'misafirin borcu gerçek hesaba geçmeli');
  assert.equal(r.data.members.length, 3);

  // Ödeme: Ayşe Ali'ye 100 TL öder
  r = await ayse('POST', `/api/groups/${gid}/payments`, { fromId: ayseNow.id, toId: aliM.id, amount: 10000 });
  assert.equal(r.status, 201);
  r = await ali('GET', `/api/groups/${gid}`);
  assert.equal(r.data.members.find((m) => m.id === ayseNow.id).balance, 0);

  // Borcu olan misafir çıkarılamaz
  r = await ali('DELETE', `/api/groups/${gid}/members/${mehmet.id}`, {});
  assert.equal(r.status, 400);

  // Yorum
  r = await ayse('POST', `/api/expenses/${eid}/comments`, { text: 'Teşekkürler!' });
  assert.equal(r.status, 201);
  r = await ali('GET', `/api/expenses/${eid}`);
  assert.equal(r.data.comments.length, 1);

  // Düzenleme
  r = await ali('PUT', `/api/expenses/${eid}`, {
    amount: 36000, description: 'Migros alışverişi', payerId: aliM.id, splitType: 'equal',
    split: [aliM, ayseNow, mehmet].map((m) => ({ userId: m.id })),
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.expense.amount, 36000);

  // Liste
  r = await ayse('POST', `/api/groups/${gid}/shopping`, { text: 'Süt', qty: '2' });
  const sid = r.data.id;
  r = await ali('PATCH', `/api/shopping/${sid}`, { done: true });
  r = await ali('GET', `/api/groups/${gid}/shopping`);
  assert.equal(r.data.items[0].done, true);

  // Tekrarlayan masraf: geçmiş tarihli kira -> bugüne kadar otomatik oluşur
  const past = new Date();
  past.setMonth(past.getMonth() - 2);
  const d = past.toISOString().slice(0, 10);
  r = await ali('POST', `/api/groups/${gid}/expenses`, {
    amount: 900000, description: 'Kira', payerId: aliM.id, splitType: 'equal', date: d, repeatMonthly: true,
    split: [aliM, ayseNow, mehmet].map((m) => ({ userId: m.id })),
  });
  r = await ali('GET', `/api/groups/${gid}/expenses`);
  const kiralar = r.data.expenses.filter((e) => e.description === 'Kira');
  assert.ok(kiralar.length >= 3, `kira 3 kez olmalı, ${kiralar.length} bulundu`);
  r = await ali('GET', `/api/groups/${gid}/recurring`);
  assert.equal(r.data.recurring.length, 1);

  // Arama
  r = await ali('GET', `/api/groups/${gid}/expenses?q=pizza`);
  assert.equal(r.data.expenses.length, 1);

  // İstatistik + CSV
  r = await ali('GET', `/api/groups/${gid}/stats`);
  assert.ok(r.data.byCategory.find((c) => c.category === 'kira'));
  r = await ali('GET', `/api/groups/${gid}/export.csv`);
  assert.match(r.data, /Migros alışverişi/);

  // IBAN
  r = await ali('PATCH', '/api/me', { iban: 'TR12 3456' });
  assert.equal(r.status, 400);
  r = await ali('PATCH', '/api/me', { iban: 'TR330006100519786457841326' });
  assert.equal(r.data.user.iban, 'TR33 0006 1005 1978 6457 8413 26');

  // Borcu varken hesap silinemez
  r = await ayse('DELETE', '/api/me', {});
  assert.equal(r.status, 400);

  // Ana sayfa
  r = await ali('GET', '/api/dashboard');
  assert.equal(r.data.groups.length, 1);
  assert.ok(r.data.owed > 0);
  assert.ok(r.data.activity.length > 0);

  // Çıkış
  await ali('POST', '/api/auth/logout', {});
  r = await ali('GET', '/api/me');
  assert.equal(r.status, 401);
});

test('grup silme: yalnızca yönetici, başka kayıtlı üye yokken', async () => {
  const sahip = client();
  const arkadas = client();
  await sahip('POST', '/api/auth/register', { name: 'Sahip', email: 'sahip@ornek.com', password: '12345678', kvkk: true });
  await arkadas('POST', '/api/auth/register', { name: 'Arkadaş', email: 'ark@ornek.com', password: '12345678', kvkk: true });

  // Sadece misafirli grup: silinebilir, masrafları da gider
  let r = await sahip('POST', '/api/groups', { name: 'Tatil', type: 'tatil', guests: ['Can'] });
  const tek = r.data.id;
  r = await sahip('GET', `/api/groups/${tek}`);
  const can = r.data.members.find((m) => m.isGuest);
  r = await sahip('POST', `/api/groups/${tek}/expenses`, { description: 'Otel', amount: 100000, payerId: can.id, splitType: 'equal', split: r.data.members.map((m) => ({ userId: m.id })) });
  assert.equal(r.status, 201);
  r = await sahip('DELETE', `/api/groups/${tek}`, {});
  assert.equal(r.status, 200);
  r = await sahip('GET', `/api/groups/${tek}`);
  assert.equal(r.status, 404);

  // Başka kayıtlı üye varsa silinemez; üye olmayan hiç silemez
  r = await sahip('POST', '/api/groups', { name: 'Ev', type: 'ev' });
  const ortak = r.data.id;
  r = await sahip('GET', `/api/groups/${ortak}`);
  await arkadas('POST', `/api/invite/${r.data.group.inviteCode}/join`, {});
  r = await arkadas('DELETE', `/api/groups/${ortak}`, {});
  assert.equal(r.status, 403, 'yönetici olmayan silemez');
  r = await sahip('DELETE', `/api/groups/${ortak}`, {});
  assert.equal(r.status, 400, 'başka kayıtlı üye varken silinemez');
});
