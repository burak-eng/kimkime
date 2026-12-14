/* Kimkime çekirdeği: sunucu (Node) ve telefon uygulaması aynı kodu kullanır.
   Tutarlar her zaman kuruş cinsinden tam sayıdır. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KKCore = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares'];
  const CATEGORIES = ['market', 'kira', 'fatura', 'yemek', 'ulasim', 'eglence', 'tatil', 'ev', 'saglik', 'diger'];

  class SplitError extends Error {}

  // ---------- Bölüşme ----------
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

  function computeShares(total, type, entries) {
    if (!Number.isInteger(total) || total <= 0) throw new SplitError('Tutar sıfırdan büyük olmalı.');
    if (!SPLIT_TYPES.includes(type)) throw new SplitError('Geçersiz bölüşme türü.');
    if (!Array.isArray(entries) || entries.length === 0) throw new SplitError('En az bir kişi seçmelisin.');
    const ids = new Set(entries.map((e) => e.userId));
    if (ids.size !== entries.length) throw new SplitError('Aynı kişi iki kez seçilmiş.');
    if (type === 'equal') return byWeights(total, entries.map((e) => ({ userId: e.userId, weight: 1 })));
    for (const e of entries) {
      if (typeof e.value !== 'number' || !Number.isFinite(e.value) || e.value < 0) throw new SplitError('Bölüşme değerleri geçersiz.');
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

  // ---------- Bakiye ----------
  // Pozitif bakiye: alacaklı. Negatif bakiye: borçlu.
  function netBalances(memberIds, expenses, payments) {
    const bal = new Map(memberIds.map((id) => [id, 0]));
    const add = (id, v) => bal.set(id, (bal.get(id) || 0) + v);
    for (const e of expenses) {
      const k = e.refund ? -1 : 1; // iade: para ödeyene geri döndü, etki tersine
      add(e.payerId, k * e.amount);
      for (const s of e.shares) add(s.userId, -k * s.amount);
    }
    for (const p of payments) {
      add(p.fromId, p.amount);
      add(p.toId, -p.amount);
    }
    return bal;
  }

  // En az sayıda ödemeyle bütün borçları kapatan liste.
  function simplifyDebts(bal) {
    const creditors = [];
    const debtors = [];
    for (const [id, v] of bal) {
      if (v > 0) creditors.push({ id, v });
      else if (v < 0) debtors.push({ id, v: -v });
    }
    const out = [];
    while (creditors.length && debtors.length) {
      creditors.sort((a, b) => b.v - a.v || a.id - b.id);
      debtors.sort((a, b) => b.v - a.v || a.id - b.id);
      const c = creditors[0];
      const d = debtors[0];
      const amt = Math.min(c.v, d.v);
      out.push({ fromId: d.id, toId: c.id, amount: amt });
      c.v -= amt;
      d.v -= amt;
      if (c.v === 0) creditors.shift();
      if (d.v === 0) debtors.shift();
    }
    return out;
  }

  // Sadeleştirme kapalıyken: her kişi çifti arasındaki doğrudan borç
  function pairwiseDebts(expenses, payments) {
    const net = new Map();
    const add = (from, to, amt) => {
      if (from === to) return;
      const [a, b, sign] = from < to ? [from, to, 1] : [to, from, -1];
      const k = `${a}:${b}`;
      net.set(k, (net.get(k) || 0) + sign * amt);
    };
    for (const e of expenses) for (const s of e.shares) add(s.userId, e.payerId, (e.refund ? -1 : 1) * s.amount);
    for (const p of payments) add(p.fromId, p.toId, -p.amount);
    const out = [];
    for (const [k, v] of net) {
      if (v === 0) continue;
      const [a, b] = k.split(':').map(Number);
      out.push(v > 0 ? { fromId: a, toId: b, amount: v } : { fromId: b, toId: a, amount: -v });
    }
    return out.sort((x, y) => y.amount - x.amount);
  }

  // ---------- IBAN ----------
  const normalizeIban = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();
  function isValidTrIban(raw) {
    const iban = normalizeIban(raw);
    if (!/^TR\d{24}$/.test(iban)) return false;
    const moved = iban.slice(4) + iban.slice(0, 4);
    const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    let rem = 0;
    for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97;
    return rem === 1;
  }
  const formatIban = (raw) => normalizeIban(raw).replace(/(.{4})/g, '$1 ').trim();

  // ---------- Kategori tahmini ----------
  const CATEGORY_WORDS = {
    market: ['market', 'migros', 'bim', 'a101', 'şok', 'sok', 'carrefour', 'file', 'bakkal', 'manav', 'kasap', 'pazar', 'ekmek', 'süt', 'yumurta'],
    kira: ['kira', 'depozito', 'emlak'],
    fatura: ['fatura', 'elektrik', 'su faturası', 'doğalgaz', 'dogalgaz', 'internet', 'wifi', 'telefon', 'aidat', 'gaz'],
    yemek: ['yemek', 'yemeğ', 'restoran', 'lokanta', 'pizza', 'döner', 'doner', 'burger', 'kahve', 'cafe', 'kafe', 'çay', 'yemeksepeti', 'getir', 'kahvaltı', 'tatlı', 'balık', 'kumpir', 'lahmacun', 'pide'],
    ulasim: ['taksi', 'benzin', 'akaryakıt', 'mazot', 'otobüs', 'otobus', 'metro', 'izmirim', 'istanbulkart', 'uber', 'bitaksi', 'otopark', 'köprü', 'otoyol', 'hgs', 'feribot', 'bilet', 'tren'],
    eglence: ['sinema', 'konser', 'bar', 'netflix', 'spotify', 'youtube', 'disney', 'oyun', 'bowling', 'tiyatro', 'parti', 'maç', 'mac'],
    tatil: ['otel', 'uçak', 'ucak', 'tatil', 'airbnb', 'pansiyon', 'kamp', 'tur'],
    ev: ['temizlik', 'deterjan', 'ikea', 'koçtaş', 'koctas', 'mobilya', 'tamir', 'tadilat', 'çamaşır', 'kağıt havlu', 'peçete', 'tuvalet kağıdı', 'sünger'],
    saglik: ['eczane', 'ilaç', 'ilac', 'doktor', 'hastane', 'diş'],
  };
  function guessCategory(text) {
    const t = String(text || '').toLocaleLowerCase('tr-TR');
    for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
      if (words.some((w) => t.includes(w))) return cat;
    }
    return 'diger';
  }

  // ---------- Tarih ----------
  function todayISO(d = new Date()) {
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  }
  function nextMonthly(iso, dayOfMonth) {
    const [y, m] = iso.split('-').map(Number);
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    const d = Math.min(dayOfMonth, last);
    return `${ny}-${String(nm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const isISODate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

  // ISO tarih aritmetiği (saat dilimi kaymasın diye UTC öğlen)
  const isoToUTC = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), 12);
  const utcToISO = (t) => new Date(t).toISOString().slice(0, 10);
  const addDays = (iso, n) => utcToISO(isoToUTC(iso) + n * 86400000);
  const daysBetween = (a, b) => Math.round((isoToUTC(b) - isoToUTC(a)) / 86400000);
  function addMonths(iso, n, dayOfMonth = +iso.slice(8, 10)) {
    let y = +iso.slice(0, 4);
    let m = +iso.slice(5, 7) - 1 + n;
    y += Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(dayOfMonth, last)).padStart(2, '0')}`;
  }

  // ---------- Bütçe ----------
  const BUDGET_PERIODS = ['month', 'week'];

  // Bütçe döneminin ilk ve son günü (hafta pazartesi başlar)
  function periodRange(period, today) {
    if (period === 'week') {
      const dow = (new Date(isoToUTC(today)).getUTCDay() + 6) % 7; // pazartesi = 0
      const from = addDays(today, -dow);
      return { from, to: addDays(from, 6), key: `W${from}` };
    }
    const from = `${today.slice(0, 7)}-01`;
    return { from, to: addDays(addMonths(from, 1, 1), -1), key: `M${today.slice(0, 7)}` };
  }

  // Masraf bütçeye bir kez sayılır (paylar değil toplam tutar). İadeler harcamayı azaltır.
  function budgetStatus(budget, expenses, today) {
    const { from, to, key } = periodRange(budget.period, today);
    let spent = 0;
    for (const e of expenses) {
      if (e.date < from || e.date > to) continue;
      if (budget.category !== '*' && e.category !== budget.category) continue;
      spent += e.refund ? -e.amount : e.amount;
    }
    if (spent < 0) spent = 0;
    const limit = budget.limit;
    // Yüzde tam sayı aritmetiğiyle (aşağı yuvarlanır: %79,99 hiçbir zaman %80 görünmez)
    const percent = Math.floor((spent * 100) / limit);
    const info = budget.infoAt ?? 50;
    const warn = budget.warnAt ?? 80;
    let level = 'ok';
    if (spent * 100 >= info * limit) level = 'info';
    if (spent * 100 >= warn * limit) level = 'warn';
    if (spent >= limit) level = 'full';
    if (spent > limit) level = 'over';
    return { from, to, periodKey: key, spent, limit, remaining: Math.max(0, limit - spent), over: Math.max(0, spent - limit), percent, level };
  }
  const LEVEL_RANK = { ok: 0, info: 1, warn: 2, full: 3, over: 4 };

  // ---------- Taksit ----------
  // Toplamı kuruş kaybetmeden eşit taksitlere böler; vadeler aylık ya da haftalık ilerler.
  function makeInstallments(total, count, firstDue, every = 'month') {
    if (!Number.isInteger(total) || total <= 0) throw new SplitError('Tutar sıfırdan büyük olmalı.');
    if (!Number.isInteger(count) || count < 1 || count > 36) throw new SplitError('Taksit sayısı 1 ile 36 arasında olmalı.');
    if (!isISODate(firstDue)) throw new SplitError('İlk vade tarihi geçersiz.');
    const base = Math.floor(total / count);
    const rest = total - base * count;
    const day = +firstDue.slice(8, 10);
    return Array.from({ length: count }, (_, i) => ({
      no: i + 1,
      amount: base + (i < rest ? 1 : 0),
      dueDate: every === 'week' ? addDays(firstDue, 7 * i) : addMonths(firstDue, i, day),
    }));
  }

  // Ödemeleri (tarih sırasıyla) taksitlere vade sırasıyla dağıtır.
  // Her taksidin ödenen/kalan tutarını, durumunu ve tamamen ödendiği tarihi verir.
  function allocateInstallments(installments, payments, today) {
    const pays = [...payments].sort((a, b) => a.date.localeCompare(b.date) || (a.id || 0) - (b.id || 0))
      .map((p) => ({ left: p.amount, date: p.date }));
    let pi = 0;
    const sorted = [...installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.no - b.no);
    return sorted.map((it) => {
      let paid = 0;
      let paidOn = null;
      while (paid < it.amount && pi < pays.length) {
        const take = Math.min(it.amount - paid, pays[pi].left);
        paid += take;
        pays[pi].left -= take;
        paidOn = pays[pi].date;
        if (pays[pi].left === 0) pi++;
      }
      const remaining = it.amount - paid;
      return { ...it, paid, remaining, partial: paid > 0 && remaining > 0, status: dueStatus(it.dueDate, today, remaining === 0, false), paidOn: remaining === 0 ? paidOn : null };
    });
  }

  // ---------- Vade durumu ----------
  const SOON_DAYS = 3;
  function dueStatus(dueDate, today, paid, canceled) {
    if (canceled) return 'iptal';
    if (paid) return 'odendi';
    if (dueDate < today) return 'gecikmis';
    if (daysBetween(today, dueDate) <= SOON_DAYS) return 'yaklasiyor';
    return 'bekliyor';
  }

  // Tekrarlayan masrafın [from, to] aralığındaki GELECEK tarihleri (bugün ve öncesi zaten gerçek masrafa çevrilir)
  function recurringOccurrences(nextDate, dayOfMonth, from, to, today) {
    const out = [];
    let d = nextDate;
    for (let guard = 0; d <= to && guard < 120; guard++) {
      if (d >= from && d > today) out.push(d);
      d = nextMonthly(d, dayOfMonth);
    }
    return out;
  }

  return {
    SPLIT_TYPES, CATEGORIES, SplitError, computeShares, netBalances, simplifyDebts, pairwiseDebts,
    normalizeIban, isValidTrIban, formatIban, guessCategory, todayISO, nextMonthly, isISODate,
    addDays, addMonths, daysBetween,
    BUDGET_PERIODS, periodRange, budgetStatus, LEVEL_RANK,
    makeInstallments, allocateInstallments, dueStatus, SOON_DAYS, recurringOccurrences,
  };
}));
