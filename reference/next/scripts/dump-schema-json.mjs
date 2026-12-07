import Database from 'better-sqlite3';
import fs from 'fs';

const db = new Database('gemi.db');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(t => t.name);

const tableDefs = {};
for (const t of tables) {
  const cols = db.prepare(`PRAGMA table_info("${t}")`).all();
  const fks = db.prepare(`PRAGMA foreign_key_list("${t}")`).all();
  tableDefs[t] = { cols, fks };
}

fs.writeFileSync('scripts/tables_dump.json', JSON.stringify(tableDefs, null, 2), 'utf8');
console.log('Exported table definitions to scripts/tables_dump.json');
