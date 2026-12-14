// Masraf tutarını katılımcılara kuruş hassasiyetinde böler.
// Tutarlar her zaman kuruş cinsinden tam sayıdır (25,50 TL = 2550).

const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares'];

class SplitError extends Error {}

// Ağırlıklara göre böler; yuvarlamadan kalan kuruşları en büyük küsurata sahip olanlara dağıtır.
function byWeights(total, entries) {
  const sum = entries.reduce((s, e) => s + e.weight, 0);
  if (!(sum > 0)) throw new SplitError('Bölüşme oranları sıfır olamaz.');
  const rows = entries.map((e, i) => {
    const raw = (total * e.weight) / sum;
    const floor = Math.floor(raw);
    return { userId: e.userId, amount: floor, frac: raw - floor, i };
  });
  let rest = total - rows.reduce((s, r) => s + r.amount, 0);
  const order = [...rows].sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) order[k].amount++;
  return rows.map(({ userId, amount }) => ({ userId, amount }));
}

/**
 * @param {number} total  kuruş
 * @param {string} type   equal | exact | percent | shares
 * @param {{userId:number, value?:number}[]} entries
 */
function computeShares(total, type, entries) {
  if (!Number.isInteger(total) || total <= 0) throw new SplitError('Tutar sıfırdan büyük olmalı.');
  if (!SPLIT_TYPES.includes(type)) throw new SplitError('Geçersiz bölüşme türü.');
  if (!Array.isArray(entries) || entries.length === 0) throw new SplitError('En az bir kişi seçmelisin.');
  const ids = new Set(entries.map((e) => e.userId));
  if (ids.size !== entries.length) throw new SplitError('Aynı kişi iki kez seçilmiş.');

  if (type === 'equal') return byWeights(total, entries.map((e) => ({ userId: e.userId, weight: 1 })));

  for (const e of entries) {
    if (typeof e.value !== 'number' || !Number.isFinite(e.value) || e.value < 0) {
      throw new SplitError('Bölüşme değerleri geçersiz.');
    }
  }

  if (type === 'exact') {
    if (!entries.every((e) => Number.isInteger(e.value))) throw new SplitError('Tutarlar kuruş cinsinden tam sayı olmalı.');
    const sum = entries.reduce((s, e) => s + e.value, 0);
    if (sum !== total) throw new SplitError('Kişilerin tutarları toplamı masraf tutarına eşit olmalı.');
    return entries.filter((e) => e.value > 0).map((e) => ({ userId: e.userId, amount: e.value }));
  }

  if (type === 'percent') {
    const sum = entries.reduce((s, e) => s + e.value, 0);
    if (Math.abs(sum - 100) > 0.01) throw new SplitError('Yüzdelerin toplamı 100 olmalı.');
  }
  return byWeights(total, entries.filter((e) => e.value > 0).map((e) => ({ userId: e.userId, weight: e.value })));
}

module.exports = { computeShares, SplitError, SPLIT_TYPES };
