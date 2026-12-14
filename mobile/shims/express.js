// Telefon için küçük bir Express taklidi: lib/app.js'teki rotaları sunucu olmadan, tarayıcının içinde çalıştırır.
// Yalnızca lib/app.js'in kullandığı özellikler var.

function pathRegex(path, end) {
  if (path instanceof RegExp) return { re: path, keys: [] };
  const keys = [];
  const src = path.replace(/\/+$/, '').replace(/\./g, '\\.')
    .replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp(`^${src}${end ? '/?$' : '(?=/|$)'}`), keys };
}

class Router {
  constructor() {
    this.stack = [];
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      this[m] = (path, ...fns) => { this.stack.push({ method: m.toUpperCase(), path, end: true, fns: fns.flat() }); return this; };
    }
  }
  use(path, ...fns) {
    if (typeof path !== 'string') { fns.unshift(path); path = '/'; }
    this.stack.push({ method: null, path, end: false, fns: fns.flat() });
    return this;
  }
  disable() {}
  set() {}

  // Rotaları düz bir listeye açar: [{ method, re, keys, fn }]
  flatten(prefix = '') {
    const out = [];
    for (const L of this.stack) {
      const full = L.path instanceof RegExp ? L.path : (prefix + (L.path === '/' ? '' : L.path)) || '/';
      for (const fn of L.fns) {
        if (fn instanceof Router) { out.push(...fn.flatten(full === '/' ? '' : full)); continue; }
        const { re, keys } = full === '/' && !L.end ? { re: /^/, keys: [] } : pathRegex(full, L.end);
        out.push({ method: L.method, re, keys, fn });
      }
    }
    return out;
  }

  // İsteği çalıştırır, { status, headers, body } döner.
  dispatch(req) {
    const res = makeRes();
    const layers = this.flatten();
    let i = 0;
    const next = (err) => {
      if (res.finished) return;
      while (i < layers.length) {
        const L = layers[i++];
        if (L.method && L.method !== req.method) continue;
        const m = L.re.exec(req.path);
        if (!m) continue;
        const isErrorHandler = L.fn.length === 4;
        if (err ? !isErrorHandler : isErrorHandler) continue;
        req.params = Object.fromEntries(L.keys.map((k, j) => [k, decodeURIComponent(m[j + 1])]));
        try {
          const r = err ? L.fn(err, req, res, next) : L.fn(req, res, next);
          if (r && typeof r.then === 'function') r.catch(next);
        } catch (e) { next(e); }
        return;
      }
      if (!res.finished) {
        res.status(err ? 500 : 404).json({ error: err ? 'Beklenmeyen bir hata oldu.' : 'Bulunamadı.' });
        if (err) console.error(err);
      }
    };
    next();
    return res;
  }
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    finished: false,
    cookies: {},
    status(n) { this.statusCode = n; return this; },
    set(k, v) { this.headers[k.toLowerCase()] = v; return this; },
    json(o) { this.headers['content-type'] = 'application/json; charset=utf-8'; this.body = JSON.stringify(o); this.finished = true; return this; },
    send(s) { if (!this.headers['content-type']) this.headers['content-type'] = 'text/plain; charset=utf-8'; this.body = String(s); this.finished = true; return this; },
    cookie(name, value) { this.cookies[name] = value; return this; },
    clearCookie(name) { this.cookies[name] = null; return this; },
    sendFile() { this.status(404).json({ error: 'Bulunamadı.' }); },
  };
}

function express() { return new Router(); }
express.Router = () => new Router();
express.json = () => (req, res, next) => next();
express.static = () => (req, res, next) => next();

module.exports = express;
