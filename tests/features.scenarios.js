// v1.3 özellik senaryoları. Aynı senaryolar web (Express + node:sqlite) ve telefon (shim + sql.js) modunda çalışır.
const assert = require('node:assert/strict');
const core = require('../public/shared/core.js');

const today = core.todayISO();
const TL = (n) => Math.round(n * 100); // TL → kuruş

async function setup(env, guests = ['Can', 'Deniz']) {
  const me = await env.user('Burak');
  let r = await me('POST', '/api/groups', { name: 'Ev', type: 'ev', guests });
  assert.equal(r.status, 201);
  const gid = r.data.id;
  r = await me('GET', `/api/groups/${gid}`);
  const [burak, ...rest] = r.data.members;
  return { me, gid, burak, guests: rest };
}

const expense = (me, gid, body) => me('POST', `/api/groups/${gid}/expenses`, body);
const debts = async (me, gid) => (await me('GET', `/api/groups/${gid}`)).data.debts;
const budgets = async (me, gid) => (await me('GET', `/api/groups/${gid}/budgets`)).data;
const activity = async (me, gid) => (await me('GET', `/api/groups/${gid}/activity`)).data.activity;

module.exports = function define(test, makeEnv, label) {
  let env;
  test.before(async () => { env = await makeEnv(); });
  test.after(() => env.close());

  // ---------------------------------------------------------------- Bütçe
  test(`[${label}] bütçe: limit, yüzde, kategori, uyarılar, aşım, iade ve iptal`, async () => {
    const { me, gid, burak, guests: [can, deniz] } = await setup(env);
    const all = [burak, can, deniz].map((m) => ({ userId: m.id }));

    for (const [category, limit] of [['*', 15000], ['market', 8000], ['fatura', 3000], ['ulasim', 1500]]) {
      const r = await me('POST', `/api/groups/${gid}/budgets`, { category, period: 'month', limit: TL(limit) });
      assert.equal(r.status, 201);
    }
    let b = await budgets(me, gid);
    assert.equal(b.budgets.length, 4);
    const find = (d, c) => d.budgets.find((x) => x.category === c && x.period === 'month');

    // Aynı kategori + dönem ikinci kez eklenince yeni kayıt değil güncelleme
    await me('POST', `/api/groups/${gid}/budgets`, { category: 'market', period: 'month', limit: TL(8000) });
    assert.equal((await budgets(me, gid)).budgets.length, 4);

    // Market %50 → bilgilendirme. 3 kişilik masraf bütçeye BİR kez sayılır.
    await expense(me, gid, { amount: TL(4000), description: 'Migros', category: 'market', payerId: burak.id, split: all });
    b = await budgets(me, gid);
    assert.equal(find(b, 'market').spent, TL(4000));
    assert.equal(find(b, 'market').percent, 50);
    assert.equal(find(b, 'market').level, 'info');
    assert.equal(find(b, 'market').remaining, TL(4000));
    assert.equal(find(b, '*').spent, TL(4000));
    assert.equal(find(b, '*').percent, 26); // 4000/15000 = %26,67 → aşağı yuvarlanır

    // Kategori ayrımı: fatura markete sayılmaz, toplama sayılır
    await expense(me, gid, { amount: TL(1200), description: 'Elektrik', category: 'fatura', payerId: burak.id, split: all });
    b = await budgets(me, gid);
    assert.equal(find(b, 'market').spent, TL(4000));
    assert.equal(find(b, 'fatura').percent, 40);
    assert.equal(find(b, '*').spent, TL(5200));

    // %80 → uyarı (bir kez)
    await expense(me, gid, { amount: TL(2400), description: 'Market', category: 'market', payerId: can.id, split: all });
    b = await budgets(me, gid);
    assert.equal(find(b, 'market').percent, 80);
    assert.equal(find(b, 'market').level, 'warn');
    await expense(me, gid, { amount: TL(10), description: 'Ekmek', category: 'market', payerId: can.id, split: all });
    let acts = await activity(me, gid);
    assert.equal(acts.filter((a) => a.text.startsWith('⚠️ Market aylık')).length, 1, 'uyarı tekrar gönderilmemeli');
    assert.equal(acts.filter((a) => a.text.startsWith('ℹ️ Market aylık')).length, 1);

    // Limit aşımı: aşım miktarı gösterilir
    const big = await expense(me, gid, { amount: TL(1990), description: 'Toplu alışveriş', category: 'market', payerId: burak.id, split: all });
    b = await budgets(me, gid);
    assert.equal(find(b, 'market').spent, TL(8400));
    assert.equal(find(b, 'market').level, 'over');
    assert.equal(find(b, 'market').over, TL(400));
    assert.equal(find(b, 'market').remaining, 0);
    acts = await activity(me, gid);
    assert.ok(acts.some((a) => a.text.startsWith('🚨 Market aylık bütçe aşıldı')));
    // Grup ekranı da uyarıyı taşır (bütün üyeler görür)
    const gr = await me('GET', `/api/groups/${gid}`);
    assert.ok(gr.data.group.budgetAlerts.some((x) => x.category === 'market' && x.level === 'over'));

    // İade harcamayı düşürür; bakiyeye de ters yönde yansır
    const balBefore = (await me('GET', `/api/groups/${gid}`)).data.members.find((m) => m.id === burak.id).balance;
    let r = await expense(me, gid, { amount: TL(600), description: 'İade: bozuk ürün', category: 'market', payerId: burak.id, split: all, refund: true });
    assert.equal(r.status, 201);
    assert.equal(r.data.expense.refund, true);
    b = await budgets(me, gid);
    assert.equal(find(b, 'market').spent, TL(7800));
    assert.equal(find(b, 'market').level, 'warn');
    const balAfter = (await me('GET', `/api/groups/${gid}`)).data.members.find((m) => m.id === burak.id).balance;
    assert.equal(balBefore - balAfter, TL(400), 'Burak 600 iade aldı, kendi payı 200: alacağı 400 azalır');

    // İptal (silinen) masraf sayılmaz
    await me('DELETE', `/api/expenses/${big.data.expense.id}`, {});
    b = await budgets(me, gid);
    assert.equal(find(b, 'market').spent, TL(5810));

    // Bu ay dışındaki masraf sayılmaz; döviz grup para birimiyle sayılır
    await expense(me, gid, { amount: TL(999), description: 'Eski market', category: 'market', date: core.addDays(today, -62), payerId: burak.id, split: all });
    await expense(me, gid, { amount: TL(350), origCurrency: 'EUR', origAmount: 1000, description: 'Market (euro)', category: 'market', payerId: burak.id, split: all });
    b = await budgets(me, gid);
    assert.equal(find(b, 'market').spent, TL(6160));

    // Ay dağılımı
    assert.equal(b.month.byCategory.find((c) => c.category === 'fatura').total, TL(1200));

    // Haftalık bütçe ve özel eşikler
    r = await me('POST', `/api/groups/${gid}/budgets`, { category: 'ulasim', period: 'week', limit: TL(100), infoAt: 30, warnAt: 60 });
    assert.equal(r.status, 201);
    await expense(me, gid, { amount: TL(35), description: 'Taksi', category: 'ulasim', payerId: burak.id, split: all });
    b = await budgets(me, gid);
    const wk = b.budgets.find((x) => x.period === 'week');
    assert.equal(wk.level, 'info');
    await expense(me, gid, { amount: TL(25), description: 'Taksi 2', category: 'ulasim', payerId: burak.id, split: all });
    assert.equal((await budgets(me, gid)).budgets.find((x) => x.period === 'week').level, 'warn');
    r = await me('POST', `/api/groups/${gid}/budgets`, { category: 'ulasim', period: 'week', limit: TL(100), infoAt: 90, warnAt: 60 });
    assert.equal(r.status, 400, 'bilgi eşiği uyarıdan küçük olmalı');
    r = await me('POST', `/api/groups/${gid}/budgets`, { category: 'yok', period: 'month', limit: TL(100) });
    assert.equal(r.status, 400);
    r = await me('POST', `/api/groups/${gid}/budgets`, { category: 'market', period: 'month', limit: 10.5 });
    assert.equal(r.status, 400, 'kuruş tam sayı olmalı');

    // Güncelleme ve silme
    r = await me('PATCH', `/api/budgets/${wk.id}`, { limit: TL(1000) });
    assert.equal(r.status, 200);
    assert.equal((await budgets(me, gid)).budgets.find((x) => x.period === 'week').level, 'ok');
    r = await me('DELETE', `/api/budgets/${wk.id}`, {});
    assert.equal(r.status, 200);
    assert.equal((await budgets(me, gid)).budgets.length, 4);
  });

  // ---------------------------------------------------------------- Kısmi ödeme
  test(`[${label}] kısmi ödeme: tek, çoklu, fazla ödeme engeli, geri alma, tam kapatma`, async () => {
    const { me, gid, burak, guests: [can] } = await setup(env, ['Can']);
    // Can 2.000 TL öder, ikiye bölünür → Burak'ın Can'a borcu 1.000 TL
    await expense(me, gid, { amount: TL(2000), description: 'Kira payı', payerId: can.id, split: [{ userId: burak.id }, { userId: can.id }] });
    const url = `/api/groups/${gid}/debts/${burak.id}/${can.id}`;
    let d = (await me('GET', url)).data;
    assert.equal(d.remaining, TL(1000));

    const pay = (amount, extra = {}) => me('POST', `/api/groups/${gid}/payments`, { fromId: burak.id, toId: can.id, amount, debtCheck: true, ...extra });
    let r = await pay(TL(300));
    assert.equal(r.status, 201);
    d = (await me('GET', url)).data;
    assert.deepEqual([d.total, d.paid, d.remaining], [TL(1000), TL(300), TL(700)]);

    const second = await pay(TL(200), { date: today });
    d = (await me('GET', url)).data;
    assert.deepEqual([d.total, d.paid, d.remaining], [TL(1000), TL(500), TL(500)]);
    assert.equal(d.payments.length, 2);
    assert.ok(d.payments.every((p) => p.date === today));

    r = await pay(TL(600));
    assert.equal(r.status, 400, 'kalan borçtan fazla ödeme engellenmeli');
    assert.match(r.data.error, /Fazla ödeme/);

    // Hatalı ödemeyi geri al: kayıt kalır (iptal), borç geri gelir
    r = await me('DELETE', `/api/payments/${second.data.id}`, {});
    assert.equal(r.status, 200);
    d = (await me('GET', url)).data;
    assert.equal(d.remaining, TL(700));
    assert.equal(d.payments.length, 2, 'geri alınan ödeme geçmişte kalmalı');
    assert.equal(d.payments.find((p) => p.id === second.data.id).canceled, true);
    r = await me('DELETE', `/api/payments/${second.data.id}`, {});
    assert.equal(r.status, 400, 'iki kez geri alınamaz');
    const list = (await me('GET', `/api/groups/${gid}/expenses`)).data.payments;
    assert.ok(list.find((p) => p.id === second.data.id).canceled);

    // Tam ödeme → borç kapanır
    await pay(TL(700));
    d = (await me('GET', url)).data;
    assert.equal(d.remaining, 0);
    assert.equal((await debts(me, gid)).length, 0);
    r = await pay(TL(1));
    assert.equal(r.status, 400, 'borç yokken kısmi ödeme reddedilmeli');
  });

  // ---------------------------------------------------------------- Taksit
  test(`[${label}] taksit planı: borcu ikinci kez oluşturmaz, kısmi taksit, geri alma, kapanış`, async () => {
    const { me, gid, burak, guests: [can] } = await setup(env, ['Can']);
    await expense(me, gid, { amount: TL(6000), description: 'Laptop', payerId: can.id, split: [{ userId: burak.id }, { userId: can.id }] });
    const before = await debts(me, gid);
    assert.deepEqual(before, [{ fromId: burak.id, toId: can.id, amount: TL(3000) }]);

    let r = await me('POST', `/api/groups/${gid}/plans`, { fromId: burak.id, toId: can.id, count: 3, firstDue: core.addDays(today, -1) });
    assert.equal(r.status, 201);
    const plan = r.data.plan;
    assert.deepEqual(plan.installments.map((i) => i.amount), [TL(1000), TL(1000), TL(1000)]);
    assert.equal(plan.installments[1].dueDate, core.addMonths(core.addDays(today, -1), 1));
    assert.equal(plan.installments[0].status, 'gecikmis');
    // Plan borcu değiştirmez
    assert.deepEqual(await debts(me, gid), before, 'taksit planı borcu yeniden oluşturmamalı');

    r = await me('POST', `/api/groups/${gid}/plans`, { fromId: burak.id, toId: can.id, count: 2 });
    assert.equal(r.status, 400, 'aynı borç için ikinci açık plan olmamalı');
    r = await me('POST', `/api/groups/${gid}/plans`, { fromId: can.id, toId: burak.id, count: 2 });
    assert.equal(r.status, 400, 'borç olmayan yönde plan olmamalı');

    // 1.500 TL ödeme: 1. taksit tamam, 2. taksit yarım
    const pay = (amount) => me('POST', `/api/groups/${gid}/payments`, { fromId: burak.id, toId: can.id, amount, planId: plan.id });
    r = await pay(TL(1500));
    assert.equal(r.status, 201);
    let d = (await me('GET', `/api/groups/${gid}/debts/${burak.id}/${can.id}`)).data;
    assert.equal(d.plan.paid, TL(1500));
    assert.equal(d.plan.remaining, TL(1500));
    assert.deepEqual(d.plan.installments.map((i) => [i.paid, i.remaining, i.status]),
      [[TL(1000), 0, 'odendi'], [TL(500), TL(500), d.plan.installments[1].status], [0, TL(1000), d.plan.installments[2].status]]);
    assert.equal(d.plan.installments[1].partial, true);
    assert.equal(d.plan.installments[0].paidOn, today);
    assert.equal(d.remaining, TL(1500));

    r = await pay(TL(1600));
    assert.equal(r.status, 400, 'plandan kalan tutardan fazla ödenemez');

    // Takvimde kısmi taksit görünür
    const cal = (await me('GET', `/api/groups/${gid}/calendar?from=${core.addDays(today, -5)}&to=${core.addMonths(today, 3)}`)).data.events;
    const inst2 = cal.find((e) => e.kind === 'installment' && e.title.startsWith('Taksit 2/3'));
    assert.equal(inst2.remaining, TL(500));
    assert.equal(inst2.partial, true);
    assert.equal(cal.find((e) => e.title.startsWith('Taksit 1/3')).status, 'odendi');

    // Geri alma dağılımı yeniden hesaplar
    const last = await pay(TL(500));
    d = (await me('GET', `/api/groups/${gid}/debts/${burak.id}/${can.id}`)).data;
    assert.equal(d.plan.installments[1].status, 'odendi');
    await me('DELETE', `/api/payments/${last.data.id}`, {});
    d = (await me('GET', `/api/groups/${gid}/debts/${burak.id}/${can.id}`)).data;
    assert.equal(d.plan.installments[1].remaining, TL(500));

    // Kalanı öde → plan kapanır
    await pay(TL(1500));
    d = (await me('GET', `/api/groups/${gid}/debts/${burak.id}/${can.id}`)).data;
    assert.equal(d.plan, null);
    assert.equal(d.plans[0].status, 'done');
    assert.equal(d.remaining, 0);
    assert.equal((await debts(me, gid)).length, 0);

    // Elle taksit: toplam tutmazsa reddedilir
    await expense(me, gid, { amount: TL(1000), description: 'Fatura', payerId: can.id, split: [{ userId: burak.id }, { userId: can.id }] });
    r = await me('POST', `/api/groups/${gid}/plans`, { fromId: burak.id, toId: can.id, installments: [{ amount: TL(200), dueDate: today }, { amount: TL(200), dueDate: today }] });
    assert.equal(r.status, 400);
    r = await me('POST', `/api/groups/${gid}/plans`, { fromId: burak.id, toId: can.id, installments: [{ amount: TL(300), dueDate: today }, { amount: TL(200), dueDate: core.addDays(today, 7) }] });
    assert.equal(r.status, 201);
    r = await me('DELETE', `/api/plans/${r.data.plan.id}`, {});
    assert.equal(r.status, 200);
    assert.deepEqual(await debts(me, gid), [{ fromId: burak.id, toId: can.id, amount: TL(500) }], 'plan iptali borcu değiştirmez');
  });

  // ---------------------------------------------------------------- Şablon
  test(`[${label}] şablonlar: oluşturma, kullanma, bölüşme türleri, doğrulama, düzenleme, silme`, async () => {
    const { me, gid, burak, guests: [can, deniz] } = await setup(env);
    const all = [burak, can, deniz];
    const tpl = (body) => me('POST', `/api/groups/${gid}/templates`, body);

    // EV KİRASI: sabit tutar, eşit
    let r = await tpl({ name: 'Ev kirası', description: 'Kira', category: 'kira', amount: TL(15000), payerId: burak.id, splitType: 'equal', split: all.map((m) => ({ userId: m.id })) });
    assert.equal(r.status, 201);
    const kira = r.data.template;
    r = await me('POST', `/api/templates/${kira.id}/use`, {});
    assert.equal(r.status, 201, 'tutar ve kişi değiştirmeden kullanılabilmeli');
    assert.equal(r.data.expense.amount, TL(15000));
    assert.equal(r.data.expense.templateId, kira.id);
    assert.deepEqual(r.data.expense.shares.map((s) => s.amount), [TL(5000), TL(5000), TL(5000)]);
    let gr = (await me('GET', `/api/groups/${gid}`)).data;
    assert.equal(gr.members.find((m) => m.id === burak.id).balance, TL(10000), 'şablondan masraf borçlara yansımalı');

    // HAFTALIK MARKET: tutarsız, pay
    r = await tpl({ name: 'Haftalık market', category: 'market', splitType: 'shares', split: [{ userId: burak.id, value: 2 }, { userId: can.id, value: 1 }, { userId: deniz.id, value: 1 }] });
    assert.equal(r.status, 201);
    const market = r.data.template;
    assert.equal(market.amount, null);
    r = await me('POST', `/api/templates/${market.id}/use`, {});
    assert.equal(r.status, 400, 'tutarsız şablonda tutar istenmeli');
    r = await me('POST', `/api/templates/${market.id}/use`, { amount: TL(1000) });
    assert.equal(r.status, 201);
    assert.deepEqual(r.data.expense.shares.map((s) => s.amount), [TL(500), TL(250), TL(250)]);
    assert.equal(r.data.expense.category, 'market');

    // TATİL YAKITI: yüzde
    r = await tpl({ name: 'Tatil yakıtı', category: 'ulasim', splitType: 'percent', split: [{ userId: burak.id, value: 50 }, { userId: can.id, value: 30 }, { userId: deniz.id, value: 30 }] });
    assert.equal(r.status, 400, 'yüzde toplamı 100 olmalı');
    r = await tpl({ name: 'Tatil yakıtı', category: 'ulasim', splitType: 'percent', split: [{ userId: burak.id, value: 50 }, { userId: can.id, value: 25 }, { userId: deniz.id, value: 25 }] });
    assert.equal(r.status, 201);
    r = await me('POST', `/api/templates/${r.data.template.id}/use`, { amount: TL(999.99), payerId: can.id });
    assert.equal(r.status, 201);
    assert.equal(r.data.expense.shares.reduce((a, s) => a + s.amount, 0), TL(999.99), 'kuruş kaybolmamalı');
    assert.equal(r.data.expense.payerId, can.id);

    // İNTERNET: tutar ile bölüşme
    r = await tpl({ name: 'İnternet', category: 'fatura', amount: TL(300), splitType: 'exact', split: [{ userId: burak.id, value: TL(100) }, { userId: can.id, value: TL(200) }] });
    assert.equal(r.status, 201);
    const net = r.data.template;
    r = await me('POST', `/api/templates/${net.id}/use`, {});
    assert.deepEqual(r.data.expense.shares.map((s) => s.amount), [TL(100), TL(200)]);
    r = await me('POST', `/api/templates/${net.id}/use`, { amount: TL(450) }); // tutar değişti → oransal
    assert.deepEqual(r.data.expense.shares.map((s) => s.amount), [TL(150), TL(300)]);
    r = await tpl({ name: 'Hatalı', amount: TL(300), splitType: 'exact', split: [{ userId: burak.id, value: TL(100) }] });
    assert.equal(r.status, 400, 'tutarlar toplamı tutmalı');
    r = await tpl({ name: 'Hatalı', splitType: 'exact', split: [{ userId: burak.id, value: TL(100) }] });
    assert.equal(r.status, 400, 'tutar ile bölüşmede şablon tutarı şart');
    r = await tpl({ name: 'Kalemli', amount: TL(100), splitType: 'exact', split: [{ userId: burak.id, value: TL(100) }], items: [{ name: 'x', amount: TL(100), userIds: [burak.id] }] });
    assert.equal(r.status, 400, 'kalem kalem şablon olmaz');

    // Katılımcı doğrulaması
    const other = await env.user('Yabancı');
    r = await tpl({ name: 'Yabancılı', splitType: 'equal', split: [{ userId: burak.id }, { userId: other.id }] });
    assert.equal(r.status, 400);
    r = await other('POST', `/api/templates/${kira.id}/use`, {});
    assert.equal(r.status, 404, 'grup dışından şablon kullanılamaz');

    // Düzenleme, kopyalama, silme
    r = await me('PUT', `/api/templates/${kira.id}`, { name: 'Ev kirası', description: 'Kira (zamlı)', category: 'kira', amount: TL(18000), payerId: burak.id, splitType: 'equal', split: all.map((m) => ({ userId: m.id })) });
    assert.equal(r.status, 200);
    assert.equal(r.data.template.amount, TL(18000));
    r = await me('POST', `/api/templates/${kira.id}/copy`, {});
    assert.equal(r.status, 201);
    assert.equal(r.data.template.name, 'Ev kirası (kopya)');
    const list = (await me('GET', `/api/groups/${gid}/templates`)).data.templates;
    assert.equal(list.length, 5);
    assert.equal(list.find((t) => t.id === kira.id).used, 1);
    r = await me('DELETE', `/api/templates/${kira.id}`, {});
    assert.equal(r.status, 200);
    assert.equal((await me('GET', `/api/groups/${gid}/templates`)).data.templates.length, 4);
    const exps = (await me('GET', `/api/groups/${gid}/expenses`)).data.expenses;
    assert.ok(exps.some((e) => e.description === 'Kira'), 'şablon silinince eski masraf kalmalı');

    // Şablondaki kişi gruptan çıkarsa kullanım reddedilir
    const g2 = await me('POST', '/api/groups', { name: 'İkinci', guests: ['Ece'] });
    const m2 = (await me('GET', `/api/groups/${g2.data.id}`)).data.members;
    r = await me('POST', `/api/groups/${g2.data.id}/templates`, { name: 'Ortak', amount: TL(100), splitType: 'equal', split: m2.map((m) => ({ userId: m.id })) });
    await me('DELETE', `/api/groups/${g2.data.id}/members/${m2[1].id}`, {});
    r = await me('POST', `/api/templates/${r.data.template.id}/use`, {});
    assert.equal(r.status, 400);
    assert.match(r.data.error, /artık grupta değil/);
  });

  // ---------------------------------------------------------------- Takvim
  test(`[${label}] ödeme takvimi: vade durumları, hatırlatma, masrafa çevirme, tekrarlayanda çift kayıt yok`, async () => {
    const { me, gid, burak, guests: [can] } = await setup(env, ['Can']);
    const both = [{ userId: burak.id }, { userId: can.id }];
    const cal = async (from, to) => (await me('GET', `/api/groups/${gid}/calendar?from=${from}&to=${to}`)).data.events;

    // Tekrarlayan kira: gelecek aylar takvimde öngörü olarak görünür, masraf oluşmaz
    let r = await expense(me, gid, { amount: TL(12000), description: 'Kira', category: 'kira', payerId: burak.id, split: both, repeatMonthly: true });
    const firstId = r.data.expense.id;
    const recId = r.data.expense.recurringId;
    let ev = await cal(today, core.addMonths(today, 3));
    const proj = ev.filter((e) => e.kind === 'recurring');
    assert.equal(proj.length, 3);
    assert.ok(proj.every((e) => e.date > today && e.amount === TL(12000) && e.responsibleId === burak.id));
    let exps = (await me('GET', `/api/groups/${gid}/expenses`)).data.expenses;
    assert.equal(exps.length, 1, 'takvimdeki gelecek masraflar borca eklenmemeli');
    assert.equal(ev.find((e) => e.kind === 'expense' && e.refId === firstId).status, 'odendi');

    // Vadesi gelince (tarihi bugüne çekiyoruz) otomatik masraf TEK kez oluşur
    env.db.prepare('UPDATE recurring SET next_date = ? WHERE id = ?').run(today, recId);
    ev = await cal(today, core.addMonths(today, 2));
    ev = await cal(today, core.addMonths(today, 2)); // ikinci çağrı da kayıt oluşturmamalı
    exps = (await me('GET', `/api/groups/${gid}/expenses`)).data.expenses;
    assert.equal(exps.length, 2, 'çift kayıt oluşmamalı');
    assert.equal(ev.filter((e) => e.date === today && (e.kind === 'recurring' || e.kind === 'expense') && e.refId !== firstId).length, 1);
    assert.ok(!ev.some((e) => e.kind === 'recurring' && e.date === today), 'gerçekleşen tarih öngörü olarak tekrar görünmemeli');

    // Hatırlatmalar: durumlar
    const add = (body) => me('POST', `/api/groups/${gid}/reminders`, body);
    const soon = await add({ title: 'İnternet faturası', amount: TL(450), dueDate: core.addDays(today, 2), responsibleId: can.id });
    const later = await add({ title: 'Aidat', amount: TL(800), dueDate: core.addDays(today, 10) });
    const late = await add({ title: 'Su faturası', amount: TL(210), dueDate: core.addDays(today, -1) });
    const cancel = await add({ title: 'Elektrik', dueDate: core.addDays(today, 5) });
    assert.equal(soon.status, 201);
    r = await add({ title: 'Hatalı', dueDate: '2026-13-45' });
    assert.equal(r.status, 400);
    await me('PATCH', `/api/reminders/${cancel.data.id}`, { status: 'iptal' });
    ev = await cal(core.addDays(today, -3), core.addDays(today, 20));
    const st = (id) => ev.find((e) => e.kind === 'reminder' && e.refId === id).status;
    assert.equal(st(soon.data.id), 'yaklasiyor');
    assert.equal(st(later.data.id), 'bekliyor');
    assert.equal(st(late.data.id), 'gecikmis');
    assert.equal(st(cancel.data.id), 'iptal');
    assert.equal(ev.find((e) => e.refId === soon.data.id && e.kind === 'reminder').responsibleId, can.id);
    // Planlanan masraf bakiyeyi etkilemez
    const bal = (await me('GET', `/api/groups/${gid}`)).data.members.find((m) => m.id === burak.id).balance;
    assert.equal(bal, TL(12000));

    // Ödendi işaretleme
    await me('PATCH', `/api/reminders/${later.data.id}`, { status: 'odendi' });
    ev = await cal(core.addDays(today, -3), core.addDays(today, 20));
    assert.equal(st(later.data.id), 'odendi');

    // Masrafa çevirme: kayıt ödendi olur, masraf silinirse geri açılır
    r = await expense(me, gid, { amount: TL(210), description: 'Su faturası', category: 'fatura', payerId: can.id, split: both, reminderId: late.data.id });
    assert.equal(r.status, 201);
    ev = await cal(core.addDays(today, -3), core.addDays(today, 20));
    assert.equal(st(late.data.id), 'odendi');
    assert.equal(ev.find((e) => e.refId === late.data.id && e.kind === 'reminder').expenseId, r.data.expense.id);
    const r2 = await expense(me, gid, { amount: TL(210), description: 'Tekrar', payerId: can.id, split: both, reminderId: late.data.id });
    assert.equal(r2.status, 400, 'kapanmış kayıt ikinci kez masrafa çevrilemez');
    await me('DELETE', `/api/expenses/${r.data.expense.id}`, {});
    ev = await cal(core.addDays(today, -3), core.addDays(today, 20));
    assert.equal(st(late.data.id), 'gecikmis');

    // Ana sayfa: açık (ödenmemiş) kayıtlar, gecikmiş olanlar dahil
    const up = (await me('GET', '/api/upcoming?days=14')).data.events.filter((e) => e.groupId === gid);
    assert.ok(up.some((e) => e.refId === late.data.id && e.status === 'gecikmis'));
    assert.ok(up.some((e) => e.refId === soon.data.id));
    assert.ok(!up.some((e) => e.refId === later.data.id), 'ödenmiş kayıt yaklaşanlarda olmamalı');
    assert.ok(!up.some((e) => e.refId === cancel.data.id), 'iptal kayıt yaklaşanlarda olmamalı');
  });
};
