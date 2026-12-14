const crypto = require('node:crypto');

// ---------- IBAN ----------
function normalizeIban(s) {
  return String(s || '').replace(/\s+/g, '').toUpperCase();
}

// Türkiye IBAN'ı: TR + 24 hane, mod-97 kontrolü.
function isValidTrIban(raw) {
  const iban = normalizeIban(raw);
  if (!/^TR\d{24}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

function formatIban(raw) {
  return normalizeIban(raw).replace(/(.{4})/g, '$1 ').trim();
}

// ---------- Şifre ----------
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  const h = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === h.length && crypto.timingSafeEqual(h, expected);
}

function token(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

// Davet kodu: karışan harfler (0/O, 1/I) yok.
function inviteCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (const b of crypto.randomBytes(8)) s += abc[b % abc.length];
  return s;
}

// ---------- Kategori tahmini ----------
const CATEGORY_WORDS = {
  market: ['market', 'migros', 'bim', 'a101', 'şok', 'sok', 'carrefour', 'file', 'bakkal', 'manav', 'kasap', 'pazar', 'ekmek', 'süt', 'yumurta'],
  kira: ['kira', 'depozito', 'emlak'],
  fatura: ['fatura', 'elektrik', 'su faturası', 'doğalgaz', 'dogalgaz', 'internet', 'wifi', 'telefon', 'aidat', 'gaz'],
  yemek: ['yemek', 'restoran', 'lokanta', 'pizza', 'döner', 'doner', 'burger', 'kahve', 'cafe', 'kafe', 'çay', 'yemeksepeti', 'getir', 'trendyol yemek', 'kahvaltı', 'tatlı', 'balık', 'kumpir', 'lahmacun', 'pide'],
  ulasim: ['taksi', 'benzin', 'akaryakıt', 'mazot', 'otobüs', 'otobus', 'metro', 'izmirim', 'istanbulkart', 'uber', 'bitaksi', 'otopark', 'köprü', 'otoyol', 'hgs', 'feribot', 'bilet', 'tren'],
  eglence: ['sinema', 'konser', 'bar', 'netflix', 'spotify', 'youtube', 'disney', 'oyun', 'bowling', 'tiyatro', 'parti', 'maç', 'mac'],
  tatil: ['otel', 'uçak', 'ucak', 'tatil', 'airbnb', 'pansiyon', 'kamp', 'tur'],
  ev: ['temizlik', 'deterjan', 'ikea', 'koçtaş', 'koctas', 'mobilya', 'tamir', 'tadilat', 'çamaşır', 'kağıt havlu', 'peçete', 'tuvalet kağıdı'],
  saglik: ['eczane', 'ilaç', 'ilac', 'doktor', 'hastane', 'diş'],
};

function guessCategory(text) {
  const t = String(text || '').toLocaleLowerCase('tr-TR');
  for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
    if (words.some((w) => t.includes(w))) return cat;
  }
  return 'diger';
}

const CATEGORIES = ['market', 'kira', 'fatura', 'yemek', 'ulasim', 'eglence', 'tatil', 'ev', 'saglik', 'diger'];

// ---------- Tarih ----------
function todayISO(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

// Bir sonraki ayın aynı günü; ay kısaysa ayın son günü.
function nextMonthly(iso, dayOfMonth) {
  const [y, m] = iso.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const d = Math.min(dayOfMonth, last);
  return `${ny}-${String(nm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

module.exports = {
  normalizeIban, isValidTrIban, formatIban,
  hashPassword, verifyPassword, token, inviteCode,
  guessCategory, CATEGORIES, todayISO, nextMonthly, isISODate,
};
