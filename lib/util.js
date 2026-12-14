const crypto = require('node:crypto');
const core = require('../public/shared/core.js');

// ---------- Şifre (yalnızca sunucu) ----------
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

module.exports = {
  normalizeIban: core.normalizeIban,
  isValidTrIban: core.isValidTrIban,
  formatIban: core.formatIban,
  guessCategory: core.guessCategory,
  CATEGORIES: core.CATEGORIES,
  todayISO: core.todayISO,
  nextMonthly: core.nextMonthly,
  isISODate: core.isISODate,
  hashPassword, verifyPassword, token, inviteCode,
};
