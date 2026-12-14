// v1.3 özellikleri — web modu (Express sunucusu + node:sqlite)
const test = require('node:test');
const { webEnv } = require('./harness');

require('./features.scenarios')(test, webEnv, 'web');
