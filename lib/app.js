const path = require('node:path');
const express = require('express');
const { computeShares, SplitError, SPLIT_TYPES } = require('./split');
const { netBalances, simplifyDebts, pairwiseDebts } = require('./balance');
const core = require('../public/shared/core.js');
const U = require('./util');

const GROUP_TYPES = { ev: '🏠', tatil: '🏖️', yurt: '🛏️', cift: '💞', is: '💼', etkinlik: '🎉', diger: '✨' };
const AVATARS = ['🙂', '😎', '🦊', '🐱', '🐻', '🐼', '🐸', '🦁', '🐧', '🦄', '🐙', '🌻', '🍀', '⚡', '🎧', '🚲'];
const COLORS = ['#5b7cfa', '#2bb3a3', '#f08a5d', '#b86bd6', '#e0607e', '#3a9ad9', '#7fb547', '#d4a12a'];
const COOKIE = 'kk_session';
const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP', 'CHF', 'JPY', 'SAR', 'AED', 'RUB', 'GEL', 'AZN', 'BGN', 'RSD', 'CZK', 'HUF', 'PLN', 'SEK', 'NOK', 'DKK', 'CAD', 'AUD', 'EGP', 'MAD', 'THB'];
const MAX_RECEIPT = 1_500_000; // ~1,1 MB JPEG
// Liste sorgularında fiş fotoğrafı yüklenmez (büyük olabilir)
const EXP_COLS = `id, group_id, payer_id, amount, description, category, date, split_type, split_json, note, recurring_id,
  created_by, created_at, updated_at, orig_amount, orig_currency, items_json, receipt IS NOT NULL AS has_receipt, is_refund, template_id`;
// İadeler harcamayı azaltır: toplamlar bu ifadeyle alınır
const SIGNED = 'CASE WHEN is_refund = 1 THEN -amount ELSE amount END';
const CATEGORY_LABEL = { market: 'Market', kira: 'Kira', fatura: 'Fatura', yemek: 'Yemek', ulasim: 'Ulaşım', eglence: 'Eğlence', tatil: 'Tatil', ev: 'Ev', saglik: 'Sağlık', diger: 'Diğer' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);

function tl(kurus, currency = 'TRY') {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency }).format(kurus / 100);
}

function str(v, { max = 120, min = 1, field = 'Alan' } = {}) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) throw bad(`${field} boş olamaz.`);
  if (s.length > max) throw bad(`${field} en fazla ${max} karakter olabilir.`);
  return s;
}

function intId(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw bad('Geçersiz kimlik.');
  return n;
}

function amountOf(v) {
  if (!Number.isInteger(v) || v <= 0) throw bad('Tutar sıfırdan büyük olmalı.');
  if (v > 100_000_000_00) throw bad('Tutar çok büyük.');
  return v;
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function createApp(db, { secureCookies = false, trustProxy = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Tünel (cloudflared) arkasında gerçek ziyaretçi IP'si X-Forwarded-For'dan okunur
  if (trustProxy) app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '3mb' })); // fiş fotoğrafları için

  // Temel güvenlik başlıkları
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    res.set('X-Frame-Options', 'DENY');
    next();
  });

  // Yazma isteklerinde JSON zorunlu (basit CSRF koruması; SameSite=Lax çerez ile birlikte)
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ error: 'İstek JSON olmalı.' });
    }
    next();
  });

  // Oturum
  app.use('/api', (req, res, next) => {
    const t = parseCookies(req.headers.cookie)[COOKIE];
    if (t) {
      const row = db.one(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token = ? AND u.deleted = 0 AND s.created_at > datetime('now', '-60 days')`, t);
      if (row) {
        req.user = row;
        req.token = t;
      }
    }
    next();
  });

  const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Giriş yapmalısın.' }));

  function setSession(res, userId) {
    const t = U.token();
    db.run('INSERT INTO sessions (token, user_id) VALUES (?, ?)', t, userId);
    res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 60 * 24 * 3600 * 1000, path: '/' });
  }

  const publicUser = (u) => ({
    id: u.id, name: u.name, avatar: u.avatar, color: u.color,
    isGuest: !!u.is_guest, deleted: !!u.deleted,
    iban: u.iban ? U.formatIban(u.iban) : null,
  });
  const meUser = (u) => ({ ...publicUser(u), email: u.email });

  function log(groupId, userId, kind, text, refId = null) {
    db.run('INSERT INTO activity (group_id, user_id, kind, text, ref_id) VALUES (?, ?, ?, ?, ?)', groupId, userId, kind, text, refId);
  }

  // ---------- Grup yardımcıları ----------
  function membership(groupId, userId) {
    return db.one('SELECT role FROM members WHERE group_id = ? AND user_id = ?', groupId, userId);
  }

  function loadGroup(req) {
    const id = intId(req.params.gid);
    const g = db.one('SELECT * FROM groups_ WHERE id = ?', id);
    const m = g && membership(id, req.user.id);
    if (!g || !m) throw new HttpError(404, 'Grup bulunamadı.');
    runRecurring(g.id);
    return { g, role: m.role };
  }

  function memberRows(groupId) {
    return db.all(
      `SELECT u.*, m.role, m.joined_at FROM members m JOIN users u ON u.id = m.user_id
       WHERE m.group_id = ? ORDER BY m.joined_at, u.id`, groupId);
  }

  function groupLedger(groupId) {
    const expenses = db.all('SELECT id, payer_id, amount, is_refund FROM expenses WHERE group_id = ?', groupId);
    const shares = db.all(
      `SELECT s.expense_id, s.user_id, s.amount FROM expense_shares s
       JOIN expenses e ON e.id = s.expense_id WHERE e.group_id = ?`, groupId);
    const byExp = new Map(expenses.map((e) => [e.id, { payerId: e.payer_id, amount: e.amount, refund: !!e.is_refund, shares: [] }]));
    for (const s of shares) byExp.get(s.expense_id)?.shares.push({ userId: s.user_id, amount: s.amount });
    // Geri alınmış (iptal) ödemeler bakiyeye girmez ama kayıt olarak durur
    const payments = db.all('SELECT from_id, to_id, amount FROM payments WHERE group_id = ? AND canceled_at IS NULL', groupId)
      .map((p) => ({ fromId: p.from_id, toId: p.to_id, amount: p.amount }));
    return { expenses: [...byExp.values()], payments };
  }

  // Bakiye ve borçlar ortak çekirdekte hesaplanır (sadeleştirme kapalıysa kişi çifti bazında)
  function groupBalances(g) {
    const members = memberRows(g.id);
    const ledger = groupLedger(g.id);
    const bal = netBalances(members.map((m) => m.id), ledger.expenses, ledger.payments);
    const debts = g.simplify ? simplifyDebts(bal) : pairwiseDebts(ledger.expenses, ledger.payments);
    return { members, bal, debts };
  }

  // İki kişi arasındaki güncel borç (hesaplaşma listesine göre)
  function debtBetween(g, fromId, toId) {
    return groupBalances(g).debts.find((d) => d.fromId === fromId && d.toId === toId)?.amount || 0;
  }

  // Vadesi gelen tekrarlayan masrafları gerçek masrafa çevirir.
  function runRecurring(groupId) {
    const today = U.todayISO();
    const due = db.all('SELECT * FROM recurring WHERE group_id = ? AND active = 1 AND next_date <= ?', groupId, today);
    for (const r of due) {
      db.tx(() => {
        let next = r.next_date;
        let guard = 0;
        while (next <= today && guard++ < 24) {
          const entries = JSON.parse(r.split_json);
          const valid = entries.filter((e) => membership(groupId, e.userId));
          if (!membership(groupId, r.payer_id) || valid.length === 0) {
            db.run('UPDATE recurring SET active = 0 WHERE id = ?', r.id);
            return;
          }
          let shares;
          try {
            shares = computeShares(r.amount, r.split_type, valid);
          } catch {
            shares = computeShares(r.amount, 'equal', valid.map((e) => ({ userId: e.userId })));
          }
          const info = db.run(
            `INSERT INTO expenses (group_id, payer_id, amount, description, category, date, split_type, split_json, recurring_id, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            groupId, r.payer_id, r.amount, r.description, r.category, next, r.split_type, r.split_json, r.id, r.created_by);
          for (const s of shares) db.run('INSERT INTO expense_shares VALUES (?, ?, ?)', info.lastInsertRowid, s.userId, s.amount);
          log(groupId, null, 'recurring', `🔁 Tekrarlayan masraf eklendi: ${r.description} (${tl(r.amount)})`, Number(info.lastInsertRowid));
          next = U.nextMonthly(next, r.day_of_month);
        }
        db.run('UPDATE recurring SET next_date = ? WHERE id = ?', next, r.id);
      });
    }
  }

  function expenseOut(e) {
    const shares = db.all('SELECT user_id, amount FROM expense_shares WHERE expense_id = ?', e.id)
      .map((s) => ({ userId: s.user_id, amount: s.amount }));
    const c = db.one('SELECT COUNT(*) n FROM comments WHERE expense_id = ?', e.id).n;
    return {
      id: e.id, payerId: e.payer_id, amount: e.amount, description: e.description, category: e.category,
      date: e.date, splitType: e.split_type, split: JSON.parse(e.split_json), note: e.note,
      recurringId: e.recurring_id, createdBy: e.created_by, createdAt: e.created_at, updatedAt: e.updated_at,
      shares, comments: c,
      origAmount: e.orig_amount ?? null, origCurrency: e.orig_currency ?? null,
      items: e.items_json ? JSON.parse(e.items_json) : null,
      hasReceipt: !!(e.has_receipt ?? e.receipt),
      refund: !!e.is_refund, templateId: e.template_id ?? null,
    };
  }

  // ---------- v1.3 yardımcıları ----------
  const paymentOut = (p) => ({
    id: p.id, fromId: p.from_id, toId: p.to_id, amount: p.amount, date: p.date, note: p.note, createdAt: p.created_at,
    planId: p.plan_id ?? null, canceled: !!p.canceled_at, canceledAt: p.canceled_at ?? null, canceledBy: p.canceled_by ?? null,
  });

  const planPaid = (planId) => db.one('SELECT COALESCE(SUM(amount),0) v FROM payments WHERE plan_id = ? AND canceled_at IS NULL', planId).v;

  // Plan tamamen ödenince kapanır; ödeme geri alınırsa yeniden açılır
  function syncPlan(planId) {
    const plan = db.one('SELECT * FROM debt_plans WHERE id = ?', planId);
    if (!plan || plan.status === 'canceled') return;
    const paid = planPaid(planId);
    if (plan.status === 'active' && paid >= plan.total) {
      db.run("UPDATE debt_plans SET status = 'done', closed_at = datetime('now') WHERE id = ?", planId);
      log(plan.group_id, null, 'plan', `✅ ${nameOf(plan.from_id)} → ${nameOf(plan.to_id)} taksit planı tamamen ödendi.`, planId);
    } else if (plan.status === 'done' && paid < plan.total
      && !db.one("SELECT 1 FROM debt_plans WHERE group_id = ? AND from_id = ? AND to_id = ? AND status = 'active'", plan.group_id, plan.from_id, plan.to_id)) {
      db.run("UPDATE debt_plans SET status = 'active', closed_at = NULL WHERE id = ?", planId);
    }
  }

  function planOut(plan, today = U.todayISO()) {
    const pays = db.all('SELECT id, amount, date FROM payments WHERE plan_id = ? AND canceled_at IS NULL ORDER BY date, id', plan.id);
    const paid = pays.reduce((a, p) => a + p.amount, 0);
    const inst = db.all('SELECT no, amount, due_date FROM installments WHERE plan_id = ? ORDER BY no', plan.id)
      .map((i) => ({ no: i.no, amount: i.amount, dueDate: i.due_date }));
    const items = core.allocateInstallments(inst, pays, today).map((it) => (plan.status === 'canceled' ? { ...it, status: 'iptal' } : it));
    return {
      id: plan.id, fromId: plan.from_id, toId: plan.to_id, total: plan.total, paid, remaining: Math.max(0, plan.total - paid),
      status: plan.status, note: plan.note, createdAt: plan.created_at, closedAt: plan.closed_at, installments: items,
    };
  }

  // ---------- Bütçe ----------
  const budgetRow = (b) => ({ id: b.id, category: b.category, period: b.period, limit: b.limit_amount, infoAt: b.info_at, warnAt: b.warn_at });

  function budgetSummary(g, today = U.todayISO()) {
    const budgets = db.all('SELECT * FROM budgets WHERE group_id = ? ORDER BY category = \'*\' DESC, period, category', g.id).map(budgetRow);
    if (!budgets.length) return [];
    // En erken dönem başlangıcından bu yana masraflar (ay başı ya da hafta başı)
    const from = budgets.map((b) => core.periodRange(b.period, today).from).sort()[0];
    const exps = db.all('SELECT amount, category, date, is_refund FROM expenses WHERE group_id = ? AND date >= ?', g.id, from)
      .map((e) => ({ amount: e.amount, category: e.category, date: e.date, refund: !!e.is_refund }));
    return budgets.map((b) => ({ ...b, ...core.budgetStatus(b, exps, today) }));
  }

  // Masraf eklenince/düzenlenince eşik geçildiyse bir kez uyarı (grup akışına + bildirimlere düşer)
  function checkBudgets(g, date) {
    const today = U.todayISO();
    if (date && date > today) return;
    for (const b of budgetSummary(g, today)) {
      if (date && date < b.from) continue;
      const rank = core.LEVEL_RANK[b.level];
      if (!rank) continue;
      const fresh = ['info', 'warn', 'full', 'over'].filter((lv) => core.LEVEL_RANK[lv] <= rank
        && !db.one('SELECT 1 FROM budget_alerts WHERE budget_id = ? AND period_key = ? AND level = ?', b.id, b.periodKey, lv));
      if (!fresh.length) continue;
      for (const lv of fresh) db.run('INSERT INTO budget_alerts (budget_id, period_key, level) VALUES (?, ?, ?)', b.id, b.periodKey, lv);
      const name = `${b.category === '*' ? 'Toplam' : CATEGORY_LABEL[b.category] || b.category} ${b.period === 'week' ? 'haftalık' : 'aylık'} bütçe`;
      const text = b.level === 'over' ? `🚨 ${name} aşıldı: ${tl(b.over, g.currency)} fazla harcandı.`
        : b.level === 'full' ? `🛑 ${name} doldu (${tl(b.limit, g.currency)}).`
          : b.level === 'warn' ? `⚠️ ${name} %${b.percent} kullanıldı. Kalan ${tl(b.remaining, g.currency)}.`
            : `ℹ️ ${name} yarıyı geçti (%${b.percent}).`;
      log(g.id, null, 'budget', text, b.id);
    }
  }

  // ---------- Şablon ----------
  const templateOut = (t) => ({
    id: t.id, name: t.name, description: t.description, category: t.category, amount: t.amount, currency: t.currency,
    payerId: t.payer_id, splitType: t.split_type, split: JSON.parse(t.split_json), createdBy: t.created_by,
    createdAt: t.created_at, updatedAt: t.updated_at,
  });

  function readTemplate(body, g) {
    const name = str(body.name, { max: 40, field: 'Şablon adı' });
    const description = body.description ? str(body.description, { max: 80, field: 'Açıklama' }) : name;
    const category = U.CATEGORIES.includes(body.category) ? body.category : U.guessCategory(`${name} ${description}`);
    const currency = body.currency || g.currency;
    if (!CURRENCIES.includes(currency)) throw bad('Desteklenmeyen para birimi.');
    const amount = body.amount === null || body.amount === undefined || body.amount === '' ? null : amountOf(body.amount);
    const payerId = body.payerId ? intId(body.payerId) : null;
    if (payerId && !membership(g.id, payerId)) throw bad('Ödeyen kişi grupta değil.');
    if (body.items) throw bad('Kalem kalem masraflar şablon olarak kaydedilemez.');
    const splitType = body.splitType || 'equal';
    if (!SPLIT_TYPES.includes(splitType)) throw bad('Geçersiz bölüşme türü.');
    const entries = (Array.isArray(body.split) ? body.split : []).map((e) => ({
      userId: intId(e.userId), ...(splitType === 'equal' ? {} : { value: Number(e.value) }),
    }));
    for (const e of entries) if (!membership(g.id, e.userId)) throw bad('Seçilen kişilerden biri grupta değil.');
    if (splitType === 'exact') {
      if (amount === null) throw bad('Tutar ile bölüşmede şablonun tutarı olmalı.');
      if (currency !== g.currency) throw bad('Tutar ile bölüşen şablon grup para biriminde olmalı.');
    }
    // Bölüşme, gerçek masraftaki kurallarla doğrulanır (tutar yoksa örnek tutarla)
    try {
      computeShares(splitType === 'exact' ? amount : amount || 10000, splitType, entries);
    } catch (err) {
      if (err instanceof SplitError) throw bad(err.message);
      throw err;
    }
    return { name, description, category, currency, amount, payerId, splitType, entries };
  }

  function loadTemplate(req) {
    const t = db.one('SELECT * FROM templates WHERE id = ?', intId(req.params.tid));
    const m = t && membership(t.group_id, req.user.id);
    if (!t || !m) throw new HttpError(404, 'Şablon bulunamadı.');
    return { t, role: m.role, g: db.one('SELECT * FROM groups_ WHERE id = ?', t.group_id) };
  }
  const canEditTemplate = (t, role, req) => t.created_by === req.user.id || role === 'yonetici';

  // ---------- Takvim ----------
  function calendarEvents(g, from, to, today = U.todayISO(), { onlyOpen = false } = {}) {
    const ev = [];
    // 1) Tekrarlayan masrafların GELECEK tarihleri (öngörü: bakiyeye eklenmez, kayıt da oluşturulmaz)
    for (const r of db.all('SELECT * FROM recurring WHERE group_id = ? AND active = 1', g.id)) {
      for (const d of core.recurringOccurrences(r.next_date, r.day_of_month, from, to, today)) {
        ev.push({ key: `r${r.id}:${d}`, kind: 'recurring', refId: r.id, title: r.description, category: r.category, amount: r.amount,
          date: d, responsibleId: r.payer_id, status: core.dueStatus(d, today, false, false), note: 'Her ay otomatik eklenir' });
      }
    }
    // 2) Gerçekleşmiş tekrarlayan masraflar (ödendi)
    if (!onlyOpen) {
      for (const e of db.all('SELECT id, description, category, amount, date, payer_id FROM expenses WHERE group_id = ? AND recurring_id IS NOT NULL AND date BETWEEN ? AND ?', g.id, from, to)) {
        ev.push({ key: `e${e.id}`, kind: 'expense', refId: e.id, title: e.description, category: e.category, amount: e.amount,
          date: e.date, responsibleId: e.payer_id, status: 'odendi', note: 'Tekrarlayan masraf eklendi' });
      }
    }
    // 3) Taksitler (ödemelerden hesaplanır: kısmi ödeme kalan tutarı düşürür)
    for (const p of db.all("SELECT * FROM debt_plans WHERE group_id = ? AND status != 'canceled'", g.id)) {
      const po = planOut(p, today);
      const n = po.installments.length;
      for (const it of po.installments) {
        if (it.dueDate < from || it.dueDate > to) continue;
        if (onlyOpen && it.remaining === 0) continue;
        ev.push({ key: `i${p.id}:${it.no}`, kind: 'installment', refId: p.id, title: `Taksit ${it.no}/${n}: ${nameOf(p.from_id)} → ${nameOf(p.to_id)}`,
          category: 'diger', amount: it.amount, paid: it.paid, remaining: it.remaining, partial: it.partial, paidOn: it.paidOn,
          date: it.dueDate, responsibleId: p.from_id, toId: p.to_id, status: it.status, note: it.partial ? `${tl(it.paid, g.currency)} ödendi` : null });
      }
    }
    // 4) Elle eklenen hatırlatmalar ve planlanan masraflar
    for (const r of db.all('SELECT * FROM reminders WHERE group_id = ? AND due_date BETWEEN ? AND ?', g.id, from, to)) {
      if (onlyOpen && r.status !== 'bekliyor') continue;
      ev.push({ key: `h${r.id}`, kind: 'reminder', refId: r.id, title: r.title, category: r.category, amount: r.amount, date: r.due_date,
        responsibleId: r.responsible_id, status: r.status === 'bekliyor' ? core.dueStatus(r.due_date, today, false, false) : r.status,
        note: r.note, expenseId: r.expense_id });
    }
    return ev.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  }

  // İstemciden gelen masrafı doğrular, payları hesaplar.
  function readExpense(body, groupId) {
    const amount = amountOf(body.amount);
    const description = str(body.description, { max: 80, field: 'Açıklama' });
    const payerId = intId(body.payerId);
    if (!membership(groupId, payerId)) throw bad('Ödeyen kişi grupta değil.');
    const splitType = body.splitType || 'equal';
    if (!SPLIT_TYPES.includes(splitType)) throw bad('Geçersiz bölüşme türü.');
    const entries = (Array.isArray(body.split) ? body.split : []).map((e) => ({
      userId: intId(e.userId),
      ...(splitType === 'equal' ? {} : { value: Number(e.value) }),
    }));
    for (const e of entries) if (!membership(groupId, e.userId)) throw bad('Seçilen kişilerden biri grupta değil.');
    let shares;
    try {
      shares = computeShares(amount, splitType, entries);
    } catch (err) {
      if (err instanceof SplitError) throw bad(err.message);
      throw err;
    }
    const category = U.CATEGORIES.includes(body.category) ? body.category : U.guessCategory(description);
    const date = U.isISODate(body.date) ? body.date : U.todayISO();
    const note = body.note ? str(body.note, { max: 500, min: 0, field: 'Not' }) : null;

    // Döviz: başka para biriminde girildiyse orijinal tutar saklanır, bakiyeler grup para biriminde
    let origAmount = null;
    let origCurrency = null;
    if (body.origCurrency) {
      const gc = db.one('SELECT currency FROM groups_ WHERE id = ?', groupId).currency;
      if (!CURRENCIES.includes(body.origCurrency)) throw bad('Desteklenmeyen para birimi.');
      if (body.origCurrency !== gc) { origCurrency = body.origCurrency; origAmount = amountOf(body.origAmount); }
    }

    // Kalem kalem bölüşme (yalnızca kayıt için; paylar "tutar" türüyle hesaplanır)
    let items = null;
    if (Array.isArray(body.items) && body.items.length) {
      if (splitType !== 'exact') throw bad('Kalem kalem bölüşmede tutarlar kişi kişi girilmeli.');
      items = body.items.slice(0, 50).map((it) => ({
        name: typeof it.name === 'string' ? it.name.trim().slice(0, 40) : '',
        amount: amountOf(it.amount),
        userIds: (Array.isArray(it.userIds) ? it.userIds : []).map(intId).filter((id) => membership(groupId, id)),
      }));
      if (items.some((it) => !it.userIds.length)) throw bad('Her kalem için en az bir kişi seç.');
      if (items.reduce((a, it) => a + it.amount, 0) !== amount) throw bad('Kalemlerin toplamı masraf tutarına eşit olmalı.');
    }

    // Fiş fotoğrafı: undefined = değiştirme, null = kaldır, metin = yeni fotoğraf
    let receipt;
    if (body.receipt === null) receipt = null;
    else if (typeof body.receipt === 'string') {
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.receipt)) throw bad('Fiş fotoğrafı okunamadı.');
      if (body.receipt.length > MAX_RECEIPT) throw bad('Fiş fotoğrafı çok büyük.');
      receipt = body.receipt;
    }
    const refund = !!body.refund;
    return { amount, description, payerId, splitType, entries, shares, category, date, note, origAmount, origCurrency, items, receipt, refund };
  }

  const nameOf = (id) => db.one('SELECT name FROM users WHERE id = ?', id)?.name || '?';

  const api = express.Router();

  // ---------- Kimlik ----------
  const attempts = new Map();
  function throttle(key) {
    const now = Date.now();
    const a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
    if (a.length >= 10) throw new HttpError(429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
    a.push(now);
    attempts.set(key, a);
  }

  api.get('/meta', (req, res) => {
    res.json({ groupTypes: GROUP_TYPES, avatars: AVATARS, colors: COLORS, categories: U.CATEGORIES, currencies: CURRENCIES });
  });

  api.post('/auth/register', (req, res) => {
    throttle(`r:${req.ip}`);
    const name = str(req.body.name, { max: 40, field: 'Ad' });
    const email = str(req.body.email, { max: 120, field: 'E-posta' }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Geçerli bir e-posta yaz.');
    const password = String(req.body.password || '');
    if (password.length < 8) throw bad('Şifre en az 8 karakter olmalı.');
    if (!req.body.kvkk) throw bad('Devam etmek için aydınlatma metnini onaylamalısın.');
    if (db.one('SELECT 1 FROM users WHERE email = ?', email)) throw bad('Bu e-posta ile zaten bir hesap var.');
    const { salt, hash } = U.hashPassword(password);
    const avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const info = db.run('INSERT INTO users (name, email, pass_hash, pass_salt, avatar, color) VALUES (?, ?, ?, ?, ?, ?)',
      name, email, hash, salt, avatar, color);
    setSession(res, info.lastInsertRowid);
    res.status(201).json({ user: meUser(db.one('SELECT * FROM users WHERE id = ?', info.lastInsertRowid)) });
  });

  api.post('/auth/login', (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    throttle(`l:${req.ip}:${email}`);
    const u = db.one('SELECT * FROM users WHERE email = ? AND deleted = 0 AND is_guest = 0', email);
    if (!u || !U.verifyPassword(String(req.body.password || ''), u.pass_salt, u.pass_hash)) {
      throw new HttpError(401, 'E-posta ya da şifre hatalı.');
    }
    attempts.delete(`l:${req.ip}:${email}`);
    setSession(res, u.id);
    res.json({ user: meUser(u) });
  });

  api.post('/auth/logout', (req, res) => {
    if (req.token) db.run('DELETE FROM sessions WHERE token = ?', req.token);
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  api.get('/me', auth, (req, res) => res.json({ user: meUser(req.user) }));

  api.patch('/me', auth, (req, res) => {
    const b = req.body;
    const name = b.name !== undefined ? str(b.name, { max: 40, field: 'Ad' }) : req.user.name;
    const avatar = b.avatar !== undefined ? (AVATARS.includes(b.avatar) ? b.avatar : req.user.avatar) : req.user.avatar;
    const color = b.color !== undefined ? (COLORS.includes(b.color) ? b.color : req.user.color) : req.user.color;
    let iban = req.user.iban;
    if (b.iban !== undefined) {
      if (b.iban === '' || b.iban === null) iban = null;
      else if (!U.isValidTrIban(b.iban)) throw bad('IBAN geçersiz. TR ile başlayan 26 haneli IBAN yaz.');
      else iban = U.normalizeIban(b.iban);
    }
    db.run('UPDATE users SET name = ?, avatar = ?, color = ?, iban = ? WHERE id = ?', name, avatar, color, iban, req.user.id);
    res.json({ user: meUser(db.one('SELECT * FROM users WHERE id = ?', req.user.id)) });
  });

  api.post('/me/password', auth, (req, res) => {
    if (!U.verifyPassword(String(req.body.current || ''), req.user.pass_salt, req.user.pass_hash)) throw bad('Mevcut şifre hatalı.');
    const pw = String(req.body.next || '');
    if (pw.length < 8) throw bad('Yeni şifre en az 8 karakter olmalı.');
    const { salt, hash } = U.hashPassword(pw);
    db.run('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?', hash, salt, req.user.id);
    db.run('DELETE FROM sessions WHERE user_id = ? AND token != ?', req.user.id, req.token);
    res.json({ ok: true });
  });

  // KVKK: verilerimi indir
  api.get('/me/export', auth, (req, res) => {
    const uid = req.user.id;
    const data = {
      kullanici: meUser(req.user),
      gruplar: db.all('SELECT g.id, g.name, m.role, m.joined_at FROM members m JOIN groups_ g ON g.id = m.group_id WHERE m.user_id = ?', uid),
      odedigim_masraflar: db.all('SELECT id, group_id, amount, description, date FROM expenses WHERE payer_id = ?', uid),
      paylarim: db.all('SELECT expense_id, amount FROM expense_shares WHERE user_id = ?', uid),
      odemeler: db.all('SELECT * FROM payments WHERE from_id = ? OR to_id = ?', uid, uid),
      yorumlar: db.all('SELECT id, expense_id, text, created_at FROM comments WHERE user_id = ?', uid),
    };
    res.set('Content-Disposition', 'attachment; filename="kimkime-verilerim.json"');
    res.json(data);
  });

  // KVKK: hesabımı sil (borç/alacak kalmamışsa)
  api.delete('/me', auth, (req, res) => {
    const groups = db.all('SELECT g.* FROM members m JOIN groups_ g ON g.id = m.group_id WHERE m.user_id = ?', req.user.id);
    for (const g of groups) {
      const { bal } = groupBalances(g);
      if ((bal.get(req.user.id) || 0) !== 0) throw bad(`"${g.name}" grubunda kapanmamış borç/alacağın var. Önce hesaplaş.`);
    }
    db.tx(() => {
      for (const g of groups) {
        log(g.id, null, 'leave', `👋 ${req.user.name} hesabını sildi.`);
        db.run('DELETE FROM members WHERE group_id = ? AND user_id = ?', g.id, req.user.id);
      }
      db.run(`UPDATE users SET name = 'Silinmiş kullanıcı', email = NULL, pass_hash = NULL, pass_salt = NULL,
              iban = NULL, avatar = '👤', deleted = 1 WHERE id = ?`, req.user.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', req.user.id);
    });
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  // ---------- Ana sayfa ----------
  api.get('/dashboard', auth, (req, res) => {
    const groups = db.all(
      `SELECT g.* FROM members m JOIN groups_ g ON g.id = m.group_id WHERE m.user_id = ? ORDER BY g.created_at DESC`, req.user.id);
    let owed = 0;
    let owe = 0;
    const out = groups.map((g) => {
      runRecurring(g.id);
      const { members, bal } = groupBalances(g);
      const mine = bal.get(req.user.id) || 0;
      if (mine > 0) owed += mine;
      else owe -= mine;
      const last = db.one('SELECT MAX(created_at) t FROM activity WHERE group_id = ?', g.id).t;
      return {
        id: g.id, name: g.name, emoji: g.emoji, type: g.type, currency: g.currency,
        balance: mine, memberCount: members.length, lastActivity: last || g.created_at,
        members: members.slice(0, 5).map(publicUser),
      };
    });
    out.sort((a, b) => String(b.lastActivity).localeCompare(String(a.lastActivity)));
    const activity = db.all(
      `SELECT a.*, g.name group_name, g.emoji group_emoji FROM activity a JOIN members m ON m.group_id = a.group_id AND m.user_id = ?
       JOIN groups_ g ON g.id = a.group_id ORDER BY a.created_at DESC, a.id DESC LIMIT 12`, req.user.id)
      .map((a) => ({ id: a.id, groupId: a.group_id, groupName: a.group_name, groupEmoji: a.group_emoji, kind: a.kind, text: a.text, at: a.created_at }));
    res.json({ owed, owe, groups: out, activity });
  });

  // ---------- Arkadaşlar: bütün gruplarda kişi kişi durum ----------
  api.get('/friends', auth, (req, res) => {
    const me = req.user.id;
    const groups = db.all('SELECT g.* FROM members m JOIN groups_ g ON g.id = m.group_id WHERE m.user_id = ?', me);
    const friends = new Map();
    for (const g of groups) {
      runRecurring(g.id);
      const { members, debts } = groupBalances(g);
      for (const m of members) {
        if (m.id === me) continue;
        const key = m.is_guest ? `n:${m.name.toLocaleLowerCase('tr-TR').trim()}` : `u:${m.id}`;
        if (!friends.has(key)) friends.set(key, { key, name: m.name, avatar: m.avatar, color: m.color, iban: m.iban ? U.formatIban(m.iban) : null, isGuest: !!m.is_guest, totals: {}, groups: [] });
        const f = friends.get(key);
        let amount = 0;
        for (const d of debts) {
          if (d.fromId === m.id && d.toId === me) amount += d.amount;
          if (d.fromId === me && d.toId === m.id) amount -= d.amount;
        }
        f.groups.push({ id: g.id, name: g.name, emoji: g.emoji, currency: g.currency, amount });
        if (amount) f.totals[g.currency] = (f.totals[g.currency] || 0) + amount;
      }
    }
    const list = [...friends.values()];
    const weight = (f) => Object.values(f.totals).reduce((a, v) => a + Math.abs(v), 0);
    list.sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name, 'tr'));
    res.json({ friends: list });
  });

  // ---------- Bildirimler: başkalarının yaptığı son hareketler ----------
  api.get('/notifications', auth, (req, res) => {
    const since = Number(req.query.since) || 0;
    const rows = db.all(
      `SELECT a.*, g.name group_name, g.emoji group_emoji FROM activity a
       JOIN members m ON m.group_id = a.group_id AND m.user_id = ?
       JOIN groups_ g ON g.id = a.group_id
       WHERE (a.user_id IS NULL OR a.user_id != ?) AND a.id > ?
       ORDER BY a.id DESC LIMIT 50`, req.user.id, req.user.id, since)
      .map((a) => ({ id: a.id, groupId: a.group_id, groupName: a.group_name, groupEmoji: a.group_emoji, kind: a.kind, text: a.text, at: a.created_at }));
    const latest = db.one('SELECT MAX(a.id) v FROM activity a JOIN members m ON m.group_id = a.group_id AND m.user_id = ?', req.user.id).v || 0;
    res.json({ items: rows, latest });
  });

  // Canlı güncelleme: grubun son hareket numarası değiştiyse ekran yenilenir
  api.get('/groups/:gid/version', auth, (req, res) => {
    const { g } = loadGroup(req);
    res.json({ v: db.one('SELECT MAX(id) v FROM activity WHERE group_id = ?', g.id).v || 0 });
  });

  // ---------- Gruplar ----------
  api.post('/groups', auth, (req, res) => {
    const name = str(req.body.name, { max: 40, field: 'Grup adı' });
    const type = GROUP_TYPES[req.body.type] ? req.body.type : 'diger';
    const emoji = typeof req.body.emoji === 'string' && req.body.emoji.length <= 8 && req.body.emoji ? req.body.emoji : GROUP_TYPES[type];
    const currency = ['TRY', 'EUR', 'USD', 'GBP'].includes(req.body.currency) ? req.body.currency : 'TRY';
    const gid = db.tx(() => {
      let code;
      do code = U.inviteCode(); while (db.one('SELECT 1 FROM groups_ WHERE invite_code = ?', code));
      const info = db.run('INSERT INTO groups_ (name, type, emoji, currency, invite_code, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        name, type, emoji, currency, code, req.user.id);
      const id = Number(info.lastInsertRowid);
      db.run("INSERT INTO members (group_id, user_id, role) VALUES (?, ?, 'yonetici')", id, req.user.id);
      const guests = Array.isArray(req.body.guests) ? req.body.guests.slice(0, 20) : [];
      for (const gName of guests) {
        const n = typeof gName === 'string' ? gName.trim().slice(0, 40) : '';
        if (!n) continue;
        const color = COLORS[Math.floor(Math.random() * COLORS.length)];
        const u = db.run("INSERT INTO users (name, is_guest, avatar, color) VALUES (?, 1, '👤', ?)", n, color);
        db.run('INSERT INTO members (group_id, user_id) VALUES (?, ?)', id, u.lastInsertRowid);
      }
      log(id, req.user.id, 'group', `${GROUP_TYPES[type]} ${req.user.name} "${name}" grubunu kurdu.`);
      return id;
    });
    res.status(201).json({ id: gid });
  });

  api.get('/groups/:gid', auth, (req, res) => {
    const { g, role } = loadGroup(req);
    const { members, bal, debts } = groupBalances(g);
    const totals = db.one(`SELECT COALESCE(SUM(${SIGNED}),0) total, COUNT(*) n FROM expenses WHERE group_id = ?`, g.id);
    const myShare = db.one(
      `SELECT COALESCE(SUM(CASE WHEN e.is_refund = 1 THEN -s.amount ELSE s.amount END),0) v FROM expense_shares s JOIN expenses e ON e.id = s.expense_id
       WHERE e.group_id = ? AND s.user_id = ?`, g.id, req.user.id).v;
    res.json({
      group: {
        id: g.id, name: g.name, type: g.type, emoji: g.emoji, currency: g.currency, simplify: !!g.simplify,
        inviteCode: g.invite_code, createdAt: g.created_at, myRole: role,
        total: totals.total, expenseCount: totals.n, myShare,
        version: db.one('SELECT MAX(id) v FROM activity WHERE group_id = ?', g.id).v || 0,
        budgetAlerts: budgetSummary(g).filter((b) => core.LEVEL_RANK[b.level] >= core.LEVEL_RANK.warn),
      },
      members: members.map((m) => ({ ...publicUser(m), role: m.role, balance: bal.get(m.id) || 0 })),
      debts,
    });
  });

  api.patch('/groups/:gid', auth, (req, res) => {
    const { g } = loadGroup(req);
    const name = req.body.name !== undefined ? str(req.body.name, { max: 40, field: 'Grup adı' }) : g.name;
    const emoji = typeof req.body.emoji === 'string' && req.body.emoji && req.body.emoji.length <= 8 ? req.body.emoji : g.emoji;
    const simplify = req.body.simplify !== undefined ? (req.body.simplify ? 1 : 0) : g.simplify;
    db.run('UPDATE groups_ SET name = ?, emoji = ?, simplify = ? WHERE id = ?', name, emoji, simplify, g.id);
    if (name !== g.name) log(g.id, req.user.id, 'group', `✏️ ${req.user.name} grubun adını "${name}" yaptı.`);
    if (simplify !== g.simplify) log(g.id, req.user.id, 'group', `🧮 ${req.user.name} borç sadeleştirmeyi ${simplify ? 'açtı' : 'kapattı'}.`);
    res.json({ ok: true });
  });

  api.post('/groups/:gid/invite/reset', auth, (req, res) => {
    const { g, role } = loadGroup(req);
    if (role !== 'yonetici') throw new HttpError(403, 'Bunu sadece grup yöneticisi yapabilir.');
    let code;
    do code = U.inviteCode(); while (db.one('SELECT 1 FROM groups_ WHERE invite_code = ?', code));
    db.run('UPDATE groups_ SET invite_code = ? WHERE id = ?', code, g.id);
    res.json({ inviteCode: code });
  });

  api.post('/groups/:gid/guests', auth, (req, res) => {
    const { g } = loadGroup(req);
    const name = str(req.body.name, { max: 40, field: 'Ad' });
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const id = db.tx(() => {
      const u = db.run("INSERT INTO users (name, is_guest, avatar, color) VALUES (?, 1, '👤', ?)", name, color);
      db.run('INSERT INTO members (group_id, user_id) VALUES (?, ?)', g.id, u.lastInsertRowid);
      log(g.id, req.user.id, 'member', `➕ ${req.user.name}, ${name} kişisini gruba ekledi.`);
      return Number(u.lastInsertRowid);
    });
    res.status(201).json({ id });
  });

  api.delete('/groups/:gid/members/:uid', auth, (req, res) => {
    const { g, role } = loadGroup(req);
    const uid = intId(req.params.uid);
    const self = uid === req.user.id;
    if (!self && role !== 'yonetici') throw new HttpError(403, 'Başkasını sadece grup yöneticisi çıkarabilir.');
    const target = db.one('SELECT u.* FROM members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND m.user_id = ?', g.id, uid);
    if (!target) throw new HttpError(404, 'Kişi grupta değil.');
    if (!self && !target.is_guest) throw bad('Kayıtlı üyeler gruptan kendileri ayrılmalı.');
    const { bal } = groupBalances(g);
    if ((bal.get(uid) || 0) !== 0) throw bad(`${target.name} kişisinin bu grupta kapanmamış borcu/alacağı var.`);
    db.tx(() => {
      db.run('DELETE FROM members WHERE group_id = ? AND user_id = ?', g.id, uid);
      db.run('DELETE FROM recurring WHERE group_id = ? AND payer_id = ?', g.id, uid);
      log(g.id, req.user.id, 'leave', self ? `👋 ${req.user.name} gruptan ayrıldı.` : `➖ ${req.user.name}, ${target.name} kişisini gruptan çıkardı.`);
      const left = db.one('SELECT COUNT(*) n FROM members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND u.is_guest = 0', g.id).n;
      if (left === 0) db.run('DELETE FROM groups_ WHERE id = ?', g.id);
      else if (self && role === 'yonetici' && !db.one("SELECT 1 FROM members WHERE group_id = ? AND role = 'yonetici'", g.id)) {
        db.run(`UPDATE members SET role = 'yonetici' WHERE group_id = ? AND user_id =
                (SELECT m.user_id FROM members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND u.is_guest = 0 ORDER BY m.joined_at LIMIT 1)`, g.id, g.id);
      }
    });
    res.json({ ok: true });
  });

  // Grubu tamamen sil: yalnızca yönetici, ve grupta başka kayıtlı üye yoksa
  api.delete('/groups/:gid', auth, (req, res) => {
    const { g, role } = loadGroup(req);
    if (role !== 'yonetici') throw new HttpError(403, 'Grubu sadece yönetici silebilir.');
    const others = db.one(
      `SELECT COUNT(*) n FROM members m JOIN users u ON u.id = m.user_id
       WHERE m.group_id = ? AND u.is_guest = 0 AND u.id != ?`, g.id, req.user.id).n;
    if (others > 0) throw bad('Grupta başka kayıtlı üyeler var. Grubu silmek yerine gruptan ayrılabilirsin.');
    db.tx(() => {
      const guests = db.all('SELECT u.id FROM members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND u.is_guest = 1', g.id);
      db.run('DELETE FROM groups_ WHERE id = ?', g.id);
      for (const u of guests) {
        if (!db.one('SELECT 1 FROM members WHERE user_id = ?', u.id)) db.run('UPDATE users SET deleted = 1 WHERE id = ?', u.id);
      }
    });
    res.json({ ok: true });
  });

  // Davet önizleme ve katılma
  api.get('/invite/:code', auth, (req, res) => {
    const g = db.one('SELECT * FROM groups_ WHERE invite_code = ?', String(req.params.code).toUpperCase());
    if (!g) throw new HttpError(404, 'Davet linki geçersiz ya da yenilenmiş.');
    const members = memberRows(g.id);
    res.json({
      group: { id: g.id, name: g.name, emoji: g.emoji, memberCount: members.length },
      alreadyMember: !!membership(g.id, req.user.id),
      guests: members.filter((m) => m.is_guest).map(publicUser),
      members: members.map(publicUser),
    });
  });

  api.post('/invite/:code/join', auth, (req, res) => {
    const g = db.one('SELECT * FROM groups_ WHERE invite_code = ?', String(req.params.code).toUpperCase());
    if (!g) throw new HttpError(404, 'Davet linki geçersiz ya da yenilenmiş.');
    if (membership(g.id, req.user.id)) return res.json({ id: g.id });
    const claim = req.body.claimGuestId ? intId(req.body.claimGuestId) : null;
    db.tx(() => {
      if (claim) {
        const guest = db.one('SELECT u.* FROM members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND u.id = ? AND u.is_guest = 1', g.id, claim);
        if (!guest) throw bad('Seçilen misafir bulunamadı.');
        // Misafirin bütün kayıtlarını bu hesaba aktar
        db.run('UPDATE members SET user_id = ? WHERE group_id = ? AND user_id = ?', req.user.id, g.id, claim);
        db.run('UPDATE expenses SET payer_id = ? WHERE payer_id = ?', req.user.id, claim);
        db.run('UPDATE expenses SET created_by = ? WHERE created_by = ?', req.user.id, claim);
        db.run('UPDATE expense_shares SET user_id = ? WHERE user_id = ?', req.user.id, claim);
        db.run('UPDATE payments SET from_id = ? WHERE from_id = ?', req.user.id, claim);
        db.run('UPDATE payments SET to_id = ? WHERE to_id = ?', req.user.id, claim);
        db.run('UPDATE recurring SET payer_id = ? WHERE payer_id = ?', req.user.id, claim);
        const recs = db.all('SELECT id, split_json FROM recurring WHERE group_id = ?', g.id);
        for (const r of recs) {
          const s = JSON.parse(r.split_json).map((e) => (e.userId === claim ? { ...e, userId: req.user.id } : e));
          db.run('UPDATE recurring SET split_json = ? WHERE id = ?', JSON.stringify(s), r.id);
        }
        const exps = db.all('SELECT id, split_json FROM expenses WHERE group_id = ?', g.id);
        for (const e of exps) {
          const s = JSON.parse(e.split_json).map((x) => (x.userId === claim ? { ...x, userId: req.user.id } : x));
          db.run('UPDATE expenses SET split_json = ? WHERE id = ?', JSON.stringify(s), e.id);
        }
        db.run('UPDATE debt_plans SET from_id = ? WHERE from_id = ? AND group_id = ?', req.user.id, claim, g.id);
        db.run('UPDATE debt_plans SET to_id = ? WHERE to_id = ? AND group_id = ?', req.user.id, claim, g.id);
        db.run('UPDATE reminders SET responsible_id = ? WHERE responsible_id = ? AND group_id = ?', req.user.id, claim, g.id);
        db.run('UPDATE templates SET payer_id = ? WHERE payer_id = ? AND group_id = ?', req.user.id, claim, g.id);
        for (const t of db.all('SELECT id, split_json FROM templates WHERE group_id = ?', g.id)) {
          const s = JSON.parse(t.split_json).map((x) => (x.userId === claim ? { ...x, userId: req.user.id } : x));
          db.run('UPDATE templates SET split_json = ? WHERE id = ?', JSON.stringify(s), t.id);
        }
        db.run('UPDATE shopping SET added_by = ? WHERE added_by = ?', req.user.id, claim);
        db.run('UPDATE shopping SET done_by = ? WHERE done_by = ?', req.user.id, claim);
        db.run('UPDATE users SET deleted = 1 WHERE id = ?', claim);
        log(g.id, req.user.id, 'member', `🤝 ${req.user.name} gruba katıldı ve "${guest.name}" kayıtlarını üstlendi.`);
      } else {
        db.run('INSERT INTO members (group_id, user_id) VALUES (?, ?)', g.id, req.user.id);
        log(g.id, req.user.id, 'member', `🤝 ${req.user.name} gruba katıldı.`);
      }
    });
    res.json({ id: g.id });
  });

  // ---------- Masraflar ----------
  api.get('/groups/:gid/expenses', auth, (req, res) => {
    const { g } = loadGroup(req);
    const q = String(req.query.q || '').trim().toLocaleLowerCase('tr-TR');
    const cat = U.CATEGORIES.includes(req.query.category) ? req.query.category : null;
    let rows = db.all(`SELECT ${EXP_COLS} FROM expenses WHERE group_id = ? ORDER BY date DESC, id DESC`, g.id);
    if (cat) rows = rows.filter((e) => e.category === cat);
    if (q) rows = rows.filter((e) => e.description.toLocaleLowerCase('tr-TR').includes(q) || (e.note || '').toLocaleLowerCase('tr-TR').includes(q));
    const payments = db.all('SELECT * FROM payments WHERE group_id = ? ORDER BY date DESC, id DESC', g.id).map(paymentOut);
    res.json({ expenses: rows.map(expenseOut), payments: q || cat ? [] : payments });
  });

  // Masraf ekleme: normal ekleme, şablondan ekleme ve takvimden "masrafa çevir" aynı yoldan geçer
  function insertExpense(g, e, req, { templateId = null } = {}) {
    const info = db.run(
      `INSERT INTO expenses (group_id, payer_id, amount, description, category, date, split_type, split_json, note, created_by,
         orig_amount, orig_currency, items_json, receipt, is_refund, template_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      g.id, e.payerId, e.amount, e.description, e.category, e.date, e.splitType, JSON.stringify(e.entries), e.note, req.user.id,
      e.origAmount, e.origCurrency, e.items ? JSON.stringify(e.items) : null, e.receipt ?? null, e.refund ? 1 : 0, templateId);
    const id = Number(info.lastInsertRowid);
    for (const s of e.shares) db.run('INSERT INTO expense_shares VALUES (?, ?, ?)', id, s.userId, s.amount);
    const who = e.payerId === req.user.id ? '' : ` (${nameOf(e.payerId)} ${e.refund ? 'aldı' : 'ödedi'})`;
    const verb = e.refund ? `↩️ ${req.user.name} "${e.description}" iadesini ekledi` : `🧾 ${req.user.name} "${e.description}" ekledi`;
    log(g.id, req.user.id, 'expense', `${verb}: ${tl(e.amount, g.currency)}${e.origCurrency ? ` (${tl(e.origAmount, e.origCurrency)})` : ''}${who}`, id);
    return id;
  }

  api.post('/groups/:gid/expenses', auth, (req, res) => {
    const { g } = loadGroup(req);
    const e = readExpense(req.body, g.id);
    const reminder = req.body.reminderId ? db.one("SELECT * FROM reminders WHERE id = ? AND group_id = ? AND status = 'bekliyor'", intId(req.body.reminderId), g.id) : null;
    if (req.body.reminderId && !reminder) throw bad('Takvimdeki kayıt bulunamadı ya da zaten kapanmış.');
    // Şablon seçilerek eklendiyse şablona bağlanır (kullanım sayısı için)
    const templateId = req.body.templateId ? db.one('SELECT id FROM templates WHERE id = ? AND group_id = ?', intId(req.body.templateId), g.id)?.id ?? null : null;
    const id = db.tx(() => {
      const id = insertExpense(g, e, req, { templateId });
      // Takvimden geldiyse planlanan kayıt "ödendi" olur ve masrafa bağlanır
      if (reminder) db.run("UPDATE reminders SET status = 'odendi', expense_id = ?, done_at = datetime('now') WHERE id = ?", id, reminder.id);

      // İsteğe bağlı: her ay tekrarla
      if (req.body.repeatMonthly && !e.refund) {
        const day = Number(e.date.slice(8, 10));
        db.run(
          `INSERT INTO recurring (group_id, payer_id, amount, description, category, split_type, split_json, day_of_month, next_date, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          g.id, e.payerId, e.amount, e.description, e.category, e.splitType, JSON.stringify(e.entries), day, U.nextMonthly(e.date, day), req.user.id);
        db.run('UPDATE expenses SET recurring_id = last_insert_rowid() WHERE id = ?', id);
      }
      // Listeden geldiyse işaretli ürünleri temizle
      if (Array.isArray(req.body.fromShopping) && req.body.fromShopping.length) {
        for (const sid of req.body.fromShopping.slice(0, 100)) {
          db.run('DELETE FROM shopping WHERE id = ? AND group_id = ?', Number(sid), g.id);
        }
      }
      checkBudgets(g, e.date);
      return id;
    });
    res.status(201).json({ expense: expenseOut(db.one(`SELECT ${EXP_COLS} FROM expenses WHERE id = ?`, id)) });
  });

  function loadExpense(req) {
    const e = db.one('SELECT * FROM expenses WHERE id = ?', intId(req.params.eid));
    if (!e || !membership(e.group_id, req.user.id)) throw new HttpError(404, 'Masraf bulunamadı.');
    return e;
  }

  api.get('/expenses/:eid', auth, (req, res) => {
    const e = loadExpense(req);
    const comments = db.all(
      `SELECT c.*, u.name, u.avatar, u.color FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.expense_id = ? ORDER BY c.id`, e.id)
      .map((c) => ({ id: c.id, userId: c.user_id, name: c.name, avatar: c.avatar, color: c.color, text: c.text, at: c.created_at }));
    res.json({ expense: { ...expenseOut(e), receipt: e.receipt || null }, comments });
  });

  api.put('/expenses/:eid', auth, (req, res) => {
    const old = loadExpense(req);
    const g = db.one('SELECT * FROM groups_ WHERE id = ?', old.group_id);
    const e = readExpense(req.body, old.group_id);
    db.tx(() => {
      db.run(
        `UPDATE expenses SET payer_id = ?, amount = ?, description = ?, category = ?, date = ?, split_type = ?, split_json = ?,
         note = ?, orig_amount = ?, orig_currency = ?, items_json = ?, is_refund = ?, updated_at = datetime('now') WHERE id = ?`,
        e.payerId, e.amount, e.description, e.category, e.date, e.splitType, JSON.stringify(e.entries), e.note,
        e.origAmount, e.origCurrency, e.items ? JSON.stringify(e.items) : null, e.refund ? 1 : 0, old.id);
      if (e.receipt !== undefined) db.run('UPDATE expenses SET receipt = ? WHERE id = ?', e.receipt, old.id);
      db.run('DELETE FROM expense_shares WHERE expense_id = ?', old.id);
      for (const s of e.shares) db.run('INSERT INTO expense_shares VALUES (?, ?, ?)', old.id, s.userId, s.amount);
      const change = old.amount !== e.amount ? ` (${tl(old.amount, g.currency)} → ${tl(e.amount, g.currency)})` : '';
      log(old.group_id, req.user.id, 'edit', `✏️ ${req.user.name} "${e.description}" masrafını düzenledi${change}`, old.id);
      checkBudgets(g, e.date);
    });
    res.json({ expense: expenseOut(db.one(`SELECT ${EXP_COLS} FROM expenses WHERE id = ?`, old.id)) });
  });

  api.delete('/expenses/:eid', auth, (req, res) => {
    const e = loadExpense(req);
    const g = db.one('SELECT currency FROM groups_ WHERE id = ?', e.group_id);
    db.tx(() => {
      // Takvimden masrafa çevrilmiş bir kayıt varsa yeniden "bekliyor" olur
      db.run("UPDATE reminders SET status = 'bekliyor', expense_id = NULL, done_at = NULL WHERE expense_id = ?", e.id);
      db.run('DELETE FROM expenses WHERE id = ?', e.id);
      log(e.group_id, req.user.id, 'delete', `🗑️ ${req.user.name} "${e.description}" masrafını sildi (${tl(e.amount, g.currency)})`);
    });
    res.json({ ok: true });
  });

  api.post('/expenses/:eid/comments', auth, (req, res) => {
    const e = loadExpense(req);
    const text = str(req.body.text, { max: 300, field: 'Yorum' });
    db.run('INSERT INTO comments (expense_id, user_id, text) VALUES (?, ?, ?)', e.id, req.user.id, text);
    log(e.group_id, req.user.id, 'comment', `💬 ${req.user.name}, "${e.description}" için yorum yazdı: ${text.slice(0, 60)}`, e.id);
    res.status(201).json({ ok: true });
  });

  // ---------- Ödemeler (hesaplaşma) ----------
  api.post('/groups/:gid/payments', auth, (req, res) => {
    const { g } = loadGroup(req);
    const fromId = intId(req.body.fromId);
    const toId = intId(req.body.toId);
    if (fromId === toId) throw bad('Kişi kendine ödeme yapamaz.');
    if (!membership(g.id, fromId) || !membership(g.id, toId)) throw bad('Kişiler bu grupta değil.');
    const amount = amountOf(req.body.amount);
    const date = U.isISODate(req.body.date) ? req.body.date : U.todayISO();
    const note = req.body.note ? str(req.body.note, { max: 200, min: 0, field: 'Not' }) : null;

    // Kısmi ödeme: borç detayından ya da taksit planına yapılan ödeme kalan borcu aşamaz
    let plan = null;
    if (req.body.planId) {
      plan = db.one("SELECT * FROM debt_plans WHERE id = ? AND group_id = ? AND status = 'active'", intId(req.body.planId), g.id);
      if (!plan || plan.from_id !== fromId || plan.to_id !== toId) throw bad('Taksit planı bulunamadı.');
      const left = plan.total - planPaid(plan.id);
      if (amount > left) throw bad(`Fazla ödeme: bu plandan kalan borç ${tl(left, g.currency)}.`);
    }
    if (req.body.debtCheck || plan) {
      const debt = debtBetween(g, fromId, toId);
      if (amount > debt) throw bad(debt ? `Fazla ödeme: ${nameOf(fromId)} kişisinin kalan borcu ${tl(debt, g.currency)}.` : 'Bu kişiler arasında kapanmamış borç yok.');
    }
    const id = db.tx(() => {
      const info = db.run('INSERT INTO payments (group_id, from_id, to_id, amount, date, note, created_by, plan_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        g.id, fromId, toId, amount, date, note, req.user.id, plan?.id ?? null);
      const pid = Number(info.lastInsertRowid);
      log(g.id, req.user.id, 'payment', `💸 ${nameOf(fromId)}, ${nameOf(toId)} kişisine ${tl(amount, g.currency)} ödedi${plan ? ' (taksit)' : ''}.`, pid);
      if (plan) syncPlan(plan.id);
      return pid;
    });
    res.status(201).json({ id });
  });

  // Geri alma: kayıt silinmez, iptal olarak işaretlenir (geçmiş korunur, bakiye eski haline döner)
  api.delete('/payments/:pid', auth, (req, res) => {
    const p = db.one('SELECT * FROM payments WHERE id = ?', intId(req.params.pid));
    if (!p || !membership(p.group_id, req.user.id)) throw new HttpError(404, 'Ödeme bulunamadı.');
    if (p.canceled_at) throw bad('Bu ödeme zaten geri alınmış.');
    const g = db.one('SELECT currency FROM groups_ WHERE id = ?', p.group_id);
    db.tx(() => {
      db.run("UPDATE payments SET canceled_at = datetime('now'), canceled_by = ? WHERE id = ?", req.user.id, p.id);
      if (p.plan_id) syncPlan(p.plan_id);
      log(p.group_id, req.user.id, 'delete', `↩️ ${req.user.name} bir ödemeyi geri aldı (${nameOf(p.from_id)} → ${nameOf(p.to_id)}, ${tl(p.amount, g.currency)})`);
    });
    res.json({ ok: true });
  });

  // ---------- Tekrarlayan masraflar ----------
  api.get('/groups/:gid/recurring', auth, (req, res) => {
    const { g } = loadGroup(req);
    res.json({
      recurring: db.all('SELECT * FROM recurring WHERE group_id = ? AND active = 1 ORDER BY next_date', g.id).map((r) => ({
        id: r.id, payerId: r.payer_id, amount: r.amount, description: r.description, category: r.category,
        splitType: r.split_type, split: JSON.parse(r.split_json), dayOfMonth: r.day_of_month, nextDate: r.next_date,
      })),
    });
  });

  api.delete('/recurring/:rid', auth, (req, res) => {
    const r = db.one('SELECT * FROM recurring WHERE id = ?', intId(req.params.rid));
    if (!r || !membership(r.group_id, req.user.id)) throw new HttpError(404, 'Bulunamadı.');
    db.run('UPDATE recurring SET active = 0 WHERE id = ?', r.id);
    log(r.group_id, req.user.id, 'recurring', `⏹️ ${req.user.name} "${r.description}" tekrarını durdurdu.`);
    res.json({ ok: true });
  });

  // ---------- Ortak liste ----------
  api.get('/groups/:gid/shopping', auth, (req, res) => {
    const { g } = loadGroup(req);
    res.json({
      items: db.all('SELECT * FROM shopping WHERE group_id = ? ORDER BY done, id DESC', g.id).map((s) => ({
        id: s.id, text: s.text, qty: s.qty, done: !!s.done, addedBy: s.added_by, doneBy: s.done_by, at: s.created_at,
      })),
    });
  });

  api.post('/groups/:gid/shopping', auth, (req, res) => {
    const { g } = loadGroup(req);
    const text = str(req.body.text, { max: 60, field: 'Ürün' });
    const qty = req.body.qty ? str(req.body.qty, { max: 20, min: 0, field: 'Miktar' }) : null;
    const info = db.run('INSERT INTO shopping (group_id, text, qty, added_by) VALUES (?, ?, ?, ?)', g.id, text, qty, req.user.id);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  api.patch('/shopping/:sid', auth, (req, res) => {
    const s = db.one('SELECT * FROM shopping WHERE id = ?', intId(req.params.sid));
    if (!s || !membership(s.group_id, req.user.id)) throw new HttpError(404, 'Bulunamadı.');
    const done = req.body.done ? 1 : 0;
    db.run('UPDATE shopping SET done = ?, done_by = ? WHERE id = ?', done, done ? req.user.id : null, s.id);
    res.json({ ok: true });
  });

  api.delete('/shopping/:sid', auth, (req, res) => {
    const s = db.one('SELECT * FROM shopping WHERE id = ?', intId(req.params.sid));
    if (!s || !membership(s.group_id, req.user.id)) throw new HttpError(404, 'Bulunamadı.');
    db.run('DELETE FROM shopping WHERE id = ?', s.id);
    res.json({ ok: true });
  });

  // ---------- Etkinlik akışı ----------
  api.get('/groups/:gid/activity', auth, (req, res) => {
    const { g } = loadGroup(req);
    res.json({
      activity: db.all('SELECT * FROM activity WHERE group_id = ? ORDER BY created_at DESC, id DESC LIMIT 100', g.id)
        .map((a) => ({ id: a.id, userId: a.user_id, kind: a.kind, text: a.text, refId: a.ref_id, at: a.created_at })),
    });
  });

  // ---------- İstatistik ----------
  api.get('/groups/:gid/stats', auth, (req, res) => {
    const { g } = loadGroup(req);
    const byCategory = db.all(
      `SELECT category, SUM(${SIGNED}) total, COUNT(*) n FROM expenses WHERE group_id = ? GROUP BY category HAVING total > 0 ORDER BY total DESC`, g.id);
    const myByCategory = db.all(
      `SELECT e.category, SUM(CASE WHEN e.is_refund = 1 THEN -s.amount ELSE s.amount END) total FROM expense_shares s JOIN expenses e ON e.id = s.expense_id
       WHERE e.group_id = ? AND s.user_id = ? GROUP BY e.category`, g.id, req.user.id);
    const byMonth = db.all(
      `SELECT substr(date, 1, 7) month, SUM(${SIGNED}) total FROM expenses WHERE group_id = ?
       GROUP BY month ORDER BY month DESC LIMIT 6`, g.id).reverse();
    const myByMonth = db.all(
      `SELECT substr(e.date, 1, 7) month, SUM(CASE WHEN e.is_refund = 1 THEN -s.amount ELSE s.amount END) total FROM expense_shares s JOIN expenses e ON e.id = s.expense_id
       WHERE e.group_id = ? AND s.user_id = ? GROUP BY month`, g.id, req.user.id);
    const paid = db.all(`SELECT payer_id id, SUM(${SIGNED}) total FROM expenses WHERE group_id = ? GROUP BY payer_id`, g.id);
    const owedShare = db.all(
      `SELECT s.user_id id, SUM(CASE WHEN e.is_refund = 1 THEN -s.amount ELSE s.amount END) total FROM expense_shares s JOIN expenses e ON e.id = s.expense_id
       WHERE e.group_id = ? GROUP BY s.user_id`, g.id);
    const biggest = db.one('SELECT description, amount FROM expenses WHERE group_id = ? AND is_refund = 0 ORDER BY amount DESC LIMIT 1', g.id);
    res.json({
      byCategory, myByCategory, byMonth, myByMonth, paid, owedShare,
      biggest: biggest ? { description: biggest.description, amount: biggest.amount, payerId: biggest.payer_id, date: biggest.date } : null,
    });
  });

  // ---------- CSV dışa aktarma ----------
  api.get('/groups/:gid/export.csv', auth, (req, res) => {
    const { g } = loadGroup(req);
    const members = memberRows(g.id);
    const names = new Map(db.all(
      `SELECT DISTINCT u.id, u.name FROM users u WHERE u.id IN (
         SELECT user_id FROM members WHERE group_id = ? UNION SELECT payer_id FROM expenses WHERE group_id = ?
         UNION SELECT s.user_id FROM expense_shares s JOIN expenses e ON e.id = s.expense_id WHERE e.group_id = ?)`, g.id, g.id, g.id)
      .map((u) => [u.id, u.name]));
    const cols = members.map((m) => m.id);
    const esc = (v) => {
      const s = String(v ?? '');
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const num = (k) => (k / 100).toFixed(2).replace('.', ',');
    const lines = [['Tarih', 'Açıklama', 'Kategori', 'Ödeyen', 'Tutar', ...cols.map((id) => names.get(id))].map(esc).join(';')];
    for (const e of db.all(`SELECT ${EXP_COLS} FROM expenses WHERE group_id = ? ORDER BY date, id`, g.id)) {
      const shares = new Map(db.all('SELECT user_id, amount FROM expense_shares WHERE expense_id = ?', e.id).map((s) => [s.user_id, s.amount]));
      const k = e.is_refund ? -1 : 1;
      lines.push([e.date, e.is_refund ? `İade: ${e.description}` : e.description, e.category, names.get(e.payer_id), num(k * e.amount), ...cols.map((id) => num(k * (shares.get(id) || 0)))].map(esc).join(';'));
    }
    for (const p of db.all('SELECT * FROM payments WHERE group_id = ? AND canceled_at IS NULL ORDER BY date, id', g.id)) {
      lines.push([p.date, `Ödeme: ${names.get(p.from_id)} → ${names.get(p.to_id)}`, 'odeme', names.get(p.from_id), num(p.amount)].map(esc).join(';'));
    }
    const safe = g.name.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 30) || 'grup';
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`kimkime-${safe}.csv`)}`);
    res.send('﻿' + lines.join('\r\n'));
  });

  // =========================================================
  // v1.3: Grup bütçesi
  // =========================================================
  api.get('/groups/:gid/budgets', auth, (req, res) => {
    const { g } = loadGroup(req);
    const today = U.todayISO();
    const { from, to } = core.periodRange('month', today);
    // Bu ayın kategori dağılımı (iadeler düşülür, her masraf bir kez)
    const byCategory = db.all(
      `SELECT category, SUM(${SIGNED}) total FROM expenses WHERE group_id = ? AND date BETWEEN ? AND ?
       GROUP BY category HAVING total > 0 ORDER BY total DESC`, g.id, from, to);
    res.json({ budgets: budgetSummary(g, today), month: { from, to, byCategory, total: byCategory.reduce((a, c) => a + c.total, 0) } });
  });

  function readBudget(body, old = {}) {
    const category = body.category ?? old.category ?? '*';
    if (category !== '*' && !U.CATEGORIES.includes(category)) throw bad('Geçersiz kategori.');
    const period = body.period ?? old.period ?? 'month';
    if (!core.BUDGET_PERIODS.includes(period)) throw bad('Dönem aylık ya da haftalık olmalı.');
    const limit = amountOf(body.limit ?? old.limit_amount);
    const infoAt = Number(body.infoAt ?? old.info_at ?? 50);
    const warnAt = Number(body.warnAt ?? old.warn_at ?? 80);
    if (![infoAt, warnAt].every((v) => Number.isInteger(v) && v >= 1 && v <= 99)) throw bad('Uyarı eşikleri %1 ile %99 arasında olmalı.');
    if (infoAt >= warnAt) throw bad('Bilgilendirme eşiği uyarı eşiğinden küçük olmalı.');
    return { category, period, limit, infoAt, warnAt };
  }
  const budgetName = (b) => `${b.category === '*' ? 'toplam' : (CATEGORY_LABEL[b.category] || b.category).toLocaleLowerCase('tr-TR')} ${b.period === 'week' ? 'haftalık' : 'aylık'} bütçe`;

  // Aynı kategori + dönem için bütçe varsa günceller (tek kayıt)
  api.post('/groups/:gid/budgets', auth, (req, res) => {
    const { g } = loadGroup(req);
    const b = readBudget(req.body);
    const id = db.tx(() => {
      const old = db.one('SELECT id FROM budgets WHERE group_id = ? AND category = ? AND period = ?', g.id, b.category, b.period);
      let id;
      if (old) {
        db.run("UPDATE budgets SET limit_amount = ?, info_at = ?, warn_at = ?, updated_at = datetime('now') WHERE id = ?", b.limit, b.infoAt, b.warnAt, old.id);
        id = old.id;
      } else {
        id = Number(db.run('INSERT INTO budgets (group_id, category, period, limit_amount, info_at, warn_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
          g.id, b.category, b.period, b.limit, b.infoAt, b.warnAt, req.user.id).lastInsertRowid);
      }
      // Limit değişince eski uyarılar sıfırlanır, eşikler yeniden değerlendirilir
      db.run('DELETE FROM budget_alerts WHERE budget_id = ?', id);
      log(g.id, req.user.id, 'budget', `📊 ${req.user.name} ${budgetName(b)} belirledi: ${tl(b.limit, g.currency)}`, id);
      checkBudgets(g);
      return id;
    });
    res.status(201).json({ id, budgets: budgetSummary(g) });
  });

  function loadBudget(req) {
    const b = db.one('SELECT * FROM budgets WHERE id = ?', intId(req.params.bid));
    if (!b || !membership(b.group_id, req.user.id)) throw new HttpError(404, 'Bütçe bulunamadı.');
    return { b, g: db.one('SELECT * FROM groups_ WHERE id = ?', b.group_id) };
  }

  api.patch('/budgets/:bid', auth, (req, res) => {
    const { b, g } = loadBudget(req);
    const nb = readBudget({ ...req.body, category: b.category, period: b.period }, b);
    db.tx(() => {
      db.run("UPDATE budgets SET limit_amount = ?, info_at = ?, warn_at = ?, updated_at = datetime('now') WHERE id = ?", nb.limit, nb.infoAt, nb.warnAt, b.id);
      db.run('DELETE FROM budget_alerts WHERE budget_id = ?', b.id);
      log(g.id, req.user.id, 'budget', `📊 ${req.user.name} ${budgetName(nb)} limitini ${tl(nb.limit, g.currency)} yaptı.`, b.id);
      checkBudgets(g);
    });
    res.json({ ok: true });
  });

  api.delete('/budgets/:bid', auth, (req, res) => {
    const { b, g } = loadBudget(req);
    db.tx(() => {
      db.run('DELETE FROM budgets WHERE id = ?', b.id);
      log(g.id, req.user.id, 'budget', `📊 ${req.user.name} ${budgetName(b)} kaldırdı.`);
    });
    res.json({ ok: true });
  });

  // =========================================================
  // v1.3: Borç detayı, kısmi ödeme ve taksit planı
  // =========================================================
  api.get('/groups/:gid/debts/:from/:to', auth, (req, res) => {
    const { g } = loadGroup(req);
    const fromId = intId(req.params.from);
    const toId = intId(req.params.to);
    const remaining = debtBetween(g, fromId, toId);
    const payments = db.all('SELECT * FROM payments WHERE group_id = ? AND from_id = ? AND to_id = ? ORDER BY date DESC, id DESC', g.id, fromId, toId).map(paymentOut);
    const paid = payments.filter((p) => !p.canceled).reduce((a, p) => a + p.amount, 0);
    const plans = db.all('SELECT * FROM debt_plans WHERE group_id = ? AND from_id = ? AND to_id = ? ORDER BY id DESC', g.id, fromId, toId).map((p) => planOut(p));
    res.json({ fromId, toId, remaining, paid, total: remaining + paid, payments, plan: plans.find((p) => p.status === 'active') || null, plans });
  });

  api.post('/groups/:gid/plans', auth, (req, res) => {
    const { g } = loadGroup(req);
    const fromId = intId(req.body.fromId);
    const toId = intId(req.body.toId);
    if (fromId === toId || !membership(g.id, fromId) || !membership(g.id, toId)) throw bad('Kişiler bu grupta değil.');
    const debt = debtBetween(g, fromId, toId);
    if (!debt) throw bad('Bu kişiler arasında kapanmamış borç yok.');
    if (db.one("SELECT 1 FROM debt_plans WHERE group_id = ? AND from_id = ? AND to_id = ? AND status = 'active'", g.id, fromId, toId)) {
      throw bad('Bu borç için zaten açık bir taksit planı var.');
    }
    // Plan borcun tamamını ya da bir kısmını kapsar; borcu ikinci kez OLUŞTURMAZ
    const total = req.body.total === undefined ? debt : amountOf(req.body.total);
    if (total > debt) throw bad(`Plan tutarı kalan borçtan (${tl(debt, g.currency)}) büyük olamaz.`);
    let inst;
    try {
      if (Array.isArray(req.body.installments) && req.body.installments.length) {
        inst = req.body.installments.slice(0, 36).map((it, i) => {
          if (!U.isISODate(it.dueDate)) throw new SplitError('Vade tarihi geçersiz.');
          return { no: i + 1, amount: amountOf(it.amount), dueDate: it.dueDate };
        });
        if (inst.reduce((a, it) => a + it.amount, 0) !== total) throw new SplitError('Taksitlerin toplamı plan tutarına eşit olmalı.');
      } else {
        inst = core.makeInstallments(total, Number(req.body.count), req.body.firstDue || U.todayISO(), req.body.every === 'week' ? 'week' : 'month');
      }
    } catch (err) {
      if (err instanceof SplitError) throw bad(err.message);
      throw err;
    }
    const note = req.body.note ? str(req.body.note, { max: 200, min: 0, field: 'Not' }) : null;
    const id = db.tx(() => {
      const id = Number(db.run('INSERT INTO debt_plans (group_id, from_id, to_id, total, note, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        g.id, fromId, toId, total, note, req.user.id).lastInsertRowid);
      for (const it of inst) db.run('INSERT INTO installments (plan_id, no, amount, due_date) VALUES (?, ?, ?, ?)', id, it.no, it.amount, it.dueDate);
      log(g.id, req.user.id, 'plan', `🗓️ ${req.user.name}, ${nameOf(fromId)} → ${nameOf(toId)} borcunu ${inst.length} taksite böldü (${tl(total, g.currency)}).`, id);
      return id;
    });
    res.status(201).json({ plan: planOut(db.one('SELECT * FROM debt_plans WHERE id = ?', id)) });
  });

  api.delete('/plans/:pid', auth, (req, res) => {
    const p = db.one('SELECT * FROM debt_plans WHERE id = ?', intId(req.params.pid));
    if (!p || !membership(p.group_id, req.user.id)) throw new HttpError(404, 'Plan bulunamadı.');
    if (p.status !== 'active') throw bad('Bu plan zaten kapanmış.');
    db.tx(() => {
      // Plan iptal edilir; yapılmış ödemeler geçerli kalır (borçtan düşmeye devam eder)
      db.run("UPDATE debt_plans SET status = 'canceled', closed_at = datetime('now') WHERE id = ?", p.id);
      log(p.group_id, req.user.id, 'plan', `⏹️ ${req.user.name}, ${nameOf(p.from_id)} → ${nameOf(p.to_id)} taksit planını iptal etti.`, p.id);
    });
    res.json({ ok: true });
  });

  // =========================================================
  // v1.3: Masraf şablonları
  // =========================================================
  api.get('/groups/:gid/templates', auth, (req, res) => {
    const { g } = loadGroup(req);
    const rows = db.all('SELECT * FROM templates WHERE group_id = ? ORDER BY name COLLATE NOCASE, id', g.id).map(templateOut);
    // Kullanılma sayısı: en çok kullanılan üstte görünsün diye
    const used = new Map(db.all('SELECT template_id id, COUNT(*) n FROM expenses WHERE group_id = ? AND template_id IS NOT NULL GROUP BY template_id', g.id).map((r) => [r.id, r.n]));
    res.json({ templates: rows.map((t) => ({ ...t, used: used.get(t.id) || 0 })) });
  });

  api.post('/groups/:gid/templates', auth, (req, res) => {
    const { g } = loadGroup(req);
    const t = readTemplate(req.body, g);
    const id = Number(db.run(
      `INSERT INTO templates (group_id, name, description, category, amount, currency, payer_id, split_type, split_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      g.id, t.name, t.description, t.category, t.amount, t.currency, t.payerId, t.splitType, JSON.stringify(t.entries), req.user.id).lastInsertRowid);
    log(g.id, req.user.id, 'template', `⭐ ${req.user.name} "${t.name}" şablonunu oluşturdu.`, id);
    res.status(201).json({ template: templateOut(db.one('SELECT * FROM templates WHERE id = ?', id)) });
  });

  api.put('/templates/:tid', auth, (req, res) => {
    const { t: old, role, g } = loadTemplate(req);
    if (!canEditTemplate(old, role, req)) throw new HttpError(403, 'Şablonu sadece oluşturan kişi ya da grup yöneticisi düzenleyebilir.');
    const t = readTemplate(req.body, g);
    db.run(
      `UPDATE templates SET name = ?, description = ?, category = ?, amount = ?, currency = ?, payer_id = ?, split_type = ?, split_json = ?,
       updated_at = datetime('now') WHERE id = ?`,
      t.name, t.description, t.category, t.amount, t.currency, t.payerId, t.splitType, JSON.stringify(t.entries), old.id);
    res.json({ template: templateOut(db.one('SELECT * FROM templates WHERE id = ?', old.id)) });
  });

  api.post('/templates/:tid/copy', auth, (req, res) => {
    const { t, g } = loadTemplate(req);
    const name = `${t.name} (kopya)`.slice(0, 40);
    const id = Number(db.run(
      `INSERT INTO templates (group_id, name, description, category, amount, currency, payer_id, split_type, split_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      g.id, name, t.description, t.category, t.amount, t.currency, t.payer_id, t.split_type, t.split_json, req.user.id).lastInsertRowid);
    res.status(201).json({ template: templateOut(db.one('SELECT * FROM templates WHERE id = ?', id)) });
  });

  api.delete('/templates/:tid', auth, (req, res) => {
    const { t, role, g } = loadTemplate(req);
    if (!canEditTemplate(t, role, req)) throw new HttpError(403, 'Şablonu sadece oluşturan kişi ya da grup yöneticisi silebilir.');
    db.tx(() => {
      db.run('UPDATE expenses SET template_id = NULL WHERE template_id = ?', t.id); // eski masraflar kalır
      db.run('DELETE FROM templates WHERE id = ?', t.id);
      log(g.id, req.user.id, 'template', `🗑️ ${req.user.name} "${t.name}" şablonunu sildi.`);
    });
    res.json({ ok: true });
  });

  // Şablondan masraf: normal masraf gibi doğrulanır ve borçlara yansır. Tutar/kişi değiştirmek isteğe bağlı.
  api.post('/templates/:tid/use', auth, (req, res) => {
    const { t, g } = loadTemplate(req);
    runRecurring(g.id);
    const split = JSON.parse(t.split_json);
    if (split.some((e) => !membership(g.id, e.userId)) || (t.payer_id && !membership(g.id, t.payer_id))) {
      throw bad('Şablondaki kişilerden biri artık grupta değil. Şablonu düzenle.');
    }
    const b = req.body || {};
    const foreign = t.currency && t.currency !== g.currency;
    let amount = b.amount ?? (foreign ? undefined : t.amount);
    if (amount === undefined || amount === null) throw bad(foreign ? 'Döviz şablonunda tutarın grup para birimindeki karşılığını gir.' : 'Bu şablonda tutar yok, tutarı yaz.');
    let splitType = t.split_type;
    let entries = b.split ?? split;
    // Tutar değiştiyse "tutar ile" bölüşme oransal olarak yeni tutara uyarlanır
    if (splitType === 'exact' && amount !== t.amount && !b.split) {
      splitType = 'shares';
      entries = split.map((e) => ({ userId: e.userId, value: e.value }));
    }
    const e = readExpense({
      amount, description: b.description ?? t.description, category: t.category, payerId: b.payerId ?? t.payer_id ?? req.user.id,
      splitType: b.splitType ?? splitType, split: entries, date: b.date, note: b.note,
      ...(foreign ? { origCurrency: t.currency, origAmount: b.origAmount ?? t.amount } : {}),
    }, g.id);
    const id = db.tx(() => {
      const id = insertExpense(g, e, req, { templateId: t.id });
      checkBudgets(g, e.date);
      return id;
    });
    res.status(201).json({ expense: expenseOut(db.one(`SELECT ${EXP_COLS} FROM expenses WHERE id = ?`, id)) });
  });

  // =========================================================
  // v1.3: Ödeme takvimi
  // =========================================================
  api.get('/groups/:gid/calendar', auth, (req, res) => {
    const { g } = loadGroup(req);
    const today = U.todayISO();
    const from = U.isISODate(req.query.from) ? req.query.from : core.addDays(today, -7);
    const to = U.isISODate(req.query.to) ? req.query.to : core.addDays(today, 45);
    if (core.daysBetween(from, to) > 731 || to < from) throw bad('Tarih aralığı geçersiz.');
    res.json({ today, from, to, events: calendarEvents(g, from, to, today) });
  });

  // Ana sayfa: bütün gruplarda gecikmiş + yaklaşan ödemeler
  api.get('/upcoming', auth, (req, res) => {
    const today = U.todayISO();
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 14));
    const out = [];
    for (const g of db.all('SELECT g.* FROM members m JOIN groups_ g ON g.id = m.group_id WHERE m.user_id = ?', req.user.id)) {
      runRecurring(g.id);
      for (const e of calendarEvents(g, core.addDays(today, -365), core.addDays(today, days), today, { onlyOpen: true })) {
        out.push({ ...e, groupId: g.id, groupName: g.name, groupEmoji: g.emoji, currency: g.currency });
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    res.json({ today, events: out.slice(0, 50) });
  });

  function readReminder(body, g, old = {}) {
    const title = str(body.title ?? old.title, { max: 60, field: 'Başlık' });
    const dueDate = body.dueDate ?? old.due_date;
    if (!U.isISODate(dueDate)) throw bad('Son ödeme tarihi geçersiz.');
    const rawAmt = body.amount !== undefined ? body.amount : old.amount;
    const amount = rawAmt === null || rawAmt === undefined || rawAmt === '' ? null : amountOf(rawAmt);
    const responsibleId = (body.responsibleId !== undefined ? body.responsibleId : old.responsible_id) || null;
    if (responsibleId && !membership(g.id, intId(responsibleId))) throw bad('Sorumlu kişi grupta değil.');
    const category = U.CATEGORIES.includes(body.category) ? body.category : old.category || U.guessCategory(title);
    const noteRaw = body.note !== undefined ? body.note : old.note;
    const note = noteRaw ? str(noteRaw, { max: 200, min: 0, field: 'Not' }) : null;
    return { title, dueDate, amount, responsibleId: responsibleId ? intId(responsibleId) : null, category, note };
  }

  api.post('/groups/:gid/reminders', auth, (req, res) => {
    const { g } = loadGroup(req);
    const r = readReminder(req.body, g);
    const id = Number(db.run(
      'INSERT INTO reminders (group_id, title, amount, category, due_date, responsible_id, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      g.id, r.title, r.amount, r.category, r.dueDate, r.responsibleId, r.note, req.user.id).lastInsertRowid);
    log(g.id, req.user.id, 'reminder', `📅 ${req.user.name} takvime "${r.title}" ekledi (${r.dueDate.split('-').reverse().join('.')}).`, id);
    res.status(201).json({ id });
  });

  api.patch('/reminders/:rid', auth, (req, res) => {
    const old = db.one('SELECT * FROM reminders WHERE id = ?', intId(req.params.rid));
    if (!old || !membership(old.group_id, req.user.id)) throw new HttpError(404, 'Kayıt bulunamadı.');
    const g = db.one('SELECT * FROM groups_ WHERE id = ?', old.group_id);
    const r = readReminder(req.body, g, old);
    const status = req.body.status ?? old.status;
    if (!['bekliyor', 'odendi', 'iptal'].includes(status)) throw bad('Geçersiz durum.');
    if (old.expense_id && status !== 'odendi') throw bad('Bu kayıt bir masrafa bağlı. Önce masrafı sil.');
    db.run(`UPDATE reminders SET title = ?, amount = ?, category = ?, due_date = ?, responsible_id = ?, note = ?, status = ?,
            done_at = CASE WHEN ? = 'bekliyor' THEN NULL WHEN status != ? THEN datetime('now') ELSE done_at END WHERE id = ?`,
    r.title, r.amount, r.category, r.dueDate, r.responsibleId, r.note, status, status, status, old.id);
    if (status !== old.status) {
      const word = { odendi: 'ödendi olarak işaretledi', iptal: 'iptal etti', bekliyor: 'yeniden açtı' }[status];
      log(g.id, req.user.id, 'reminder', `📅 ${req.user.name} "${r.title}" kaydını ${word}.`, old.id);
    }
    res.json({ ok: true });
  });

  api.delete('/reminders/:rid', auth, (req, res) => {
    const r = db.one('SELECT * FROM reminders WHERE id = ?', intId(req.params.rid));
    if (!r || !membership(r.group_id, req.user.id)) throw new HttpError(404, 'Kayıt bulunamadı.');
    db.run('DELETE FROM reminders WHERE id = ?', r.id);
    res.json({ ok: true });
  });

  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Bulunamadı.' }));

  // Statik dosyalar + tek sayfa uygulama
  const pub = path.join(__dirname, '..', 'public');
  app.use(express.static(pub, { index: 'index.html', maxAge: 0 }));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(pub, 'index.html')));

  // Hata yakalayıcı
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Geçersiz JSON.' });
    console.error(err);
    res.status(500).json({ error: 'Beklenmeyen bir hata oldu.' });
  });

  return app;
}

module.exports = { createApp };
