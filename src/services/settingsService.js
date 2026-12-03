const { DEFAULT_SETTINGS } = require('../config/raktolink');

function getSetting(db, key) {
  const row = db.prepare('SELECT value FROM system_settings WHERE setting_key = ?').get(key);
  if (!row) return DEFAULT_SETTINGS[key];
  try {
    return JSON.parse(row.value);
  } catch {
    return DEFAULT_SETTINGS[key];
  }
}

function getAllSettings(db) {
  const rows = db.prepare('SELECT setting_key, value, description, updated_at FROM system_settings').all();
  const result = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    try {
      result[r.setting_key] = JSON.parse(r.value);
    } catch {
      // keep default
    }
  }
  return result;
}

module.exports = { getSetting, getAllSettings };
