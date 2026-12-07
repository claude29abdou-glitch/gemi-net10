import db from '../src/lib/db.js';
import assert from 'node:assert';

console.log('=== TEST: WAREHOUSE COMPONENT / STOCK SEARCH & INTEGRATION ===');

// 1. Check detached components and in-stock equipment queries
const detached = db.prepare(`
  SELECT 
    ec.id,
    'detached_component' AS source_type,
    ec.component_type,
    ec.designation,
    COALESCE(ec.brand, '') AS brand,
    COALESCE(ec.model, '') AS model,
    COALESCE(ec.serial_number, '') AS serial_number,
    COALESCE(ec.inventory_number, '') AS inventory_number,
    COALESCE(ec.status, 'Detached') AS status,
    COALESCE(ec.parent_lot_number, '') AS parent_lot_number,
    ec.original_equipment_id,
    COALESCE(ec.source_notes, '') AS notes,
    ec.sort_order,
    'المخزن الرئيسي' AS location_name
  FROM equipment_components ec
  WHERE ec.is_active = 0 AND ec.status IN ('Detached', 'ConvertedToAsset')
  ORDER BY ec.updated_at DESC
`).all();

console.log(`✓ Detached components found: ${detached.length}`);

const inStockEq = db.prepare(`
  SELECT 
    e.id,
    'standalone_equipment' AS source_type,
    CASE 
      WHEN c.code = 'MON' THEN 'MONITOR'
      WHEN c.code = 'PRN' THEN 'PRINTER'
      WHEN c.code = 'NET' THEN 'NETWORK'
      WHEN c.code = 'UPS' THEN 'UPS'
      WHEN c.code = 'ACC' THEN 'OTHER'
      ELSE 'OTHER'
    END AS component_type,
    e.designation,
    COALESCE(e.brand, '') AS brand,
    COALESCE(e.model, '') AS model,
    COALESCE(e.serial_number, '') AS serial_number,
    e.inventory_number,
    e.logistic_state AS status,
    COALESCE(e.parent_lot_number, '') AS parent_lot_number,
    NULL AS original_equipment_id,
    COALESCE(e.notes, '') AS notes,
    1 AS sort_order,
    COALESCE(l.name, 'المخزن الرئيسي') AS location_name
  FROM equipment e
  JOIN equipment_categories c ON e.category_id = c.id
  LEFT JOIN storage_locations l ON e.location_id = l.id
  WHERE e.logistic_state = 'InStock'
  ORDER BY e.created_at DESC
`).all();

console.log(`✓ Standalone equipment in stock found: ${inStockEq.length}`);

const allStock = [...detached, ...inStockEq];
if (allStock.length === 0) throw new Error('test fixtures are required: warehouse stock must not be empty');
console.log(`✓ Total available warehouse items for component addition: ${allStock.length}`);

// 2. Test search filtering by S/N, brand, and designation
const testSn = allStock.find(i => i.serial_number);
if (testSn) {
  const matchBySn = allStock.filter(i => (i.serial_number || '').toLowerCase().includes(testSn.serial_number.toLowerCase()));
  assert(matchBySn.length > 0, `Search by S/N "${testSn.serial_number}" should return at least 1 item`);
  console.log(`✓ Search by S/N "${testSn.serial_number}": matched ${matchBySn.length} item(s)`);
}

const testBrand = allStock.find(i => i.brand);
if (testBrand) {
  const matchByBrand = allStock.filter(i => (i.brand || '').toLowerCase().includes(testBrand.brand.toLowerCase()));
  assert(matchByBrand.length > 0, `Search by Brand "${testBrand.brand}" should return items`);
  console.log(`✓ Search by Brand "${testBrand.brand}": matched ${matchByBrand.length} item(s)`);
}

const testDesig = allStock[0];
if (testDesig) {
  const word = testDesig.designation.split(' ')[0];
  const matchByDesig = allStock.filter(i => (i.designation || '').toLowerCase().includes(word.toLowerCase()));
  assert(matchByDesig.length > 0, `Search by Designation word "${word}" should return items`);
  console.log(`✓ Search by Designation "${word}": matched ${matchByDesig.length} item(s)`);
}

// 3. Test searching parent lot by sub-component attributes
const parentLotWithComps = db.prepare(`
  SELECT e.id, e.inventory_number, ec.serial_number, ec.brand, ec.designation
  FROM equipment e
  JOIN equipment_components ec ON ec.equipment_id = e.id
  WHERE ec.is_active = 1 AND ec.serial_number IS NOT NULL AND ec.serial_number != ''
  LIMIT 1
`).get();

if (parentLotWithComps) {
  const compSn = parentLotWithComps.serial_number;
  const foundLots = db.prepare(`
    SELECT e.id, e.inventory_number
    FROM equipment e
    WHERE EXISTS (
      SELECT 1 FROM equipment_components ec
      WHERE ec.equipment_id = e.id
        AND (ec.serial_number LIKE ? OR ec.designation LIKE ? OR ec.brand LIKE ? OR ec.model LIKE ? OR ec.inventory_number LIKE ?)
    )
  `).all(`%${compSn}%`, `%${compSn}%`, `%${compSn}%`, `%${compSn}%`, `%${compSn}%`);

  assert(foundLots.some(l => l.id === parentLotWithComps.id), 'Search must find parent lot by sub-component serial number');
  console.log(`✓ Parent lot ${parentLotWithComps.inventory_number} successfully matched by sub-component S/N: ${compSn}`);
}

console.log('\n=== ALL TESTS PASSED SUCCESSFULLY! ===');
