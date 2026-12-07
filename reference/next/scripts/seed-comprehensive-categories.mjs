import Database from 'better-sqlite3';
import { EQUIPMENT_METADATA_TEMPLATES, CONSUMABLE_METADATA_TEMPLATES } from '../src/lib/metadata-fields.js';
import {
  COMPREHENSIVE_EQUIPMENT_CATEGORIES,
  COMPREHENSIVE_CONSUMABLE_CATEGORIES,
} from '../src/lib/comprehensive-categories.js';

const db = new Database('gemi.db');

console.log('Seeding comprehensive categories with families into gemi.db...');

const insertEq = db.prepare(`
  INSERT INTO equipment_categories (
    id, code, name, name_ar, name_fr, family_key, family_ar, family_fr, family_icon, requires_inventory_number, requires_serial_number, metadata_schema
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(code) DO UPDATE SET
    name = excluded.name,
    name_ar = excluded.name_ar,
    name_fr = excluded.name_fr,
    family_key = excluded.family_key,
    family_ar = excluded.family_ar,
    family_fr = excluded.family_fr,
    family_icon = excluded.family_icon,
    requires_inventory_number = excluded.requires_inventory_number,
    requires_serial_number = excluded.requires_serial_number
`);

const insertCons = db.prepare(`
  INSERT INTO consumable_categories (
    id, code, name_ar, name_fr, family_key, family_ar, family_fr, family_icon, description, metadata_schema
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(code) DO UPDATE SET
    name_ar = excluded.name_ar,
    name_fr = excluded.name_fr,
    family_key = excluded.family_key,
    family_ar = excluded.family_ar,
    family_fr = excluded.family_fr,
    family_icon = excluded.family_icon,
    description = excluded.description
`);

db.transaction(() => {
  for (const c of COMPREHENSIVE_EQUIPMENT_CATEGORIES) {
    const metaSchema = JSON.stringify(EQUIPMENT_METADATA_TEMPLATES[c.code] || []);
    insertEq.run(c.id, c.code, c.name_ar, c.name_ar, c.name_fr, c.family_key, c.family_ar, c.family_fr, c.family_icon, c.requires_inventory_number, c.requires_serial_number, metaSchema);
  }
  for (const c of COMPREHENSIVE_CONSUMABLE_CATEGORIES) {
    const metaSchema = JSON.stringify(CONSUMABLE_METADATA_TEMPLATES[c.code] || []);
    insertCons.run(c.id, c.code, c.name_ar, c.name_fr, c.family_key, c.family_ar, c.family_fr, c.family_icon, c.description, metaSchema);
  }
})();

console.log(`Successfully seeded ${COMPREHENSIVE_EQUIPMENT_CATEGORIES.length} equipment categories with families!`);
console.log(`Successfully seeded ${COMPREHENSIVE_CONSUMABLE_CATEGORIES.length} consumable categories with families!`);
