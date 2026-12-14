// v1.3 özellikleri — telefon modu (sunucusuz: Express taklidi + sql.js, Android paketindeki katman)
const test = require('node:test');
const { mobileEnv } = require('./harness');

require('./features.scenarios')(test, () => mobileEnv(), 'telefon');
