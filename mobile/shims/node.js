// node:crypto, node:path ve node:fs için tarayıcı karşılıkları (lib/ kodunun telefonda çalışması için)

function bytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  b.toString = function toString(enc) {
    if (enc === 'hex') return [...this].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (enc === 'base64url') return btoa(String.fromCharCode(...this)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return Uint8Array.prototype.toString.call(this);
  };
  return b;
}

const notOnPhone = () => { throw Object.assign(new Error('Bu işlem telefonda kullanılmıyor.'), { status: 400 }); };

module.exports = {
  // node:crypto
  randomBytes: bytes,
  scryptSync: notOnPhone,
  timingSafeEqual: notOnPhone,
  // node:path
  join: (...p) => p.join('/'),
  dirname: (p) => p.split('/').slice(0, -1).join('/'),
  // node:fs
  mkdirSync: () => {},
};
