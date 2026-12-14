// node:sqlite'ın DatabaseSync arayüzünü sql.js (WebAssembly SQLite) ile taklit eder.
// Veritabanı telefonda tutulur; her değişiklikten sonra kaydedilir (mobile/local.js).

let SQL = null;
let initialBytes = null;
let onChange = () => {};

function setup(sqlModule, bytes, changeCallback) {
  SQL = sqlModule;
  initialBytes = bytes;
  onChange = changeCallback;
}

const clean = (params) => params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : typeof v === 'bigint' ? Number(v) : v));

class DatabaseSync {
  constructor() {
    if (!SQL) throw new Error('SQLite hazır değil.');
    this.db = new SQL.Database(initialBytes || undefined);
  }
  exec(sql) {
    this.db.exec(sql);
    if (!/^\s*(PRAGMA|BEGIN|COMMIT|ROLLBACK|CREATE)/i.test(sql)) onChange();
    if (/^\s*COMMIT/i.test(sql)) onChange();
  }
  prepare(sql) {
    const db = this.db;
    return {
      get(...params) {
        const st = db.prepare(sql);
        try {
          st.bind(clean(params));
          return st.step() ? st.getAsObject() : undefined;
        } finally { st.free(); }
      },
      all(...params) {
        const st = db.prepare(sql);
        try {
          st.bind(clean(params));
          const rows = [];
          while (st.step()) rows.push(st.getAsObject());
          return rows;
        } finally { st.free(); }
      },
      run(...params) {
        const st = db.prepare(sql);
        try {
          st.bind(clean(params));
          st.step();
        } finally { st.free(); }
        const changes = db.getRowsModified();
        const lastInsertRowid = db.exec('SELECT last_insert_rowid() AS id')[0].values[0][0];
        if (changes) onChange();
        return { changes, lastInsertRowid };
      },
    };
  }
  export() { return this.db.export(); }
  close() { this.db.close(); }
}

module.exports = { DatabaseSync, setup };
