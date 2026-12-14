const path = require('node:path');
const os = require('node:os');
const { openDb } = require('./lib/db');
const { createApp } = require('./lib/app');

const PORT = Number(process.env.PORT) || 3200;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'kimkime.db');

const db = openDb(DB_FILE);
const app = createApp(db, {
  secureCookies: process.env.SECURE_COOKIES === '1',
  trustProxy: process.env.TRUST_PROXY === '1',
});

app.listen(PORT, () => {
  console.log(`\n  Kimkime çalışıyor:  http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) console.log(`  Aynı Wi-Fi'deki telefondan:  http://${n.address}:${PORT}`);
    }
  }
  console.log('');
});
