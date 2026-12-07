import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = process.env.DATABASE_PATH || path.join(process.cwd(), 'gemi.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

console.log('Seeding demo data into GEMI database...');

// Fetch reference data IDs
const org = db.prepare('SELECT id, unit_name FROM organization_profile LIMIT 1').get();
const units = db.prepare('SELECT id, code, name FROM organizational_units').all();
const warehouses = db.prepare('SELECT id, code, name FROM warehouses').all();
const locations = db.prepare('SELECT id, code, name FROM storage_locations').all();
const categories = db.prepare('SELECT id, code, name FROM equipment_categories').all();
const adminUser = db.prepare("SELECT id FROM users WHERE username = 'admin'").get();

if (!units.length || !categories.length || !locations.length) {
  console.log('Base reference data missing. Please run the server first to initialize.');
  process.exit(1);
}

const rootUnit = units.find(u => u.code === 'ESG-HQ') || units[0];
const subUnit = units.find(u => u.code === 'DIV-INF') || units[0];
const wh = warehouses[0];
const locDesk = locations.find(l => l.code === 'RAY-01') || locations[0];
const locDisp = locations.find(l => l.code === 'RAY-02') || locations[0];
const locSrv = locations.find(l => l.code === 'RAY-03') || locations[0];
const locAtelier = locations.find(l => l.code === 'ATELIER-MAINT') || locations[0];

const catDesk = categories.find(c => c.code === 'PC-DESK') || categories[0];
const catPort = categories.find(c => c.code === 'PC-PORT') || categories[0];
const catSrv = categories.find(c => c.code === 'SERVERS') || categories[0];
const catPrint = categories.find(c => c.code === 'PRINTERS') || categories[0];
const catNet = categories.find(c => c.code === 'NETWORK') || categories[0];
const catUps = categories.find(c => c.code === 'UPS') || categories[0];

// Sample equipments
const sampleEquipments = [
  {
    inv: 'INV-2026-0001',
    name: 'حاسوب مكتبي عالي الأداء HP EliteDesk 800 G6 Core i7 16GB 512GB SSD',
    cat: catDesk.id,
    brand: 'HP',
    model: 'EliteDesk 800 G6',
    sn: 'CZC0489K1L',
    loc: locDesk.id,
    custodian: subUnit.id,
    techState: 'Functional',
    logState: 'InStock',
    notes: 'حصة التجهيز السنوية 2026',
    docNum: '110001'
  },
  {
    inv: 'INV-2026-0002',
    name: 'حاسوب مكتبي عالي الأداء HP EliteDesk 800 G6 Core i7 16GB 512GB SSD',
    cat: catDesk.id,
    brand: 'HP',
    model: 'EliteDesk 800 G6',
    sn: 'CZC0489K2M',
    loc: locDesk.id,
    custodian: rootUnit.id,
    techState: 'Functional',
    logState: 'InService',
    notes: 'موزع بمكتب قائد المدرسة',
    docNum: '110001'
  },
  {
    inv: 'INV-2026-0003',
    name: 'حاسوب محمول عسكري محصن Dell Latitude 5420 Rugged Core i7 32GB',
    cat: catPort.id,
    brand: 'Dell',
    model: 'Latitude 5420 Rugged',
    sn: '8KJ92B3',
    loc: locDesk.id,
    custodian: subUnit.id,
    techState: 'Functional',
    logState: 'InStock',
    notes: 'مخصص للتمارين التكتيكية',
    docNum: '110002'
  },
  {
    inv: 'INV-2026-0004',
    name: 'خادم حوسبة متقدم Dell PowerEdge R750 2x Xeon 128GB RAM 4x2TB NVMe',
    cat: catSrv.id,
    brand: 'Dell',
    model: 'PowerEdge R750',
    sn: 'SRV-DL-9921',
    loc: locSrv.id,
    custodian: subUnit.id,
    techState: 'Functional',
    logState: 'InService',
    notes: 'مركز البيانات الرئيسي للمدرسة',
    docNum: '110003'
  },
  {
    inv: 'INV-2026-0005',
    name: 'طابعة شبكية ليزرية متعددة الوظائف HP LaserJet Enterprise M608dn',
    cat: catPrint.id,
    brand: 'HP',
    model: 'LaserJet Enterprise M608dn',
    sn: 'CNB1982341',
    loc: locAtelier.id,
    custodian: subUnit.id,
    techState: 'UnderRepair',
    logState: 'InInternalRepair',
    notes: 'في ورشة الصيانة لاستبدال وحدة السحب والحرارة',
    docNum: '110004'
  },
  {
    inv: 'INV-2026-0006',
    name: 'موزع شبكة رئيسي Cisco Catalyst 9300 48 Ports Gigabit PoE+',
    cat: catNet.id,
    brand: 'Cisco',
    model: 'Catalyst 9300-48P',
    sn: 'FOC2419S83P',
    loc: locSrv.id,
    custodian: subUnit.id,
    techState: 'Functional',
    logState: 'InService',
    notes: 'ربط الشبكة المحلية الداخلية للمدرجات',
    docNum: '110005'
  },
  {
    inv: 'INV-2026-0007',
    name: 'مزود طاقة احتياطي مركزي APC Smart-UPS RT 5000VA On-Line 230V',
    cat: catUps.id,
    brand: 'APC',
    model: 'Smart-UPS RT 5000VA',
    sn: 'AS0823190823',
    loc: locSrv.id,
    custodian: subUnit.id,
    techState: 'Functional',
    logState: 'InService',
    notes: 'حماية خوادم مركز العمليات',
    docNum: '110005'
  }
];

const seedTx = db.transaction(() => {
  for (const item of sampleEquipments) {
    const existing = db.prepare('SELECT id FROM equipment WHERE inventory_number = ?').get(item.inv);
    if (existing) continue;

    const eqId = `eq-demo-${item.inv.slice(-4)}`;
    const docId = `doc-demo-${item.docNum}`;

    // Create Document if missing
    let doc = db.prepare('SELECT id FROM accounting_documents WHERE number = ?').get(item.docNum);
    if (!doc) {
      db.prepare(`
        INSERT INTO accounting_documents (id, type, number, title, status, executed_at, rule_version)
        VALUES (?, 'C11', ?, 'سند استلام عتاد إعلام آلي خارجي', 'Executed', CURRENT_TIMESTAMP, 'C11-75300-WEB-1.0')
      `).run(docId, item.docNum);
      doc = { id: docId };
    }

    // Insert equipment
    db.prepare(`
      INSERT INTO equipment (
        id, inventory_number, designation, category_id, brand, model, serial_number,
        accounting_unit_id, custodian_unit_id, location_id,
        technical_state, accounting_state, logistic_state, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Registered', ?, ?)
    `).run(
      eqId,
      item.inv,
      item.name,
      item.cat,
      item.brand,
      item.model,
      item.sn,
      rootUnit.id,
      item.custodian,
      item.loc,
      item.techState,
      item.logState,
      item.notes
    );

    // Insert movement
    const movId = `mov-demo-${item.inv.slice(-4)}`;
    db.prepare(`
      INSERT INTO accounting_movements (
        id, document_id, document_number, document_type, equipment_id,
        movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
      ) VALUES (?, ?, ?, 'C11', ?, 'ExternalAssetEntry', 'ExternalInbound', 'C1,C13', ?, ?, 'C11-WEB-1.0', '{}', ?)
    `).run(
      movId,
      doc.id,
      item.docNum,
      eqId,
      adminUser?.id || 'admin-user-id',
      `seed-${item.inv}`,
      JSON.stringify({ state: item.logState })
    );

    // Insert Journal C13
    db.prepare(`
      INSERT INTO journal_c13 (id, movement_id, document_number, direction, equipment_id, details)
      VALUES (?, ?, ?, 'Entrée externe', ?, ?)
    `).run(
      `j13-demo-${item.inv.slice(-4)}`,
      movId,
      item.docNum,
      eqId,
      `استلام وقيد محاسبي للعتاد ${item.inv} - ${item.name}`
    );

    // If equipment is seeded under repair, also seed its official C7 repair order document
    if (item.logState === 'InInternalRepair' || item.logState === 'InExternalRepair') {
      const c7DocId = `doc-demo-70001`;
      const c7DocNum = '70001';
      const c7LineId = `line-demo-70001-1`;
      const c7MovId = `mov-demo-70001`;

      const existingC7 = db.prepare('SELECT id FROM accounting_documents WHERE number = ?').get(c7DocNum);
      if (!existingC7) {
        db.prepare(`
          INSERT INTO accounting_documents (
            id, type, number, title, status, source_unit_id, target_unit_id,
            executed_at, rule_version, notes
          ) VALUES (?, 'C7', ?, 'أمر وسند تصليح عتاد (C7)', 'Executed', ?, ?, CURRENT_TIMESTAMP, 'C7-WEB-1.0', ?)
        `).run(
          c7DocId,
          c7DocNum,
          item.custodian,
          rootUnit.id,
          item.notes || 'إيداع للتصليح والصيانة'
        );

        db.prepare(`
          INSERT INTO accounting_document_lines (
            id, document_id, equipment_id, line_order, article_code,
            nomenclature, material_details, registration_number, serial_number,
            quantity_requested, quantity_delivered, quantity_remaining, quantity_after,
            storage_position, unit_or_service
          ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 1, 1, 0, 1, ?, ?)
        `).run(
          c7LineId,
          c7DocId,
          eqId,
          catPrint?.code || 'PRINTERS',
          item.name,
          `${item.brand} - ${item.model} - ${item.sn}`,
          item.inv,
          item.sn,
          locAtelier.id,
          subUnit.name
        );

        db.prepare(`
          INSERT INTO accounting_movements (
            id, document_id, document_number, document_type, equipment_id,
            movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
          ) VALUES (?, ?, ?, 'C7', ?, 'RepairSent', 'Internal', 'C1,Audit', ?, ?, 'C7-WEB-1.0', ?, ?)
        `).run(
          c7MovId,
          c7DocId,
          c7DocNum,
          eqId,
          adminUser?.id || 'admin-user-id',
          `seed-c7-${item.inv}`,
          JSON.stringify({ state: 'InService' }),
          JSON.stringify({ state: item.logState })
        );

        db.prepare(`
          INSERT INTO journal_c13 (id, movement_id, document_number, direction, equipment_id, details)
          VALUES (?, ?, ?, 'خروج مؤقت للتصليح (C7)', ?, ?)
        `).run(
          `j13-demo-c7-${item.inv.slice(-4)}`,
          c7MovId,
          c7DocNum,
          eqId,
          `إيداع العتاد ${item.inv} (${item.name}) في ورشة الصيانة: ${item.notes || 'إيداع للتصليح والصيانة'}`
        );
      }
    }
  }
});

seedTx();
console.log('Demo seed completed successfully!');
db.close();
