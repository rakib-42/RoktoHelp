const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let dbInstance = null;

function resolveDbPath(customPath) {
  const target = customPath || process.env.DB_PATH || path.join(process.cwd(), 'data', 'raktolink.db');
  if (target !== ':memory:') {
    const dir = path.dirname(target);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return target;
}

function getDb(customPath) {
  if (dbInstance && !customPath) return dbInstance;
  const dbPath = resolveDbPath(customPath);
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schemaSql);
  runMigrations(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

function runMigrations(db) {
  const userCols = db.prepare("PRAGMA table_info('users')").all().map((c) => c.name);
  const addUserCol = (name, def) => {
    if (!userCols.includes(name)) {
      db.exec(`ALTER TABLE users ADD COLUMN ${name} ${def};`);
    }
  };
  addUserCol('is_verified_user', 'INTEGER NOT NULL DEFAULT 0');
  addUserCol('show_phone', 'INTEGER NOT NULL DEFAULT 0');
  addUserCol('show_email', 'INTEGER NOT NULL DEFAULT 0');
  addUserCol('warnings_count', 'INTEGER NOT NULL DEFAULT 0');

  const donorCols = db.prepare("PRAGMA table_info('donors')").all().map((c) => c.name);
  if (!donorCols.includes('manual_location')) {
    db.exec('ALTER TABLE donors ADD COLUMN manual_location TEXT;');
  }

  const hospitalCols = db.prepare("PRAGMA table_info('hospitals')").all().map((c) => c.name);
  if (!hospitalCols.includes('help_desk_phone')) {
    db.exec('ALTER TABLE hospitals ADD COLUMN help_desk_phone TEXT;');
  }
  if (!hospitalCols.includes('blood_bank_phone')) {
    db.exec('ALTER TABLE hospitals ADD COLUMN blood_bank_phone TEXT;');
  }
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

/**
 * Helper to execute an atomic transaction cleanly with node:sqlite.
 */
function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

module.exports = {
  getDb,
  closeDb,
  withTransaction,
};
