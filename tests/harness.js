// Test ortamları: aynı senaryolar iki şekilde çalışır.
//  - web:    gerçek Express sunucusu + node:sqlite, istekler HTTP ile
//  - mobile: telefon uygulamasının katmanı (mobile/shims/express.js + sql.js), sunucu yok
const Module = require('node:module');
const path = require('node:path');

const root = path.join(__dirname, '..');

async function webEnv() {
  const { openDb } = require('../lib/db');
  const { createApp } = require('../lib/app');
  const db = openDb(':memory:');
  const app = createApp(db);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  let n = 0;
  return {
    mode: 'web',
    db,
    close: () => server.close(),
    async user(name) {
      let cookie = '';
      const call = async (method, url, body) => {
        const res = await fetch(base + url, {
          method,
          headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
        const sc = res.headers.get('set-cookie');
        if (sc) cookie = sc.split(';')[0];
        const type = res.headers.get('content-type') || '';
        return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
      };
      n += 1;
      const r = await call('POST', '/api/auth/register', { name, email: `kisi${n}.${Date.now()}@ornek.com`, password: '12345678', kvkk: true });
      if (r.status !== 201) throw new Error(`kayıt olmadı: ${JSON.stringify(r.data)}`);
      call.id = r.data.user.id;
      return call;
    },
  };
}

// Telefon modu: lib/app.js, Android paketindeki gibi Express taklidi ve sql.js ile yüklenir
async function mobileEnv(bytes = null) {
  const alias = {
    express: path.join(root, 'mobile', 'shims', 'express.js'),
    'node:sqlite': path.join(root, 'mobile', 'shims', 'sqlite.js'),
  };
  // Not: "node:" ile başlayan modüller _resolveFilename'e hiç uğramaz, bu yüzden _load seviyesinde yönlendirilir
  const orig = Module._load;
  Module._load = function load(request, ...rest) {
    return orig.call(this, alias[request] || request, ...rest);
  };
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(root, 'lib'))) delete require.cache[k];
  const SQL = await require('sql.js')();
  const shim = require(alias['node:sqlite']);
  shim.setup(SQL, bytes, () => {});
  const { openDb } = require('../lib/db');
  const { createApp } = require('../lib/app');
  const db = openDb(':memory:');
  const app = createApp(db);
  Module._load = orig;
  if (typeof db.export !== 'function') throw new Error('telefon modu sql.js ile açılmadı');
  let n = 0;
  return {
    mode: 'mobile',
    db,
    close: () => {},
    async user(name) {
      // mobile/local.js'teki /api/local/setup ile aynı: hesap yok, yerel kullanıcı + oturum
      n += 1;
      const info = db.prepare('INSERT INTO users (name, avatar, color) VALUES (?, ?, ?)').run(name, '😎', '#5b7cfa');
      const token = `yerel-${n}-${Math.random().toString(36).slice(2)}`;
      db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, info.lastInsertRowid);
      const call = async (method, url, body) => {
        const u = new URL(url, 'http://telefon');
        const out = app.dispatch({
          method,
          path: u.pathname,
          url: u.pathname + u.search,
          query: Object.fromEntries(u.searchParams),
          body: body ? JSON.parse(JSON.stringify(body)) : {},
          headers: { cookie: `kk_session=${encodeURIComponent(token)}`, 'content-type': 'application/json' },
          ip: 'telefon',
          is: (t) => t === 'application/json',
        });
        const type = out.headers['content-type'] || '';
        return { status: out.statusCode, data: type.includes('json') ? JSON.parse(out.body) : out.body };
      };
      call.id = Number(info.lastInsertRowid);
      return call;
    },
  };
}

module.exports = { webEnv, mobileEnv };
