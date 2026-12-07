import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    // Entry C11 of each equipment: its first non-cancelled C11 (by document date), for the
    // « N° C11 » / « Date C11 » report columns.
    const entryC11Columns = `
        (SELECT d.number FROM accounting_document_lines dl JOIN accounting_documents d ON d.id = dl.document_id
          WHERE dl.equipment_id = e.id AND d.type = 'C11' AND d.status <> 'Cancelled'
          ORDER BY d.issued_at, d.created_at LIMIT 1) AS c11_number,
        (SELECT d.issued_at FROM accounting_document_lines dl JOIN accounting_documents d ON d.id = dl.document_id
          WHERE dl.equipment_id = e.id AND d.type = 'C11' AND d.status <> 'Cancelled'
          ORDER BY d.issued_at, d.created_at LIMIT 1) AS c11_date,`;

    // 1. Magasin Equipment (InStock)
    const magasinEquipment = db.prepare(`
      SELECT 
        e.*,
        c.name as category_name,
        COALESCE(c.name_fr, c.name) as category_name_fr,
        COALESCE(c.name_ar, c.name) as category_name_ar,
        c.code as category_code,
        ${entryC11Columns}
        l.name as location_name,
        COALESCE(l.name_ar, l.name, w.name_ar, w.name) as location_name_ar,
        COALESCE(l.name_fr, w.name_fr) as location_name_fr,
        w.name as warehouse_name,
        COALESCE(w.name_ar, w.name) as warehouse_name_ar,
        COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) as warehouse_name_fr,
        au.name as accounting_unit_name,
        au.name_fr as accounting_unit_name_fr,
        cu.name as custodian_unit_name,
        cu.name_fr as custodian_unit_name_fr,
        (SELECT COUNT(*) FROM equipment_components ec WHERE ec.equipment_id = e.id AND ec.is_active = 1) as component_count,
        COALESCE((
          SELECT json_group_array(json_object(
            'id', ec.id,
            'component_type', ec.component_type,
            'category_id', ec.category_id,
            'category_code', (SELECT c.code FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name', (SELECT c.name FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_fr', (SELECT COALESCE(c.name_fr, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_ar', (SELECT COALESCE(c.name_ar, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'designation', ec.designation,
            'brand', COALESCE(ec.brand, ''),
            'model', COALESCE(ec.model, ''),
            'inventory_number', COALESCE(NULLIF(ec.inventory_number, ''), e.inventory_number || '/' || printf('%02d', COALESCE(NULLIF(ec.sort_order, 0), 1))),
            'serial_number', COALESCE(ec.serial_number, ''),
            'quantity', COALESCE(ec.quantity, 1),
            'notes', COALESCE(ec.notes, ''),
            'sort_order', ec.sort_order,
            'status', COALESCE(ec.status, 'InLot'),
            'original_equipment_id', ec.original_equipment_id,
            'parent_lot_number', COALESCE(ec.parent_lot_number, e.inventory_number),
            'source_notes', COALESCE(ec.source_notes, '')
          ))
          FROM equipment_components ec
          WHERE (ec.equipment_id = e.id OR ec.original_equipment_id = e.id) AND ec.is_active = 1
          ORDER BY ec.sort_order, ec.created_at
        ), '[]') as components_json,
        COALESCE((
          SELECT json_group_array(json_object(
            'id', ec.id,
            'component_type', ec.component_type,
            'category_id', ec.category_id,
            'category_code', (SELECT c.code FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name', (SELECT c.name FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_fr', (SELECT COALESCE(c.name_fr, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_ar', (SELECT COALESCE(c.name_ar, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'designation', ec.designation,
            'brand', COALESCE(ec.brand, ''),
            'model', COALESCE(ec.model, ''),
            'inventory_number', COALESCE(NULLIF(ec.inventory_number, ''), e.inventory_number || '/' || printf('%02d', COALESCE(NULLIF(ec.sort_order, 0), 1))),
            'serial_number', COALESCE(ec.serial_number, ''),
            'quantity', COALESCE(ec.quantity, 1),
            'notes', COALESCE(ec.notes, ''),
            'sort_order', ec.sort_order,
            'is_active', ec.is_active,
            'status', COALESCE(ec.status, 'InLot'),
            'original_equipment_id', ec.original_equipment_id,
            'parent_lot_number', COALESCE(ec.parent_lot_number, e.inventory_number),
            'source_notes', COALESCE(ec.source_notes, ''),
            'detached_at', ec.detached_at,
            'c12_document_id', ec.c12_document_id,
            'standalone_equipment_id', (
              SELECT seq.id FROM equipment seq 
              WHERE seq.parent_lot_number = e.inventory_number 
                AND (seq.serial_number = ec.serial_number OR ec.source_notes LIKE '%' || seq.inventory_number || '%')
              ORDER BY seq.created_at DESC LIMIT 1
            ),
            'standalone_logistic_state', (
              SELECT seq.logistic_state FROM equipment seq 
              WHERE seq.parent_lot_number = e.inventory_number 
                AND (seq.serial_number = ec.serial_number OR ec.source_notes LIKE '%' || seq.inventory_number || '%')
              ORDER BY seq.created_at DESC LIMIT 1
            ),
            'standalone_inventory_number', (
              SELECT seq.inventory_number FROM equipment seq 
              WHERE seq.parent_lot_number = e.inventory_number 
                AND (seq.serial_number = ec.serial_number OR ec.source_notes LIKE '%' || seq.inventory_number || '%')
              ORDER BY seq.created_at DESC LIMIT 1
            )
          ))
          FROM equipment_components ec
          WHERE ec.equipment_id = e.id OR ec.original_equipment_id = e.id
          ORDER BY ec.sort_order, ec.created_at
        ), '[]') as all_components_json
      FROM equipment e
      JOIN equipment_categories c ON e.category_id = c.id
      LEFT JOIN storage_locations l ON e.location_id = l.id
      LEFT JOIN warehouses w ON l.warehouse_id = w.id
      LEFT JOIN organizational_units au ON e.accounting_unit_id = au.id
      LEFT JOIN organizational_units cu ON e.custodian_unit_id = cu.id
      WHERE e.logistic_state = 'InStock'
      ORDER BY e.created_at DESC
    `).all();

    // Include registered articles with zero stock so the inventory remains complete.
    const magasinConsumables = db.prepare(`
      SELECT 
        c.*,
        COALESCE(cat.name_fr, cat.name_ar) as category_name,
        cat.name_ar as category_name_ar,
        w.name as warehouse_name,
        COALESCE(w.name_ar, w.name) as warehouse_name_ar,
        COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) as warehouse_name_fr
      FROM consumables c
      LEFT JOIN consumable_categories cat ON c.category_id = cat.id
      LEFT JOIN warehouses w ON c.warehouse_id = w.id
      WHERE c.is_active = 1
      ORDER BY c.designation ASC
    `).all();

    // 3. Distributed Equipment (Deployed / InService)
    const distributedEquipment = db.prepare(`
      SELECT 
        e.*,
        c.name as category_name,
        COALESCE(c.name_fr, c.name) as category_name_fr,
        COALESCE(c.name_ar, c.name) as category_name_ar,
        c.code as category_code,
        ${entryC11Columns}
        au.name as accounting_unit_name,
        au.name_fr as accounting_unit_name_fr,
        cu.name as custodian_unit_name,
        cu.name_fr as custodian_unit_name_fr,
        p.last_name,
        p.first_name,
        p.full_name_ar as holder_name_ar,
        TRIM(COALESCE(p.last_name, '') || ' ' || COALESCE(p.first_name, '')) as holder_name_fr,
        pr.label_ar as holder_rank_ar,
        pr.label_fr as holder_rank_fr,
        ppos.label_ar as holder_position_ar,
        ppos.label_fr as holder_position_fr,
        ea.effective_from as assigned_at,
        mc.deposited_at as maintenance_at,
        mc.fault_description as maintenance_fault,
        mc.external_service as external_service,
        mu.name as maintenance_unit_name,
        mu.name_fr as maintenance_unit_name_fr,
        (
          SELECT d.number 
          FROM accounting_documents d 
          JOIN accounting_document_lines l ON l.document_id = d.id 
          WHERE l.equipment_id = e.id AND d.type = 'C12' 
          ORDER BY d.created_at DESC LIMIT 1
        ) as c12_number,
        (
          SELECT d.issued_at
          FROM accounting_documents d
          JOIN accounting_document_lines l ON l.document_id = d.id
          WHERE l.equipment_id = e.id AND d.type = 'C12'
          ORDER BY d.created_at DESC LIMIT 1
        ) as c12_date,
        (SELECT COUNT(*) FROM equipment_components ec WHERE ec.equipment_id = e.id AND ec.is_active = 1) as component_count,
        COALESCE((
          SELECT json_group_array(json_object(
            'id', ec.id,
            'component_type', ec.component_type,
            'category_id', ec.category_id,
            'category_code', (SELECT c.code FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name', (SELECT c.name FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_fr', (SELECT COALESCE(c.name_fr, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_ar', (SELECT COALESCE(c.name_ar, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'designation', ec.designation,
            'brand', COALESCE(ec.brand, ''),
            'model', COALESCE(ec.model, ''),
            'inventory_number', COALESCE(NULLIF(ec.inventory_number, ''), e.inventory_number || '/' || printf('%02d', COALESCE(NULLIF(ec.sort_order, 0), 1))),
            'serial_number', COALESCE(ec.serial_number, ''),
            'quantity', COALESCE(ec.quantity, 1),
            'notes', COALESCE(ec.notes, ''),
            'sort_order', ec.sort_order,
            'status', COALESCE(ec.status, 'InLot'),
            'original_equipment_id', ec.original_equipment_id,
            'parent_lot_number', COALESCE(ec.parent_lot_number, e.inventory_number),
            'source_notes', COALESCE(ec.source_notes, '')
          ))
          FROM equipment_components ec
          WHERE (ec.equipment_id = e.id OR ec.original_equipment_id = e.id) AND ec.is_active = 1
          ORDER BY ec.sort_order, ec.created_at
        ), '[]') as components_json,
        COALESCE((
          SELECT json_group_array(json_object(
            'id', ec.id,
            'component_type', ec.component_type,
            'category_id', ec.category_id,
            'category_code', (SELECT c.code FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name', (SELECT c.name FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_fr', (SELECT COALESCE(c.name_fr, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'category_name_ar', (SELECT COALESCE(c.name_ar, c.name) FROM equipment_categories c WHERE c.id = ec.category_id),
            'designation', ec.designation,
            'brand', COALESCE(ec.brand, ''),
            'model', COALESCE(ec.model, ''),
            'inventory_number', COALESCE(NULLIF(ec.inventory_number, ''), e.inventory_number || '/' || printf('%02d', COALESCE(NULLIF(ec.sort_order, 0), 1))),
            'serial_number', COALESCE(ec.serial_number, ''),
            'quantity', COALESCE(ec.quantity, 1),
            'notes', COALESCE(ec.notes, ''),
            'sort_order', ec.sort_order,
            'is_active', ec.is_active,
            'status', COALESCE(ec.status, 'InLot'),
            'original_equipment_id', ec.original_equipment_id,
            'parent_lot_number', COALESCE(ec.parent_lot_number, e.inventory_number),
            'source_notes', COALESCE(ec.source_notes, ''),
            'detached_at', ec.detached_at,
            'c12_document_id', ec.c12_document_id,
            'standalone_equipment_id', (
              SELECT seq.id FROM equipment seq 
              WHERE seq.parent_lot_number = e.inventory_number 
                AND (seq.serial_number = ec.serial_number OR ec.source_notes LIKE '%' || seq.inventory_number || '%')
              ORDER BY seq.created_at DESC LIMIT 1
            ),
            'standalone_logistic_state', (
              SELECT seq.logistic_state FROM equipment seq 
              WHERE seq.parent_lot_number = e.inventory_number 
                AND (seq.serial_number = ec.serial_number OR ec.source_notes LIKE '%' || seq.inventory_number || '%')
              ORDER BY seq.created_at DESC LIMIT 1
            ),
            'standalone_inventory_number', (
              SELECT seq.inventory_number FROM equipment seq 
              WHERE seq.parent_lot_number = e.inventory_number 
                AND (seq.serial_number = ec.serial_number OR ec.source_notes LIKE '%' || seq.inventory_number || '%')
              ORDER BY seq.created_at DESC LIMIT 1
            )
          ))
          FROM equipment_components ec
          WHERE ec.equipment_id = e.id OR ec.original_equipment_id = e.id
          ORDER BY ec.sort_order, ec.created_at
        ), '[]') as all_components_json
      FROM equipment e
      JOIN equipment_categories c ON e.category_id = c.id
      LEFT JOIN organizational_units au ON e.accounting_unit_id = au.id
      LEFT JOIN organizational_units cu ON e.custodian_unit_id = cu.id
      LEFT JOIN equipment_assignments ea ON ea.equipment_id = e.id AND ea.effective_to IS NULL
      LEFT JOIN maintenance_cases mc ON mc.id = (
        SELECT recent.id FROM maintenance_cases recent
        WHERE recent.equipment_id = e.id AND recent.status IN ('Internal', 'External')
        ORDER BY recent.created_at DESC LIMIT 1
      )
      LEFT JOIN organizational_units mu ON mu.id = mc.maintenance_unit_id
      LEFT JOIN personnel p ON ea.personnel_id = p.id
      LEFT JOIN ranks pr ON p.rank_id = pr.id
      LEFT JOIN positions ppos ON p.position_id = ppos.id
      WHERE e.logistic_state IN ('Deployed', 'InService', 'InInternalRepair', 'InExternalRepair')
      ORDER BY ea.effective_from DESC, e.updated_at DESC
    `).all();
    const maintenanceEquipment = {
      internal: distributedEquipment.filter((row) => row.logistic_state === 'InInternalRepair'),
      external: distributedEquipment.filter((row) => row.logistic_state === 'InExternalRepair'),
    };
    const activeDistributedEquipment = distributedEquipment.filter((row) => ['Deployed', 'InService'].includes(row.logistic_state));

    // 4. Distributed Consumables (Movements)
    const distributedConsumables = db.prepare(`
      SELECT 
        m.*,
        c.code as consumable_code,
        c.designation as consumable_designation,
        c.unit_of_measure,
        COALESCE(cat.name_fr, cat.name_ar) as category_name,
        cat.name_ar as category_name_ar,
        d.number as c12_number,
        d.issued_at as document_date,
        p.last_name,
        p.first_name,
        p.full_name_ar as beneficiary_full_name_ar,
        TRIM(COALESCE(p.last_name, '') || ' ' || COALESCE(p.first_name, '')) as beneficiary_full_name_fr,
        pr.label_ar as beneficiary_rank_ar,
        pr.label_fr as beneficiary_rank_fr,
        ppos.label_ar as beneficiary_position_ar,
        ppos.label_fr as beneficiary_position_fr,
        u.name as unit_name,
        u.name_fr as unit_name_fr,
        w.name as warehouse_name,
        COALESCE(w.name_ar, w.name) as warehouse_name_ar,
        COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) as warehouse_name_fr
      FROM consumable_movements m
      JOIN consumables c ON m.consumable_id = c.id
      LEFT JOIN warehouses w ON c.warehouse_id = w.id
      LEFT JOIN consumable_categories cat ON c.category_id = cat.id
      LEFT JOIN accounting_documents d ON m.document_id = d.id
      LEFT JOIN personnel p ON p.id = COALESCE(m.personnel_id, d.personnel_id)
      LEFT JOIN ranks pr ON p.rank_id = pr.id
      LEFT JOIN positions ppos ON p.position_id = ppos.id
      LEFT JOIN organizational_units u ON u.id = COALESCE(m.organizational_unit_id, d.target_unit_id)
      WHERE m.movement_type = 'DISTRIBUTION'
      ORDER BY m.occurred_at DESC
    `).all(); // No LIMIT: the distributed-consumables situation must be complete (filters are applied client-side).

    // Historical stock entries. Unlike the current magasin/deployed views,
    // these lists deliberately include equipment that has since moved or been
    // reformed, so an annual acquisition report remains stable over time.
    const acquiredEquipment = db.prepare(`
      SELECT e.*,
        ${entryC11Columns}
        cat.name AS category_name,
        COALESCE(cat.name_fr, cat.name) AS category_name_fr,
        COALESCE(cat.name_ar, cat.name) AS category_name_ar,
        l.name AS location_name,
        COALESCE(l.name_ar, l.name, w.name_ar, w.name) AS location_name_ar,
        COALESCE(l.name_fr, l.name, w.name_fr, w.name) AS location_name_fr,
        w.name AS warehouse_name,
        COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
        COALESCE(w.name_fr, w.name) AS warehouse_name_fr,
        COALESCE(NULLIF(aoe.received_at, ''), NULLIF(e.acquisition_date, ''),
          (SELECT am.occurred_at FROM accounting_movements am
           WHERE am.equipment_id = e.id AND am.movement_type IN ('ExternalAssetEntry', 'ACQUISITION')
           ORDER BY am.occurred_at, am.created_at LIMIT 1), e.created_at) AS entry_date,
        COALESCE(NULLIF(ao.exit_voucher_number, ''), NULLIF(ao.reference_number, ''),
          (SELECT am.document_number FROM accounting_movements am
           WHERE am.equipment_id = e.id AND am.movement_type IN ('ExternalAssetEntry', 'ACQUISITION')
           ORDER BY am.occurred_at, am.created_at LIMIT 1), '') AS entry_reference,
        COALESCE(NULLIF(ao.supplier_name, ''), '') AS entry_supplier
      FROM equipment e
      LEFT JOIN equipment_categories cat ON cat.id = e.category_id
      LEFT JOIN storage_locations l ON l.id = e.location_id
      LEFT JOIN warehouses w ON w.id = l.warehouse_id
      LEFT JOIN acquisition_order_equipment aoe ON aoe.equipment_id = e.id
      LEFT JOIN acquisition_orders ao ON ao.id = aoe.order_id
      ORDER BY entry_date DESC, e.inventory_number
    `).all();

    const acquiredConsumables = db.prepare(`
      SELECT m.id AS movement_id, m.consumable_id, m.quantity, m.occurred_at AS entry_date,
        COALESCE(NULLIF(m.reference_number, ''), d.number, '') AS entry_reference,
        m.notes, c.code, c.designation, c.unit_of_measure,
        COALESCE(cat.name_fr, cat.name_ar) AS category_name,
        cat.name_ar AS category_name_ar,
        w.name AS warehouse_name,
        COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
        COALESCE(w.name_fr, w.name) AS warehouse_name_fr
      FROM consumable_movements m
      JOIN consumables c ON c.id = m.consumable_id
      LEFT JOIN consumable_categories cat ON cat.id = c.category_id
      LEFT JOIN warehouses w ON w.id = c.warehouse_id
      LEFT JOIN accounting_documents d ON d.id = m.document_id
      WHERE m.movement_type IN ('ACQUISITION', 'RECEIPT') AND m.quantity > 0
      ORDER BY m.occurred_at DESC, m.created_at DESC
    `).all();

    const formalReforms = db.prepare(`
      SELECT l.id, l.equipment_id,
        COALESCE(e.inventory_number, l.registration_number, '') AS inventory_number,
        COALESCE(e.designation, l.nomenclature, '') AS designation,
        COALESCE(e.serial_number, l.serial_number, '') AS serial_number,
        e.brand, e.model, COALESCE(e.technical_state, 'Reformed') AS technical_state,
        cat.name AS category_name,
        COALESCE(cat.name_fr, cat.name) AS category_name_fr,
        COALESCE(cat.name_ar, cat.name) AS category_name_ar,
        COALESCE(d.executed_at, d.issued_at, d.created_at) AS reform_date,
        d.number AS reform_reference, 'C11' AS reform_source,
        COALESCE(d.notes, l.audit_note, '') AS notes
      FROM accounting_document_lines l
      JOIN accounting_documents d ON d.id = l.document_id
      JOIN accounting_document_snapshots s ON s.document_id = d.id
      LEFT JOIN equipment e ON e.id = l.equipment_id
      LEFT JOIN equipment_categories cat ON cat.id = e.category_id
      WHERE d.type = 'C11' AND d.status <> 'Cancelled'
        AND json_extract(s.payload_json, '$.c11_operation') = 'reform'
      ORDER BY reform_date DESC
    `).all();
    const formalEquipmentIds = new Set(formalReforms.map((row) => row.equipment_id).filter(Boolean));

    const irreparableReforms = db.prepare(`
      SELECT mc.id, e.id AS equipment_id, e.inventory_number, e.designation, e.serial_number,
        e.brand, e.model, e.technical_state,
        cat.name AS category_name,
        COALESCE(cat.name_fr, cat.name) AS category_name_fr,
        COALESCE(cat.name_ar, cat.name) AS category_name_ar,
        COALESCE(mc.closed_at, mc.external_return_at, mc.updated_at) AS reform_date,
        COALESCE(d.number, mc.deposit_number) AS reform_reference,
        'IRREPARABLE' AS reform_source,
        COALESCE(mc.irreparable_report, '') AS notes
      FROM maintenance_cases mc
      JOIN equipment e ON e.id = mc.equipment_id
      LEFT JOIN equipment_categories cat ON cat.id = e.category_id
      LEFT JOIN accounting_documents d ON d.id = mc.reintegration_document_id
      WHERE mc.status = 'Irreparable'
      ORDER BY reform_date DESC
    `).all().filter((row) => !formalEquipmentIds.has(row.equipment_id));
    const recordedReformEquipmentIds = new Set([
      ...formalEquipmentIds,
      ...irreparableReforms.map((row) => row.equipment_id).filter(Boolean),
    ]);
    const stateOnlyReforms = db.prepare(`
      SELECT e.id, e.id AS equipment_id, e.inventory_number, e.designation, e.serial_number,
        e.brand, e.model, e.technical_state,
        cat.name AS category_name,
        COALESCE(cat.name_fr, cat.name) AS category_name_fr,
        COALESCE(cat.name_ar, cat.name) AS category_name_ar,
        e.updated_at AS reform_date, '' AS reform_reference,
        'STATE' AS reform_source, COALESCE(e.notes, '') AS notes
      FROM equipment e
      LEFT JOIN equipment_categories cat ON cat.id = e.category_id
      WHERE e.technical_state = 'Reformed' OR e.accounting_state = 'Decommissioned'
      ORDER BY e.updated_at DESC
    `).all().filter((row) => !recordedReformEquipmentIds.has(row.equipment_id));
    const reformedEquipment = [...formalReforms, ...irreparableReforms, ...stateOnlyReforms]
      .sort((a, b) => String(b.reform_date || '').localeCompare(String(a.reform_date || '')));

    const technicalStates = db.prepare(`
      SELECT DISTINCT TRIM(technical_state) AS state
      FROM equipment
      WHERE technical_state IS NOT NULL AND TRIM(technical_state) <> ''
      ORDER BY state
    `).all().map((row) => row.state);

    return NextResponse.json({
      technicalStates,
      magasin: {
        equipment: magasinEquipment,
        consumables: magasinConsumables,
        totalEquipmentCount: magasinEquipment.length,
        totalConsumablesCount: magasinConsumables.length,
        totalConsumablesStock: magasinConsumables.reduce((acc, item) => acc + (Number(item.stock_quantity) || 0), 0),
        lowStockConsumablesCount: magasinConsumables.filter((item) => Number(item.stock_quantity) <= Number(item.minimum_stock || 0)).length,
      },
      distributed: {
        equipment: activeDistributedEquipment,
        consumables: distributedConsumables,
        totalEquipmentCount: activeDistributedEquipment.length,
        totalConsumablesCount: distributedConsumables.length,
        totalConsumablesDistributedCount: distributedConsumables.length,
      },
      maintenance: maintenanceEquipment,
      acquisitions: {
        equipment: acquiredEquipment,
        consumables: acquiredConsumables,
      },
      reforms: {
        equipment: reformedEquipment,
      },
    });
  } catch (error) {
    console.error('Inventory GET error:', error);
    return NextResponse.json({ error: 'تعذر تحميل بيانات الجرد' }, { status: 500 });
  }
}
