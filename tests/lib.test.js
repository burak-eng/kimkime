const test = require('node:test');
const assert = require('node:assert/strict');
const { computeShares } = require('../lib/split');
const { netBalances, simplifyDebts } = require('../lib/balance');
const U = require('../lib/util');

const sum = (a) => a.reduce((s, x) => s + x.amount, 0);

test('eşit bölüşme kuruşları kaybetmez', () => {
  const r = computeShares(1000, 'equal', [{ userId: 1 }, { userId: 2 }, { userId: 3 }]);
  assert.equal(sum(r), 1000);
  assert.deepEqual(r.map((x) => x.amount), [334, 333, 333]);
});

test('yüzde bölüşme', () => {
  const r = computeShares(10000, 'percent', [{ userId: 1, value: 50 }, { userId: 2, value: 30 }, { userId: 3, value: 20 }]);
  assert.deepEqual(r.map((x) => x.amount), [5000, 3000, 2000]);
  assert.throws(() => computeShares(10000, 'percent', [{ userId: 1, value: 50 }, { userId: 2, value: 30 }]), /100/);
});

test('pay (oran) bölüşme', () => {
  const r = computeShares(900, 'shares', [{ userId: 1, value: 2 }, { userId: 2, value: 1 }]);
  assert.deepEqual(r.map((x) => x.amount), [600, 300]);
});

test('tutar bölüşme toplamı tutmalı', () => {
  assert.equal(sum(computeShares(500, 'exact', [{ userId: 1, value: 200 }, { userId: 2, value: 300 }])), 500);
  assert.throws(() => computeShares(500, 'exact', [{ userId: 1, value: 200 }, { userId: 2, value: 200 }]), /eşit/);
});

test('hatalı girdiler reddedilir', () => {
  assert.throws(() => computeShares(0, 'equal', [{ userId: 1 }]));
  assert.throws(() => computeShares(100, 'equal', []));
  assert.throws(() => computeShares(100, 'equal', [{ userId: 1 }, { userId: 1 }]));
  assert.throws(() => computeShares(100, 'xyz', [{ userId: 1 }]));
});

test('bakiye ve sadeleştirme: herkes ödeyince sıfırlanır', () => {
  // A 300 öder, A B C eşit; B 90 öder, A B C eşit
  const exps = [
    { payerId: 1, amount: 300, shares: [{ userId: 1, amount: 100 }, { userId: 2, amount: 100 }, { userId: 3, amount: 100 }] },
    { payerId: 2, amount: 90, shares: [{ userId: 1, amount: 30 }, { userId: 2, amount: 30 }, { userId: 3, amount: 30 }] },
  ];
  const bal = netBalances([1, 2, 3], exps, []);
  assert.equal(bal.get(1), 170);
  assert.equal(bal.get(2), -40);
  assert.equal(bal.get(3), -130);
  const debts = simplifyDebts(bal);
  assert.equal(debts.length, 2);
  const pays = debts.map((d) => ({ fromId: d.fromId, toId: d.toId, amount: d.amount }));
  const after = netBalances([1, 2, 3], exps, pays);
  for (const v of after.values()) assert.equal(v, 0);
});

test('sadeleştirme zincirleri kısaltır', () => {
  // A→B 100, B→C 100  ==> A→C 100
  const bal = new Map([[1, -100], [2, 0], [3, 100]]);
  assert.deepEqual(simplifyDebts(bal), [{ fromId: 1, toId: 3, amount: 100 }]);
});

test('IBAN doğrulama', () => {
  assert.equal(U.isValidTrIban('TR33 0006 1005 1978 6457 8413 26'), true);
  assert.equal(U.isValidTrIban('TR33 0006 1005 1978 6457 8413 27'), false);
  assert.equal(U.isValidTrIban('DE89370400440532013000'), false);
  assert.equal(U.formatIban('tr330006100519786457841326'), 'TR33 0006 1005 1978 6457 8413 26');
});

test('kategori tahmini', () => {
  assert.equal(U.guessCategory('Migros alışverişi'), 'market');
  assert.equal(U.guessCategory('Elektrik faturası'), 'fatura');
  assert.equal(U.guessCategory('Akşam pizza'), 'yemek');
  assert.equal(U.guessCategory('Ekim kirası'), 'kira');
  assert.equal(U.guessCategory('Bilmem ne'), 'diger');
});

test('aylık tekrar ay sonunu doğru ayarlar', () => {
  assert.equal(U.nextMonthly('2026-01-31', 31), '2026-02-28');
  assert.equal(U.nextMonthly('2026-02-28', 31), '2026-03-31');
  assert.equal(U.nextMonthly('2026-12-05', 5), '2027-01-05');
});

test('şifre özeti doğrulanır', () => {
  const { salt, hash } = U.hashPassword('gizli-sifre');
  assert.equal(U.verifyPassword('gizli-sifre', salt, hash), true);
  assert.equal(U.verifyPassword('yanlis', salt, hash), false);
});
