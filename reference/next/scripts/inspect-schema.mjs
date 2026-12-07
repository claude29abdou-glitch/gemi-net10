import Database from 'better-sqlite3';

const db = new Database('gemi.db');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(t => t.name);

console.log(`Found ${tables.length} tables:`);
for (const table of tables) {
  const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
  const count = db.prepare(`SELECT COUNT(*) as count FROM "${table}"`).get().count;
  console.log(`- ${table} (${cols.length} cols, ${count} rows)`);
}
