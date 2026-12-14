// Kimkime telefon modu: sunucu yok. lib/app.js'teki aynı API, telefondaki SQLite veritabanıyla
// tarayıcının içinde çalışır. Uygulama /api isteklerini fetch ile yapar; burada onları yakalarız.
const initSqlJs = require('sql.js/dist/sql-wasm.js');
const sqliteShim = require('node:sqlite');
const { openDb } = require('../lib/db.js');
const { createApp } = require('../lib/app.js');

const DB_KEY = 'kk_local_db';
const TOKEN_KEY = 'kk_local_token';
const COOKIE = 'kk_session';

const b64encode = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

let db;
let app;
let dirty = false;

function save() {
  if (!dirty) return;
  dirty = false;
  try { localStorage.setItem(DB_KEY, b64encode(db.export())); } catch (e) { console.error('Kaydedilemedi', e); }
}

function boot(SQL, bytes) {
  sqliteShim.setup(SQL, bytes, () => { dirty = true; });
  db = openDb(':memory:');
  app = createApp(db);
}

// --- Telefona özel işlemler (giriş yerine tek kullanıcı) ---
function localRoute(method, path, body) {
  if (method === 'POST' && path === '/api/local/setup') {
    const name = String(body?.name || '').trim().slice(0, 40);
    if (!name) return { status: 400, body: { error: 'Adını yazmalısın.' } };
    const info = db.prepare('INSERT INTO users (name, avatar, color) VALUES (?, ?, ?)').run(name, '😎', '#5b7cfa');
    const t = b64encode(crypto.getRandomValues(new Uint8Array(24)));
    db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(t, info.lastInsertRowid);
    localStorage.setItem(TOKEN_KEY, t);
    dirty = true; save();
    return { status: 201, body: { ok: true } };
  }
  if (method === 'GET' && path === '/api/local/backup') {
    save();
    return { status: 200, body: { data: localStorage.getItem(DB_KEY) || b64encode(db.export()) } };
  }
  if (method === 'POST' && path === '/api/local/restore') {
    let bytes;
    try {
      bytes = b64decode(String(body?.data || ''));
      const test = new KK_SQL.Database(bytes);
      const ok = test.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users','groups_','expenses')")[0]?.values.length === 3;
      test.close();
      if (!ok) throw new Error();
    } catch { return { status: 400, body: { error: 'Bu dosya bir Kimkime yedeği değil.' } }; }
    db.close();
    boot(KK_SQL, bytes);
    // Oturumu yedeğin içindeki ilk kullanıcıya bağla
    const u = db.prepare('SELECT id FROM users WHERE is_guest = 0 AND deleted = 0 ORDER BY id LIMIT 1').get();
    if (!u) return { status: 400, body: { error: 'Yedekte kullanıcı bulunamadı.' } };
    const t = b64encode(crypto.getRandomValues(new Uint8Array(24)));
    db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, datetime('now'))").run(t, u.id);
    localStorage.setItem(TOKEN_KEY, t);
    dirty = true; save();
    return { status: 200, body: { ok: true } };
  }
  return null;
}

// Oturum 60 gün sonra düşmesin: her açılışta tazele
function refreshSession() {
  const t = localStorage.getItem(TOKEN_KEY);
  if (t) db.prepare("UPDATE sessions SET created_at = datetime('now') WHERE token = ?").run(t);
}

let KK_SQL;
const ready = (async () => {
  KK_SQL = await initSqlJs({ locateFile: () => 'sql-wasm.wasm' });
  const saved = localStorage.getItem(DB_KEY);
  boot(KK_SQL, saved ? b64decode(saved) : null);
  refreshSession();
  save();
})();

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api')) return realFetch(input, init);
  await ready;
  const method = (init.method || 'GET').toUpperCase();
  const body = init.body ? JSON.parse(init.body) : {};

  let out = localRoute(method, url.pathname, body);
  if (out) {
    return new Response(JSON.stringify(out.body), { status: out.status, headers: { 'content-type': 'application/json' } });
  }
  const token = localStorage.getItem(TOKEN_KEY);
  const req = {
    method,
    path: url.pathname,
    url: url.pathname + url.search,
    query: Object.fromEntries(url.searchParams),
    body,
    headers: { cookie: token ? `${COOKIE}=${encodeURIComponent(token)}` : '', 'content-type': 'application/json' },
    ip: 'telefon',
    is: (t) => t === 'application/json',
  };
  out = app.dispatch(req);
  if (COOKIE in out.cookies) {
    if (out.cookies[COOKIE]) localStorage.setItem(TOKEN_KEY, out.cookies[COOKIE]);
    else localStorage.removeItem(TOKEN_KEY);
  }
  save();
  return new Response(out.statusCode === 204 ? null : out.body, { status: out.statusCode, headers: out.headers });
};

window.KK_LOCAL = true;
