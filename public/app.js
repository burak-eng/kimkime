'use strict';

/* =========================================================
   Kimkime — istemci (kütüphanesiz tek sayfa uygulama)
   ========================================================= */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = $('#app');

const CAT = {
  market: { i: '🛒', l: 'Market', c: '#6f8ded' },
  kira: { i: '🏠', l: 'Kira', c: '#a983d6' },
  fatura: { i: '💡', l: 'Fatura', c: '#dca447' },
  yemek: { i: '🍕', l: 'Yemek', c: '#e0806f' },
  ulasim: { i: '🚕', l: 'Ulaşım', c: '#52adc4' },
  eglence: { i: '🎬', l: 'Eğlence', c: '#cf7fa8' },
  tatil: { i: '✈️', l: 'Tatil', c: '#5eb58c' },
  ev: { i: '🧽', l: 'Ev', c: '#8e99b0' },
  saglik: { i: '💊', l: 'Sağlık', c: '#79bfa0' },
  diger: { i: '📦', l: 'Diğer', c: '#aaa49b' },
};
const CAT_WORDS = {
  market: ['market', 'migros', 'bim', 'a101', 'şok', 'carrefour', 'bakkal', 'manav', 'kasap', 'pazar', 'ekmek', 'süt'],
  kira: ['kira', 'depozito'],
  fatura: ['fatura', 'elektrik', 'doğalgaz', 'internet', 'wifi', 'telefon', 'aidat', ' su '],
  yemek: ['yemek', 'yemeğ', 'restoran', 'pizza', 'döner', 'burger', 'kahve', 'kafe', 'cafe', 'kahvaltı', 'tatlı', 'lahmacun', 'pide', 'getir', 'yemeksepeti'],
  ulasim: ['taksi', 'benzin', 'akaryakıt', 'otobüs', 'metro', 'izmirim', 'istanbulkart', 'otopark', 'hgs', 'bilet', 'uber', 'feribot'],
  eglence: ['sinema', 'konser', 'bar', 'netflix', 'spotify', 'oyun', 'bowling', 'tiyatro', 'maç', 'parti'],
  tatil: ['otel', 'uçak', 'tatil', 'airbnb', 'pansiyon', 'kamp'],
  ev: ['temizlik', 'deterjan', 'ikea', 'mobilya', 'tamir', 'peçete', 'tuvalet kağıdı'],
  saglik: ['eczane', 'ilaç', 'doktor', 'hastane'],
};
const GTYPE = { ev: 'Ev', tatil: 'Tatil', yurt: 'Yurt', cift: 'Çift', is: 'İş', etkinlik: 'Etkinlik', diger: 'Diğer' };
const SPLIT_LABEL = { equal: 'Eşit', exact: 'Tutar', percent: 'Yüzde', shares: 'Pay', items: 'Kalem' };
const TABS = [['masraflar', 'Masraflar'], ['bakiye', 'Bakiyeler'], ['liste', 'Liste'], ['grafik', 'Grafikler'], ['akis', 'Akış'], ['ayarlar', 'Ayarlar']];

// v1.3: takvim durumları, etkinlik türleri, bütçe seviyeleri
const STATUS = { bekliyor: 'Bekliyor', yaklasiyor: 'Yaklaşıyor', gecikmis: 'Gecikmiş', odendi: 'Ödendi', iptal: 'İptal edildi' };
const KIND_ICON = { recurring: '🔁', expense: '🧾', installment: '🗓️', reminder: '📅' };
const LEVEL_LABEL = { ok: '', info: 'yarıyı geçti', warn: 'dikkat', full: 'limit doldu', over: 'aşıldı' };
const Core = window.KKCore;
const statusChip = (st) => `<span class="st st-${st}">${STATUS[st] || st}</span>`;

const S = { me: null, meta: null, g: null, members: [], debts: [], byId: new Map(), unread: 0, ver: null, dash: null, after: null, cal: { view: 'ay', cursor: null, day: null }, events: new Map() };
const LOCAL = !!window.KK_LOCAL; // Telefon uygulaması: veriler cihazda, giriş/davet yok

/* ---------------- Biçimlendirme ---------------- */
function money(k, cur = S.g?.currency || 'TRY') {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: cur }).format((k || 0) / 100);
}
const curSymbol = (cur) => ({ TRY: '₺', EUR: '€', USD: '$', GBP: '£' }[cur] || cur);
const todayISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const fmtDate = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
const fmtMonth = (ym) => new Date(ym + '-15T12:00:00').toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
const fmtMonthShort = (ym) => new Date(ym + '-15T12:00:00').toLocaleDateString('tr-TR', { month: 'short' });
function ago(sqlTime) {
  const t = new Date(String(sqlTime).replace(' ', 'T') + 'Z');
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'az önce';
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} gün önce`;
  return t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}
function guessCat(text) {
  const t = ` ${String(text).toLocaleLowerCase('tr-TR')} `;
  for (const [c, words] of Object.entries(CAT_WORDS)) if (words.some((w) => t.includes(w))) return c;
  return 'diger';
}

// "1.250,50" / "120+35,5" / "300/3" gibi girdileri kuruşa çevirir.
function parseAmount(input) {
  let s = String(input || '').replace(/\s|₺|TL/gi, '');
  if (!s) return null;
  s = s.replace(/[\d.,]+/g, (n) => {
    if (n.includes(',')) return n.replace(/\./g, '').replace(',', '.');
    if (/^\d{1,3}(\.\d{3})+$/.test(n)) return n.replace(/\./g, '');
    return n;
  }).replace(/[x×]/gi, '*').replace(/÷/g, '/');
  if (!/^[\d.+\-*/()]+$/.test(s)) return null;
  let i = 0;
  const peek = () => s[i];
  function num() {
    if (peek() === '(') { i++; const v = expr(); if (s[i] !== ')') throw 0; i++; return v; }
    if (peek() === '-') { i++; return -num(); }
    const m = /^\d+(\.\d+)?|^\.\d+/.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    return parseFloat(m[0]);
  }
  function term() { let v = num(); while (peek() === '*' || peek() === '/') { const op = s[i++]; const r = num(); v = op === '*' ? v * r : v / r; } return v; }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; }
  try {
    const v = expr();
    if (i !== s.length || !Number.isFinite(v)) return null;
    return Math.round(v * 100);
  } catch { return null; }
}
const kurusToInput = (k) => (k / 100).toFixed(2).replace('.', ',').replace(/,00$/, '');

// Sunucudaki bölüşme ile aynı algoritma (önizleme için)
function previewShares(total, type, entries) {
  if (!total || !entries.length) return null;
  if (type === 'exact') return entries.map((e) => ({ userId: e.userId, amount: e.value || 0 }));
  const w = entries.map((e) => ({ userId: e.userId, weight: type === 'equal' ? 1 : e.value || 0 }));
  const sum = w.reduce((a, b) => a + b.weight, 0);
  if (!(sum > 0)) return null;
  const rows = w.map((e, i) => { const raw = (total * e.weight) / sum; return { userId: e.userId, amount: Math.floor(raw), frac: raw - Math.floor(raw), i }; });
  let rest = total - rows.reduce((a, r) => a + r.amount, 0);
  const order = [...rows].sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) order[k].amount++;
  return rows;
}

/* ---------------- Altyapı ---------------- */
async function api(method, url, body) {
  const res = await fetch('/api' + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : null;
  if (res.status === 401 && !url.startsWith('/auth')) {
    S.me = null;
    if (!location.hash.startsWith('#/katil')) sessionStorage.removeItem('kk_after');
    route();
    throw new Error('Oturum kapandı.');
  }
  if (!res.ok) throw new Error(data?.error || 'Bir şeyler ters gitti.');
  return data;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

async function copy(text, msg = 'Kopyalandı') {
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast(msg);
}
const wa = (text) => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');

function applyTheme() {
  const t = localStorage.getItem('kk_theme') || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

const av = (u, cls = '') => `<span class="av ${cls}" style="background:${esc(u?.color || '#ccc')}22" title="${esc(u?.name)}">${esc(u?.avatar || '👤')}</span>`;
const nameOf = (id) => (id === S.me?.id ? 'Sen' : S.byId.get(id)?.name || 'Eski üye');
const nameOfAcc = (id) => (id === S.me?.id ? 'sana' : `${S.byId.get(id)?.name || 'eski üye'} kişisine`);

/* ---------------- Sheet / diyalog ---------------- */
function sheet(html, { onClose } = {}) {
  closeSheet();
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  ov.addEventListener('click', (e) => { if (e.target === ov) closeSheet(); });
  ov._onClose = onClose;
  document.body.append(ov);
  document.body.style.overflow = 'hidden';
  const first = $('input:not([type=checkbox]):not([type=hidden]), textarea', ov);
  if (first && matchMedia('(min-width: 640px)').matches) setTimeout(() => first.focus(), 60);
  return $('.sheet', ov);
}
function closeSheet() {
  const ov = $('.overlay');
  if (!ov) return;
  ov._onClose?.();
  ov.remove();
  document.body.style.overflow = '';
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

function confirmBox(title, text, okLabel = 'Evet', danger = true) {
  return new Promise((resolve) => {
    const el = sheet(`
      <div class="sheet-head"><h3>${esc(title)}</h3></div>
      <p class="muted" style="margin-top:0">${esc(text)}</p>
      <div class="btn-row"><button class="btn plain" data-x="no">Vazgeç</button><button class="btn ${danger ? 'danger' : ''}" data-x="yes">${esc(okLabel)}</button></div>`,
    { onClose: () => resolve(false) });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      const ov = $('.overlay'); ov._onClose = null; closeSheet();
      resolve(b.dataset.x === 'yes');
    });
  });
}

/* ---------------- Yönlendirme ---------------- */
async function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  closeSheet();
  if (!S.meta) S.meta = await fetch('/api/meta').then((r) => r.json());
  if (S.me === null) {
    try { S.me = (await fetchMe()) || false; } catch { S.me = false; }
  }
  if (S.me && !LOCAL && !poll.started) { poll.started = true; poll(); }
  if (parts[0] === 'kvkk') return renderKvkk();
  if (!S.me && LOCAL) return renderWelcome();
  if (!S.me) {
    if (parts[0] === 'katil') sessionStorage.setItem('kk_after', location.hash);
    return renderAuth(parts[0] === 'katil' ? 'register' : 'login');
  }
  const after = sessionStorage.getItem('kk_after');
  if (after) { sessionStorage.removeItem('kk_after'); if (after !== location.hash) { location.hash = after; return; } }
  window.scrollTo(0, 0);
  if (parts[0] === 'g' && parts[1]) return renderGroup(Number(parts[1]), parts[2] || 'masraflar');
  if (parts[0] === 'katil' && parts[1]) return renderJoin(parts[1]);
  if (parts[0] === 'profil') return renderProfile();
  if (parts[0] === 'arkadaslar') return renderFriends();
  if (parts[0] === 'bildirimler') return renderNotifications();
  return renderDashboard();
}
async function fetchMe() {
  const r = await fetch('/api/me', { credentials: 'same-origin' });
  if (!r.ok) return null;
  return (await r.json()).user;
}
window.addEventListener('hashchange', route);
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };

/* ---------------- Giriş / kayıt ---------------- */
function renderAuth(mode) {
  const reg = mode === 'register';
  const inviting = (sessionStorage.getItem('kk_after') || '').startsWith('#/katil');
  root.innerHTML = `
  <div class="auth">
    <div class="hero">
      <div class="logo-mark big" style="margin:0 auto">₺</div>
      <h1>Kimkime</h1>
      <p>${inviting ? 'Bir gruba davet edildin! Katılmak için hesabını aç ya da giriş yap.' : 'Ev arkadaşları, tatil grupları ve yurt odaları için ortak masrafları kolayca bölüş.'}</p>
    </div>
    ${reg ? '' : `<div class="features">
      <div>🧮 Borçları sadeleştirir</div><div>🏦 IBAN tek dokunuşla</div>
      <div>💬 WhatsApp hatırlatma</div><div>🔁 Kira & aidat otomatik</div>
      <div>🛒 Ortak market listesi</div><div>📊 Harcama grafikleri</div></div>`}
    <form class="card" id="authForm" novalidate>
      <div class="seg" style="margin-bottom:16px">
        <button type="button" class="${reg ? '' : 'on'}" data-mode="login">Giriş yap</button>
        <button type="button" class="${reg ? 'on' : ''}" data-mode="register">Hesap aç</button>
      </div>
      ${reg ? `<div class="field"><label for="f-name">Adın</label><input class="input" id="f-name" name="name" autocomplete="given-name" maxlength="40" required placeholder="Örn. Burak"></div>` : ''}
      <div class="field"><label for="f-email">E-posta</label><input class="input" id="f-email" name="email" type="email" autocomplete="email" required placeholder="ornek@mail.com"></div>
      <div class="field"><label for="f-pw">Şifre</label><input class="input" id="f-pw" name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="8" placeholder="${reg ? 'En az 8 karakter' : '••••••••'}"></div>
      ${reg ? `<label class="check" style="margin-bottom:14px"><input type="checkbox" name="kvkk"> <span><a href="#/kvkk" target="_blank">Aydınlatma metnini</a> okudum, kişisel verilerimin bu kapsamda işlenmesini kabul ediyorum.</span></label>` : ''}
      <button class="btn block" type="submit">${reg ? 'Hesabımı oluştur' : 'Giriş yap'}</button>
      <p class="err" id="authErr"></p>
    </form>
    <p class="footer-note">Kimkime · <a href="#/kvkk">KVKK Aydınlatma Metni</a></p>
  </div>`;
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => renderAuth(b.dataset.mode)));
  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type=submit]', e.target);
    btn.disabled = true;
    try {
      const r = await api('POST', reg ? '/auth/register' : '/auth/login', { ...f, kvkk: !!f.kvkk });
      S.me = r.user;
      toast(reg ? `Hoş geldin ${r.user.name}! 🎉` : `Tekrar hoş geldin ${r.user.name}`);
      route();
    } catch (err) {
      $('#authErr').textContent = err.message;
      btn.disabled = false;
    }
  });
}

/* ---------------- Telefon: ilk açılış ---------------- */
function renderWelcome() {
  root.innerHTML = `
  <div class="auth">
    <div class="hero">
      <div class="logo-mark big" style="margin:0 auto">₺</div>
      <h1>Kimkime</h1>
      <p>Ev arkadaşları, tatil grupları ve yurt odaları için ortak masrafları kolayca bölüş.</p>
    </div>
    <div class="features">
      <div>🧮 Borçları sadeleştirir</div><div>🏦 IBAN tek dokunuşla</div>
      <div>💬 WhatsApp hatırlatma</div><div>🔁 Kira & aidat otomatik</div>
      <div>🛒 Ortak market listesi</div><div>📊 Harcama grafikleri</div></div>
    <form class="card" id="welcomeForm" novalidate>
      <div class="field"><label for="w-name">Adın ne?</label><input class="input" id="w-name" name="name" autocomplete="given-name" maxlength="40" required placeholder="Örn. Burak"></div>
      <button class="btn block" type="submit">Başla</button>
      <p class="err" id="wErr"></p>
      <div class="hint" style="text-align:center">Hesap ya da internet gerekmez. Bütün veriler bu telefonda saklanır.</div>
    </form>
  </div>`;
  $('#welcomeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/local/setup', { name: $('#w-name').value });
      S.me = await fetchMe();
      toast(`Hoş geldin ${S.me.name}! 🎉`);
      route();
    } catch (err) { $('#wErr').textContent = err.message; }
  });
}

// Telefonda dosya paylaşma (CSV, yedek): Android paylaş menüsü açılır
async function shareFile(name, mime, text) {
  const cap = window.Capacitor?.Plugins;
  if (cap?.Filesystem && cap?.Share) {
    const b64 = btoa(unescape(encodeURIComponent(text)));
    const { uri } = await cap.Filesystem.writeFile({ path: name, data: b64, directory: 'CACHE' });
    await cap.Share.share({ title: name, files: [uri] });
    return;
  }
  const file = new File([text], name, { type: mime });
  if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------------- Ana sayfa ---------------- */
async function renderDashboard() {
  const d = await api('GET', '/dashboard');
  S.dash = d;
  const net = d.owed - d.owe;
  const hour = new Date().getHours();
  const hi = hour < 6 ? 'İyi geceler' : hour < 12 ? 'Günaydın' : hour < 18 ? 'İyi günler' : 'İyi akşamlar';
  root.innerHTML = `
  <header class="topbar">
    <div class="logo"><div class="logo-mark">₺</div>Kimkime</div>
    <div style="flex:1"></div>
    ${LOCAL ? '<button class="icon-btn" data-act="newGroup" aria-label="Yeni grup">＋</button>' : '<a class="icon-btn" href="#/bildirimler" aria-label="Bildirimler">🔔<span class="badge-dot" data-bell></span></a>'}
    <a class="icon-btn" href="#/profil" aria-label="Profil" style="background:${esc(S.me.color)}22">${esc(S.me.avatar)}</a>
  </header>
  <div class="summary">
    <div class="label">${hi} ${esc(S.me.name)} 👋 · Toplam durumun</div>
    <div class="net" ${net ? `data-count="${Math.abs(net)}" data-sign="${net > 0 ? '+' : '−'}"` : ''}>${net === 0 ? 'Hesaplar temiz ✨' : (net > 0 ? '+' : '−') + money(Math.abs(net), 'TRY')}</div>
    <div class="row">
      <div class="pill"><small>Alacağın</small><b data-count="${d.owed}">${money(d.owed, 'TRY')}</b></div>
      <div class="pill"><small>Borcun</small><b data-count="${d.owe}">${money(d.owe, 'TRY')}</b></div>
    </div>
  </div>
  <div class="quick">
    <button data-act="quickExpense"><span class="qi a">🧾</span>Masraf ekle</button>
    <a href="#/arkadaslar"><span class="qi b">👥</span>Arkadaşlar</a>
    ${LOCAL ? '<a href="#/profil"><span class="qi c">💾</span>Yedekle</a>' : '<a href="#/bildirimler"><span class="qi c">🔔</span>Bildirimler<span class="badge-dot" data-bell></span></a>'}
  </div>
  <div id="dash-upcoming"></div>
  <div class="section-title"><span>Gruplarım</span><button class="btn ghost sm" data-act="newGroup">＋ Yeni grup</button></div>
  ${d.groups.length ? `<div class="list">${d.groups.map((g) => `
    <a class="item" href="#/g/${g.id}">
      <div class="badge-ico">${esc(g.emoji)}</div>
      <div class="main"><div class="title">${esc(g.name)}</div>
        <div class="sub" style="display:flex;align-items:center;gap:8px"><span class="av-stack">${g.members.map((m) => av(m, 'sm')).join('')}</span>${g.memberCount} kişi</div></div>
      <div class="right">${g.balance === 0 ? '<span class="chip">Ödeşildi</span>'
        : g.balance > 0 ? `<small class="pos">alacağın</small><span class="amt pos">${money(g.balance, g.currency)}</span>`
          : `<small class="neg">borcun</small><span class="amt neg">${money(-g.balance, g.currency)}</span>`}</div>
    </a>`).join('')}</div>`
    : `<div class="card empty"><div class="e">🏡</div><b>Henüz bir grubun yok</b>Ev arkadaşlarınla, tatil ekibinle ya da yurt odanla bir grup kur. ${LOCAL ? 'Arkadaşlarını isimleriyle ekle.' : 'Arkadaşlarını davet linkiyle çağır.'}<div style="margin-top:14px"><button class="btn" data-act="newGroup">İlk grubunu kur</button></div></div>`}
  ${d.activity.length ? `<div class="section-title"><span>Son hareketler</span></div>
  <div class="list">${d.activity.map((a) => `
    <a class="item" href="#/g/${a.groupId}/akis">
      <div class="badge-ico" style="font-size:18px">${esc(a.groupEmoji)}</div>
      <div class="main"><div class="title" style="font-weight:500;white-space:normal">${esc(a.text)}</div><div class="sub">${esc(a.groupName)} · ${ago(a.at)}</div></div>
    </a>`).join('')}</div>` : ''}
  <p class="footer-note">Kimkime · kim kime ne kadar borçlu?</p>`;
  if (!root.classList.contains('no-anim')) $$('[data-count]').forEach((el) => countUp(el, 'TRY'));
  updateBell();
  loadUpcoming();
  if (!localStorage.getItem('kk_onb')) setTimeout(openOnboarding, 450);
}

function openNewGroup() {
  const guests = [];
  let type = 'ev';
  const el = sheet(`
    <div class="sheet-head"><h3>Yeni grup</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="field"><label>Grup türü</label><div class="chips" id="ng-types">
      ${Object.entries(S.meta.groupTypes).map(([k, e]) => `<button type="button" class="pick ${k === type ? 'on' : ''}" data-type="${k}">${e} ${GTYPE[k]}</button>`).join('')}
    </div></div>
    <div class="field"><label for="ng-name">Grup adı</label><input class="input" id="ng-name" maxlength="40" placeholder="Örn. Bornova Ev, Kaş Tatili"></div>
    <div class="field"><label for="ng-cur">Para birimi</label><select class="input" id="ng-cur"><option value="TRY">₺ Türk Lirası</option><option value="EUR">€ Euro</option><option value="USD">$ Dolar</option><option value="GBP">£ Sterlin</option></select></div>
    <div class="field"><label for="ng-guest">Kişi ekle <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label>
      <div class="shop-add" style="margin:0"><input class="input" id="ng-guest" maxlength="40" placeholder="Arkadaşının adı"><button class="btn ghost" type="button" data-x="addGuest">Ekle</button></div>
      <div class="hint">${LOCAL ? 'Grupta kimler varsa isimlerini ekle. Sonradan da ekleyebilirsin.' : 'Uygulamaya hiç girmeyecek olsa bile ekleyebilirsin. İsterlerse sonra davet linkiyle gelip kendi kayıtlarını üstlenirler.'}</div>
      <div class="chips" id="ng-guests" style="margin-top:8px"></div></div>
    <button class="btn block" data-x="create">Grubu kur</button><p class="err" id="ng-err"></p>`);
  const drawGuests = () => { $('#ng-guests', el).innerHTML = guests.map((g, i) => `<span class="pick">👤 ${esc(g)} <button type="button" data-x="rmGuest" data-i="${i}" style="border:0;background:none;padding:0;color:inherit">✕</button></span>`).join(''); };
  const addGuest = () => { const i = $('#ng-guest', el); const v = i.value.trim(); if (v) { guests.push(v); i.value = ''; drawGuests(); } i.focus(); };
  $('#ng-guest', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addGuest(); } });
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-type],[data-x]');
    if (!t) return;
    if (t.dataset.type) { type = t.dataset.type; $$('#ng-types .pick', el).forEach((b) => b.classList.toggle('on', b === t)); return; }
    const x = t.dataset.x;
    if (x === 'close') closeSheet();
    if (x === 'addGuest') addGuest();
    if (x === 'rmGuest') { guests.splice(Number(t.dataset.i), 1); drawGuests(); }
    if (x === 'create') {
      try {
        const name = $('#ng-name', el).value.trim() || `${GTYPE[type]} grubu`;
        const r = await api('POST', '/groups', { name, type, currency: $('#ng-cur', el).value, guests });
        closeSheet();
        toast('Grup hazır! Arkadaşlarını davet et 🎉');
        go(`#/g/${r.id}/ayarlar`);
      } catch (err) { $('#ng-err', el).textContent = err.message; }
    }
  });
}

/* ---------------- Grup ---------------- */
async function loadGroup(id) {
  const d = await api('GET', `/groups/${id}`);
  S.g = d.group;
  S.members = d.members;
  S.debts = d.debts;
  S.byId = new Map(d.members.map((m) => [m.id, m]));
  return d;
}

async function renderGroup(id, tab) {
  try { await loadGroup(id); } catch (err) { toast(err.message); return go('#/'); }
  const g = S.g;
  const me = S.byId.get(S.me.id);
  const myBal = me?.balance || 0;
  root.innerHTML = `
  <header class="topbar">
    <a class="icon-btn" href="#/" aria-label="Geri">←</a>
    <h1><span>${esc(g.emoji)}</span><span class="t">${esc(g.name)}</span></h1>
    ${LOCAL ? `<a class="icon-btn" href="#/g/${g.id}/ayarlar" aria-label="Grup ayarları">⚙️</a>` : '<button class="icon-btn" data-act="invite" aria-label="Davet et">👥</button>'}
  </header>
  <div class="card" style="display:flex;align-items:center;gap:14px">
    <div style="flex:1">
      <div class="muted" style="font-size:13px">${myBal === 0 ? 'Bu grupta' : myBal > 0 ? 'Sana borçlular' : 'Bu gruba borcun'}</div>
      <div style="font-size:26px;font-weight:800;letter-spacing:-.5px" class="${myBal > 0 ? 'pos' : myBal < 0 ? 'neg' : ''}" ${myBal ? `data-count="${Math.abs(myBal)}"` : ''}>${myBal === 0 ? 'ödeşildi ✨' : money(Math.abs(myBal))}</div>
      <div class="muted" style="font-size:12px">Toplam harcama ${money(g.total)} · ${g.expenseCount} masraf</div>
    </div>
    ${myBal !== 0 ? `<button class="btn ${myBal < 0 ? '' : 'ghost'} sm" data-act="settleMine">${myBal < 0 ? 'Öde' : 'Hesaplaş'}</button>` : ''}
  </div>
  <div class="tools">
    <a class="tool ${tab === 'butce' ? 'on' : ''}" href="#/g/${g.id}/butce">📊 Bütçe</a>
    <a class="tool ${tab === 'takvim' ? 'on' : ''}" href="#/g/${g.id}/takvim">📅 Takvim</a>
    <a class="tool ${tab === 'sablonlar' ? 'on' : ''}" href="#/g/${g.id}/sablonlar">⭐ Şablonlar</a>
  </div>
  ${g.budgetAlerts?.length && tab !== 'butce' ? `<a class="alert-bar lv-${g.budgetAlerts.some((b) => b.level === 'over' || b.level === 'full') ? 'over' : 'warn'}" href="#/g/${g.id}/butce">${g.budgetAlerts.map((b) => `${b.level === 'over' ? '🚨' : b.level === 'full' ? '🛑' : '⚠️'} ${esc(budgetName(b))}: ${b.level === 'over' ? `${money(b.over)} aşıldı` : `%${b.percent}`}`).join(' · ')}<span>›</span></a>` : ''}
  <nav class="tabs" role="tablist">${TABS.map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" role="tab" data-tab="${k}">${l}</button>`).join('')}</nav>
  <section id="tabBody"><div class="sk"></div><div class="sk"></div><div class="sk"></div></section>
  <button class="fab" data-act="addExpense">＋ Masraf ekle</button>`;
  if (!root.classList.contains('no-anim')) $$('[data-count]').forEach((el) => countUp(el, g.currency));
  S.ver = g.version;
  const body = $('#tabBody');
  const fn = {
    masraflar: tabExpenses, bakiye: tabBalances, liste: tabShopping, grafik: tabStats, akis: tabActivity, ayarlar: tabSettings,
    butce: tabBudget, takvim: tabCalendar, sablonlar: tabTemplates,
  }[tab] || tabExpenses;
  await fn(body);
  if (S.after) { const f = S.after; S.after = null; f(); }
}

// --- Masraflar sekmesi
async function tabExpenses(body, q = '', cat = '') {
  const qs = new URLSearchParams({ ...(q ? { q } : {}), ...(cat ? { category: cat } : {}) });
  const d = await api('GET', `/groups/${S.g.id}/expenses?${qs}`);
  const rows = [
    ...d.expenses.map((e) => ({ kind: 'e', date: e.date, id: e.id, sort: e.createdAt, e })),
    ...d.payments.map((p) => ({ kind: 'p', date: p.date, id: p.id, sort: p.createdAt, p })),
  ].sort((a, b) => b.date.localeCompare(a.date) || String(b.sort).localeCompare(String(a.sort)));
  const byMonth = new Map();
  for (const r of rows) { const m = r.date.slice(0, 7); if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(r); }
  const usedCats = [...new Set(d.expenses.map((e) => e.category))];
  body.innerHTML = `
    <div class="shop-add"><input class="input" id="q" type="search" placeholder="🔍 Masraflarda ara" value="${esc(q)}"></div>
    ${(usedCats.length > 1 || cat) ? `<div class="chips scroll" style="margin-bottom:6px">
      <button class="pick ${cat ? '' : 'on'}" data-cat="">Hepsi</button>
      ${Object.keys(CAT).filter((c) => usedCats.includes(c) || c === cat).map((c) => `<button class="pick ${c === cat ? 'on' : ''}" data-cat="${c}">${CAT[c].i} ${CAT[c].l}</button>`).join('')}
    </div>` : ''}
    ${rows.length ? [...byMonth].map(([m, list]) => `
      <div class="month-head">${fmtMonth(m)}</div>
      <div class="list">${list.map((r) => (r.kind === 'e' ? expenseRow(r.e) : paymentRow(r.p))).join('')}</div>`).join('')
    : `<div class="card empty"><div class="e">${q || cat ? '🔍' : '🧾'}</div><b>${q || cat ? 'Sonuç yok' : 'Henüz masraf yok'}</b>${q || cat ? 'Başka bir şey dene.' : 'İlk masrafı eklemek için aşağıdaki düğmeye dokun.'}</div>`}`;
  let tm;
  $('#q', body).addEventListener('input', (e) => { clearTimeout(tm); tm = setTimeout(async () => { await tabExpenses(body, e.target.value.trim(), cat); const i = $('#q', body); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); });
  $$('[data-cat]', body).forEach((b) => b.addEventListener('click', () => tabExpenses(body, q, b.dataset.cat)));
}

function myEffect(e) {
  const mine = e.shares.find((s) => s.userId === S.me.id)?.amount || 0;
  if (e.refund) {
    if (e.payerId === S.me.id) { const back = e.amount - mine; return back > 0 ? `<small class="neg">dağıtacağın ${money(back)}</small>` : '<small class="muted">kendi iaden</small>'; }
    return mine > 0 ? `<small class="pos">payın −${money(mine)}</small>` : '<small class="muted">payın yok</small>';
  }
  if (e.payerId === S.me.id) {
    const lent = e.amount - mine;
    return lent > 0 ? `<small class="pos">alacağın ${money(lent)}</small>` : '<small class="muted">kendi payın</small>';
  }
  return mine > 0 ? `<small class="neg">payın ${money(mine)}</small>` : '<small class="muted">payın yok</small>';
}
function expenseRow(e) {
  const c = CAT[e.category] || CAT.diger;
  return `<button class="item${e.refund ? ' refund' : ''}" data-act="openExpense" data-id="${e.id}">
    <div class="badge-ico" style="background:${c.c}22">${e.refund ? '↩️' : c.i}</div>
    <div class="main"><div class="title">${esc(e.description)}${e.recurringId ? ' <span title="Her ay tekrarlanıyor">🔁</span>' : ''}${e.templateId ? ' <span title="Şablondan">⭐</span>' : ''}${e.hasReceipt ? ' <span title="Fiş var">📎</span>' : ''}</div>
      <div class="sub">${e.refund ? `İade · ${nameOf(e.payerId)} aldı` : `${nameOf(e.payerId)} ödedi`} · ${fmtDate(e.date)}${e.origCurrency ? ` · ${money(e.origAmount, e.origCurrency)}` : ''}${e.comments ? ` · 💬 ${e.comments}` : ''}</div></div>
    <div class="right"><span class="amt">${e.refund ? '−' : ''}${money(e.amount)}</span>${myEffect(e)}</div></button>`;
}
function paymentRow(p) {
  // Geri alınan ödeme silinmez: üstü çizili, bakiyeye girmez
  if (p.canceled) {
    return `<div class="item canceled"><div class="badge-ico">↩️</div>
      <div class="main"><div class="title">${esc(nameOf(p.fromId))} → ${esc(nameOf(p.toId))}</div><div class="sub">Geri alındı · ${fmtDate(p.date)}${p.note ? ` · ${esc(p.note)}` : ''}</div></div>
      <div class="right"><span class="amt">${money(p.amount)}</span></div></div>`;
  }
  return `<button class="item" data-act="openPayment" data-id="${p.id}" data-from="${p.fromId}" data-to="${p.toId}" data-amount="${p.amount}">
    <div class="badge-ico" style="background:var(--pos-soft)">💸</div>
    <div class="main"><div class="title" style="font-weight:560">${esc(nameOf(p.fromId))} → ${esc(nameOf(p.toId))}</div><div class="sub">${p.planId ? 'Taksit ödemesi' : 'Ödeme'} · ${fmtDate(p.date)}${p.note ? ` · ${esc(p.note)}` : ''}</div></div>
    <div class="right"><span class="amt pos">${money(p.amount)}</span></div></button>`;
}

// --- Bakiyeler sekmesi
async function tabBalances(body) {
  const max = Math.max(1, ...S.members.map((m) => Math.abs(m.balance)));
  const iban = (id) => S.byId.get(id)?.iban;
  body.innerHTML = `
    <div class="section-title" style="margin-top:4px"><span>${S.g.simplify ? 'En kısa yoldan hesaplaşma' : 'Kim kime borçlu'}</span></div>
    ${S.debts.length ? `<div class="list">${S.debts.map((d, i) => {
      const iAmDebtor = d.fromId === S.me.id;
      const iAmCreditor = d.toId === S.me.id;
      return `<div class="debt">
        <div class="who">${av(S.byId.get(d.fromId), 'sm')}<b>${esc(nameOf(d.fromId))}</b><span class="arrow">→</span>${av(S.byId.get(d.toId), 'sm')}<b>${esc(nameOf(d.toId))}</b></div>
        <div class="amt">${money(d.amount)}</div>
        <div class="actions">
          ${iAmDebtor && iban(d.toId) ? `<button class="btn plain sm" data-act="copyIban" data-uid="${d.toId}">🏦 IBAN kopyala</button>` : ''}
          ${iAmCreditor ? `<button class="btn wa sm" data-act="remind" data-i="${i}">💬 Hatırlat</button>` : ''}
          <button class="btn plain sm" data-act="debtDetail" data-i="${i}">🧾 Detay</button>
          <button class="btn ${iAmDebtor ? '' : 'ghost'} sm" data-act="settleDebt" data-i="${i}">✓ Ödendi</button>
        </div></div>`;
    }).join('')}</div>
    <button class="btn wa block" data-act="shareSummary" style="margin-bottom:14px">💬 Özeti WhatsApp'ta paylaş</button>`
    : '<div class="card empty"><div class="e">🎉</div><b>Herkes ödeşmiş!</b>Bu grupta kimsenin kimseye borcu yok.</div>'}
    <div class="section-title"><span>Kişi bakiyeleri</span></div>
    <div class="card">${S.members.map((m) => `
      <div class="bal-row">${av(m)}
        <div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:8px">
          <span class="name">${esc(m.id === S.me.id ? `${m.name} (sen)` : m.name)}${m.isGuest && !LOCAL ? ' <span class="chip">misafir</span>' : ''}</span>
          <b class="${m.balance > 0 ? 'pos' : m.balance < 0 ? 'neg' : 'muted'}">${m.balance === 0 ? '—' : (m.balance > 0 ? '+' : '−') + money(Math.abs(m.balance))}</b></div>
          <div class="bal-bar"><i style="width:${(Math.abs(m.balance) / max) * 100}%;background:${m.balance >= 0 ? 'var(--pos)' : 'var(--neg)'};opacity:.7"></i></div>
        </div></div>`).join('')}
      <div class="hint">Yeşil: alacaklı · Kırmızı: borçlu. ${S.g.simplify ? 'Borç sadeleştirme açık: ödemeler en az sayıya indirildi.' : ''}</div>
    </div>
    <button class="btn plain block" data-act="settle">＋ Elle ödeme kaydet</button>`;
}

function reminderText(d) {
  const iban = S.byId.get(d.toId)?.iban;
  return `Selam ${nameOf(d.fromId)} 👋 Kimkime'deki "${S.g.name}" grubunda bana ${money(d.amount)} borcun görünüyor.${iban ? `\nIBAN: ${iban}\nAlıcı: ${S.byId.get(d.toId).name}` : ''}\nMüsait olunca gönderirsen sevinirim 🙏`;
}
function summaryText() {
  const lines = S.debts.map((d) => `• ${S.byId.get(d.fromId)?.name} → ${S.byId.get(d.toId)?.name}: ${money(d.amount)}${S.byId.get(d.toId)?.iban ? ` (IBAN: ${S.byId.get(d.toId).iban})` : ''}`);
  return `${S.g.emoji} ${S.g.name} — hesap özeti\n\n${lines.join('\n') || 'Herkes ödeşmiş! 🎉'}\n\nToplam harcama: ${money(S.g.total)}\nKimkime ile hesaplandı.`;
}

// --- Liste sekmesi
async function tabShopping(body) {
  const d = await api('GET', `/groups/${S.g.id}/shopping`);
  const done = d.items.filter((i) => i.done);
  body.innerHTML = `
    <form class="shop-add" id="shopForm"><input class="input" name="text" maxlength="60" placeholder="Ne lazım? (süt, deterjan…)" required><input class="input qty" name="qty" maxlength="20" placeholder="Adet"><button class="btn">Ekle</button></form>
    ${d.items.length ? `<div class="list">${d.items.map((i) => `
      <div class="shop-item ${i.done ? 'done' : ''}">
        <input type="checkbox" data-act="toggleShop" data-id="${i.id}" ${i.done ? 'checked' : ''} aria-label="Alındı">
        <span class="t">${esc(i.text)}${i.qty ? ` <span class="chip">${esc(i.qty)}</span>` : ''}</span>
        <small class="muted">${i.done ? `✓ ${esc(nameOf(i.doneBy))}` : esc(nameOf(i.addedBy))}</small>
        <button class="x" data-act="delShop" data-id="${i.id}" aria-label="Sil">✕</button>
      </div>`).join('')}</div>
      ${done.length ? `<button class="btn ghost block" data-act="shopToExpense">🧾 Alınan ${done.length} ürünü masraf olarak ekle</button>` : '<p class="hint" style="text-align:center">Alınanları işaretle, sonra tek dokunuşla masrafa çevir.</p>'}`
    : '<div class="card empty"><div class="e">🛒</div><b>Ortak liste boş</b>Evin ihtiyaçlarını buraya yazın. Kim markete giderse işaretler, tutarı tek dokunuşla masraf olarak ekler.</div>'}`;
  $('#shopForm', body).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try { await api('POST', `/groups/${S.g.id}/shopping`, f); await tabShopping(body); $('#shopForm input', body).focus(); } catch (err) { toast(err.message); }
  });
  body._done = done;
}

// --- Grafikler sekmesi
async function tabStats(body) {
  const s = await api('GET', `/groups/${S.g.id}/stats`);
  if (!s.byCategory.length) {
    body.innerHTML = '<div class="card empty"><div class="e">📊</div><b>Grafik için veri yok</b>Masraf ekledikçe burada harcama dağılımını göreceksin.</div>';
    return;
  }
  const total = s.byCategory.reduce((a, c) => a + c.total, 0);
  const myMonth = new Map(s.myByMonth.map((m) => [m.month, m.total]));
  const maxM = Math.max(1, ...s.byMonth.map((m) => m.total));
  const paid = new Map(s.paid.map((p) => [p.id, p.total]));
  const share = new Map(s.owedShare.map((p) => [p.id, p.total]));
  const maxP = Math.max(1, ...S.members.map((m) => Math.max(paid.get(m.id) || 0, share.get(m.id) || 0)));
  body.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><small>Toplam harcama</small><b>${money(S.g.total)}</b></div>
      <div class="stat"><small>Senin payın</small><b>${money(S.g.myShare)}</b></div>
      <div class="stat"><small>Kişi başı ortalama</small><b>${money(Math.round(S.g.total / Math.max(1, S.members.length)))}</b></div>
      <div class="stat"><small>En büyük masraf</small><b style="font-size:15px">${s.biggest ? `${esc(s.biggest.description)} · ${money(s.biggest.amount)}` : '—'}</b></div>
    </div>
    <div class="card"><h2>Kategorilere göre</h2>
      <div class="donut-wrap">${donut(s.byCategory.map((c) => ({ v: c.total, c: (CAT[c.category] || CAT.diger).c })), money(total))}
        <div class="legend">${s.byCategory.map((c) => { const k = CAT[c.category] || CAT.diger; return `<div><i style="background:${k.c}"></i><span>${k.i} ${k.l}</span><b>${Math.round((c.total / total) * 100)}%</b></div>`; }).join('')}</div>
      </div></div>
    <div class="card"><h2>Aylara göre</h2>
      <div class="bars">${s.byMonth.map((m) => `<div class="col" title="${fmtMonth(m.month)}: grup ${money(m.total)}, sen ${money(myMonth.get(m.month) || 0)}">
        <div class="pair"><div class="b" style="height:${(m.total / maxM) * 100}%;background:var(--primary);opacity:.85"></div><div class="b" style="height:${((myMonth.get(m.month) || 0) / maxM) * 100}%;background:#e0a36f"></div></div>
        <small>${fmtMonthShort(m.month)}</small></div>`).join('')}</div>
      <div class="legend" style="grid-template-columns:1fr 1fr;margin-top:10px"><div><i style="background:var(--primary)"></i><span>Grup</span></div><div><i style="background:#e0a36f"></i><span>Senin payın</span></div></div>
    </div>
    <div class="card"><h2>Kim ne ödedi, payı ne</h2>${S.members.map((m) => `
      <div style="margin:10px 0">
        <div style="display:flex;justify-content:space-between;font-size:14px"><b>${av(m, 'sm')} ${esc(m.name)}</b><span class="muted">ödedi ${money(paid.get(m.id) || 0)} · payı ${money(share.get(m.id) || 0)}</span></div>
        <div class="bal-bar" style="height:7px"><i style="width:${((paid.get(m.id) || 0) / maxP) * 100}%;background:var(--pos);opacity:.75"></i></div>
        <div class="bal-bar" style="height:7px;margin-top:3px"><i style="width:${((share.get(m.id) || 0) / maxP) * 100}%;background:var(--neg);opacity:.6"></i></div>
      </div>`).join('')}
      <div class="legend" style="grid-template-columns:1fr 1fr"><div><i style="background:var(--pos)"></i><span>Ödediği</span></div><div><i style="background:var(--neg)"></i><span>Payına düşen</span></div></div>
    </div>`;
}
function donut(parts, label) {
  const R = 54; const C = 2 * Math.PI * R;
  const sum = parts.reduce((a, p) => a + p.v, 0) || 1;
  let off = 0;
  const segs = parts.map((p) => { const len = (p.v / sum) * C; const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${p.c}" stroke-width="20" stroke-dasharray="${Math.max(0, len - 1.5)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`; off += len; return s; });
  return `<svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Kategori dağılımı"><circle r="${R}" cx="70" cy="70" fill="none" stroke="var(--surface-2)" stroke-width="20"/>${segs.join('')}
    <text x="70" y="66" text-anchor="middle" font-size="11" fill="var(--muted)">Toplam</text><text x="70" y="84" text-anchor="middle" font-size="13" font-weight="800" fill="var(--ink)">${esc(label)}</text></svg>`;
}

// --- Akış sekmesi
async function tabActivity(body) {
  const d = await api('GET', `/groups/${S.g.id}/activity`);
  body.innerHTML = d.activity.length ? `<div class="list">${d.activity.map((a) => `
    <div class="item"><div class="main"><div class="title" style="white-space:normal;font-weight:500">${esc(a.text)}</div><div class="sub">${ago(a.at)}</div></div></div>`).join('')}</div>`
    : '<div class="card empty"><div class="e">📜</div><b>Henüz hareket yok</b></div>';
}

// --- Ayarlar sekmesi
async function tabSettings(body) {
  const rec = await api('GET', `/groups/${S.g.id}/recurring`);
  const link = `${location.origin}/#/katil/${S.g.inviteCode}`;
  const admin = S.g.myRole === 'yonetici';
  body.innerHTML = `${LOCAL ? '' : `
    <div class="card"><h2>Davet linki</h2>
      <div class="invite-box"><code>${esc(link)}</code><button class="btn ghost sm" data-act="copyInvite">Kopyala</button></div>
      <div class="btn-row" style="margin-top:10px"><button class="btn wa" data-act="shareInvite">💬 WhatsApp'ta gönder</button>${admin ? '<button class="btn plain" data-act="resetInvite">↻ Linki yenile</button>' : ''}</div>
      <div class="hint">Linke tıklayan herkes gruba katılabilir. Linkin yanlış kişilere gittiğini düşünüyorsan yenile, eski link geçersiz olur.</div>
    </div>`}
    <div class="card"><h2>Üyeler (${S.members.length})</h2>
      ${S.members.map((m) => `<div class="bal-row">${av(m)}<div style="flex:1;min-width:0"><div class="name">${esc(m.name)}${m.id === S.me.id ? ' (sen)' : ''}</div>
        <div class="muted" style="font-size:12px">${m.role === 'yonetici' ? 'Yönetici' : m.isGuest ? (LOCAL ? 'Kişi' : 'Misafir · uygulamaya girmedi') : 'Üye'}${m.iban ? ' · IBAN kayıtlı' : ''}</div></div>
        ${m.isGuest && admin ? `<button class="btn plain sm" data-act="removeGuest" data-uid="${m.id}">Çıkar</button>` : ''}</div>`).join('')}
      <form class="shop-add" id="guestForm" style="margin:10px 0 0"><input class="input" name="name" maxlength="40" placeholder="${LOCAL ? 'Kişi ekle (arkadaşının adı)' : 'Misafir ekle (uygulaması olmayan arkadaş)'}" required><button class="btn ghost">Ekle</button></form>
    </div>
    <div class="card"><h2>Tekrarlayan masraflar</h2>
      ${rec.recurring.length ? rec.recurring.map((r) => `<div class="bal-row"><div class="badge-ico">${(CAT[r.category] || CAT.diger).i}</div>
        <div style="flex:1"><div class="name">${esc(r.description)} · ${money(r.amount)}</div><div class="muted" style="font-size:12px">Her ayın ${r.dayOfMonth}. günü · ${esc(nameOf(r.payerId))} öder · sıradaki ${fmtDate(r.nextDate)}</div></div>
        <button class="btn plain sm" data-act="stopRecurring" data-id="${r.id}">Durdur</button></div>`).join('')
      : '<p class="muted" style="margin:0;font-size:14px">Kira, aidat, internet gibi masrafları eklerken “Her ay tekrarla”yı aç, her ay kendiliğinden eklensin.</p>'}
    </div>
    <div class="card"><h2>Grup ayarları</h2>
      <div class="field"><label for="gs-name">Grup adı</label><div class="shop-add" style="margin:0"><input class="input" id="gs-emoji" value="${esc(S.g.emoji)}" maxlength="4" style="width:60px;flex:none;text-align:center;font-size:20px" aria-label="Simge"><input class="input" id="gs-name" value="${esc(S.g.name)}" maxlength="40"><button class="btn ghost" data-act="saveGroup">Kaydet</button></div></div>
      <label class="toggle"><span><b style="font-size:14px">Borçları sadeleştir</b><div class="hint" style="margin:0">A, B'ye ve B, C'ye borçluysa A doğrudan C'ye öder. Daha az havale yapılır.</div></span>
        <span class="switch"><input type="checkbox" id="gs-simplify" ${S.g.simplify ? 'checked' : ''}><span></span></span></label>
    </div>
    <div class="card"><h2>Diğer</h2>
      <div class="btn-row">${LOCAL ? '<button class="btn plain" data-act="shareCsv">📤 Excel dosyası (CSV) paylaş</button>' : `<a class="btn plain" href="/api/groups/${S.g.id}/export.csv" download>⬇️ Excel'e aktar (CSV)</a>`}
        ${LOCAL ? '' : '<button class="btn danger" data-act="leave">Gruptan ayrıl</button>'}${admin ? '<button class="btn danger" data-act="deleteGroup">Grubu sil</button>' : ''}</div>
      <div class="hint">${LOCAL ? 'Grubu silince bütün masrafları, ödemeleri ve listesi kalıcı olarak silinir.' : 'Gruptan ayrılmak için önce bütün borç ve alacaklarının kapanmış olması gerekir. Grubu sadece yönetici, grupta başka kayıtlı üye yokken silebilir.'}</div>
    </div>`;
  $('#guestForm', body).addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', `/groups/${S.g.id}/guests`, { name: e.target.name.value }); toast('Kişi eklendi'); renderGroup(S.g.id, 'ayarlar'); } catch (err) { toast(err.message); }
  });
  $('#gs-simplify', body).addEventListener('change', async (e) => {
    try { await api('PATCH', `/groups/${S.g.id}`, { simplify: e.target.checked }); toast(e.target.checked ? 'Sadeleştirme açık' : 'Sadeleştirme kapalı'); await loadGroup(S.g.id); } catch (err) { toast(err.message); }
  });
}

/* ---------------- Masraf ekle / düzenle ---------------- */
// template: düzenlenen şablon; templateMode: yeni şablon. prefill: şablondan/takvimden/listeden gelen ön doldurma.
function openExpenseSheet({ expense = null, prefill = {}, template = null, templateMode = false } = {}) {
  const ms = S.members;
  const cur = S.g.currency;
  const tmode = templateMode || !!template;
  if (template) prefill = { ...templateToPrefill(template), ...prefill };
  const allIds = () => new Set(ms.map((m) => m.id));
  const st = {
    amount: expense ? expense.amount : prefill.amount || null,
    cur: expense?.origCurrency || prefill.cur || cur,
    orig: expense?.origAmount || prefill.orig || null,
    rate: expense?.origAmount ? expense.amount / expense.origAmount : 1,
    items: expense?.items ? expense.items.map((it) => ({ name: it.name, amt: kurusToInput(it.amount), on: new Set(it.userIds) })) : [],
    receipt: expense?.receipt || null,
    receiptChanged: false,
    desc: expense?.description || prefill.description || '',
    cat: expense?.category || prefill.category || null,
    catManual: !!(expense || prefill.category),
    payer: expense?.payerId || (S.byId.has(prefill.payer) ? prefill.payer : S.me.id),
    date: expense?.date || prefill.date || todayISO(),
    type: expense?.items ? 'items' : expense?.splitType || prefill.type || 'equal',
    note: expense?.note || prefill.note || '',
    refund: !!(expense?.refund || prefill.refund),
    repeat: false,
    on: new Set(expense ? expense.split.map((s) => s.userId) : (prefill.on || ms.map((m) => m.id)).filter((id) => S.byId.has(id))),
    vals: new Map(expense && expense.splitType !== 'equal'
      ? expense.split.map((s) => [s.userId, expense.splitType === 'exact' ? kurusToInput(expense.origAmount ? Math.round((s.value * expense.origAmount) / expense.amount) : s.value) : String(s.value).replace('.', ',')])
      : prefill.vals || []),
  };
  const curs = [cur, ...(S.meta.currencies || []).filter((c) => c !== cur)];
  const el = sheet(`
    <div class="sheet-head"><h3>${tmode ? (template ? 'Şablonu düzenle' : 'Yeni şablon') : expense ? 'Masrafı düzenle' : prefill.reminderId ? 'Masrafa çevir' : 'Yeni masraf'}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    ${!expense && !tmode ? '<div id="ex-tpls"></div>' : ''}
    ${tmode ? `<div class="field"><label for="tp-name">Şablon adı</label><input class="input" id="tp-name" maxlength="40" value="${esc(template?.name || prefill.name || '')}" placeholder="Örn. Ev kirası, Haftalık market"></div>` : ''}
    <div class="card" style="padding:10px 16px 12px">
      <div class="amount-box"><input id="ex-amount" inputmode="decimal" autocomplete="off" placeholder="${tmode ? 'Tutar (isteğe bağlı)' : '0'}" value="${st.orig || st.amount ? kurusToInput(st.orig || st.amount) : ''}" aria-label="Tutar">
        <select class="cur-select" id="ex-cur" aria-label="Para birimi">${curs.map((c) => `<option value="${c}" ${c === st.cur ? 'selected' : ''}>${curSymbol(c)} ${c}</option>`).join('')}</select></div>
      <div class="fx-row" id="ex-fx" ${st.cur === cur ? 'hidden' : ''}>1 <b id="ex-fx-from">${st.cur}</b> = <input class="input" id="ex-rate" inputmode="decimal" value="${String(Math.round(st.rate * 10000) / 10000).replace('.', ',')}" aria-label="Kur"> ${curSymbol(cur)} <span id="ex-fx-note"></span></div>
      <div class="amount-eval" id="ex-eval">İpucu: “450+120” ya da “1.200/3” yazabilirsin</div>
      <input class="input" id="ex-desc" maxlength="80" placeholder="Ne için? (Migros, elektrik faturası…)" value="${esc(st.desc)}" style="margin-top:8px">
    </div>
    <div class="field"><label>Kategori</label><div class="chips scroll" id="ex-cats">${Object.entries(CAT).map(([k, c]) => `<button type="button" class="pick" data-cat="${k}">${c.i} ${c.l}</button>`).join('')}</div></div>
    <div class="field"><label>Kim ödedi?</label><div class="chips scroll" id="ex-payer">${ms.map((m) => `<button type="button" class="pick" data-payer="${m.id}">${esc(m.avatar)} ${esc(m.id === S.me.id ? 'Ben' : m.name)}</button>`).join('')}</div></div>
    <div class="field"><label>Nasıl bölünsün?</label><div class="seg" id="ex-type">${Object.entries(SPLIT_LABEL).filter(([k]) => !tmode || k !== 'items').map(([k, l]) => `<button type="button" data-type="${k}">${l}</button>`).join('')}</div></div>
    <div class="card flat" style="padding:4px 14px" id="ex-split"></div>
    <div id="ex-status"></div>
    ${tmode ? '<p class="hint">Tutarı boş bırakırsan şablonu her kullanışında tutar sorulur. Kişiler ve bölüşme ayarı aynen kalır.</p>' : `
    <div class="field" style="margin-top:14px"><label for="ex-date">Tarih</label><input class="input" type="date" id="ex-date" value="${st.date}" max="${todayISO()}"></div>
    <div class="field"><label>Fiş fotoğrafı <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label><div id="ex-receipt"></div></div>
    <div class="field"><label for="ex-note">Not <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label><textarea class="input" id="ex-note" maxlength="500" placeholder="Fiş numarası, açıklama…">${esc(st.note)}</textarea></div>
    <label class="toggle card flat" style="padding:12px 14px"><span><b style="font-size:14px">↩️ Bu bir iade</b><div class="hint" style="margin:0">Para geri geldi (ürün iadesi, depozito). Harcamadan ve borçlardan düşülür.</div></span><span class="switch"><input type="checkbox" id="ex-refund" ${st.refund ? 'checked' : ''}><span></span></span></label>
    ${expense || prefill.reminderId ? '' : `<label class="toggle card flat" style="padding:12px 14px"><span><b style="font-size:14px">🔁 Her ay tekrarla</b><div class="hint" style="margin:0">Kira, aidat, internet gibi. Her ay aynı gün kendiliğinden eklenir.</div></span><span class="switch"><input type="checkbox" id="ex-repeat"><span></span></span></label>`}`}
    <button class="btn block" data-x="save" style="margin-top:8px">${tmode ? 'Şablonu kaydet' : expense ? 'Değişiklikleri kaydet' : 'Masrafı ekle'}</button>
    ${!expense && !tmode ? `<button type="button" class="btn plain block sm" data-x="asTpl" style="margin-top:8px">⭐ Şablon olarak da kaydet</button>
    <div class="shop-add" id="ex-tplrow" hidden style="margin-top:8px"><input class="input" id="ex-tplname" maxlength="40" placeholder="Şablon adı (ör. Ev kirası)"><button type="button" class="btn ghost" data-x="saveTpl">Kaydet</button></div>` : ''}
    <p class="err" id="ex-err"></p>`);

  const drawPicks = () => {
    $$('#ex-cats .pick', el).forEach((b) => b.classList.toggle('on', b.dataset.cat === (st.cat || guessCat(st.desc))));
    $$('#ex-payer .pick', el).forEach((b) => b.classList.toggle('on', Number(b.dataset.payer) === st.payer));
    $$('#ex-type button', el).forEach((b) => b.classList.toggle('on', b.dataset.type === st.type));
  };
  const toGroup = (k) => (st.cur === cur ? k : Math.round(k * st.rate));
  const entries = () => ms.filter((m) => st.on.has(m.id)).map((m) => ({ userId: m.id, value: st.type === 'exact' ? toGroup(parseAmount(st.vals.get(m.id)) || 0) : Number(String(st.vals.get(m.id) ?? '').replace(',', '.')) || 0 }));
  // Kalemler: her kalem seçilen kişiler arasında eşit bölünür; döviz varsa toplam kur ile çevrilir
  const itemsCalc = () => {
    const raw = st.items.map((it) => ({ ...it, k: parseAmount(it.amt) || 0 }));
    const sumOrig = raw.reduce((a, it) => a + it.k, 0);
    const total = toGroup(sumOrig);
    const conv = sumOrig ? (previewShares(total, 'shares', raw.map((it, i) => ({ userId: i, value: it.k }))) || []).map((x) => x.amount) : raw.map(() => 0);
    const per = new Map();
    const items = raw.map((it, i) => {
      const ids = ms.filter((m) => it.on.has(m.id)).map((m) => m.id);
      const amount = conv[i] || 0;
      if (amount && ids.length) for (const p of previewShares(amount, 'equal', ids.map((userId) => ({ userId })))) per.set(p.userId, (per.get(p.userId) || 0) + p.amount);
      return { name: it.name.trim(), amount, userIds: ids };
    });
    return { sumOrig, total, items, per };
  };
  const recompute = () => {
    const raw = $('#ex-amount', el).value;
    if (st.type === 'items') {
      const c = itemsCalc();
      st.orig = st.cur === cur ? null : c.sumOrig;
      st.amount = c.total || null;
    } else {
      const k = parseAmount(raw);
      st.orig = st.cur === cur ? null : k;
      st.amount = k ? toGroup(k) : null;
    }
    const isExpr = /[+\-*/x×÷]/.test(raw.replace(/^-/, ''));
    const conv = st.cur !== cur && st.amount ? ` → ${money(st.amount, cur)}` : '';
    $('#ex-eval', el).textContent = st.type === 'items'
      ? (st.amount ? `Kalemlerin toplamı ${money(st.orig || st.amount, st.cur)}${conv}` : 'Tutar kalemlerden hesaplanır')
      : st.amount ? `${isExpr ? '= ' : ''}${money(st.orig || st.amount, st.cur)}${conv}` : raw ? 'Tutar anlaşılamadı' : tmode ? 'Boş bırakırsan her kullanımda sorulur' : 'İpucu: “450+120” ya da “1.200/3” yazabilirsin';
    drawCalc();
  };
  const drawItems = () => {
    $('#ex-split', el).innerHTML = `${st.items.map((it, i) => `
      <div class="item-card">
        <div class="top"><input class="input" data-iname="${i}" maxlength="40" placeholder="Kalem (ör. pizza)" value="${esc(it.name)}">
          <input class="input amt-in" data-iamt="${i}" inputmode="decimal" placeholder="0 ${curSymbol(st.cur)}" value="${esc(it.amt)}">
          ${st.items.length > 1 ? `<button type="button" class="x" data-irm="${i}" aria-label="Kalemi sil">✕</button>` : ''}</div>
        <div class="chips">${ms.map((m) => `<button type="button" class="pick ${it.on.has(m.id) ? 'on' : ''}" data-iuser="${i}:${m.id}">${esc(m.avatar)} ${esc(m.id === S.me.id ? 'Ben' : m.name)}</button>`).join('')}</div>
      </div>`).join('')}
      <button type="button" class="btn plain sm block" data-x="addItem" style="margin:4px 0 10px">＋ Kalem ekle</button>
      <div class="items-sum" id="ex-items-sum"></div>`;
    drawCalc();
  };
  const drawSplit = () => {
    $('#ex-amount', el).readOnly = st.type === 'items';
    if (st.type === 'items') return drawItems();
    const unit = { equal: '', exact: curSymbol(cur), percent: '%', shares: 'pay' }[st.type];
    $('#ex-split', el).innerHTML = ms.map((m) => `
      <div class="split-row">
        <input type="checkbox" data-on="${m.id}" ${st.on.has(m.id) ? 'checked' : ''} aria-label="${esc(m.name)} dahil">
        ${av(m, 'sm')}<span class="name">${esc(m.id === S.me.id ? `${m.name} (sen)` : m.name)}</span>
        ${st.type !== 'equal' ? `<input class="input val" data-val="${m.id}" inputmode="decimal" placeholder="${unit}" value="${esc(st.vals.get(m.id) ?? '')}" ${st.on.has(m.id) ? '' : 'disabled'}>` : ''}
        <span class="calc" data-calc="${m.id}"></span>
      </div>`).join('');
    drawCalc();
  };
  const drawCalc = () => {
    if (st.type === 'items') {
      const c = itemsCalc();
      const box = $('#ex-items-sum', el);
      if (box) box.innerHTML = c.total ? ms.filter((m) => c.per.get(m.id)).map((m) => `<div class="kv"><span>${av(m, 'sm')} ${esc(m.id === S.me.id ? `${m.name} (sen)` : m.name)}</span><b>${money(c.per.get(m.id), cur)}</b></div>`).join('') : '';
      $('#ex-status', el).innerHTML = c.items.some((it) => it.amount && !it.userIds.length) ? '<div class="split-status bad">Her kalem için en az bir kişi seç.</div>' : '';
      return;
    }
    const amount = st.amount || 0;
    const ent = entries();
    const prev = previewShares(amount, st.type, ent);
    for (const m of ms) {
      const c = $(`[data-calc="${m.id}"]`, el);
      const p = prev?.find((x) => x.userId === m.id);
      c.textContent = st.on.has(m.id) && p && amount ? money(p.amount, cur) : '';
    }
    let html = '';
    if (st.type === 'exact' && amount) {
      const left = amount - ent.reduce((a, e) => a + e.value, 0);
      html = left === 0 ? '<div class="split-status ok">✓ Tutarlar tamam</div>' : `<div class="split-status bad">${left > 0 ? `Dağıtılacak ${money(left, cur)} kaldı` : `${money(-left, cur)} fazla girildi`}</div>`;
    } else if (st.type === 'percent') {
      const sum = ent.reduce((a, e) => a + e.value, 0);
      html = Math.abs(sum - 100) < 0.01 ? '<div class="split-status ok">✓ Toplam %100</div>' : `<div class="split-status bad">Toplam %${Math.round(sum * 100) / 100}, %100 olmalı</div>`;
    } else if (st.type === 'shares') {
      html = '<div class="split-status">Örn. biri 2, diğerleri 1 pay: o kişi iki kat öder.</div>';
    } else if (amount && ent.length) {
      html = `<div class="split-status">Kişi başı yaklaşık ${money(Math.round(amount / ent.length), cur)}</div>`;
    }
    $('#ex-status', el).innerHTML = html;
  };

  const drawReceipt = () => {
    if (!$('#ex-receipt', el)) return;
    $('#ex-receipt', el).innerHTML = st.receipt
      ? `<div class="receipt-thumb"><img src="${st.receipt}" alt="Fiş"><button type="button" data-x="rmReceipt" aria-label="Fişi kaldır">✕</button></div>`
      : `<div class="btn-row"><label class="btn plain" style="cursor:pointer">📷 Fotoğraf çek<input type="file" class="ex-file" accept="image/*" capture="environment" hidden></label>
         <label class="btn plain" style="cursor:pointer">🖼️ Galeriden seç<input type="file" class="ex-file" accept="image/*" hidden></label></div>`;
    $$('.ex-file', el).forEach((inp) => inp.addEventListener('change', async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try { st.receipt = await compressImage(f); st.receiptChanged = true; drawReceipt(); } catch { toast('Fotoğraf okunamadı'); }
    }));
  };

  drawPicks();
  drawSplit();
  drawReceipt();
  recompute();
  $('#ex-refund', el)?.addEventListener('change', (e) => { st.refund = e.target.checked; });
  // Şablondan gelen dövizli tutar: güncel kuru getir
  if (!expense && st.cur !== cur) setTimeout(() => $('#ex-cur', el)?.dispatchEvent(new Event('change')), 0);
  // Yeni masrafta kayıtlı şablonlar tek dokunuşla doldurur
  if (!expense && !tmode) {
    api('GET', `/groups/${S.g.id}/templates`).then((d) => {
      const box = $('#ex-tpls', el);
      if (!box || !d.templates.length) return;
      S.templates = d.templates;
      box.innerHTML = `<div class="chips scroll" style="margin-bottom:10px">${d.templates.map((t, i) => `<button type="button" class="pick" data-tpl="${i}">⭐ ${esc(t.name)}${t.amount ? ` · ${esc(money(t.amount, t.currency || cur))}` : ''}</button>`).join('')}</div>`;
    }).catch(() => {});
  }

  $('#ex-amount', el).addEventListener('input', recompute);
  $('#ex-cur', el).addEventListener('change', async (e) => {
    st.cur = e.target.value;
    $('#ex-fx', el).hidden = st.cur === cur;
    $('#ex-fx-from', el).textContent = st.cur;
    if (st.cur !== cur) {
      $('#ex-fx-note', el).textContent = '· kur alınıyor…';
      const r = await fetchRate(st.cur, cur);
      if (r) { st.rate = r; $('#ex-rate', el).value = String(Math.round(r * 10000) / 10000).replace('.', ','); $('#ex-fx-note', el).textContent = '· güncel kur'; }
      else $('#ex-fx-note', el).textContent = '· kuru elle yaz';
    } else st.rate = 1;
    if (st.type === 'items') drawItems();
    recompute();
  });
  $('#ex-rate', el).addEventListener('input', (e) => {
    const r = Number(e.target.value.replace(/\./g, '').replace(',', '.'));
    if (r > 0) { st.rate = r; $('#ex-fx-note', el).textContent = '· elle girildi'; recompute(); }
  });
  $('#ex-desc', el).addEventListener('input', (e) => { st.desc = e.target.value; if (!st.catManual) { st.cat = null; drawPicks(); } });
  $('#ex-split', el).addEventListener('input', (e) => {
    const v = e.target.dataset.val;
    if (v) { st.vals.set(Number(v), e.target.value); drawCalc(); }
    if (e.target.dataset.iname) st.items[Number(e.target.dataset.iname)].name = e.target.value;
    if (e.target.dataset.iamt) {
      st.items[Number(e.target.dataset.iamt)].amt = e.target.value;
      const c = itemsCalc();
      $('#ex-amount', el).value = c.sumOrig ? kurusToInput(c.sumOrig) : '';
      recompute();
    }
  });
  $('#ex-split', el).addEventListener('change', (e) => {
    const id = e.target.dataset.on;
    if (!id) return;
    if (e.target.checked) st.on.add(Number(id)); else st.on.delete(Number(id));
    drawSplit();
  });
  // Şablonu kaydet: yeni şablon, düzenleme ya da masraf ekranından "şablon olarak da kaydet"
  async function saveTemplate(btn) {
    const err = $('#ex-err', el);
    const name = (tmode ? $('#tp-name', el).value : $('#ex-tplname', el).value).trim();
    if (!name) { err.textContent = 'Şablona bir ad ver.'; return; }
    if (st.type === 'items') { err.textContent = 'Kalem kalem masraflar şablon olarak kaydedilemez.'; return; }
    const ent = entries();
    if (!ent.length) { err.textContent = 'En az bir kişi seç.'; return; }
    const body = {
      name, description: st.desc.trim() || name, category: st.cat || guessCat(st.desc || name),
      amount: (st.cur !== cur ? st.orig : st.amount) || null, currency: st.cur, payerId: st.payer,
      splitType: st.type, split: st.type === 'equal' ? ent.map((x) => ({ userId: x.userId })) : ent,
    };
    btn.disabled = true;
    try {
      if (template) await api('PUT', `/templates/${template.id}`, body);
      else await api('POST', `/groups/${S.g.id}/templates`, body);
      err.textContent = '';
      toast(template ? 'Şablon güncellendi ⭐' : `"${name}" şablonu kaydedildi ⭐`);
      if (tmode) { closeSheet(); renderGroup(S.g.id, 'sablonlar'); } else { $('#ex-tplrow', el).hidden = true; btn.disabled = false; }
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
  }

  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-cat],[data-payer],[data-type],[data-x],[data-iuser],[data-irm],[data-tpl]');
    if (!t) return;
    if (t.dataset.tpl) return openExpenseSheet({ prefill: { ...templateToPrefill(S.templates[Number(t.dataset.tpl)]), fromShopping: prefill.fromShopping, reminderId: prefill.reminderId } });
    if (t.dataset.x === 'asTpl') { const row = $('#ex-tplrow', el); row.hidden = !row.hidden; if (!row.hidden) { $('#ex-tplname', el).value = st.desc.trim().slice(0, 40); $('#ex-tplname', el).focus(); } return; }
    if (t.dataset.x === 'saveTpl' || (tmode && t.dataset.x === 'save')) return saveTemplate(t);
    if (t.dataset.iuser) {
      const [i, id] = t.dataset.iuser.split(':').map(Number);
      const on = st.items[i].on;
      if (on.has(id)) on.delete(id); else on.add(id);
      t.classList.toggle('on', on.has(id));
      return recompute();
    }
    if (t.dataset.irm) {
      st.items.splice(Number(t.dataset.irm), 1);
      drawItems();
      const c = itemsCalc();
      $('#ex-amount', el).value = c.sumOrig ? kurusToInput(c.sumOrig) : '';
      return recompute();
    }
    if (t.dataset.x === 'addItem') { st.items.push({ name: '', amt: '', on: allIds() }); drawItems(); $$('[data-iname]', el).at(-1)?.focus(); return; }
    if (t.dataset.x === 'rmReceipt') { st.receipt = null; st.receiptChanged = true; return drawReceipt(); }
    if (t.dataset.cat) { st.cat = t.dataset.cat; st.catManual = true; drawPicks(); return; }
    if (t.dataset.payer) { st.payer = Number(t.dataset.payer); drawPicks(); return; }
    if (t.dataset.type) {
      st.type = t.dataset.type;
      st.vals.clear();
      const on = ms.filter((m) => st.on.has(m.id));
      if (st.type === 'percent' && on.length) {
        const base = Math.floor(10000 / on.length) / 100;
        on.forEach((m, i) => st.vals.set(m.id, String(i === 0 ? Math.round((100 - base * (on.length - 1)) * 100) / 100 : base).replace('.', ',')));
      }
      if (st.type === 'shares') on.forEach((m) => st.vals.set(m.id, '1'));
      if (st.type === 'items' && !st.items.length) {
        const k = parseAmount($('#ex-amount', el).value);
        st.items.push({ name: '', amt: k ? kurusToInput(k) : '', on: new Set(st.on) });
      }
      drawPicks(); drawSplit(); recompute(); return;
    }
    if (t.dataset.x === 'close') return closeSheet();
    if (t.dataset.x === 'save') {
      const err = $('#ex-err', el);
      if (!st.amount || st.amount <= 0) { err.textContent = 'Geçerli bir tutar yaz.'; $('#ex-amount', el).focus(); return; }
      if (!st.desc.trim()) { err.textContent = 'Ne için harcandığını yaz.'; $('#ex-desc', el).focus(); return; }
      let ent = entries();
      let items = null;
      if (st.type === 'items') {
        const c = itemsCalc();
        if (c.items.some((it) => !it.amount)) { err.textContent = 'Her kalemin tutarını yaz ya da boş kalemi sil.'; return; }
        if (c.items.some((it) => !it.userIds.length)) { err.textContent = 'Her kalem için en az bir kişi seç.'; return; }
        items = c.items;
        ent = [...c.per].filter(([, v]) => v > 0).map(([userId, value]) => ({ userId, value }));
      }
      if (!ent.length) { err.textContent = 'En az bir kişi seç.'; return; }
      const payload = {
        amount: st.amount, description: st.desc.trim(), category: st.cat || guessCat(st.desc), payerId: st.payer,
        splitType: st.type === 'items' ? 'exact' : st.type, split: st.type === 'equal' ? ent.map((x) => ({ userId: x.userId })) : ent,
        items,
        ...(st.cur !== cur ? { origCurrency: st.cur, origAmount: st.orig } : {}),
        ...(st.receiptChanged ? { receipt: st.receipt } : {}),
        date: $('#ex-date', el).value || todayISO(), note: $('#ex-note', el).value.trim() || null,
        repeatMonthly: !!$('#ex-repeat', el)?.checked, fromShopping: prefill.fromShopping || [],
        refund: st.refund,
        ...(prefill.reminderId ? { reminderId: prefill.reminderId } : {}),
        ...(prefill.templateId ? { templateId: prefill.templateId } : {}),
      };
      if (st.type === 'exact' && st.cur !== cur && payload.split.length) {
        // Kur yuvarlaması: kişi tutarlarının toplamı çevrilmiş tutara eşit olsun
        const diff = st.amount - payload.split.reduce((a, x) => a + x.value, 0);
        if (Math.abs(diff) <= payload.split.length) payload.split[0].value += diff;
      }
      t.disabled = true;
      try {
        if (expense) await api('PUT', `/expenses/${expense.id}`, payload);
        else await api('POST', `/groups/${S.g.id}/expenses`, payload);
        closeSheet();
        navigator.vibrate?.(18);
        toast(expense ? 'Masraf güncellendi' : `${st.refund ? 'İade ' : ''}${money(st.amount, cur)} eklendi ✓`);
        renderGroup(S.g.id, prefill.reminderId ? 'takvim' : prefill.fromShopping ? 'masraflar' : currentTab());
      } catch (ex) { err.textContent = ex.message; t.disabled = false; }
    }
  });
}
const currentTab = () => location.hash.split('/')[3] || 'masraflar';

async function openExpenseDetail(id) {
  const d = await api('GET', `/expenses/${id}`);
  const e = d.expense;
  const c = CAT[e.category] || CAT.diger;
  const el = sheet(`
    <div class="sheet-head"><div class="badge-ico" style="background:${c.c}22">${c.i}</div><h3>${esc(e.description)}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="card" style="text-align:center"><div class="pop" style="font-size:34px;font-weight:800;letter-spacing:-.6px">${money(e.amount)}</div>
      ${e.origCurrency ? `<div style="font-weight:650;color:var(--ink-2)">${money(e.origAmount, e.origCurrency)} · 1 ${e.origCurrency} = ${(e.amount / e.origAmount).toLocaleString('tr-TR', { maximumFractionDigits: 4 })} ${curSymbol(S.g.currency)}</div>` : ''}
      <div class="muted">${e.refund ? `↩️ İade · ${esc(nameOf(e.payerId))} aldı` : `${esc(nameOf(e.payerId))} ödedi`} · ${fmtDate(e.date)} · ${c.l}${e.recurringId ? ' · 🔁 her ay' : ''}${e.templateId ? ' · ⭐ şablondan' : ''}</div></div>
    ${e.receipt ? `<div class="card"><h2>Fiş</h2><img class="receipt-img" src="${e.receipt}" alt="Fiş fotoğrafı" data-x="zoom"></div>` : ''}
    ${e.items ? `<div class="card"><h2>Kalemler</h2>${e.items.map((it) => `<div class="kv"><span>${esc(it.name || 'Kalem')} <span class="av-stack" style="display:inline-flex;vertical-align:middle;margin-left:6px">${it.userIds.map((id) => av(S.byId.get(id), 'sm')).join('')}</span></span><b>${money(it.amount)}</b></div>`).join('')}</div>` : ''}
    <div class="card"><h2>${e.refund ? 'İadeden düşen paylar' : 'Paylar'} · ${e.items ? 'Kalem kalem' : SPLIT_LABEL[e.splitType]}</h2>
      ${e.shares.map((s) => { const m = S.byId.get(s.userId); return `<div class="kv"><span>${av(m, 'sm')} ${esc(m ? (m.id === S.me.id ? `${m.name} (sen)` : m.name) : 'Eski üye')}</span><b>${money(s.amount)}</b></div>`; }).join('')}
    </div>
    ${e.note ? `<div class="card"><h2>Not</h2><div style="white-space:pre-wrap">${esc(e.note)}</div></div>` : ''}
    <div class="section-title" style="margin-top:6px"><span>Yorumlar</span></div>
    <div id="cm-list">${d.comments.map((cm) => `<div class="comment">${av(cm, 'sm')}<div class="bubble"><b style="font-size:13px">${esc(cm.name)}</b> <small>${ago(cm.at)}</small><div>${esc(cm.text)}</div></div></div>`).join('') || '<p class="muted" style="font-size:14px;margin:0 4px 8px">Henüz yorum yok.</p>'}</div>
    <form class="shop-add" id="cm-form" style="margin-top:8px"><input class="input" name="text" maxlength="300" placeholder="Yorum yaz…" required><button class="btn ghost">Gönder</button></form>
    <div class="btn-row" style="margin-top:6px"><button class="btn plain" data-x="edit">✏️ Düzenle</button><button class="btn danger" data-x="delete">🗑️ Sil</button></div>
    <p class="hint" style="text-align:center">Ekleyen: ${esc(nameOf(e.createdBy))}${e.updatedAt ? ' · düzenlendi' : ''}</p>`);
  $('#cm-form', el).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await api('POST', `/expenses/${e.id}/comments`, { text: ev.target.text.value }); openExpenseDetail(e.id); } catch (err) { toast(err.message); }
  });
  el.addEventListener('click', async (ev) => {
    const x = ev.target.closest('[data-x]')?.dataset.x;
    if (x === 'close') closeSheet();
    if (x === 'zoom') {
      const z = sheet(`<div class="sheet-head"><h3>Fiş</h3><button class="icon-btn" data-z="1" aria-label="Kapat">✕</button></div><img src="${e.receipt}" alt="Fiş" style="width:100%;border-radius:14px">`);
      z.addEventListener('click', (ze) => { if (ze.target.closest('[data-z]')) openExpenseDetail(e.id); });
      return;
    }
    if (x === 'edit') openExpenseSheet({ expense: e });
    if (x === 'delete') {
      if (await confirmBox('Masraf silinsin mi?', `"${e.description}" (${money(e.amount)}) silinecek ve bakiyeler yeniden hesaplanacak.`, 'Sil')) {
        try { await api('DELETE', `/expenses/${e.id}`, {}); toast('Masraf silindi'); renderGroup(S.g.id, currentTab()); } catch (err) { toast(err.message); }
      }
    }
  });
}

/* ---------------- Ödeme (hesaplaşma) ---------------- */
function openSettle({ fromId = S.me.id, toId = null, amount = null, debtCheck = false, planId = null, onDone = null } = {}) {
  const others = S.members;
  toId = toId || others.find((m) => m.id !== fromId)?.id;
  if (!toId) return toast('Önce gruba birini ekle.');
  const st = { fromId, toId, amount };
  const el = sheet(`
    <div class="sheet-head"><h3>${planId ? 'Taksit ödemesi' : debtCheck ? 'Kısmi ya da tam ödeme' : 'Ödeme kaydet'}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    ${debtCheck && amount ? `<p class="hint" style="margin-top:0">Kalan borç ${money(amount)}. Borcun bir kısmını ödeyebilirsin; kalan tutar otomatik hesaplanır.</p>` : ''}
    <div class="field"${debtCheck || planId ? ' hidden' : ''}><label>Ödeyen</label><div class="chips scroll" id="st-from">${others.map((m) => `<button type="button" class="pick" data-from="${m.id}">${esc(m.avatar)} ${esc(m.id === S.me.id ? 'Ben' : m.name)}</button>`).join('')}</div></div>
    <div class="field"${debtCheck || planId ? ' hidden' : ''}><label>Alan</label><div class="chips scroll" id="st-to">${others.map((m) => `<button type="button" class="pick" data-to="${m.id}">${esc(m.avatar)} ${esc(m.id === S.me.id ? 'Ben' : m.name)}</button>`).join('')}</div></div>
    <div class="card" style="padding:10px 16px"><div class="amount-box"><input id="st-amount" inputmode="decimal" placeholder="0" value="${amount ? kurusToInput(amount) : ''}" aria-label="Tutar"><span class="cur">${curSymbol(S.g.currency)}</span></div></div>
    <div id="st-iban"></div>
    <div class="field"><label for="st-note">Not <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label><input class="input" id="st-note" maxlength="200" placeholder="Örn. havale, elden nakit"></div>
    <button class="btn block" data-x="save">✓ Ödendi olarak kaydet</button>
    <p class="hint" style="text-align:center">Kimkime para göndermez. Ödemeyi bankandan ya da elden yap, sonra burada kaydet.</p>
    <p class="err" id="st-err"></p>`);
  const draw = () => {
    $$('#st-from .pick', el).forEach((b) => b.classList.toggle('on', Number(b.dataset.from) === st.fromId));
    $$('#st-to .pick', el).forEach((b) => b.classList.toggle('on', Number(b.dataset.to) === st.toId));
    const to = S.byId.get(st.toId);
    $('#st-iban', el).innerHTML = to?.iban ? `<div class="invite-box" style="margin-bottom:14px"><div style="flex:1;min-width:0"><div class="muted" style="font-size:12px">${esc(to.name)} · IBAN</div><code>${esc(to.iban)}</code></div><button class="btn ghost sm" type="button" data-x="copyIban">Kopyala</button></div>` : '';
  };
  draw();
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-from],[data-to],[data-x]');
    if (!t) return;
    if (t.dataset.from) { st.fromId = Number(t.dataset.from); if (st.toId === st.fromId) st.toId = others.find((m) => m.id !== st.fromId)?.id; draw(); return; }
    if (t.dataset.to) { st.toId = Number(t.dataset.to); if (st.toId === st.fromId) st.fromId = others.find((m) => m.id !== st.toId)?.id; draw(); return; }
    const x = t.dataset.x;
    if (x === 'close') closeSheet();
    if (x === 'copyIban') copy(S.byId.get(st.toId).iban.replace(/\s/g, ''), 'IBAN kopyalandı');
    if (x === 'save') {
      const amt = parseAmount($('#st-amount', el).value);
      if (!amt || amt <= 0) { $('#st-err', el).textContent = 'Geçerli bir tutar yaz.'; return; }
      try {
        await api('POST', `/groups/${S.g.id}/payments`, { fromId: st.fromId, toId: st.toId, amount: amt, note: $('#st-note', el).value.trim() || null, debtCheck, planId });
        closeSheet();
        toast(debtCheck && amount && amt < amount ? `Kısmi ödeme kaydedildi · kalan ${money(amount - amt)}` : 'Ödeme kaydedildi 💸');
        navigator.vibrate?.([15, 40, 15]);
        if (onDone) return onDone();
        await renderGroup(S.g.id, currentTab() === 'masraflar' ? 'masraflar' : 'bakiye');
        if (!S.debts.length) { confetti(); toast('Herkes ödeşti! 🎉'); }
      } catch (err) { $('#st-err', el).textContent = err.message; }
    }
  });
}

/* ---------------- Katılma ---------------- */
async function renderJoin(code) {
  let d;
  try { d = await api('GET', `/invite/${encodeURIComponent(code)}`); } catch (err) {
    root.innerHTML = `<header class="topbar"><a class="icon-btn" href="#/">←</a><h1>Davet</h1></header><div class="card empty"><div class="e">🔗</div><b>Bu link çalışmıyor</b>${esc(err.message)}<div style="margin-top:12px"><a class="btn" href="#/">Ana sayfa</a></div></div>`;
    return;
  }
  if (d.alreadyMember) return go(`#/g/${d.group.id}`);
  let claim = null;
  root.innerHTML = `
  <header class="topbar"><a class="icon-btn" href="#/">←</a><h1>Gruba katıl</h1></header>
  <div class="card" style="text-align:center;padding:26px 16px">
    <div style="font-size:52px">${esc(d.group.emoji)}</div>
    <h2 style="font-size:22px;color:var(--ink);text-transform:none;letter-spacing:-.3px;margin:6px 0">${esc(d.group.name)}</h2>
    <div class="av-stack" style="justify-content:center;margin:8px 0">${d.members.slice(0, 8).map((m) => av(m)).join('')}</div>
    <div class="muted">${d.group.memberCount} kişi seni bekliyor</div>
  </div>
  ${d.guests.length ? `<div class="card"><h2>Sen bunlardan biri misin?</h2>
    <p class="muted" style="margin-top:0;font-size:14px">Grup seni daha önce misafir olarak eklediyse kendini seç. O isimle girilen bütün masraflar senin hesabına geçer.</p>
    <div class="chips" id="claim">${d.guests.map((g) => `<button class="pick" data-claim="${g.id}">👤 ${esc(g.name)}</button>`).join('')}<button class="pick on" data-claim="">Hayır, yeni üyeyim</button></div></div>` : ''}
  <button class="btn block" id="joinBtn">Gruba katıl</button><p class="err" id="joinErr"></p>`;
  $$('[data-claim]').forEach((b) => b.addEventListener('click', () => {
    claim = b.dataset.claim ? Number(b.dataset.claim) : null;
    $$('[data-claim]').forEach((x) => x.classList.toggle('on', x === b));
    $('#joinBtn').textContent = claim ? `"${b.textContent.replace('👤', '').trim()}" olarak katıl` : 'Gruba katıl';
  }));
  $('#joinBtn').addEventListener('click', async () => {
    try {
      const r = await api('POST', `/invite/${encodeURIComponent(code)}/join`, { claimGuestId: claim });
      toast('Gruba katıldın! 🎉');
      go(`#/g/${r.id}`);
    } catch (err) { $('#joinErr').textContent = err.message; }
  });
}

/* ---------------- Profil ---------------- */
function renderProfile() {
  const me = S.me;
  const theme = localStorage.getItem('kk_theme') || 'auto';
  const st = { avatar: me.avatar, color: me.color };
  root.innerHTML = `
  <header class="topbar"><a class="icon-btn" href="#/" aria-label="Geri">←</a><h1>Profilim</h1></header>
  <div class="card" style="text-align:center"><span id="pf-av">${av(me, 'lg')}</span><div style="font-weight:750;font-size:18px;margin-top:8px">${esc(me.name)}</div>${LOCAL ? '' : `<div class="muted" style="font-size:13px">${esc(me.email)}</div>`}</div>
  <div class="card"><h2>Görünüm</h2>
    <div class="avatar-grid" id="pf-avatars">${S.meta.avatars.map((a) => `<button type="button" data-av="${a}" class="${a === me.avatar ? 'on' : ''}">${a}</button>`).join('')}</div>
    <div class="color-row" id="pf-colors" style="margin-top:12px">${S.meta.colors.map((c) => `<button type="button" data-color="${c}" class="${c === me.color ? 'on' : ''}" style="background:${c}" aria-label="Renk ${c}"></button>`).join('')}</div>
  </div>
  <div class="card"><h2>Bilgilerim</h2>
    <div class="field"><label for="pf-name">Adın</label><input class="input" id="pf-name" value="${esc(me.name)}" maxlength="40"></div>
    <div class="field"><label for="pf-iban">IBAN</label><input class="input" id="pf-iban" value="${esc(me.iban || '')}" placeholder="TR00 0000 0000 0000 0000 0000 00" autocomplete="off" style="font-family:ui-monospace,Consolas,monospace">
      <div class="hint">${LOCAL ? 'WhatsApp hatırlatmalarına ve özetlere eklenir, arkadaşların sana kolayca para gönderir.' : 'Sana borcu olanlar tek dokunuşla kopyalayabilsin diye. Sadece grup arkadaşların görür.'}</div></div>
    <button class="btn block" id="pf-save">Kaydet</button><p class="err" id="pf-err"></p>
  </div>
  <div class="card"><h2>Tema</h2><div class="seg" id="pf-theme">${[['auto', 'Otomatik'], ['light', 'Açık'], ['dark', 'Koyu']].map(([k, l]) => `<button type="button" data-theme="${k}" class="${k === theme ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  ${LOCAL ? `<div class="card"><h2>Yedekleme</h2>
    <p class="muted" style="margin-top:0;font-size:14px">Bütün veriler sadece bu telefonda. Telefon değiştirirsen ya da uygulamayı silersen kaybolmasın diye ara sıra yedek al (WhatsApp'ta kendine ya da Drive'a gönderebilirsin).</p>
    <div class="btn-row"><button class="btn" id="pf-backup">📤 Yedeği paylaş</button><label class="btn plain" style="cursor:pointer">📥 Yedekten geri yükle<input type="file" id="pf-restore" accept=".kimkime,.txt,application/octet-stream,text/plain" hidden></label></div>
  </div>
  <div class="card"><h2>Gizlilik</h2><div class="btn-row"><a class="btn plain" href="#/kvkk">📄 Aydınlatma metni</a></div></div>` : `<div class="card"><h2>Şifre değiştir</h2>
    <form id="pf-pw"><div class="field"><input class="input" type="password" name="current" placeholder="Mevcut şifre" autocomplete="current-password" required></div>
    <div class="field"><input class="input" type="password" name="next" placeholder="Yeni şifre (en az 8 karakter)" autocomplete="new-password" minlength="8" required></div>
    <button class="btn ghost block">Şifreyi güncelle</button></form>
  </div>
  <div class="card"><h2>Verilerim (KVKK)</h2>
    <div class="btn-row"><a class="btn plain" href="/api/me/export" download>⬇️ Verilerimi indir</a><a class="btn plain" href="#/kvkk">📄 Aydınlatma metni</a></div>
    <button class="btn danger block" id="pf-delete" style="margin-top:8px">Hesabımı sil</button>
    <div class="hint">Hesabını silmek için bütün gruplarda borç ve alacağının kapanmış olması gerekir. Silince adın ve e-postan kalıcı olarak kaldırılır.</div>
  </div>
  <button class="btn plain block" id="pf-logout">Çıkış yap</button>`}
  <p class="footer-note">Kimkime v1.3${LOCAL ? ' · Android' : ''}</p>`;
  const drawAv = () => { $('#pf-av').innerHTML = av({ ...me, ...st }, 'lg'); };
  $('#pf-avatars').addEventListener('click', (e) => { const b = e.target.closest('[data-av]'); if (!b) return; st.avatar = b.dataset.av; $$('#pf-avatars button').forEach((x) => x.classList.toggle('on', x === b)); drawAv(); });
  $('#pf-colors').addEventListener('click', (e) => { const b = e.target.closest('[data-color]'); if (!b) return; st.color = b.dataset.color; $$('#pf-colors button').forEach((x) => x.classList.toggle('on', x === b)); drawAv(); });
  $('#pf-theme').addEventListener('click', (e) => { const b = e.target.closest('[data-theme]'); if (!b) return; localStorage.setItem('kk_theme', b.dataset.theme); applyTheme(); $$('#pf-theme button').forEach((x) => x.classList.toggle('on', x === b)); });
  $('#pf-save').addEventListener('click', async () => {
    try {
      const r = await api('PATCH', '/me', { name: $('#pf-name').value, iban: $('#pf-iban').value.trim(), avatar: st.avatar, color: st.color });
      S.me = r.user; $('#pf-err').textContent = ''; $('#pf-iban').value = r.user.iban || ''; toast('Kaydedildi ✓');
    } catch (err) { $('#pf-err').textContent = err.message; }
  });
  if (LOCAL) {
    $('#pf-backup').addEventListener('click', async () => {
      try {
        const { data } = await api('GET', '/local/backup');
        await shareFile(`kimkime-yedek-${todayISO()}.kimkime`, 'text/plain', data);
      } catch (err) { toast(err.message); }
    });
    $('#pf-restore').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (!(await confirmBox('Yedek geri yüklensin mi?', 'Bu telefondaki şimdiki bütün veriler, yedekteki verilerle değiştirilecek.', 'Geri yükle'))) { e.target.value = ''; return; }
      try {
        await api('POST', '/local/restore', { data: (await f.text()).trim() });
        S.me = await fetchMe(); toast('Yedek geri yüklendi ✓'); go('#/');
      } catch (err) { toast(err.message); }
      e.target.value = '';
    });
    return;
  }
  $('#pf-pw').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/me/password', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('Şifre güncellendi'); } catch (err) { toast(err.message); }
  });
  $('#pf-logout').addEventListener('click', async () => { await api('POST', '/auth/logout', {}); S.me = false; toast('Çıkış yapıldı'); go('#/'); });
  $('#pf-delete').addEventListener('click', async () => {
    if (!(await confirmBox('Hesabın silinsin mi?', 'Bu işlem geri alınamaz. Bütün gruplardan çıkarılırsın ve kişisel bilgilerin silinir.', 'Hesabımı sil'))) return;
    try { await api('DELETE', '/me', {}); S.me = false; toast('Hesabın silindi'); go('#/'); } catch (err) { toast(err.message); }
  });
}

/* ---------------- KVKK ---------------- */
function renderKvkk() {
  root.innerHTML = `
  <header class="topbar"><a class="icon-btn" href="#/" aria-label="Geri">←</a><h1>Aydınlatma Metni</h1></header>
  <div class="card legal">
    <p>Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında, Kimkime uygulamasında hangi kişisel verilerinin hangi amaçla işlendiğini açıklar.</p>
    ${LOCAL ? '<p><b>Telefon uygulaması:</b> Bu sürümde hesap yoktur ve veriler hiçbir sunucuya gönderilmez. Girdiğin her şey yalnızca bu telefonda saklanır. Uygulamayı silersen veriler de silinir; yedeği sadece sen paylaştığında dışarı çıkar.</p>' : ''}
    <h3>İşlenen veriler</h3>
    <p>Adın, e-posta adresin, şifrenin geri döndürülemez özeti, isteğe bağlı olarak eklediğin IBAN'ın, gruplarda girdiğin masraf, ödeme, yorum ve liste kayıtları ile oturum bilgileri.</p>
    <h3>İşleme amacı ve hukuki sebep</h3>
    <p>Veriler yalnızca hizmetin sunulması için, yani grup masraflarının kaydedilmesi, bölüşülmesi ve grup üyelerine gösterilmesi için işlenir. Hukuki sebep, sözleşmenin kurulması ve ifası (KVKK m.5/2-c) ile açık rızandır.</p>
    <h3>Aktarım</h3>
    <p>Verilerin üçüncü kişilere satılmaz ya da reklam amacıyla kullanılmaz. Masraf ve IBAN bilgilerin yalnızca üyesi olduğun grupların diğer üyelerine gösterilir. WhatsApp ile paylaş düğmeleri, sadece sen dokunduğunda ve senin seçtiğin kişiye metin gönderir.</p>
    <h3>Saklama süresi</h3>
    <p>Veriler hesabın açık olduğu sürece saklanır. Hesabını sildiğinde adın, e-postan, şifren ve IBAN'ın kalıcı olarak silinir. Gruplardaki masraf kayıtları, diğer üyelerin hesaplarının doğru kalması için “Silinmiş kullanıcı” adıyla anonim olarak tutulur.</p>
    <h3>Hakların</h3>
    <p>KVKK'nın 11. maddesi uyarınca verilerinin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini isteme ve itiraz etme hakların vardır. Profil sayfasından verilerini indirebilir, bilgilerini düzeltebilir ve hesabını silebilirsin.</p>
    <p class="muted" style="font-size:13px">Not: Bu metin, uygulamanın geliştirme sürümü içindir. Uygulama herkese açık yayına alınmadan önce veri sorumlusu bilgileri eklenmeli ve metin bir hukukçuya kontrol ettirilmelidir.</p>
  </div>`;
}

/* ---------------- Yardımcılar (v1.2) ---------------- */
// Sayıyı sıfırdan hedefe doğru sayarak gösterir
function countUp(el, cur) {
  const target = Number(el.dataset.count);
  const sign = el.dataset.sign || '';
  if (!target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / 650);
    const v = Math.round(target * (1 - (1 - p) ** 3));
    el.textContent = sign + money(v, cur);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['#5a6fe0', '#23966f', '#e0a36f', '#cf7fa8', '#52adc4', '#dca447'];
  box.innerHTML = Array.from({ length: 70 }, () => {
    const d = 1.6 + Math.random() * 1.4;
    return `<i style="left:${Math.random() * 100}%;background:${colors[Math.floor(Math.random() * colors.length)]};--dx:${Math.round(Math.random() * 160 - 80)}px;--r:${Math.round(Math.random() * 720 - 360)}deg;animation-duration:${d}s;animation-delay:${Math.random() * 0.3}s"></i>`;
  }).join('');
  document.body.append(box);
  setTimeout(() => box.remove(), 3400);
}

// Fiş fotoğrafını küçültüp JPEG'e çevirir (~150-300 KB)
async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    for (const [max, q] of [[1400, 0.72], [1100, 0.6], [900, 0.5]]) {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', q);
      if (data.length < 1400000) return data;
    }
    throw new Error('Fotoğraf çok büyük');
  } finally { URL.revokeObjectURL(url); }
}

// Döviz kuru: ücretsiz, anahtarsız servis; 6 saat önbellekte tutulur
async function fetchRate(from, to) {
  const key = `kk_fx_${from}`;
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    if (c && Date.now() - c.t < 6 * 3600e3 && c.rates[to]) return c.rates[to];
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, { signal: ctrl.signal }).then((x) => x.json());
    if (r.result !== 'success') return null;
    localStorage.setItem(key, JSON.stringify({ t: Date.now(), rates: r.rates }));
    return r.rates[to] || null;
  } catch { return null; }
}

/* ---------------- Tanıtım ---------------- */
function openOnboarding() {
  if ($('.overlay') || !(location.hash === '' || location.hash === '#/')) return;
  const slides = [
    ['🧾', 'Masrafı ekle', 'Kim ödediyse onu seç, nasıl bölüneceğini söyle. Fiş fotoğrafı, döviz ve kalem kalem bölüşme de var.'],
    ['🧮', 'Kim kime borçlu, anında', 'Kimkime borçları sadeleştirir. En az havaleyle herkes ödeşir.'],
    ['💬', 'Hatırlat, ödeş', "Arkadaşına WhatsApp'tan nazikçe hatırlat, IBAN'ı tek dokunuşla kopyala. Herkes ödeşince konfeti! 🎉"],
  ];
  let i = 0;
  const el = sheet('<div id="onb"></div>', { onClose: () => localStorage.setItem('kk_onb', '1') });
  const draw = () => {
    const [e, h, p] = slides[i];
    $('#onb', el).innerHTML = `<div class="onb-slide"><div class="big">${e}</div><h3>${h}</h3><p>${p}</p></div>
      <div class="dots">${slides.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="btn-row"><button class="btn plain" data-o="skip">Geç</button><button class="btn" data-o="next">${i === slides.length - 1 ? 'Başlayalım' : 'İleri'}</button></div>`;
  };
  draw();
  el.addEventListener('click', (e) => {
    const o = e.target.closest('[data-o]')?.dataset.o;
    if (o === 'skip' || (o === 'next' && i === slides.length - 1)) return closeSheet();
    if (o === 'next') { i++; draw(); }
  });
}

/* ---------------- Hızlı masraf (ana sayfadan) ---------------- */
function quickExpense() {
  const groups = S.dash?.groups || [];
  if (!groups.length) return openNewGroup();
  const open = (id) => { closeSheet(); S.after = () => openExpenseSheet(); go(`#/g/${id}`); };
  if (groups.length === 1) return open(groups[0].id);
  const el = sheet(`<div class="sheet-head"><h3>Hangi grup?</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="list">${groups.map((g) => `<button class="item" data-gid="${g.id}"><div class="badge-ico">${esc(g.emoji)}</div><div class="main"><div class="title">${esc(g.name)}</div><div class="sub">${g.memberCount} kişi</div></div><div class="right muted">›</div></button>`).join('')}</div>`);
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-x]')) return closeSheet();
    const b = e.target.closest('[data-gid]');
    if (b) open(Number(b.dataset.gid));
  });
}

/* ---------------- Arkadaşlar ---------------- */
async function renderFriends() {
  root.innerHTML = '<header class="topbar"><a class="icon-btn" href="#/" aria-label="Geri">←</a><h1>Arkadaşlar</h1></header><div class="sk"></div><div class="sk"></div>';
  const d = await api('GET', '/friends');
  S.friends = d.friends;
  const owe = d.friends.reduce((a, f) => a + Math.max(0, -(f.totals.TRY || 0)), 0);
  const owed = d.friends.reduce((a, f) => a + Math.max(0, f.totals.TRY || 0), 0);
  root.innerHTML = `
  <header class="topbar"><a class="icon-btn" href="#/" aria-label="Geri">←</a><h1>Arkadaşlar</h1></header>
  ${d.friends.length ? `
  <div class="stat-grid"><div class="stat"><small>Sana borçlular</small><b class="pos">${money(owed, 'TRY')}</b></div><div class="stat"><small>Senin borcun</small><b class="neg">${money(owe, 'TRY')}</b></div></div>
  <div class="list">${d.friends.map((f, i) => {
    const a = Object.entries(f.totals);
    const first = a[0]?.[1] || 0;
    return `<button class="item" data-act="openFriend" data-i="${i}">${av(f)}
      <div class="main"><div class="title">${esc(f.name)}</div><div class="sub">${f.groups.map((g) => esc(g.emoji)).join(' ')} · ${f.groups.length} ortak grup</div></div>
      <div class="right">${a.length ? `<small class="${first > 0 ? 'pos' : 'neg'}">${first > 0 ? 'sana borçlu' : 'borçlusun'}</small>${a.map(([c, v]) => `<span class="amt ${v > 0 ? 'pos' : 'neg'}">${money(Math.abs(v), c)}</span>`).join('<br>')}` : '<span class="chip">Ödeşildi</span>'}</div></button>`;
  }).join('')}</div>
  <p class="hint" style="text-align:center">Bütün gruplardaki durum kişi kişi toplanır. Borç sadeleştirme açık gruplarda hesaplaşma listesindeki tutarlar esas alınır.</p>`
  : '<div class="card empty"><div class="e">👥</div><b>Henüz arkadaş yok</b>Bir grup kurup arkadaşlarını eklediğinde burada kişi kişi kim kime borçlu görürsün.</div>'}`;
}

function openFriend(f) {
  const a = Object.entries(f.totals);
  const owesMe = a.filter(([, v]) => v > 0);
  const iOwe = a.filter(([, v]) => v < 0);
  const fmt = (list) => list.map(([c, v]) => money(Math.abs(v), c)).join(' + ');
  const el = sheet(`
    <div class="sheet-head">${av(f)}<h3>${esc(f.name)}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="card" style="text-align:center">${a.length
      ? `${owesMe.length ? `<div class="muted">Sana borçlu</div><div class="pos pop" style="font-size:28px;font-weight:800">${fmt(owesMe)}</div>` : ''}${iOwe.length ? `<div class="muted">Senin borcun</div><div class="neg pop" style="font-size:28px;font-weight:800">${fmt(iOwe)}</div>` : ''}`
      : '<div style="font-size:22px;font-weight:800">Ödeşmişsiniz ✨</div>'}</div>
    <div class="section-title"><span>Ortak gruplar</span></div>
    <div class="list">${f.groups.map((g) => `<a class="item" href="#/g/${g.id}/bakiye"><div class="badge-ico">${esc(g.emoji)}</div><div class="main"><div class="title">${esc(g.name)}</div></div>
      <div class="right">${g.amount === 0 ? '<span class="chip">Ödeşildi</span>' : `<span class="amt ${g.amount > 0 ? 'pos' : 'neg'}">${money(Math.abs(g.amount), g.currency)}</span><small class="muted">${g.amount > 0 ? 'sana borçlu' : 'borçlusun'}</small>`}</div></a>`).join('')}</div>
    <div class="btn-row">
      ${owesMe.length ? '<button class="btn wa" data-x="remind">💬 Hatırlat</button>' : ''}
      ${iOwe.length && f.iban ? '<button class="btn plain" data-x="iban">🏦 IBAN kopyala</button>' : ''}
    </div>`);
  el.addEventListener('click', (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'close') closeSheet();
    if (x === 'remind') {
      const where = f.groups.filter((g) => g.amount > 0).map((g) => g.name).join(', ');
      wa(`Selam ${f.name} 👋 Kimkime'ye göre bana toplam ${fmt(owesMe)} borcun görünüyor (${where}).${S.me.iban ? `\nIBAN: ${S.me.iban}\nAlıcı: ${S.me.name}` : ''}\nMüsait olunca gönderirsen sevinirim 🙏`);
    }
    if (x === 'iban') copy(f.iban.replace(/\s/g, ''), 'IBAN kopyalandı');
    if (e.target.closest('a.item')) closeSheet();
  });
}

/* ---------------- Bildirimler ve canlı güncelleme ---------------- */
const seenKey = () => `kk_seen_${S.me?.id}`;
function updateBell() {
  $$('[data-bell]').forEach((b) => { b.textContent = S.unread ? (S.unread > 9 ? '9+' : String(S.unread)) : ''; });
}

async function renderNotifications() {
  root.innerHTML = '<header class="topbar"><a class="icon-btn" href="#/" aria-label="Geri">←</a><h1>Bildirimler</h1></header><div class="sk"></div><div class="sk"></div>';
  const seen = Number(localStorage.getItem(seenKey()) || 0);
  const d = await api('GET', '/notifications?since=0');
  const canAsk = 'Notification' in window && Notification.permission === 'default';
  root.innerHTML = `
  <header class="topbar"><a class="icon-btn" href="#/" aria-label="Geri">←</a><h1>Bildirimler</h1></header>
  ${canAsk ? '<div class="card" style="display:flex;gap:12px;align-items:center"><div style="font-size:28px">🔔</div><div style="flex:1"><b>Telefon bildirimleri</b><div class="muted" style="font-size:13px">Arkadaşların masraf ya da ödeme eklediğinde haber verelim.</div></div><button class="btn sm" data-act="askNotif">Aç</button></div>' : ''}
  ${d.items.length ? `<div class="list">${d.items.map((a) => `
    <a class="item notif ${a.id > seen ? 'unread' : ''}" href="#/g/${a.groupId}/akis">
      <div class="badge-ico" style="font-size:18px">${esc(a.groupEmoji)}</div>
      <div class="main"><div class="title" style="font-weight:500;white-space:normal">${esc(a.text)}</div><div class="sub">${esc(a.groupName)} · ${ago(a.at)}</div></div>
    </a>`).join('')}</div>` : '<div class="card empty"><div class="e">🔕</div><b>Bildirim yok</b>Arkadaşların masraf ya da ödeme eklediğinde burada görünür.</div>'}`;
  localStorage.setItem(seenKey(), String(d.latest));
  S.lastNotified = Math.max(S.lastNotified || 0, d.latest);
  S.unread = 0;
  updateBell();
}

async function poll() {
  if (LOCAL || !S.me || poll.busy) return;
  poll.busy = true;
  try {
    const seen = Number(localStorage.getItem(seenKey()) || 0);
    const r = await fetch(`/api/notifications?since=${seen}`).then((x) => (x.ok ? x.json() : null));
    if (r) {
      if (!seen) {
        localStorage.setItem(seenKey(), String(r.latest));
        S.lastNotified = r.latest;
      } else {
        const last = S.lastNotified || 0;
        const fresh = last ? r.items.filter((i) => i.id > last) : [];
        S.unread = r.items.length;
        S.lastNotified = Math.max(last, seen, ...r.items.map((i) => i.id));
        if (fresh.length) notifyNew(fresh);
      }
      updateBell();
    }
    const onGroup = S.g && location.hash.startsWith(`#/g/${S.g.id}`);
    if (onGroup && !$('.overlay')) {
      const v = await fetch(`/api/groups/${S.g.id}/version`).then((x) => (x.ok ? x.json() : null));
      if (v && S.ver != null && v.v !== S.ver) { S.ver = v.v; await quietly(() => renderGroup(S.g.id, currentTab())); }
    }
  } catch { /* bağlantı yoksa bir sonraki turda yine denenir */ } finally { poll.busy = false; }
}
async function quietly(fn) {
  root.classList.add('no-anim');
  try { await fn(); } finally { setTimeout(() => root.classList.remove('no-anim'), 60); }
}
function notifyNew(items) {
  const text = items.length === 1 ? items[0].text : `${items.length} yeni hareket · ${items[0].text}`;
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
    navigator.serviceWorker.ready.then((reg) => reg.showNotification('Kimkime', { body: text, icon: '/icon.svg', tag: 'kimkime', data: { url: `/#/g/${items[0].groupId}` } })).catch(() => {});
  } else toast(text);
  if (!$('.overlay') && (location.hash === '' || location.hash === '#/')) quietly(renderDashboard);
}
if (!LOCAL) {
  setInterval(poll, 7000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
}

/* =========================================================
   v1.3: Bütçe · Borç detayı ve taksit · Şablonlar · Ödeme takvimi
   ========================================================= */
const catInfo = (c) => (c === '*' ? { i: '💰', l: 'Toplam', c: '#5a6fe0' } : CAT[c] || CAT.diger);
const budgetName = (b) => `${b.category === '*' ? 'Toplam' : catInfo(b.category).l} ${b.period === 'week' ? 'haftalık' : 'aylık'} bütçe`;

// Şablonu masraf ekranının ön doldurmasına çevirir
function templateToPrefill(t) {
  const cur = S.g.currency;
  const foreign = t.currency && t.currency !== cur;
  return {
    templateId: t.id, name: t.name, description: t.description, category: t.category,
    amount: foreign ? null : t.amount, cur: t.currency || cur, orig: foreign ? t.amount : null,
    payer: t.payerId, type: t.splitType, on: t.split.map((e) => e.userId),
    vals: t.splitType === 'equal' ? [] : t.split.map((e) => [e.userId, t.splitType === 'exact' ? kurusToInput(e.value) : String(e.value).replace('.', ',')]),
  };
}

/* ---------------- Grup bütçesi ---------------- */
async function tabBudget(body) {
  const d = await api('GET', `/groups/${S.g.id}/budgets`);
  S.budgets = d.budgets;
  const m = d.month;
  const maxC = Math.max(1, ...m.byCategory.map((c) => c.total));
  body.innerHTML = `
    <div class="section-title" style="margin-top:4px"><span>Bütçeler</span><button class="btn ghost sm" data-act="newBudget">＋ Bütçe ekle</button></div>
    ${d.budgets.length ? `<div class="list">${d.budgets.map((b, i) => {
      const c = catInfo(b.category);
      return `<button class="item budget" data-act="editBudget" data-i="${i}">
        <div class="badge-ico" style="background:${c.c}22">${c.i}</div>
        <div class="main"><div class="title">${esc(c.l)} <span class="chip">${b.period === 'week' ? 'Haftalık' : 'Aylık'}</span></div>
          <div class="meter lv-${b.level}"><i style="width:${Math.min(100, b.percent)}%"></i><u style="left:${b.infoAt}%"></u><u style="left:${b.warnAt}%"></u></div>
          <div class="sub">${money(b.spent)} / ${money(b.limit)} · ${b.over ? `<b class="neg">${money(b.over)} aşıldı</b>` : `kalan ${money(b.remaining)}`}</div></div>
        <div class="right"><span class="amt lvt-${b.level}">%${b.percent}</span>${LEVEL_LABEL[b.level] ? `<small class="lvt-${b.level}">${LEVEL_LABEL[b.level]}</small>` : ''}</div></button>`;
    }).join('')}</div>
    <p class="hint" style="text-align:center">Her masraf bütçeye bir kez sayılır, iadeler düşülür. Eşiklere gelince ve limit dolunca grupta herkese bir kez haber verilir.</p>`
    : `<div class="card empty"><div class="e">📊</div><b>Henüz bütçe yok</b>Aylık ya da haftalık bir limit belirle. Market, fatura, ulaşım gibi kategorilere ayrı limit de koyabilirsin. Limite yaklaşınca herkese haber verilir.
        <div style="margin-top:14px"><button class="btn" data-act="newBudget">Bütçe belirle</button></div></div>`}
    <div class="card"><h2>${fmtMonth(m.from.slice(0, 7))} · kategori dağılımı</h2>
      ${m.byCategory.length ? `${m.byCategory.map((c) => { const k = catInfo(c.category); return `
        <div style="margin:9px 0"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${k.i} ${k.l}</span><b>${money(c.total)} <small class="muted">%${Math.round((c.total * 100) / m.total)}</small></b></div>
        <div class="bal-bar" style="height:7px"><i style="width:${(c.total / maxC) * 100}%;background:${k.c}"></i></div></div>`; }).join('')}
        <div class="kv" style="border-top:1px solid var(--line);margin-top:8px;padding-top:8px"><span>Bu ay toplam</span><b>${money(m.total)}</b></div>`
      : '<p class="muted" style="margin:0;font-size:14px">Bu ay henüz masraf yok.</p>'}
    </div>`;
}

function openBudgetSheet(b = null) {
  const st = { category: b?.category || '*', period: b?.period || 'month' };
  const cats = [['*', catInfo('*')], ...Object.entries(CAT)];
  const el = sheet(`
    <div class="sheet-head"><h3>${b ? esc(budgetName(b)) : 'Yeni bütçe'}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    ${b ? '' : `<div class="field"><label>Ne için?</label><div class="chips" id="bg-cat">${cats.map(([k, c]) => `<button type="button" class="pick" data-cat="${k}">${c.i} ${k === '*' ? 'Toplam (bütün masraflar)' : c.l}</button>`).join('')}</div></div>
    <div class="field"><label>Dönem</label><div class="seg" id="bg-period"><button type="button" data-period="month">Aylık</button><button type="button" data-period="week">Haftalık</button></div></div>`}
    <div class="card" style="padding:10px 16px"><div class="amount-box"><input id="bg-limit" inputmode="decimal" placeholder="Limit" value="${b ? kurusToInput(b.limit) : ''}" aria-label="Limit"><span class="cur">${curSymbol(S.g.currency)}</span></div></div>
    <div class="field"><label>Uyarı eşikleri</label>
      <div class="shop-add" style="margin:0"><span class="thr">ℹ️ Bilgi %</span><input class="input" id="bg-info" inputmode="numeric" value="${b?.infoAt ?? 50}" aria-label="Bilgilendirme eşiği"><span class="thr">⚠️ Uyarı %</span><input class="input" id="bg-warn" inputmode="numeric" value="${b?.warnAt ?? 80}" aria-label="Uyarı eşiği"></div>
      <div class="hint">Limit dolunca (%100) ve aşılınca da ayrıca haber verilir.</div></div>
    <button class="btn block" data-x="save">${b ? 'Kaydet' : 'Bütçeyi belirle'}</button>
    ${b ? '<button class="btn danger block" data-x="delete" style="margin-top:8px">Bütçeyi kaldır</button>' : ''}
    <p class="err" id="bg-err"></p>`);
  const draw = () => {
    $$('#bg-cat .pick', el).forEach((x) => x.classList.toggle('on', x.dataset.cat === st.category));
    $$('#bg-period button', el).forEach((x) => x.classList.toggle('on', x.dataset.period === st.period));
  };
  draw();
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-cat],[data-period],[data-x]');
    if (!t) return;
    if (t.dataset.cat) { st.category = t.dataset.cat; return draw(); }
    if (t.dataset.period) { st.period = t.dataset.period; return draw(); }
    const x = t.dataset.x;
    if (x === 'close') return closeSheet();
    try {
      if (x === 'delete') {
        if (!(await confirmBox('Bütçe kaldırılsın mı?', `${budgetName(b)} silinecek. Masraflar etkilenmez.`, 'Kaldır'))) return;
        await api('DELETE', `/budgets/${b.id}`, {}); toast('Bütçe kaldırıldı'); return renderGroup(S.g.id, 'butce');
      }
      if (x === 'save') {
        const limit = parseAmount($('#bg-limit', el).value);
        if (!limit || limit <= 0) { $('#bg-err', el).textContent = 'Geçerli bir limit yaz.'; return; }
        const body = { limit, infoAt: Number($('#bg-info', el).value), warnAt: Number($('#bg-warn', el).value) };
        if (b) await api('PATCH', `/budgets/${b.id}`, body);
        else await api('POST', `/groups/${S.g.id}/budgets`, { ...body, category: st.category, period: st.period });
        closeSheet(); toast('Bütçe kaydedildi 📊'); renderGroup(S.g.id, 'butce');
      }
    } catch (err) { $('#bg-err', el).textContent = err.message; }
  });
}

/* ---------------- Borç detayı, kısmi ödeme, taksit ---------------- */
async function openDebtDetail(fromId, toId) {
  const d = await api('GET', `/groups/${S.g.id}/debts/${fromId}/${toId}`);
  const p = d.plan;
  const reopen = () => renderGroup(S.g.id, currentTab()).then(() => openDebtDetail(fromId, toId));
  const pct = d.total ? Math.round((d.paid * 100) / d.total) : 0;
  const oldPlans = d.plans.filter((x) => x.status !== 'active');
  const el = sheet(`
    <div class="sheet-head"><div class="who" style="display:flex;align-items:center;gap:6px;flex:1;min-width:0">${av(S.byId.get(fromId), 'sm')}<b>${esc(nameOf(fromId))}</b><span class="arrow">→</span>${av(S.byId.get(toId), 'sm')}<b>${esc(nameOf(toId))}</b></div><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="stat-grid three">
      <div class="stat"><small>Toplam borç</small><b>${money(d.total)}</b></div>
      <div class="stat"><small>Ödenen</small><b class="pos">${money(d.paid)}</b></div>
      <div class="stat"><small>Kalan</small><b class="${d.remaining ? 'neg' : 'pos'}">${money(d.remaining)}</b></div>
    </div>
    ${d.total ? `<div class="meter lv-paid" style="margin:-4px 2px 14px"><i style="width:${pct}%"></i></div>` : ''}
    ${p ? planCard(p) : ''}
    ${d.remaining ? `<div class="btn-row">
        <button class="btn" data-x="pay">💸 ${p ? 'Taksit öde' : 'Ödeme kaydet'}</button>
        ${p ? '' : '<button class="btn plain" data-x="plan">🗓️ Taksitlere böl</button>'}
      </div>
      <p class="hint" style="text-align:center">Borcun bir kısmını ödeyebilirsin. Kalan tutar otomatik hesaplanır, fazla ödeme kabul edilmez.</p>`
    : '<div class="card empty" style="padding:16px"><div class="e">🎉</div><b>Bu borç kapandı</b></div>'}
    <div class="section-title"><span>Ödeme geçmişi</span></div>
    ${d.payments.length ? `<div class="list">${d.payments.map((x) => `
      <div class="item ${x.canceled ? 'canceled' : ''}"><div class="badge-ico">${x.canceled ? '↩️' : x.planId ? '🗓️' : '💸'}</div>
        <div class="main"><div class="title">${money(x.amount)}</div><div class="sub">${fmtDate(x.date)}${x.planId ? ' · taksit' : ''}${x.note ? ` · ${esc(x.note)}` : ''}${x.canceled ? ' · geri alındı' : ''}</div></div>
        <div class="right">${x.canceled ? '' : `<button class="btn plain sm" data-x="undo" data-id="${x.id}" data-amount="${x.amount}">Geri al</button>`}</div></div>`).join('')}</div>`
    : '<p class="muted" style="font-size:14px;margin:0 4px">Henüz ödeme yok.</p>'}
    ${oldPlans.length ? `<p class="hint">Eski planlar: ${oldPlans.map((x) => `${x.installments.length} taksit · ${money(x.total)} (${x.status === 'done' ? 'tamamlandı' : 'iptal'})`).join(', ')}</p>` : ''}`);
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-x]');
    if (!t) return;
    const x = t.dataset.x;
    try {
      if (x === 'close') return closeSheet();
      if (x === 'pay') {
        const next = p?.installments.find((i) => i.remaining > 0);
        return openSettle({ fromId, toId, amount: Math.min(d.remaining, next ? next.remaining : d.remaining), debtCheck: true, planId: p?.id || null, onDone: reopen });
      }
      if (x === 'plan') return openPlanSheet(fromId, toId, d.remaining);
      if (x === 'cancelPlan') {
        if (!(await confirmBox('Taksit planı iptal edilsin mi?', 'Yapılmış ödemeler geçerli kalır, borç değişmez. Sadece ödeme takvimi kaldırılır.', 'Planı iptal et'))) return;
        await api('DELETE', `/plans/${p.id}`, {}); toast('Plan iptal edildi'); return reopen();
      }
      if (x === 'undo') {
        if (!(await confirmBox('Ödeme geri alınsın mı?', `${money(Number(t.dataset.amount))} ödeme iptal edilir. Kayıt geçmişte kalır, borç geri gelir.`, 'Geri al'))) return;
        await api('DELETE', `/payments/${t.dataset.id}`, {}); toast('Ödeme geri alındı'); return reopen();
      }
    } catch (err) { toast(err.message); }
  });
}

function planCard(p) {
  const pct = Math.round((p.paid * 100) / p.total);
  return `<div class="card"><h2>Taksit planı · ${p.installments.length} taksit</h2>
    <div class="kv"><span>Plan tutarı</span><b>${money(p.total)}</b></div>
    <div class="kv"><span>Ödenen / kalan</span><b><span class="pos">${money(p.paid)}</span> / <span class="neg">${money(p.remaining)}</span></b></div>
    <div class="meter lv-paid" style="margin:8px 0 10px"><i style="width:${pct}%"></i></div>
    ${p.installments.map((it) => `<div class="inst">
      <div><b>${it.no}. taksit</b> <small class="muted">· ${fmtDate(it.dueDate)}</small>
        ${it.partial ? `<div class="hint" style="margin:2px 0 0">${money(it.paid)} ödendi · kalan ${money(it.remaining)}</div>` : ''}
        ${it.paidOn ? `<div class="hint" style="margin:2px 0 0">${fmtDate(it.paidOn)} tarihinde ödendi</div>` : ''}</div>
      <div class="right"><b>${money(it.amount)}</b>${statusChip(it.status)}</div></div>`).join('')}
    <button class="btn plain sm" data-x="cancelPlan" style="margin-top:10px">Planı iptal et</button>
  </div>`;
}

function openPlanSheet(fromId, toId, remaining) {
  const st = { count: 3, every: 'month', first: Core.addDays(todayISO(), 7), total: remaining };
  const el = sheet(`
    <div class="sheet-head"><h3>Taksitlere böl</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <p class="hint" style="margin-top:0">${esc(nameOf(fromId))} → ${esc(nameOf(toId))} · kalan borç ${money(remaining)}. Plan yeni borç oluşturmaz, sadece ödeme takvimidir.</p>
    <div class="field"><label for="pl-total">Plana alınacak tutar</label><div class="amount-box"><input id="pl-total" inputmode="decimal" value="${kurusToInput(remaining)}"><span class="cur">${curSymbol(S.g.currency)}</span></div></div>
    <div class="field"><label>Taksit sayısı</label><div class="chips" id="pl-count">${[2, 3, 4, 6, 10, 12].map((n) => `<button type="button" class="pick" data-n="${n}">${n}</button>`).join('')}</div></div>
    <div class="field"><label>Sıklık</label><div class="seg" id="pl-every"><button type="button" data-every="month">Aylık</button><button type="button" data-every="week">Haftalık</button></div></div>
    <div class="field"><label for="pl-first">İlk vade</label><input class="input" type="date" id="pl-first" value="${st.first}"></div>
    <div class="card flat" id="pl-preview" style="padding:6px 14px"></div>
    <button class="btn block" data-x="save">Planı oluştur</button><p class="err" id="pl-err"></p>`);
  const draw = () => {
    $$('#pl-count .pick', el).forEach((b) => b.classList.toggle('on', Number(b.dataset.n) === st.count));
    $$('#pl-every button', el).forEach((b) => b.classList.toggle('on', b.dataset.every === st.every));
    let html = '';
    try {
      // Önizleme sunucuyla aynı çekirdek fonksiyonla hesaplanır
      html = Core.makeInstallments(st.total, st.count, st.first, st.every).map((i) => `<div class="kv"><span>${i.no}. taksit · ${fmtDate(i.dueDate)}</span><b>${money(i.amount)}</b></div>`).join('');
      if (st.total > remaining) html = `<div class="split-status bad">Kalan borçtan (${money(remaining)}) fazla olamaz.</div>`;
    } catch (err) { html = `<div class="split-status bad">${esc(err.message)}</div>`; }
    $('#pl-preview', el).innerHTML = html;
  };
  draw();
  $('#pl-total', el).addEventListener('input', (e) => { st.total = parseAmount(e.target.value) || 0; draw(); });
  $('#pl-first', el).addEventListener('change', (e) => { st.first = e.target.value; draw(); });
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-n],[data-every],[data-x]');
    if (!t) return;
    if (t.dataset.n) { st.count = Number(t.dataset.n); return draw(); }
    if (t.dataset.every) { st.every = t.dataset.every; return draw(); }
    if (t.dataset.x === 'close') return closeSheet();
    if (t.dataset.x === 'save') {
      try {
        await api('POST', `/groups/${S.g.id}/plans`, { fromId, toId, total: st.total, count: st.count, firstDue: st.first, every: st.every });
        toast('Taksit planı hazır 🗓️');
        await renderGroup(S.g.id, currentTab());
        openDebtDetail(fromId, toId);
      } catch (err) { $('#pl-err', el).textContent = err.message; }
    }
  });
}

/* ---------------- Masraf şablonları ---------------- */
async function tabTemplates(body) {
  const d = await api('GET', `/groups/${S.g.id}/templates`);
  S.templates = d.templates;
  const examples = [['Ev kirası', 'kira'], ['Haftalık market', 'market'], ['İnternet', 'fatura'], ['Tatil yakıtı', 'ulasim']];
  body.innerHTML = `
    <div class="section-title" style="margin-top:4px"><span>Masraf şablonları</span><button class="btn ghost sm" data-act="newTemplate">＋ Yeni şablon</button></div>
    ${d.templates.length ? `<div class="list">${d.templates.map((t, i) => {
      const c = CAT[t.category] || CAT.diger;
      const quick = t.amount && (!t.currency || t.currency === S.g.currency);
      return `<div class="item tpl">
        <div class="badge-ico" style="background:${c.c}22">${c.i}</div>
        <div class="main"><div class="title">${esc(t.name)}</div>
          <div class="sub">${SPLIT_LABEL[t.splitType]} · ${t.split.length} kişi${t.payerId ? ` · ${esc(nameOf(t.payerId))} öder` : ''}${t.used ? ` · ${t.used} kez kullanıldı` : ''}</div></div>
        <div class="right"><span class="amt">${t.amount ? money(t.amount, t.currency || S.g.currency) : '<small class="muted">tutar sorulur</small>'}</span>
          <div class="tpl-actions"><button class="btn sm" data-act="useTemplate" data-i="${i}">Kullan</button>${quick ? `<button class="btn ghost sm" data-act="quickTemplate" data-i="${i}" title="Hemen ekle" aria-label="Hemen ekle">⚡</button>` : ''}<button class="btn plain sm" data-act="templateMenu" data-i="${i}" aria-label="Diğer">⋯</button></div></div>
      </div>`;
    }).join('')}</div>
    <p class="hint" style="text-align:center">“Kullan” masraf ekranını doldurur, istersen değiştirip eklersin. ⚡ tek dokunuşla bugünün tarihiyle ekler.</p>`
    : `<div class="card empty"><div class="e">⭐</div><b>Henüz şablon yok</b>Sık eklediğin masrafları (kira, market, internet) şablon yap, her seferinde tek dokunuşla ekle.
        <div class="chips" style="justify-content:center;margin-top:14px">${examples.map(([n, c]) => `<button class="pick" data-act="exampleTemplate" data-name="${n}" data-cat="${c}">${CAT[c].i} ${n}</button>`).join('')}</div></div>`}`;
}

function openTemplateMenu(t) {
  const c = CAT[t.category] || CAT.diger;
  const el = sheet(`
    <div class="sheet-head"><h3>⭐ ${esc(t.name)}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="card"><div class="kv"><span>Açıklama</span><b>${esc(t.description)}</b></div>
      <div class="kv"><span>Kategori</span><b>${c.i} ${c.l}</b></div>
      <div class="kv"><span>Tutar</span><b>${t.amount ? money(t.amount, t.currency || S.g.currency) : 'her seferinde sorulur'}</b></div>
      <div class="kv"><span>Bölüşme</span><b>${SPLIT_LABEL[t.splitType]} · ${t.split.map((e) => esc(nameOf(e.userId))).join(', ')}</b></div></div>
    <div class="btn-row"><button class="btn plain" data-x="edit">✏️ Düzenle</button><button class="btn plain" data-x="copy">📄 Kopyala</button><button class="btn danger" data-x="delete">🗑️ Sil</button></div>`);
  el.addEventListener('click', async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    try {
      if (x === 'close') closeSheet();
      if (x === 'edit') openExpenseSheet({ template: t });
      if (x === 'copy') { await api('POST', `/templates/${t.id}/copy`, {}); closeSheet(); toast('Şablon kopyalandı'); renderGroup(S.g.id, 'sablonlar'); }
      if (x === 'delete' && await confirmBox('Şablon silinsin mi?', `"${t.name}" silinecek. Daha önce eklenen masraflar kalır.`, 'Sil')) {
        await api('DELETE', `/templates/${t.id}`, {}); toast('Şablon silindi'); renderGroup(S.g.id, 'sablonlar');
      }
    } catch (err) { toast(err.message); }
  });
}

/* ---------------- Ödeme takvimi ---------------- */
const DOW = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const monthOf = (iso) => `${iso.slice(0, 7)}-01`;
const isOpen = (e) => e.status !== 'odendi' && e.status !== 'iptal';

function eventRow(e, { showGroup = false } = {}) {
  const cur = e.currency || S.g?.currency;
  const amt = e.kind === 'installment' && e.partial
    ? `<span class="amt">${money(e.remaining, cur)}</span><small class="muted">/ ${money(e.amount, cur)}</small>`
    : e.amount ? `<span class="amt">${money(e.amount, cur)}</span>` : '';
  const who = e.responsibleId && !showGroup ? esc(nameOf(e.responsibleId)) : '';
  return `<button class="item ev" data-act="${showGroup ? 'openUpcoming' : 'openEvent'}" data-key="${esc(e.key)}" data-gid="${e.groupId || ''}">
    <div class="badge-ico">${KIND_ICON[e.kind]}</div>
    <div class="main"><div class="title">${esc(e.title)}</div>
      <div class="sub">${fmtDate(e.date)}${who ? ` · ${who}` : ''}${showGroup ? ` · ${esc(e.groupEmoji)} ${esc(e.groupName)}` : ''}${e.note ? ` · ${esc(e.note)}` : ''}</div></div>
    <div class="right">${amt}${statusChip(e.status)}</div></button>`;
}

async function tabCalendar(body) {
  const today = todayISO();
  const c = S.cal;
  if (!c.cursor || c.gid !== S.g.id) Object.assign(c, { cursor: today, day: today, gid: S.g.id });
  let from;
  let to;
  if (c.view === 'ay') {
    const first = monthOf(c.cursor);
    from = Core.periodRange('week', first).from;
    to = Core.periodRange('week', Core.addDays(Core.addMonths(first, 1, 1), -1)).to;
  } else if (c.view === 'hafta') ({ from, to } = Core.periodRange('week', c.cursor));
  else { from = Core.addDays(today, -365); to = Core.addDays(today, 60); }
  const d = await api('GET', `/groups/${S.g.id}/calendar?from=${from}&to=${to}`);
  S.events = new Map(d.events.map((e) => [e.key, e]));
  const byDay = new Map();
  for (const e of d.events) { if (!byDay.has(e.date)) byDay.set(e.date, []); byDay.get(e.date).push(e); }
  const sum = (list) => list.reduce((a, e) => a + (e.remaining ?? e.amount ?? 0), 0);

  // Bildirim izni: verilmese de takvim ve ana sayfa hatırlatmaları çalışır
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  let notifCard = '';
  const card = (text, act) => `<div class="card" style="display:flex;gap:12px;align-items:center"><div style="font-size:26px">🔔</div><div style="flex:1"><b>Ödeme hatırlatmaları</b><div class="muted" style="font-size:13px">${text}</div></div><button class="btn sm" data-act="${act}">Aç</button></div>`;
  if (LOCAL && LN) {
    const perm = await LN.checkPermissions().catch(() => null);
    if (perm && perm.display !== 'granted') notifCard = card('Vadesi yaklaşan ödemeler için telefon bildirimi al. İzin vermesen de hatırlatmalar burada görünür.', 'askDueNotif');
  } else if (!LOCAL && 'Notification' in window && Notification.permission === 'default') {
    notifCard = card('Vadesi gelen ya da geciken ödemeler için bildirim al.', 'askNotif');
  }

  let view = '';
  if (c.view === 'ay') {
    const first = monthOf(c.cursor);
    const days = [];
    for (let x = from; x <= to; x = Core.addDays(x, 1)) days.push(x);
    const sel = byDay.get(c.day) || [];
    const monthEv = d.events.filter((e) => e.date.slice(0, 7) === first.slice(0, 7));
    view = `
      <div class="cal-nav"><button class="icon-btn" data-act="calMove" data-d="-1" aria-label="Önceki ay">‹</button><b>${fmtMonth(first.slice(0, 7))}</b><button class="icon-btn" data-act="calMove" data-d="1" aria-label="Sonraki ay">›</button></div>
      <div class="cal-grid">${DOW.map((x) => `<div class="dow">${x}</div>`).join('')}
        ${days.map((x) => { const ev = byDay.get(x) || []; return `<button class="cal-day ${x.slice(0, 7) !== first.slice(0, 7) ? 'out' : ''} ${x === today ? 'today' : ''} ${x === c.day ? 'sel' : ''}" data-act="calDay" data-day="${x}" aria-label="${fmtDate(x)}${ev.length ? `, ${ev.length} kayıt` : ''}">
          <span>${Number(x.slice(8))}</span><div class="cal-dots">${ev.slice(0, 4).map((e) => `<i class="dot-${e.status}"></i>`).join('')}</div></button>`; }).join('')}</div>
      <div class="cal-legend">${['gecikmis', 'yaklasiyor', 'bekliyor', 'odendi'].map((k) => `<span><i class="dot-${k}"></i>${STATUS[k]}</span>`).join('')}</div>
      <div class="section-title"><span>${fmtDate(c.day)}${c.day === today ? ' · bugün' : ''}</span></div>
      ${sel.length ? `<div class="list">${sel.map((e) => eventRow(e)).join('')}</div>` : '<p class="muted" style="font-size:14px;margin:0 4px 10px">Bu gün için kayıt yok.</p>'}
      <div class="stat-grid"><div class="stat"><small>Bu ay bekleyen</small><b>${money(sum(monthEv.filter(isOpen)))}</b></div>
        <div class="stat"><small>Gecikmiş</small><b class="${monthEv.some((e) => e.status === 'gecikmis') ? 'neg' : ''}">${monthEv.filter((e) => e.status === 'gecikmis').length} ödeme</b></div></div>`;
  } else if (c.view === 'hafta') {
    const days = [];
    for (let x = from; x <= to; x = Core.addDays(x, 1)) days.push(x);
    view = `
      <div class="cal-nav"><button class="icon-btn" data-act="calMove" data-d="-1" aria-label="Önceki hafta">‹</button><b>${fmtDate(from)} – ${fmtDate(to)}</b><button class="icon-btn" data-act="calMove" data-d="1" aria-label="Sonraki hafta">›</button></div>
      ${days.map((x, i) => { const ev = byDay.get(x) || []; return `<div class="week-day ${x === today ? 'today' : ''}"><div class="wd-head">${DOW[i]} · ${fmtDate(x)}${x === today ? ' · bugün' : ''}</div>
        ${ev.length ? `<div class="list">${ev.map((e) => eventRow(e)).join('')}</div>` : '<div class="wd-empty">—</div>'}</div>`; }).join('')}`;
  } else {
    const open = d.events.filter(isOpen);
    const late = open.filter((e) => e.status === 'gecikmis');
    const week = open.filter((e) => e.status !== 'gecikmis' && e.date <= Core.addDays(today, 7));
    const later = open.filter((e) => e.date > Core.addDays(today, 7));
    const block = (title, list, cls = '') => (list.length ? `<div class="section-title"><span class="${cls}">${title} · ${money(sum(list))}</span></div><div class="list">${list.map((e) => eventRow(e)).join('')}</div>` : '');
    view = open.length ? block('Gecikmiş', late, 'neg') + block('Bu hafta', week) + block('Sonraki 2 ay', later)
      : '<div class="card empty"><div class="e">✅</div><b>Bekleyen ödeme yok</b>Kira, fatura ve taksitler burada vadesine göre listelenir.</div>';
  }

  body.innerHTML = `
    ${notifCard}
    <div class="cal-top"><div class="seg">${[['ay', 'Ay'], ['hafta', 'Hafta'], ['liste', 'Yaklaşanlar']].map(([k, l]) => `<button type="button" data-act="calView" data-v="${k}" class="${c.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <button class="btn ghost sm" data-act="newReminder">＋ Ekle</button></div>
    ${view}
    <p class="hint" style="text-align:center">🔁 Kira, aidat gibi tekrarlayanlar vadesi gelince kendiliğinden masraf olur. Gelecekteki kayıtlar bakiyeye eklenmez.</p>`;
}

function openEvent(e) {
  if (!e) return;
  if (e.kind === 'installment') return openDebtDetail(e.responsibleId, e.toId);
  if (e.kind === 'expense') return openExpenseDetail(e.refId);
  if (e.kind === 'recurring') {
    const el = sheet(`<div class="sheet-head"><h3>🔁 ${esc(e.title)}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
      <div class="card"><div class="kv"><span>Tarih</span><b>${fmtDate(e.date)}</b></div><div class="kv"><span>Tutar</span><b>${money(e.amount)}</b></div>
        <div class="kv"><span>Ödeyecek</span><b>${esc(nameOf(e.responsibleId))}</b></div><div class="kv"><span>Durum</span>${statusChip(e.status)}</div></div>
      <p class="hint">Tekrarlayan masraf. Vadesi gelince masraf olarak kendiliğinden eklenir, ayrıca bir şey yapmana gerek yok.</p>
      <button class="btn plain block" data-x="manage">Tekrarlayan masrafları yönet</button>`);
    el.addEventListener('click', (ev) => { const x = ev.target.closest('[data-x]')?.dataset.x; if (x === 'close') closeSheet(); if (x === 'manage') { closeSheet(); go(`#/g/${S.g.id}/ayarlar`); } });
    return;
  }
  // Elle eklenen hatırlatma / planlanan masraf
  const el = sheet(`<div class="sheet-head"><h3>📅 ${esc(e.title)}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="card"><div class="kv"><span>Son ödeme</span><b>${fmtDate(e.date)}</b></div>
      ${e.amount ? `<div class="kv"><span>Tutar</span><b>${money(e.amount)}</b></div>` : ''}
      <div class="kv"><span>Sorumlu</span><b>${e.responsibleId ? esc(nameOf(e.responsibleId)) : '—'}</b></div>
      <div class="kv"><span>Durum</span>${statusChip(e.status)}</div>
      ${e.note ? `<div style="margin-top:8px;white-space:pre-wrap">${esc(e.note)}</div>` : ''}</div>
    ${isOpen(e) ? `<button class="btn block" data-x="toExpense">🧾 Ödendi, masraf olarak ekle</button>
      <div class="btn-row" style="margin-top:8px"><button class="btn plain" data-x="paid">✓ Sadece ödendi işaretle</button><button class="btn plain" data-x="cancel">İptal et</button></div>`
    : `<div class="btn-row">${e.expenseId ? '<button class="btn plain" data-x="openExp">🧾 Masrafı aç</button>' : '<button class="btn plain" data-x="reopen">↻ Yeniden aç</button>'}</div>`}
    <div class="btn-row" style="margin-top:8px"><button class="btn plain" data-x="edit">✏️ Düzenle</button><button class="btn danger" data-x="delete">🗑️ Sil</button></div>
    <p class="hint">Takvimdeki kayıtlar masrafa çevrilene kadar borçlara eklenmez.</p>`);
  el.addEventListener('click', async (ev) => {
    const x = ev.target.closest('[data-x]')?.dataset.x;
    try {
      if (x === 'close') closeSheet();
      if (x === 'toExpense') openExpenseSheet({ prefill: { description: e.title, amount: e.amount, category: e.category, payer: e.responsibleId || S.me.id, reminderId: e.refId } });
      if (x === 'paid' || x === 'cancel' || x === 'reopen') {
        await api('PATCH', `/reminders/${e.refId}`, { status: { paid: 'odendi', cancel: 'iptal', reopen: 'bekliyor' }[x] });
        closeSheet(); toast({ paid: 'Ödendi olarak işaretlendi', cancel: 'İptal edildi', reopen: 'Yeniden açıldı' }[x]); renderGroup(S.g.id, 'takvim');
      }
      if (x === 'openExp') openExpenseDetail(e.expenseId);
      if (x === 'edit') openReminderSheet(e);
      if (x === 'delete' && await confirmBox('Kayıt silinsin mi?', `"${e.title}" takvimden silinecek.`, 'Sil')) {
        await api('DELETE', `/reminders/${e.refId}`, {}); toast('Silindi'); renderGroup(S.g.id, 'takvim');
      }
    } catch (err) { toast(err.message); }
  });
}

function openReminderSheet(e = null) {
  const st = { resp: e?.responsibleId || null, cat: e?.category || null };
  const el = sheet(`
    <div class="sheet-head"><h3>${e ? 'Kaydı düzenle' : 'Takvime ekle'}</h3><button class="icon-btn" data-x="close" aria-label="Kapat">✕</button></div>
    <div class="field"><label for="rm-title">Ne ödenecek?</label><input class="input" id="rm-title" maxlength="60" value="${esc(e?.title || '')}" placeholder="Örn. Elektrik faturası, aidat, su"></div>
    <div class="card" style="padding:10px 16px"><div class="amount-box"><input id="rm-amount" inputmode="decimal" placeholder="Tutar (isteğe bağlı)" value="${e?.amount ? kurusToInput(e.amount) : ''}" aria-label="Tutar"><span class="cur">${curSymbol(S.g.currency)}</span></div></div>
    <div class="field"><label for="rm-date">Son ödeme tarihi</label><input class="input" type="date" id="rm-date" value="${e?.date || Core.addDays(todayISO(), 3)}"></div>
    <div class="field"><label>Sorumlu</label><div class="chips scroll" id="rm-resp"><button type="button" class="pick" data-resp="">Belli değil</button>${S.members.map((m) => `<button type="button" class="pick" data-resp="${m.id}">${esc(m.avatar)} ${esc(m.id === S.me.id ? 'Ben' : m.name)}</button>`).join('')}</div></div>
    <div class="field"><label>Kategori</label><div class="chips scroll" id="rm-cat">${Object.entries(CAT).map(([k, c]) => `<button type="button" class="pick" data-cat="${k}">${c.i} ${c.l}</button>`).join('')}</div></div>
    <div class="field"><label for="rm-note">Açıklama <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label><input class="input" id="rm-note" maxlength="200" value="${esc(e?.note || '')}" placeholder="Abone no, nereden ödenir…"></div>
    <button class="btn block" data-x="save">${e ? 'Kaydet' : 'Takvime ekle'}</button><p class="err" id="rm-err"></p>`);
  const draw = () => {
    $$('#rm-resp .pick', el).forEach((b) => b.classList.toggle('on', (Number(b.dataset.resp) || null) === st.resp));
    const cat = st.cat || guessCat($('#rm-title', el).value);
    $$('#rm-cat .pick', el).forEach((b) => b.classList.toggle('on', b.dataset.cat === cat));
  };
  draw();
  $('#rm-title', el).addEventListener('input', draw);
  el.addEventListener('click', async (ev) => {
    const t = ev.target.closest('[data-resp],[data-cat],[data-x]');
    if (!t) return;
    if (t.dataset.resp !== undefined) { st.resp = Number(t.dataset.resp) || null; return draw(); }
    if (t.dataset.cat) { st.cat = t.dataset.cat; return draw(); }
    if (t.dataset.x === 'close') return closeSheet();
    if (t.dataset.x === 'save') {
      const raw = $('#rm-amount', el).value.trim();
      const amount = raw ? parseAmount(raw) : null;
      if (raw && !(amount > 0)) { $('#rm-err', el).textContent = 'Tutar anlaşılamadı.'; return; }
      const title = $('#rm-title', el).value;
      const body = { title, amount, dueDate: $('#rm-date', el).value, responsibleId: st.resp, category: st.cat || guessCat(title), note: $('#rm-note', el).value.trim() || null };
      try {
        if (e) await api('PATCH', `/reminders/${e.refId}`, body);
        else await api('POST', `/groups/${S.g.id}/reminders`, body);
        closeSheet(); toast(e ? 'Kaydedildi' : 'Takvime eklendi 📅');
        Object.assign(S.cal, { day: body.dueDate, cursor: body.dueDate });
        renderGroup(S.g.id, 'takvim');
      } catch (err) { $('#rm-err', el).textContent = err.message; }
    }
  });
}

/* ---------------- Ana sayfa: yaklaşan ödemeler + bildirim ---------------- */
async function loadUpcoming() {
  const box = $('#dash-upcoming');
  if (!box) return;
  let u;
  try { u = await api('GET', '/upcoming?days=7'); } catch { return; }
  S.upcoming = new Map(u.events.map((e) => [`${e.groupId}:${e.key}`, e]));
  const list = u.events.slice(0, 4);
  if (list.length && document.body.contains(box)) {
    const late = u.events.filter((e) => e.status === 'gecikmis').length;
    box.innerHTML = `<div class="section-title"><span>Yaklaşan ödemeler${late ? ` · <span class="neg">${late} gecikmiş</span>` : ''}</span></div>
      <div class="list">${list.map((e) => eventRow(e, { showGroup: true })).join('')}</div>`;
  }
  notifyDue(u.events);
}

// Cihaz bildirimi: Android'de yerel bildirim planlanır (sunucu yok), web'de izin varsa günde bir kez gösterilir.
// İzin yoksa hiçbir şey kaybolmaz: ana sayfadaki ve takvimdeki uygulama içi hatırlatmalar çalışmaya devam eder.
async function notifyDue(events) {
  const today = todayISO();
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  if (LOCAL && LN) return scheduleNative(LN, events).catch(() => {});
  if (!('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
  for (const k of Object.keys(localStorage)) if (k.startsWith('kk_due_') && !k.endsWith(today)) localStorage.removeItem(k);
  const fresh = events.filter((e) => (e.status === 'gecikmis' || e.date <= Core.addDays(today, 1)) && !localStorage.getItem(`kk_due_${e.groupId}_${e.key}_${today}`));
  if (!fresh.length) return;
  fresh.forEach((e) => localStorage.setItem(`kk_due_${e.groupId}_${e.key}_${today}`, '1'));
  const e = fresh[0];
  const body = fresh.length === 1 ? `${e.title} · ${e.status === 'gecikmis' ? 'gecikti' : e.date === today ? 'bugün' : 'yarın'}${e.amount ? ` · ${money(e.remaining ?? e.amount, e.currency)}` : ''}` : `${fresh.length} ödeme yaklaşıyor ya da gecikti`;
  navigator.serviceWorker.ready.then((reg) => reg.showNotification('Kimkime · ödeme hatırlatması', { body, icon: '/icon.svg', tag: 'kimkime-due', data: { url: `/#/g/${e.groupId}/takvim` } })).catch(() => {});
}

const hashId = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return (Math.abs(h) % 2000000000) + 1; };
// Telefonda vadeden bir gün önce ve vade günü sabah 9'da bildirim planlanır (her açılışta yeniden kurulur)
async function scheduleNative(LN, events) {
  const perm = await LN.checkPermissions();
  if (perm.display !== 'granted') return;
  const prev = JSON.parse(localStorage.getItem('kk_ln_ids') || '[]');
  if (prev.length) await LN.cancel({ notifications: prev.map((id) => ({ id })) });
  const now = Date.now();
  const list = [];
  for (const e of events) {
    const at = new Date(`${e.date}T09:00:00`);
    const what = `${e.title}${e.amount ? ` · ${money(e.remaining ?? e.amount, e.currency)}` : ''}`;
    for (const [when, word] of [[new Date(at - 86400000), 'Yarın'], [at, 'Bugün']]) {
      if (when > now) list.push({ id: hashId(`${e.groupId}:${e.key}:${word}`), title: 'Kimkime · ödeme hatırlatması', body: `${word}: ${what}`, schedule: { at: when, allowWhileIdle: true }, extra: { url: `#/g/${e.groupId}/takvim` } });
    }
  }
  const take = list.slice(0, 60);
  if (take.length) await LN.schedule({ notifications: take });
  localStorage.setItem('kk_ln_ids', JSON.stringify(take.map((n) => n.id)));
}
if (LOCAL) {
  // Bildirime dokununca ilgili grubun takvimi açılır
  window.Capacitor?.Plugins?.LocalNotifications?.addListener('localNotificationActionPerformed', (a) => {
    const url = a?.notification?.extra?.url;
    if (url) location.hash = url;
  });
}

/* ---------------- Genel eylemler ---------------- */
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { history.replaceState(null, '', `#/g/${S.g.id}/${tab.dataset.tab}`); return renderGroup(S.g.id, tab.dataset.tab); }
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act;
  try {
    switch (act) {
      case 'newGroup': return openNewGroup();
      case 'quickExpense': return quickExpense();
      case 'openFriend': return openFriend(S.friends[Number(t.dataset.i)]);
      case 'askNotif': {
        const p = await Notification.requestPermission();
        toast(p === 'granted' ? 'Bildirimler açık 🔔' : 'Bildirim izni verilmedi');
        if (location.hash.includes('/takvim')) return tabCalendar($('#tabBody'));
        return renderNotifications();
      }
      case 'addExpense': return openExpenseSheet();
      case 'openExpense': return openExpenseDetail(Number(t.dataset.id));
      case 'invite': case 'shareInvite': {
        const link = `${location.origin}/#/katil/${S.g.inviteCode}`;
        if (act === 'invite' && navigator.share) { try { await navigator.share({ title: 'Kimkime', text: `${S.g.name} grubuna katıl:`, url: link }); return; } catch { /* kullanıcı vazgeçti */ } }
        if (act === 'invite') return renderGroup(S.g.id, 'ayarlar');
        return wa(`${S.g.emoji} "${S.g.name}" grubunun masraflarını Kimkime'de tutuyoruz. Katılmak için tıkla:\n${link}`);
      }
      case 'copyInvite': return copy(`${location.origin}/#/katil/${S.g.inviteCode}`, 'Davet linki kopyalandı');
      case 'resetInvite':
        if (await confirmBox('Davet linki yenilensin mi?', 'Eski link artık çalışmaz. Yeni linki arkadaşlarına tekrar göndermen gerekir.', 'Yenile', false)) {
          await api('POST', `/groups/${S.g.id}/invite/reset`, {}); toast('Yeni link hazır'); renderGroup(S.g.id, 'ayarlar');
        }
        return;
      case 'settle': return openSettle();
      case 'settleMine': {
        const mine = S.debts.find((d) => d.fromId === S.me.id) || S.debts.find((d) => d.toId === S.me.id);
        return mine ? openSettle(mine) : openSettle();
      }
      case 'settleDebt': return openSettle(S.debts[Number(t.dataset.i)]);
      case 'remind': return wa(reminderText(S.debts[Number(t.dataset.i)]));
      case 'shareSummary': return wa(summaryText());
      case 'copyIban': return copy(S.byId.get(Number(t.dataset.uid)).iban.replace(/\s/g, ''), 'IBAN kopyalandı');
      case 'openPayment': {
        const from = Number(t.dataset.from); const to = Number(t.dataset.to);
        if (await confirmBox('Ödeme geri alınsın mı?', `${nameOf(from)} → ${nameOf(to)}: ${money(Number(t.dataset.amount))}. Ödeme iptal edilir, kayıt geçmişte kalır ve borç geri gelir.`, 'Geri al')) {
          await api('DELETE', `/payments/${t.dataset.id}`, {}); toast('Ödeme geri alındı'); renderGroup(S.g.id, currentTab());
        }
        return;
      }
      case 'toggleShop': await api('PATCH', `/shopping/${t.dataset.id}`, { done: t.checked }); return tabShopping($('#tabBody'));
      case 'delShop': await api('DELETE', `/shopping/${t.dataset.id}`, {}); return tabShopping($('#tabBody'));
      case 'shopToExpense': {
        const done = $('#tabBody')._done || [];
        const desc = `Market: ${done.map((i) => i.text).join(', ')}`;
        return openExpenseSheet({ prefill: { description: desc.length > 80 ? `${desc.slice(0, 77)}…` : desc, category: 'market', fromShopping: done.map((i) => i.id) } });
      }
      case 'removeGuest':
        if (await confirmBox('Kişi çıkarılsın mı?', `${nameOf(Number(t.dataset.uid))} gruptan çıkarılacak.`, 'Çıkar')) {
          await api('DELETE', `/groups/${S.g.id}/members/${t.dataset.uid}`, {}); toast('Çıkarıldı'); renderGroup(S.g.id, 'ayarlar');
        }
        return;
      // --- v1.3
      case 'debtDetail': { const d = S.debts[Number(t.dataset.i)]; return openDebtDetail(d.fromId, d.toId); }
      case 'newBudget': return openBudgetSheet();
      case 'editBudget': return openBudgetSheet(S.budgets[Number(t.dataset.i)]);
      case 'newTemplate': return openExpenseSheet({ templateMode: true });
      case 'exampleTemplate': return openExpenseSheet({ templateMode: true, prefill: { name: t.dataset.name, description: t.dataset.name, category: t.dataset.cat } });
      case 'useTemplate': return openExpenseSheet({ prefill: templateToPrefill(S.templates[Number(t.dataset.i)]) });
      case 'quickTemplate': {
        const tp = S.templates[Number(t.dataset.i)];
        const r = await api('POST', `/templates/${tp.id}/use`, {});
        navigator.vibrate?.(18);
        toast(`${tp.name}: ${money(r.expense.amount)} eklendi ✓`);
        return renderGroup(S.g.id, 'sablonlar');
      }
      case 'templateMenu': return openTemplateMenu(S.templates[Number(t.dataset.i)]);
      case 'calView': S.cal.view = t.dataset.v; return tabCalendar($('#tabBody'));
      case 'calDay': S.cal.day = t.dataset.day; return tabCalendar($('#tabBody'));
      case 'calMove': {
        const n = Number(t.dataset.d);
        S.cal.cursor = S.cal.view === 'hafta' ? Core.addDays(S.cal.cursor, 7 * n) : Core.addMonths(monthOf(S.cal.cursor), n, 1);
        S.cal.day = S.cal.cursor.slice(0, 7) === todayISO().slice(0, 7) ? todayISO() : S.cal.cursor;
        return tabCalendar($('#tabBody'));
      }
      case 'openEvent': return openEvent(S.events.get(t.dataset.key));
      case 'openUpcoming': return go(`#/g/${t.dataset.gid}/takvim`);
      case 'newReminder': return openReminderSheet();
      case 'askDueNotif': {
        const LN = window.Capacitor?.Plugins?.LocalNotifications;
        const p = await LN.requestPermissions();
        toast(p.display === 'granted' ? 'Ödeme hatırlatmaları açık 🔔' : 'İzin verilmedi. Hatırlatmalar uygulama içinde görünmeye devam eder.');
        if (p.display === 'granted') api('GET', '/upcoming?days=60').then((u) => notifyDue(u.events)).catch(() => {});
        return tabCalendar($('#tabBody'));
      }
      case 'stopRecurring':
        if (await confirmBox('Tekrar durdurulsun mu?', 'Geçmiş masraflar kalır, bundan sonra otomatik eklenmez.', 'Durdur')) {
          await api('DELETE', `/recurring/${t.dataset.id}`, {}); toast('Durduruldu'); renderGroup(S.g.id, 'ayarlar');
        }
        return;
      case 'saveGroup':
        await api('PATCH', `/groups/${S.g.id}`, { name: $('#gs-name').value, emoji: $('#gs-emoji').value.trim() });
        toast('Kaydedildi'); return renderGroup(S.g.id, 'ayarlar');
      case 'shareCsv': {
        const r = await fetch(`/api/groups/${S.g.id}/export.csv`);
        if (!r.ok) throw new Error('Dosya hazırlanamadı.');
        return shareFile(`kimkime-${S.g.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.csv`, 'text/csv', await r.text());
      }
      case 'deleteGroup':
        if (await confirmBox('Grup silinsin mi?', `"${S.g.name}" grubunun bütün masrafları, ödemeleri ve listesi kalıcı olarak silinecek.`, 'Grubu sil')) {
          await api('DELETE', `/groups/${S.g.id}`, {}); toast('Grup silindi'); go('#/');
        }
        return;
      case 'leave':
        if (await confirmBox('Gruptan ayrılmak istiyor musun?', 'Bu grubun masraflarını artık göremezsin.', 'Ayrıl')) {
          await api('DELETE', `/groups/${S.g.id}/members/${S.me.id}`, {}); toast('Gruptan ayrıldın'); go('#/');
        }
        return;
      default:
    }
  } catch (err) { toast(err.message); }
});

if (!LOCAL && 'serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
route();
