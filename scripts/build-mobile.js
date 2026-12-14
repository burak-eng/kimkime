// Telefon uygulamasının web dosyalarını mobile-dist/ klasörüne hazırlar.
// public/ aynen kopyalanır, üstüne sunucusuz çalışma katmanı (local.js) ve SQLite (wasm) eklenir.
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const out = path.join(root, 'mobile-dist');
const shim = (f) => path.join(root, 'mobile', 'shims', f);

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true });
fs.rmSync(path.join(out, 'sw.js'), { force: true });
fs.copyFileSync(path.join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'), path.join(out, 'sql-wasm.wasm'));

esbuild.buildSync({
  entryPoints: [path.join(root, 'mobile', 'local.js')],
  outfile: path.join(out, 'local.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome90',
  minify: true,
  legalComments: 'none',
  define: { __dirname: '"/"', 'process.env.NODE_ENV': '"production"' },
  alias: {
    express: shim('express.js'),
    'node:sqlite': shim('sqlite.js'),
    'node:crypto': shim('node.js'),
    'node:path': shim('node.js'),
    'node:fs': shim('node.js'),
    crypto: shim('node.js'),
    path: shim('node.js'),
    fs: shim('node.js'),
  },
  logLevel: 'warning',
});

const indexFile = path.join(out, 'index.html');
const html = fs.readFileSync(indexFile, 'utf8')
  .replace('<link rel="manifest" href="/manifest.json">\n', '')
  .replace('<script src="/app.js" defer></script>', '<script src="/local.js"></script>\n  <script src="/app.js" defer></script>');
fs.writeFileSync(indexFile, html);

const kb = (f) => `${Math.round(fs.statSync(path.join(out, f)).size / 1024)} KB`;
console.log(`mobile-dist hazır: local.js ${kb('local.js')}, sql-wasm.wasm ${kb('sql-wasm.wasm')}`);
