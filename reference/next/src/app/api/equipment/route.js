import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db, { logAudit } from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';
import { documentYear, nextAnnualDocumentNumber } from '@/lib/document-number';
import {
  cleanMetadata,
  composeEquipmentDesignation,
  EQUIPMENT_METADATA_TEMPLATES,
  metadataFieldsForCategory,
  suggestNextInventoryNumber,
} from '@/lib/metadata-fields';
import { cleanEquipmentComponents, componentBrandModel, itemCarriesOwnSerial, allowsRepeatedAccessoryNumber } from '@/lib/equipment-components';
import { resolveHolderUnitId } from '@/lib/holder-unit';
import { editConflictResponse } from '@/lib/edit-conflict';
import { REFORM_CANDIDATE_STATES, sqlStateList } from '@/lib/equipment-states';

export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const isWarehouseStock = searchParams.get('warehouseStock') === '1' || searchParams.get('action') === 'warehouse_stock';
    if (isWarehouseStock) {
      // 1. Detached or converted components in warehouse
      const detachedComponents = db.prepare(`
        SELECT 
          ec.id,
          'detached_component' AS source_type,
          ec.component_type,
          ec.designation,
          ec.category_id,
          COALESCE(c.code, '') AS category_code,
          COALESCE(c.name, '') AS category_name,
          COALESCE(c.name_fr, c.name, '') AS category_name_fr,
          COALESCE(c.name_ar, c.name, '') AS category_name_ar,
          COALESCE(ec.brand, '') AS brand,
          COALESCE(ec.model, '') AS model,
          COALESCE(ec.serial_number, '') AS serial_number,
          COALESCE(ec.inventory_number, '') AS inventory_number,
          COALESCE(ec.status, 'Detached') AS status,
          COALESCE(ec.parent_lot_number, '') AS parent_lot_number,
          ec.original_equipment_id,
          COALESCE(ec.source_notes, '') AS notes,
          ec.sort_order,
          'المخزن الرئيسي' AS location_name,
          'المخزن الرئيسي' AS location_name_ar,
          'Magasin Principal' AS location_name_fr
        FROM equipment_components ec
        LEFT JOIN equipment_categories c ON ec.category_id = c.id
        WHERE ec.is_active = 0 AND ec.status IN ('Detached', 'ConvertedToAsset')
        ORDER BY ec.updated_at DESC
      `).all();

      // 2. Standalone equipment in warehouse (InStock)
      const stockEquipment = db.prepare(`
        SELECT 
          e.id,
          'standalone_equipment' AS source_type,
          CASE 
            WHEN c.code IN ('DISPLAYS', 'MON') THEN 'MONITOR'
            WHEN c.code = 'PRINTERS' THEN 'OTHER'
            WHEN c.code = 'NETWORK' THEN 'NETWORK_MODULE'
            WHEN c.code = 'UPS' THEN 'POWER_ADAPTER'
            WHEN c.code = 'PC-DESK' THEN 'SYSTEM_UNIT'
            WHEN c.code = 'STORAGE' THEN 'STORAGE_DRIVE'
            ELSE 'OTHER'
          END AS component_type,
          e.designation,
          e.category_id,
          c.code AS category_code,
          c.name AS category_name,
          COALESCE(c.name_fr, c.name) AS category_name_fr,
          COALESCE(c.name_ar, c.name) AS category_name_ar,
          COALESCE(e.brand, '') AS brand,
          COALESCE(e.model, '') AS model,
          COALESCE(e.serial_number, '') AS serial_number,
          e.inventory_number,
          e.logistic_state AS status,
          COALESCE(e.parent_lot_number, '') AS parent_lot_number,
          NULL AS original_equipment_id,
          COALESCE(e.notes, '') AS notes,
          1 AS sort_order,
          COALESCE(l.name, 'المخزن الرئيسي') AS location_name,
          COALESCE(l.name_ar, l.name, 'المخزن الرئيسي') AS location_name_ar,
          COALESCE(l.name_fr, w.name_fr, 'Magasin Principal') AS location_name_fr
        FROM equipment e
        JOIN equipment_categories c ON e.category_id = c.id
        LEFT JOIN storage_locations l ON e.location_id = l.id
        LEFT JOIN warehouses w ON l.warehouse_id = w.id
        WHERE e.logistic_state = 'InStock'
        ORDER BY e.created_at DESC
      `).all();

      const combined = [...detachedComponents, ...stockEquipment];
      return NextResponse.json({
        success: true,
        stock_items: combined,
        detached_count: detachedComponents.length,
        stock_equipment_count: stockEquipment.length,
        total_count: combined.length,
      });
    }

    const idParam = (searchParams.get('id') || '').trim();
    const search = (searchParams.get('search') || '').trim();
    const categoryId = searchParams.get('categoryId') || '';
    const logisticState = searchParams.get('logisticState') || '';
    const technicalState = searchParams.get('technicalState') || '';
    const unitId = searchParams.get('unitId') || '';
    const locationFilter = searchParams.get('location') || '';
    const requestedSortBy = searchParams.get('sortBy') || 'created_at';
    const sortDirection = searchParams.get('sortDirection') === 'asc' ? 'ASC' : 'DESC';
    const reformCandidates = searchParams.get('reformCandidates') === '1';
    const requestedPageSize = Number(searchParams.get('pageSize'));
    const pageSize = Number.isInteger(requestedPageSize) && requestedPageSize > 0
      ? Math.min(requestedPageSize, 100) : null;
    const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

    let query = `
      SELECT 
        e.*,
        c.name as category_name,
        COALESCE(c.name_fr, c.name) as category_name_fr,
        COALESCE(c.name_ar, c.name) as category_name_ar,
        c.code as category_code,
        c.metadata_schema as category_metadata_schema,
        au.name as accounting_unit_name,
        au.name_fr as accounting_unit_name_fr,
        cu.name as custodian_unit_name,
        cu.name_fr as custodian_unit_name_fr,
        l.name as storage_location_name,
        COALESCE(l.name_ar, l.name, w.name_ar, w.name) as storage_location_name_ar,
        COALESCE(l.name_fr, w.name_fr) as storage_location_name_fr,
        CASE 
          WHEN e.logistic_state = 'InService' THEN 'موزع'
          WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'المخزن 2'
          ELSE COALESCE(w.name_ar, w.name, 'المخزن الرئيسي')
        END as location_name,
        CASE 
          WHEN e.logistic_state = 'InService' THEN 'موزع'
          WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'المخزن 2'
          ELSE COALESCE(w.name_ar, w.name, 'المخزن الرئيسي')
        END as location_name_ar,
        CASE 
          WHEN e.logistic_state = 'InService' THEN 'Déployé'
          WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2'
          ELSE COALESCE(w.name_fr, 'Magasin Principal')
        END as location_name_fr,
        w.name as warehouse_name,
        COALESCE(w.name_ar, w.name) as warehouse_name_ar,
        COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) as warehouse_name_fr,
        (SELECT ea.personnel_id FROM equipment_assignments ea
          WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
          ORDER BY ea.created_at DESC LIMIT 1) AS current_assignment_personnel_id,
        (SELECT COALESCE(NULLIF(pe.full_name_ar, ''), pe.last_name || ' ' || pe.first_name)
          FROM equipment_assignments ea
          JOIN personnel pe ON pe.id = ea.personnel_id
          WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
          ORDER BY ea.created_at DESC LIMIT 1) AS current_assignee_name,
        (SELECT ea.effective_from FROM equipment_assignments ea
          WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
          ORDER BY ea.created_at DESC LIMIT 1) AS current_assignment_from,
        (SELECT ad.number FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_number,
        (SELECT ad.movement_order_number FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_movement_order_number,
        (SELECT ad.movement_order_date FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_movement_order_date,
        (SELECT ad.equipment_plan_year FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_equipment_plan_year,
        (SELECT ad.exit_voucher_number FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_exit_voucher_number,
        (SELECT ad.exit_voucher_date FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_exit_voucher_date,
        (SELECT ad.is_out_of_plan FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_is_out_of_plan,
        (SELECT ad.issued_at FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.equipment_id = e.id AND am.document_type = 'C11'
          LIMIT 1) AS c11_date,
        COALESCE(
          (SELECT ea.document_id
            FROM equipment_assignments ea
            JOIN accounting_documents ad ON ad.id = ea.document_id AND ad.type = 'C12'
            WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
            ORDER BY ea.created_at DESC LIMIT 1),
          (SELECT am.document_id
            FROM accounting_movements am
            WHERE am.equipment_id = e.id AND am.document_type = 'C12'
            ORDER BY am.occurred_at DESC, am.created_at DESC LIMIT 1)
        ) AS current_c12_document_id,
        COALESCE(
          (SELECT ad.number
            FROM equipment_assignments ea
            JOIN accounting_documents ad ON ad.id = ea.document_id AND ad.type = 'C12'
            WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
            ORDER BY ea.created_at DESC LIMIT 1),
          (SELECT am.document_number
            FROM accounting_movements am
            WHERE am.equipment_id = e.id AND am.document_type = 'C12'
            ORDER BY am.occurred_at DESC, am.created_at DESC LIMIT 1)
        ) AS current_c12_number,
        COALESCE(
          (SELECT ad.issued_at
            FROM equipment_assignments ea
            JOIN accounting_documents ad ON ad.id = ea.document_id AND ad.type = 'C12'
            WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
            ORDER BY ea.created_at DESC LIMIT 1),
          (SELECT ad.issued_at
            FROM accounting_movements am
            JOIN accounting_documents ad ON ad.id = am.document_id
            WHERE am.equipment_id = e.id AND am.document_type = 'C12'
            ORDER BY am.occurred_at DESC, am.created_at DESC LIMIT 1)
        ) AS current_c12_date,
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
            'serial_number', COALESCE(ec.serial_number, ''),
            'quantity', COALESCE(ec.quantity, 1),
            'inventory_number', COALESCE(NULLIF(ec.inventory_number, ''), e.inventory_number || '/' || printf('%02d', COALESCE(NULLIF(ec.sort_order, 0), 1))),
            'notes', COALESCE(ec.notes, ''),
            'sort_order', ec.sort_order,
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
          WHERE (ec.equipment_id = e.id OR ec.original_equipment_id = e.id) AND ec.is_active = 1
          ORDER BY ec.sort_order, ec.created_at
        ), '[]') AS components_json,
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
            'serial_number', COALESCE(ec.serial_number, ''),
            'quantity', COALESCE(ec.quantity, 1),
            'inventory_number', COALESCE(NULLIF(ec.inventory_number, ''), e.inventory_number || '/' || printf('%02d', COALESCE(NULLIF(ec.sort_order, 0), 1))),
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
        ), '[]') AS all_components_json,
        (SELECT COUNT(*) FROM equipment_components ec
          WHERE (ec.equipment_id = e.id OR ec.original_equipment_id = e.id) AND ec.is_active = 1) AS component_count,
        (SELECT COUNT(*) FROM equipment_components ec
          WHERE (ec.equipment_id = e.id OR ec.original_equipment_id = e.id) AND (ec.is_active = 0 OR ec.status IN ('Detached', 'ConvertedToAsset') OR ec.detached_at IS NOT NULL)) AS detached_components_count,
        (SELECT COUNT(*) FROM equipment_components ec
          WHERE ec.equipment_id = e.id OR ec.original_equipment_id = e.id) AS total_components_count
      FROM equipment e
      JOIN equipment_categories c ON e.category_id = c.id
      JOIN organizational_units au ON e.accounting_unit_id = au.id
      JOIN organizational_units cu ON e.custodian_unit_id = cu.id
      JOIN storage_locations l ON e.location_id = l.id
      JOIN warehouses w ON l.warehouse_id = w.id
      WHERE 1=1
    `;

    const params = [];

    if (idParam) {
      query += ` AND (e.id = ? OR e.inventory_number = ?)`;
      params.push(idParam, idParam);
    }

    if (search) {
      query += ` AND (
        e.inventory_number LIKE ? OR 
        e.designation LIKE ? OR 
        e.serial_number LIKE ? OR 
        e.brand LIKE ? OR 
        e.model LIKE ? OR
        EXISTS (
          SELECT 1 FROM equipment_components ec
          WHERE ec.equipment_id = e.id
            AND (ec.serial_number LIKE ? OR ec.designation LIKE ? OR ec.brand LIKE ? OR ec.model LIKE ? OR ec.inventory_number LIKE ?)
        )
      )`;
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }

    if (categoryId) {
      query += ` AND e.category_id = ?`;
      params.push(categoryId);
    }

    if (logisticState) {
      query += ` AND e.logistic_state = ?`;
      params.push(logisticState);
    }

    if (technicalState) {
      query += ` AND e.technical_state = ?`;
      params.push(technicalState);
    }

    if (unitId) {
      query += ` AND e.custodian_unit_id = ?`;
      params.push(unitId);
    }

    if (locationFilter.startsWith('loc:')) {
      query += ` AND e.location_id = ?`;
      params.push(locationFilter.slice(4));
    } else if (locationFilter === 'موزع') {
      query += ` AND e.logistic_state = 'InService'`;
    } else if (locationFilter === 'المخزن الرئيسي') {
      query += ` AND e.logistic_state != 'InService' AND (w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي')`;
    } else if (locationFilter === 'المخزن 2') {
      query += ` AND e.logistic_state != 'InService' AND (w.id = 'wh-cons-02' OR w.name = 'المخزن 2')`;
    }

    if (reformCandidates) {
      query += ` AND e.logistic_state = 'InStock'
        AND e.technical_state IN (${sqlStateList(REFORM_CANDIDATE_STATES)})
        AND e.accounting_state <> 'Decommissioned'`;
    }

    const total = pageSize ? db.prepare(`SELECT COUNT(*) AS total FROM (${query})`).get(...params).total : null;
    const sortColumns = {
      created_at: 'e.created_at',
      inventory_number: 'e.inventory_number COLLATE NOCASE',
      designation: 'e.designation COLLATE NOCASE',
      category: 'c.name COLLATE NOCASE',
      brand_model: "(COALESCE(e.brand, '') || ' ' || COALESCE(e.model, '')) COLLATE NOCASE",
      serial_number: 'e.serial_number COLLATE NOCASE',
      logistic_state: 'e.logistic_state COLLATE NOCASE',
      technical_state: 'e.technical_state COLLATE NOCASE',
      custodian_unit: 'cu.name COLLATE NOCASE',
      location: 'location_name COLLATE NOCASE',
    };
    const orderColumn = sortColumns[requestedSortBy] || sortColumns.created_at;
    query += ` ORDER BY ${orderColumn} ${sortDirection}, e.id ${sortDirection}`;
    if (pageSize) query += ` LIMIT ? OFFSET ?`;
    const items = db.prepare(query).all(...params, ...(pageSize ? [pageSize, (page - 1) * pageSize] : []));

    return NextResponse.json({ items, ...(pageSize ? { total, page, pageSize } : {}) });
  } catch (error) {
    console.error('Equipment GET error:', error);
    return NextResponse.json({ error: 'تعذر جلب قائمة العتاد' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (!canPerform(session, 'equipment')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية إضافة العتاد' }, { status: 403 });
    }

    const body = await req.json();
    const requestedItems = Array.isArray(body.items) ? body.items : [body];
    const accountingUnitId = String(body.accounting_unit_id || '').trim();
    const custodianUnitId = String(body.custodian_unit_id || '').trim();
    const documentDate = body.document_date || new Date().toISOString().slice(0, 10);

    if (requestedItems.length === 0) {
      return NextResponse.json({ error: 'أضف جهازاً واحداً على الأقل إلى سند C11' }, { status: 400 });
    }
    if (requestedItems.length > 250) {
      return NextResponse.json({ error: 'لا يمكن أن يتجاوز سند C11 الواحد 250 جهازاً' }, { status: 400 });
    }
    if (!accountingUnitId || !custodianUnitId) {
      return NextResponse.json({ error: 'الوحدة الممونة والوحدة المستفيدة حقول إجبارية' }, { status: 400 });
    }

    const effectiveLocationId = String(body.location_id || '').trim() || db.prepare(`
      SELECT l.id
      FROM storage_locations l
      JOIN warehouses w ON w.id = l.warehouse_id
      ORDER BY CASE WHEN w.organizational_unit_id = ? THEN 0 ELSE 1 END, l.created_at
      LIMIT 1
    `).get(accountingUnitId)?.id;
    // The C11 source (accounting_unit_id) is the external supplier (e.g. DCNSI): it never
    // holds the equipment. The holder is the unit owning the store (e.g. C.I).
    const holderUnitId = resolveHolderUnitId({ locationId: effectiveLocationId, recipientUnitId: custodianUnitId });
    if (!effectiveLocationId) {
      return NextResponse.json({ error: 'لا يوجد موقع افتراضي مرتبط بالمخازن' }, { status: 400 });
    }

    const providedDocumentNumber = String(body.document_number || '').trim().toUpperCase();
    if (providedDocumentNumber && db.prepare('SELECT id FROM accounting_documents WHERE number = ?').get(providedDocumentNumber)) {
      return NextResponse.json({ error: `رقم السند ${providedDocumentNumber} مستعمل مسبقاً` }, { status: 409 });
    }

    const knownInventoryNumbers = db.prepare('SELECT inventory_number FROM equipment').all().map((row) => row.inventory_number);
    const usedInventoryNumbers = new Set(knownInventoryNumbers.map((value) => String(value).trim().toUpperCase()));
    const usedSerialNumbers = new Set(db.prepare(`
      SELECT serial_number, designation, NULL AS component_type FROM equipment WHERE serial_number IS NOT NULL AND TRIM(serial_number) <> ''
      UNION ALL
      SELECT serial_number, designation, component_type FROM equipment_components
      WHERE is_active = 1 AND serial_number IS NOT NULL AND TRIM(serial_number) <> ''
    `).all().filter((row) => !allowsRepeatedAccessoryNumber(row)).map((row) => String(row.serial_number).trim().toUpperCase()));
    const categoryCache = new Map();
    const inventoryYear = String(documentYear(documentDate));
    const preparedItems = [];

    for (let index = 0; index < requestedItems.length; index += 1) {
      const item = requestedItems[index] || {};
      const categoryId = String(item.category_id || '').trim();
      if (!categoryCache.has(categoryId)) {
        categoryCache.set(categoryId, db.prepare('SELECT * FROM equipment_categories WHERE id = ?').get(categoryId));
      }
      const category = categoryCache.get(categoryId);
      if (!category) {
        return NextResponse.json({ error: `صنف العتاد غير صالح في السطر ${index + 1}` }, { status: 400 });
      }

      const brand = String(item.brand || '').trim();
      const model = String(item.model || '').trim();
      const designation = String(item.designation || '').trim() || composeEquipmentDesignation(category, brand, model);
      if (!designation) {
        return NextResponse.json({ error: `تسمية العتاد مطلوبة في السطر ${index + 1}` }, { status: 400 });
      }

      let inventoryNumber = String(item.inventory_number || '').trim().toUpperCase();
      if (!inventoryNumber) {
        inventoryNumber = suggestNextInventoryNumber(`INV-${inventoryYear}-0000`, [...usedInventoryNumbers]);
      }
      if (usedInventoryNumbers.has(inventoryNumber)) {
        return NextResponse.json({ error: `رقم الجرد ${inventoryNumber} مكرر أو مسجل مسبقاً` }, { status: 409 });
      }
      usedInventoryNumbers.add(inventoryNumber);

      const serialNumber = String(item.serial_number || '').trim();
      const serialKey = serialNumber.toUpperCase();
      if (serialKey && !allowsRepeatedAccessoryNumber({ designation }) && usedSerialNumbers.has(serialKey)) {
        return NextResponse.json({ error: `الرقم التسلسلي ${serialNumber} مكرر أو موجود مسبقاً` }, { status: 409 });
      }
      if (serialKey && !allowsRepeatedAccessoryNumber({ designation })) usedSerialNumbers.add(serialKey);

      if (Array.isArray(item.components) && item.components.length > 50) {
        return NextResponse.json({ error: `لا يمكن أن يتجاوز عدد مكوّنات الجهاز 50 في السطر ${index + 1}` }, { status: 400 });
      }
      const components = cleanEquipmentComponents(item.components).map((component) => ({
        ...component,
        id: `cmp-${randomUUID()}`,
      }));
      for (const component of components) {
        const componentSerialKey = component.serial_number.toUpperCase();
        if (componentSerialKey && !allowsRepeatedAccessoryNumber(component) && usedSerialNumbers.has(componentSerialKey)) {
          return NextResponse.json({
            error: `الرقم التسلسلي ${component.serial_number} للمكوّن «${component.designation}» مكرر أو موجود مسبقاً`,
          }, { status: 409 });
        }
        if (componentSerialKey && !allowsRepeatedAccessoryNumber(component)) usedSerialNumbers.add(componentSerialKey);
      }

      const metadataFields = metadataFieldsForCategory(category, EQUIPMENT_METADATA_TEMPLATES);
      preparedItems.push({
        id: `eq-${randomUUID()}`,
        inventoryNumber,
        serialNumber,
        designation,
        category,
        brand,
        model,
        notes: String(item.notes || '').trim(),
        metadata: cleanMetadata(item.metadata, metadataFields),
        components,
      });
    }

    const sourceUnit = db.prepare('SELECT id, code, name FROM organizational_units WHERE id = ?').get(accountingUnitId) || null;
    const targetUnit = db.prepare('SELECT id, code, name FROM organizational_units WHERE id = ?').get(custodianUnitId) || null;
    const storageLocation = db.prepare('SELECT code, name FROM storage_locations WHERE id = ?').get(effectiveLocationId);
    const organization = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get() || {};
    let documentNumber = providedDocumentNumber;
    const documentId = `doc-${randomUUID()}`;

    const insertBatch = db.transaction(() => {
      if (!documentNumber) documentNumber = nextAnnualDocumentNumber(db, 'C11', documentYear(documentDate));
      db.prepare(`
        INSERT INTO accounting_documents (
          id, type, number, title, issued_at, status, source_unit_id, target_unit_id,
          executed_at, rule_version, movement_order_number, movement_order_date,
          equipment_plan_year, exit_voucher_number, exit_voucher_date, is_out_of_plan, notes
        ) VALUES (?, 'C11', ?, ?, ?, 'Executed', ?, ?, CURRENT_TIMESTAMP,
          'C11-75300-WEB-2.0', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        documentId,
        documentNumber,
        `سند إدخال خارجي جماعي (${preparedItems.length} جهاز)`,
        documentDate,
        accountingUnitId,
        custodianUnitId,
        body.movement_order_number || null,
        body.movement_order_date || null,
        body.equipment_plan_year || null,
        body.exit_voucher_number || null,
        body.exit_voucher_date || null,
        body.is_out_of_plan ? 1 : 0,
        body.notes ? String(body.notes).trim() : null,
      );

      db.prepare(`
        INSERT INTO accounting_document_snapshots (document_id, payload_json)
        VALUES (?, ?)
      `).run(documentId, JSON.stringify({
        organization: {
          institution_name: organization.institution_name || '',
          institution_name_fr: organization.institution_name_fr || '',
          institution_acronym_fr: organization.institution_acronym_fr || 'E.S.G',
          unit_name: organization.unit_name || '',
          managing_service: organization.managing_service || '',
        },
        source_unit: sourceUnit,
        target_unit: targetUnit,
        c11_operation: 'receipt',
        c11_operation_label: 'تحميل - استلام',
        c11_movement_order_number: body.movement_order_number || '',
        c11_movement_order_date: body.movement_order_date || '',
        c11_plan_year: body.equipment_plan_year || '',
        c11_document_date: documentDate,
        c11_exit_voucher_number: body.exit_voucher_number || '',
        c11_exit_voucher_date: body.exit_voucher_date || '',
        c11_is_out_of_plan: Boolean(body.is_out_of_plan),
        c11_supporting_document: [body.exit_voucher_number, body.exit_voucher_date].filter(Boolean).join(' — '),
        c11_dispatch_reference: [body.movement_order_number, body.movement_order_date].filter(Boolean).join(' — '),
        c11_transfer_reference: body.notes?.trim() || 'إدخال خارجي جماعي للعتاد غير المستهلك',
        c11_item_count: preparedItems.length,
        c11_expected_lines: preparedItems.map((item) => ({ designation: item.designation, quantity: 1 })),
      }));

      const insertEquipment = db.prepare(`
        INSERT INTO equipment (
          id, inventory_number, designation, category_id, brand, model, serial_number,
          accounting_unit_id, custodian_unit_id, location_id,
          technical_state, accounting_state, logistic_state, notes, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Functional', 'Registered', 'InStock', ?, ?)
      `);
      const insertLine = db.prepare(`
        INSERT INTO accounting_document_lines (
          id, document_id, equipment_id, line_order, article_code,
          nomenclature, material_details, registration_number, serial_number,
          quantity_requested, quantity_delivered, quantity_remaining,
          quantity_invoiced, unit_price, quantity_after, audit_note,
          account_code, storage_position, unit_or_service
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, 1, NULL, 1, NULL, ?, ?, ?)
      `);
      const insertComponent = db.prepare(`
        INSERT INTO equipment_components (
          id, equipment_id, component_type, designation, brand, model,
          serial_number, inventory_number, category_id, notes, sort_order, original_equipment_id, parent_lot_number, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'InLot')
      `);
      const insertMovement = db.prepare(`
        INSERT INTO accounting_movements (
          id, document_id, document_number, document_type, equipment_id,
          movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
        ) VALUES (?, ?, ?, 'C11', ?, 'ExternalAssetEntry', 'ExternalInbound', 'C1', ?, ?, 'C11-WEB-2.0', '{}', ?)
      `);
      const insertAudit = db.prepare(`
        INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
        VALUES (?, ?, 'EQUIPMENT_ENTRY_C11', 'Equipment', ?, ?)
      `);

      const catDisplays = db.prepare("SELECT id FROM equipment_categories WHERE code = 'DISPLAYS' LIMIT 1").get()?.id;
      const catPcDesk = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1").get()?.id;
      const catStorage = db.prepare("SELECT id FROM equipment_categories WHERE code = 'STORAGE' LIMIT 1").get()?.id;
      const catPeripherals = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PERIPHERALS' LIMIT 1").get()?.id;
      const catUps = db.prepare("SELECT id FROM equipment_categories WHERE code = 'UPS' LIMIT 1").get()?.id;
      const catNetwork = db.prepare("SELECT id FROM equipment_categories WHERE code = 'NETWORK' LIMIT 1").get()?.id;
      const catComponents = db.prepare("SELECT id FROM equipment_categories WHERE code = 'COMPONENTS' LIMIT 1").get()?.id;

      preparedItems.forEach((item, index) => {
        insertEquipment.run(
          item.id, item.inventoryNumber, item.designation, item.category.id,
          item.brand || null, item.model || null, item.serialNumber || null,
          holderUnitId, holderUnitId, effectiveLocationId,
          item.notes || null, JSON.stringify(item.metadata),
        );
          item.components.forEach((component, cIdx) => {
            const compInvNum = component.inventory_number || `${item.inventoryNumber}/${String(cIdx + 1).padStart(2, '0')}`;
            let compCatId = component.category_id;
            if (!compCatId) {
              if (component.component_type === 'MONITOR') compCatId = catDisplays;
              else if (component.component_type === 'SYSTEM_UNIT') compCatId = catPcDesk;
              else if (component.component_type === 'STORAGE_DRIVE') compCatId = catStorage || catPcDesk;
              else if (['KEYBOARD', 'MOUSE', 'VIDEO_CABLE', 'POWER_CABLE', 'NETWORK_CABLE'].includes(component.component_type)) compCatId = catPeripherals || catPcDesk;
              else if (['POWER_ADAPTER', 'BATTERY'].includes(component.component_type)) compCatId = catUps;
              else if (component.component_type === 'NETWORK_MODULE') compCatId = catNetwork;
              else if (component.component_type === 'RAM') compCatId = catComponents;
              if (!compCatId) compCatId = item.category.id;
            }
            insertComponent.run(
              component.id, item.id, component.component_type, component.designation,
              component.brand || null, component.model || null, component.serial_number || null,
              compInvNum, compCatId || null,
              component.notes || null, component.sort_order ?? cIdx + 1, item.id, item.inventoryNumber
            );
          });
        const componentDetails = item.components
          .filter((component) => component.serial_number)
          .map((component) => `${component.designation}: ${component.serial_number}`);
        insertLine.run(
          `line-${randomUUID()}`, documentId, item.id, index + 1, item.category.code || '',
          item.designation, [item.brand, item.model, item.serialNumber, ...componentDetails].filter(Boolean).join(' - '),
          item.inventoryNumber, item.serialNumber || null, item.category.code || '',
          storageLocation?.name || storageLocation?.code || '', targetUnit?.name || '',
        );
        insertMovement.run(
          `mov-${randomUUID()}`, documentId, documentNumber, item.id, session.userId,
          `entry-${item.inventoryNumber}`,
          JSON.stringify({ inventory_number: item.inventoryNumber, designation: item.designation, state: 'InStock' }),
        );
        insertAudit.run(
          `audit-${randomUUID()}`, session.userId, item.id,
          `تسجيل عتاد جديد برقم الجرد ${item.inventoryNumber} عبر السند ${documentNumber}`,
        );
      });
    });

    insertBatch.immediate();

    return NextResponse.json({
      success: true,
      message: `تم حفظ سند C11 رقم ${documentNumber} وتسجيل ${preparedItems.length} جهازاً بنجاح`,
      documentId,
      documentNumber,
      equipmentIds: preparedItems.map((item) => item.id),
      count: preparedItems.length,
    });
  } catch (error) {
    console.error('Equipment POST error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء تسجيل العتاد' }, { status: 500 });
  }
}

export async function PUT(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    const body = await req.json();
    const { action } = body;
    const id = body.id || body.equipment_id;
    if (!canPerform(session, ['send_repair', 'return_repair'].includes(action) ? 'repair' : 'equipment')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية تنفيذ هذه العملية' }, { status: 403 });
    }

    // 1. Internal Movement (C12: Multi-equipment & Consumables distribution)
    if (action === 'internal_transfer' || action === 'internal_transfer_multi') {
      const { 
        accounting_unit_id,
        target_custodian_unit_id, 
        target_location_id, 
        personnel_id, 
        notes,
        equipment_ids = [],
        consumables = [],
        equipment_components_selection = {},
        equipment_components_customizations = {}
      } = body;

      if (!Array.isArray(equipment_ids) || !Array.isArray(consumables)) {
        return NextResponse.json({ error: 'قائمة العتاد والمستهلكات غير صالحة' }, { status: 400 });
      }
      const effectiveEqIds = [...new Set(equipment_ids.length > 0 ? equipment_ids : (id ? [id] : []))];
      const requestedConsumables = new Map();
      for (const item of consumables) {
        const quantity = Number(item?.quantity);
        if (!item?.id || !Number.isFinite(quantity) || quantity <= 0) {
          return NextResponse.json({ error: 'يرجى إدخال كمية صحيحة لكل مستهلك' }, { status: 400 });
        }
        requestedConsumables.set(item.id, (requestedConsumables.get(item.id) || 0) + quantity);
      }
      if (effectiveEqIds.length === 0 && requestedConsumables.size === 0) {
        return NextResponse.json({ error: 'يرجى تحديد عتاد أو مستهلكات للتوزيع' }, { status: 400 });
      }
      if (!target_custodian_unit_id) {
        return NextResponse.json({ error: 'يرجى تحديد الوحدة الحائزة' }, { status: 400 });
      }
      const effectiveTargetLocationId = target_location_id || db.prepare('SELECT id FROM storage_locations ORDER BY id ASC LIMIT 1').get()?.id || 'loc-main';

      const accountingUnit = db.prepare(`
        SELECT u.id, u.code, u.name, u.parent_id, u.is_accounting_entity, p.name AS parent_name
        FROM organizational_units u
        LEFT JOIN organizational_units p ON p.id = u.parent_id
        WHERE u.id = COALESCE(?, (
          SELECT id FROM organizational_units WHERE is_accounting_entity = 1
          ORDER BY CASE WHEN parent_id IS NOT NULL THEN 0 ELSE 1 END, created_at LIMIT 1
        ))
      `).get(accounting_unit_id || null);
      if (!accountingUnit || !Number(accountingUnit.is_accounting_entity) || !accountingUnit.parent_id) {
        return NextResponse.json({ error: 'يرجى اختيار وحدة محاسبة معتمدة لسند C12' }, { status: 400 });
      }

      const equipmentById = db.prepare('SELECT * FROM equipment WHERE id = ?');
      const selectedEquipment = effectiveEqIds.map((eqId) => equipmentById.get(eqId));
      if (selectedEquipment.some((equipment) => !equipment)) {
        return NextResponse.json({ error: 'أحد أجهزة العتاد المحددة غير موجود' }, { status: 404 });
      }
      const consumableById = db.prepare('SELECT * FROM consumables WHERE id = ?');
      const selectedConsumables = [...requestedConsumables].map(([consumableId, quantity]) => ({
        consumable: consumableById.get(consumableId),
        quantity,
      }));
      if (selectedConsumables.some(({ consumable }) => !consumable)) {
        return NextResponse.json({ error: 'إحدى المواد المستهلكة المحددة غير موجودة' }, { status: 404 });
      }
      const insufficient = selectedConsumables.find(({ consumable, quantity }) => Number(consumable.stock_quantity) < quantity);
      if (insufficient) {
        return NextResponse.json({ error: `الرصيد غير كاف للمادة ${insufficient.consumable.designation}` }, { status: 409 });
      }

      let docNum = '';
      
      const targetUnit = db.prepare('SELECT id, code, name FROM organizational_units WHERE id = ?')
        .get(target_custodian_unit_id) || null;
      if (!targetUnit) {
        return NextResponse.json({ error: 'الوحدة الحائزة المحددة غير موجودة' }, { status: 404 });
      }
      const organization = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get() || {};
      const person = personnel_id ? db.prepare(`
        SELECT p.*, r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr
        FROM personnel p
        LEFT JOIN ranks r ON r.id = p.rank_id
        WHERE p.id = ?
      `).get(personnel_id) : null;
      if (personnel_id && !person) {
        return NextResponse.json({ error: 'المستفيد المحدد غير موجود' }, { status: 404 });
      }

      const transferTransaction = db.transaction(() => {
        docNum = nextAnnualDocumentNumber(db, 'C12');
        const docId = `doc-${Date.now()}`;
        db.prepare(`
          INSERT INTO accounting_documents (id, type, number, title, status, source_unit_id, target_unit_id, personnel_id, executed_at, rule_version)
          VALUES (?, 'C12', ?, 'سند توزيع / تحويل داخلي للعتاد والمستهلكات', 'Executed', ?, ?, ?, CURRENT_TIMESTAMP, 'C12-75300-WEB-1.0')
        `).run(docId, docNum, accountingUnit.id, target_custodian_unit_id, personnel_id || null);
        const doc = { id: docId };

        const lotSnapshots = selectedEquipment
          .filter((eq) => {
            const comps = db.prepare('SELECT id FROM equipment_components WHERE equipment_id = ? AND is_active = 1').all(eq.id);
            return comps.length > 0;
          })
          .map((eq) => {
            const sel = equipment_components_selection?.[eq.id];
            const comps = db.prepare('SELECT id FROM equipment_components WHERE equipment_id = ? AND is_active = 1').all(eq.id);
            const isPartial = Array.isArray(sel) && sel.length < comps.length;
            const brandModel = [eq.brand, eq.model].filter(Boolean).join(' ');
            const title = `${eq.designation}${brandModel ? ` (${brandModel})` : ''} [${eq.inventory_number}]${isPartial ? ' (توزيع جزئي)' : ''}`;
            return {
              id: eq.id,
              inventory_number: eq.inventory_number,
              designation: eq.designation,
              title,
              is_partial: isPartial,
            };
          });

        db.prepare(`
          INSERT OR IGNORE INTO accounting_document_snapshots (document_id, payload_json)
          VALUES (?, ?)
        `).run(doc.id, JSON.stringify({
          lots: lotSnapshots.length > 0 ? lotSnapshots : undefined,
          organization: {
            institution_name: organization.institution_name || '',
            institution_name_fr: organization.institution_name_fr || '',
            institution_acronym_fr: organization.institution_acronym_fr || 'E.S.G',
            unit_name: organization.unit_name || '',
            managing_service: organization.managing_service || '',
          },
          source_unit: accountingUnit,
          target_unit: targetUnit,
          movement_kind: 'distribution',
          movement_reason: notes?.trim() || 'توزيع داخلي للعتاد والمستهلكات',
          receiver_name: person ? `${person.last_name} ${person.first_name}` : '',
          receiver_name_ar: person?.full_name_ar || '',
          receiver_rank: person?.rank_label_ar || person?.rank_title || '',
        }));

        let lineOrder = db.prepare(`
          SELECT COALESCE(MAX(line_order), 0) AS max_order
          FROM accounting_document_lines WHERE document_id = ?
        `).get(doc.id).max_order;

        // Process each equipment item
        for (const eq of selectedEquipment) {
          const eqId = eq.id;
          const beforeState = JSON.stringify(eq);

          // Update assignment
          if (personnel_id) {
            db.prepare(`
              UPDATE equipment_assignments
              SET effective_to = CURRENT_TIMESTAMP
              WHERE equipment_id = ? AND effective_to IS NULL
            `).run(eqId);

            const assignmentSnapshot = JSON.stringify({
              document_number: docNum,
              document_id: doc.id,
              movement_kind: 'distribution',
              equipment: {
                id: eq.id,
                inventory_number: eq.inventory_number,
                designation: eq.designation,
                brand: eq.brand || '',
                model: eq.model || '',
                serial_number: eq.serial_number || '',
              },
              personnel: person ? {
                id: person.id,
                matricule: person.matricule,
                first_name: person.first_name,
                last_name: person.last_name,
                full_name_ar: person.full_name_ar || '',
                rank: person.rank_label_ar || person.rank_title || '',
              } : null,
              target_unit: targetUnit ? {
                id: targetUnit.id,
                code: targetUnit.code,
                name: targetUnit.name,
              } : null,
            });

            db.prepare(`
              INSERT INTO equipment_assignments (
                id, equipment_id, personnel_id, organizational_unit_id,
                document_id, assignment_type, effective_from, snapshot_json
              ) VALUES (?, ?, ?, ?, ?, 'ASSIGNMENT', CURRENT_TIMESTAMP, ?)
            `).run(
              `assign-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              eqId,
              personnel_id,
              target_custodian_unit_id,
              doc.id,
              assignmentSnapshot
            );
          } else {
            // Close active individual assignment if transferred without a specific person
            db.prepare(`
              UPDATE equipment_assignments
              SET effective_to = CURRENT_TIMESTAMP
              WHERE equipment_id = ? AND effective_to IS NULL
            `).run(eqId);
          }

          // Update equipment status
          db.prepare(`
            UPDATE equipment
            SET custodian_unit_id = ?, location_id = ?, logistic_state = 'InService', updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(target_custodian_unit_id, effectiveTargetLocationId, eqId);

          const updatedEq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(eqId);
          const afterState = JSON.stringify(updatedEq);

          const category = db.prepare('SELECT code FROM equipment_categories WHERE id = ?').get(eq.category_id);
          const activeComponents = db.prepare(`
            SELECT * FROM equipment_components
            WHERE equipment_id = ? AND is_active = 1
            ORDER BY sort_order, created_at
          `).all(eq.id);

          const selection = equipment_components_selection?.[eq.id];
          const hasSelection = Array.isArray(selection);
          const componentsToInclude = hasSelection
            ? activeComponents.filter((c) => selection.includes(c.id))
            : activeComponents;

          if (hasSelection) {
            const toDetach = activeComponents.filter((c) => !selection.includes(c.id));
            for (const c of toDetach) {
              db.prepare(`
                UPDATE equipment_components
                SET is_active = 0, status = 'Detached', detached_at = CURRENT_TIMESTAMP,
                    parent_lot_number = COALESCE(parent_lot_number, ?),
                    source_notes = COALESCE(notes, '') || ' | مقتطع من الحزمة عند التوزيع بسند C12 رقم ' || ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
              `).run(eq.inventory_number, docNum, c.id);
            }
          }

          if (componentsToInclude.length > 0) {
            // A laptop / all-in-one gets its own line (designation + its serial number)
            // before its accessories; a desktop set's system unit line carries the serial.
            if (itemCarriesOwnSerial(activeComponents)) {
              lineOrder += 1;
              db.prepare(`
                INSERT INTO accounting_document_lines (
                  id, document_id, equipment_id, component_id, line_order, article_code,
                  nomenclature, material_details, registration_number, serial_number,
                  quantity_requested, quantity_delivered, quantity_remaining,
                  unit_price, quantity_after, audit_note, parent_inventory_number
                ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 1, 1, 0, NULL, 1, NULL, ?)
              `).run(
                `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                doc.id,
                eqId,
                lineOrder,
                category?.code || '',
                eq.designation,
                [eq.brand, eq.model, eq.serial_number].filter(Boolean).join(' - '),
                eq.inventory_number,
                eq.serial_number || null,
                eq.parent_lot_number || eq.inventory_number
              );
            }
            for (const comp of componentsToInclude) {
              lineOrder += 1;
              const custom = equipment_components_customizations?.[comp.id];
              const effectiveDesig = custom?.designation?.trim() || comp.designation;
              const effectiveSerial = custom?.serial_number !== undefined
                ? (custom.serial_number?.trim() || null)
                : (comp.serial_number || (comp.component_type === 'SYSTEM_UNIT' ? eq.serial_number : null));
              const { brand: effectiveBrand, model: effectiveModel } = componentBrandModel(comp, eq, custom);
              const effectiveInvNumber = custom?.inventory_number?.trim()
                || comp.inventory_number
                || `${eq.inventory_number}/${String(comp.sort_order || lineOrder).padStart(2, '0')}`;

              if (custom) {
                db.prepare(`
                  UPDATE equipment_components
                  SET designation = ?, serial_number = ?, brand = ?, model = ?, inventory_number = ?, updated_at = CURRENT_TIMESTAMP
                  WHERE id = ?
                `).run(effectiveDesig, effectiveSerial, effectiveBrand, effectiveModel, effectiveInvNumber, comp.id);
              }

              const compParentLot = comp.parent_lot_number || eq.parent_lot_number || eq.inventory_number;
              const isDetachedOrPartial = hasSelection && componentsToInclude.length < activeComponents.length;
              const showOriginTag = compParentLot && (compParentLot !== eq.inventory_number || isDetachedOrPartial);
              const compNomenclature = showOriginTag
                ? `${eq.designation} (${effectiveDesig}) [أصل: ${compParentLot}]`
                : `${eq.designation} (${effectiveDesig})`;
              const compDetails = [
                effectiveBrand,
                effectiveModel,
                showOriginTag ? `أصل الحزمة: ${compParentLot}` : null,
                custom?.notes?.trim() || comp.notes
              ].filter(Boolean).join(' - ');

              db.prepare(`
                INSERT INTO accounting_document_lines (
                  id, document_id, equipment_id, component_id, line_order, article_code,
                  nomenclature, material_details, registration_number, serial_number,
                  quantity_requested, quantity_delivered, quantity_remaining,
                  unit_price, quantity_after, audit_note, parent_inventory_number
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 1, NULL, ?)
              `).run(
                `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                doc.id,
                eqId,
                comp.id,
                lineOrder,
                category?.code || '',
                compNomenclature,
                compDetails,
                effectiveInvNumber,
                effectiveSerial,
                // Counted accessories (cables...) carry their quantity; serial-tracked items are 1.
                effectiveSerial ? 1 : Math.max(1, Number(comp.quantity) || 1),
                effectiveSerial ? 1 : Math.max(1, Number(comp.quantity) || 1),
                compParentLot
              );

              db.prepare(`
                UPDATE equipment_components
                SET status = 'Distributed', c12_document_id = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
              `).run(doc.id, comp.id);
            }
          } else {
            lineOrder += 1;
            const eqParentLot = eq.parent_lot_number || eq.inventory_number;
            const eqNomenclature = eq.parent_lot_number
              ? `${eq.designation} [أصل: ${eq.parent_lot_number}]`
              : eq.designation;
            const eqDetails = [
              eq.brand,
              eq.model,
              eq.serial_number,
              eq.parent_lot_number ? `مقتطع من الحزمة: ${eq.parent_lot_number}` : null
            ].filter(Boolean).join(' - ');

            db.prepare(`
              INSERT INTO accounting_document_lines (
                id, document_id, equipment_id, component_id, line_order, article_code,
                nomenclature, material_details, registration_number, serial_number,
                quantity_requested, quantity_delivered, quantity_remaining,
                unit_price, quantity_after, audit_note, parent_inventory_number
              ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 1, 1, 0, NULL, 1, NULL, ?)
            `).run(
              `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              doc.id,
              eqId,
              lineOrder,
              category?.code || '',
              eqNomenclature,
              eqDetails,
              eq.inventory_number,
              eq.serial_number || null,
              eqParentLot
            );
          }

          // Accounting Movement
          db.prepare(`
            INSERT INTO accounting_movements (
              id, document_id, document_number, document_type, equipment_id,
              movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
            ) VALUES (?, ?, ?, 'C12', ?, 'InternalAssetDistribution', 'Internal', 'C1,U1', ?, ?, 'C12-WEB-1.0', ?, ?)
          `).run(
            `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            doc.id,
            docNum,
            eqId,
            session.userId,
            `c12-${eqId}-${Date.now()}`,
            beforeState,
            afterState
          );
        }

        // Process consumables
        for (const { consumable, quantity: qty } of selectedConsumables) {
          const stockUpdate = db.prepare(`
            UPDATE consumables
            SET stock_quantity = stock_quantity - ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND stock_quantity >= ?
          `).run(qty, consumable.id, qty);
          if (stockUpdate.changes !== 1) {
            throw Object.assign(new Error(`الرصيد غير كاف للمادة ${consumable.designation}`), { status: 409 });
          }

          lineOrder += 1;
          db.prepare(`
            INSERT INTO accounting_document_lines (
              id, document_id, consumable_id, line_order, article_code,
              nomenclature, material_details, registration_number,
              quantity_requested, quantity_delivered, quantity_remaining,
              unit_price, quantity_after, audit_note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 0, ?, ?, NULL)
          `).run(
            `line-cons-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            doc.id,
            consumable.id,
            lineOrder,
            consumable.code || '',
            consumable.designation,
            consumable.reference || '',
            qty,
            qty,
            consumable.unit_price || null,
            consumable.stock_quantity - qty
          );

          db.prepare(`
            INSERT INTO consumable_movements (
              id, consumable_id, document_id, movement_type, quantity,
              personnel_id, organizational_unit_id, reference_number,
              occurred_at, notes, actor_user_id
            ) VALUES (?, ?, ?, 'DISTRIBUTION', ?, ?, ?, ?, ?, ?, ?)
          `).run(
            `mov-cons-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            consumable.id, doc.id, -qty, personnel_id || null,
            target_custodian_unit_id, docNum, new Date().toISOString(),
            notes?.trim() || null, session.userId
          );
        }
      });

      transferTransaction.immediate();
      return NextResponse.json({ success: true, message: 'تم تنفيذ التوزيع الداخلي (C12) بنجاح وتحديث بطاقات C1/U1' });
    }

    // 2. Send to Repair (C7)
    if (action === 'send_repair') {
      const targetEqId = id || body.equipment_id;
      const equipment = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId);
      if (!equipment) {
        return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });
      }
      const { repair_location_id, is_external, document_number, reason } = body;
      const docNum = (document_number || nextAnnualDocumentNumber(db, 'C7', documentYear())).trim();
      const logisticState = is_external ? 'InExternalRepair' : 'InInternalRepair';
      const category = equipment.category_id ? db.prepare('SELECT code, name FROM equipment_categories WHERE id = ?').get(equipment.category_id) : null;
      const custodianUnit = equipment.custodian_unit_id ? db.prepare('SELECT name FROM organizational_units WHERE id = ?').get(equipment.custodian_unit_id) : null;

      const repairTx = db.transaction(() => {
        db.prepare(`
          UPDATE equipment
          SET technical_state = 'UnderRepair', logistic_state = ?, location_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(logisticState, repair_location_id || equipment.location_id, equipment.id);

        const docId = `doc-${Date.now()}`;
        db.prepare(`
          INSERT INTO accounting_documents (
            id, type, number, title, status, source_unit_id, target_unit_id,
            executed_at, rule_version, notes
          ) VALUES (?, 'C7', ?, 'أمر وسند تصليح عتاد (C7)', 'Executed', ?, ?, CURRENT_TIMESTAMP, 'C7-WEB-1.0', ?)
        `).run(
          docId,
          docNum,
          equipment.custodian_unit_id || null,
          equipment.accounting_unit_id || null,
          reason || 'إيداع للتصليح والصيانة'
        );

        const lineId = `line-${Date.now()}`;
        db.prepare(`
          INSERT INTO accounting_document_lines (
            id, document_id, equipment_id, line_order, article_code,
            nomenclature, material_details, registration_number, serial_number,
            quantity_requested, quantity_delivered, quantity_remaining, quantity_after,
            storage_position, unit_or_service
          ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 1, 1, 0, 1, ?, ?)
        `).run(
          lineId,
          docId,
          equipment.id,
          category?.code || '',
          equipment.designation,
          [equipment.brand, equipment.model, equipment.serial_number].filter(Boolean).join(' - '),
          equipment.inventory_number,
          equipment.serial_number || '',
          repair_location_id || equipment.location_id || '',
          custodianUnit?.name || ''
        );

        db.prepare(`
          INSERT INTO accounting_movements (
            id, document_id, document_number, document_type, equipment_id,
            movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
          ) VALUES (?, ?, ?, 'C7', ?, 'RepairSent', 'Internal', 'C1,Audit', ?, ?, 'C7-WEB-1.0', ?, ?)
        `).run(
          `mov-${Date.now()}`,
          docId,
          docNum,
          equipment.id,
          session.userId,
          `c7-${equipment.id}-${Date.now()}`,
          JSON.stringify({ state: equipment.logistic_state }),
          JSON.stringify({ state: logisticState })
        );

        db.prepare(`
          INSERT INTO journal_c13 (id, document_number, recorded_at, equipment_id, direction, details)
          VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
        `).run(
          `j-${Date.now()}`,
          docNum,
          equipment.id,
          'خروج مؤقت للتصليح (C7)',
          `إيداع العتاد ${equipment.inventory_number} (${equipment.designation}) في ورشة الصيانة: ${reason || 'إيداع للتصليح والصيانة'}`
        );
      });

      repairTx();
      return NextResponse.json({ success: true, message: 'تم إيداع العتاد في التصليح وتوثيق سند C7' });
    }

    // 3. Return from Repair (with optional maintenance intervention details)
    if (action === 'return_repair') {
      const targetEqId = id || body.equipment_id;
      const equipment = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId);
      if (!equipment) {
        return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });
      }
      const { 
        resulting_technical_state, 
        target_location_id,
        work_performed,
        parts_replaced,
        technician_name,
        cost 
      } = body;
      const finalTechState = resulting_technical_state || 'Repaired';

      const returnTx = db.transaction(() => {
        db.prepare(`
          UPDATE equipment
          SET technical_state = ?, logistic_state = 'InStock', location_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(finalTechState, target_location_id || equipment.location_id, equipment.id);

        // Find latest C7 movement if available
        const lastC7 = db.prepare(`
          SELECT document_id, document_number FROM accounting_movements
          WHERE equipment_id = ? AND document_type = 'C7'
          ORDER BY occurred_at DESC LIMIT 1
        `).get(equipment.id);

        db.prepare(`
          INSERT INTO accounting_movements (
            id, document_id, document_number, document_type, equipment_id,
            movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
          ) VALUES (?, ?, ?, 'C7', ?, 'RepairReturned', 'Internal', 'C1,Audit', ?, ?, 'C7-WEB-1.0', ?, ?)
        `).run(
          `mov-${Date.now()}`,
          lastC7?.document_id || null,
          lastC7?.document_number || 'C7-RET',
          equipment.id,
          session.userId,
          `c7-ret-${equipment.id}-${Date.now()}`,
          JSON.stringify({ state: equipment.logistic_state }),
          JSON.stringify({ state: 'InStock', technical_state: finalTechState })
        );

        db.prepare(`
          INSERT INTO journal_c13 (id, document_number, recorded_at, equipment_id, direction, details)
          VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
        `).run(
          `j-${Date.now()}`,
          lastC7?.document_number || 'C7-RET',
          equipment.id,
          'دخول بعد الصيانة (C7)',
          `استرجاع العتاد ${equipment.inventory_number} (${equipment.designation}) بعد الصيانة بالحالة: ${finalTechState}`
        );

        // Record intervention if details provided
        if (work_performed || parts_replaced || technician_name) {
          const intervId = `maint-${Date.now()}`;
          db.prepare(`
            INSERT INTO maintenance_interventions (
              id, equipment_id, intervention_type, fault_description, work_performed,
              parts_replaced, technician_name, cost, completed_at, result_status
            ) VALUES (?, ?, 'Corrective', 'صيانة واسترجاع إلى الجاهزية', ?, ?, ?, ?, CURRENT_TIMESTAMP, 'Completed')
          `).run(
            intervId,
            equipment.id,
            work_performed || 'صيانة دورية وإصلاح الخلل',
            parts_replaced || null,
            technician_name || 'قسم الدعم الفني',
            cost ? Number(cost) : 0
          );
        }

        logAudit(session.userId, 'EQUIPMENT_REPAIR_RETURN', 'Equipment', equipment.id, `استرجاع العتاد ${equipment.inventory_number} من الصيانة بالحالة: ${finalTechState}`);
      });

      returnTx();
      return NextResponse.json({ success: true, message: 'تم استلام العتاد بعد الصيانة وإعادته للجاهزية وتوثيق بطاقة التدخل' });
    }

    // 4. Update Details
    if (action === 'update_info') {
      const targetEqId = id || body.equipment_id;
      const equipment = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId);
      if (!equipment) {
        return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });
      }
      const conflict = editConflictResponse(equipment.updated_at, body.expected_updated_at);
      if (conflict) return conflict;
      const { designation, brand, model, serial_number, technical_state, notes, metadata, components } = body;
      const category = db.prepare('SELECT * FROM equipment_categories WHERE id = ?').get(equipment.category_id);
      const metadataFields = metadataFieldsForCategory(category, EQUIPMENT_METADATA_TEMPLATES);
      const savedMetadata = cleanMetadata(metadata, metadataFields);
      const currentComponents = db.prepare(`
        SELECT id, component_type, designation, category_id, brand, model, serial_number, notes, sort_order
        FROM equipment_components
        WHERE equipment_id = ? AND is_active = 1
        ORDER BY sort_order, created_at
      `).all(id);
      const savedComponents = Array.isArray(components)
        ? cleanEquipmentComponents(components)
        : cleanEquipmentComponents(currentComponents);
      const serialValues = [
        { serial_number: String(serial_number || '').trim(), designation: String(designation || equipment.designation || '') },
        ...savedComponents,
      ].filter((item) => item.serial_number && !allowsRepeatedAccessoryNumber(item)).map((item) => item.serial_number);
      const serialKeys = serialValues.map((value) => value.toUpperCase());
      if (new Set(serialKeys).size !== serialKeys.length) {
        return NextResponse.json({ error: 'يوجد رقم تسلسلي مكرر بين الجهاز الرئيسي ومكوّناته' }, { status: 409 });
      }
      const existingSerials = new Set(db.prepare(`
        SELECT serial_number, designation, NULL AS component_type FROM equipment
        WHERE id <> ? AND serial_number IS NOT NULL AND TRIM(serial_number) <> ''
        UNION ALL
        SELECT serial_number, designation, component_type FROM equipment_components
        WHERE equipment_id <> ? AND is_active = 1
          AND serial_number IS NOT NULL AND TRIM(serial_number) <> ''
      `).all(id, id).filter((row) => !allowsRepeatedAccessoryNumber(row)).map((row) => String(row.serial_number).trim().toUpperCase()));
      const duplicateSerial = serialValues.find((value) => existingSerials.has(value.toUpperCase()));
      if (duplicateSerial) {
        return NextResponse.json({ error: `الرقم التسلسلي ${duplicateSerial} مسجل لعتاد أو مكوّن آخر` }, { status: 409 });
      }

      const existingComponents = new Map(db.prepare(`
        SELECT id FROM equipment_components WHERE equipment_id = ?
      `).all(id).map((component) => [component.id, component]));

      const updateTx = db.transaction(() => {
        db.prepare(`
          UPDATE equipment
          SET designation = ?, brand = ?, model = ?, serial_number = ?, technical_state = ?, notes = ?, metadata_json = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          designation.trim(),
          brand ? brand.trim() : null,
          model ? model.trim() : null,
          serial_number ? serial_number.trim() : null,
          technical_state || equipment.technical_state,
          notes ? notes.trim() : null,
          JSON.stringify(savedMetadata),
          id
        );

        db.prepare(`
          UPDATE equipment_components
          SET is_active = 0, removed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE equipment_id = ? AND is_active = 1
        `).run(id);
        const updateComponent = db.prepare(`
          UPDATE equipment_components
          SET component_type = ?, designation = ?, category_id = ?, brand = ?, model = ?, serial_number = ?,
              inventory_number = ?, notes = ?, sort_order = ?, is_active = 1, removed_at = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND equipment_id = ?
        `);
        const insertComponent = db.prepare(`
          INSERT INTO equipment_components (
            id, equipment_id, component_type, designation, brand, model,
            serial_number, inventory_number, category_id, notes, sort_order, original_equipment_id, parent_lot_number, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'InLot')
        `);

        const catDisplays = db.prepare("SELECT id FROM equipment_categories WHERE code = 'DISPLAYS' LIMIT 1").get()?.id;
        const catPcDesk = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1").get()?.id;
        const catStorage = db.prepare("SELECT id FROM equipment_categories WHERE code = 'STORAGE' LIMIT 1").get()?.id;
        const catPeripherals = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PERIPHERALS' LIMIT 1").get()?.id;
        const catUps = db.prepare("SELECT id FROM equipment_categories WHERE code = 'UPS' LIMIT 1").get()?.id;
        const catNetwork = db.prepare("SELECT id FROM equipment_categories WHERE code = 'NETWORK' LIMIT 1").get()?.id;
        const catComponents = db.prepare("SELECT id FROM equipment_categories WHERE code = 'COMPONENTS' LIMIT 1").get()?.id;

        savedComponents.forEach((component, cIdx) => {
          const compInvNum = component.inventory_number || `${equipment.inventory_number}/${String(component.sort_order || cIdx + 1).padStart(2, '0')}`;
          let compCatId = component.category_id;
          if (!compCatId) {
            if (component.component_type === 'MONITOR') compCatId = catDisplays;
            else if (component.component_type === 'SYSTEM_UNIT') compCatId = catPcDesk;
            else if (component.component_type === 'STORAGE_DRIVE') compCatId = catStorage || catPcDesk;
            else if (['KEYBOARD', 'MOUSE', 'VIDEO_CABLE', 'POWER_CABLE'].includes(component.component_type)) compCatId = catPeripherals || catPcDesk;
            else if (['POWER_ADAPTER', 'BATTERY'].includes(component.component_type)) compCatId = catUps;
            else if (component.component_type === 'NETWORK_MODULE') compCatId = catNetwork;
            else if (component.component_type === 'RAM') compCatId = catComponents;
            if (!compCatId) compCatId = equipment.category_id;
          }

          if (component.id && existingComponents.has(component.id)) {
            updateComponent.run(
              component.component_type, component.designation, compCatId || null, component.brand || null,
              component.model || null, component.serial_number || null, compInvNum,
              component.notes || null, component.sort_order ?? cIdx + 1, component.id, id,
            );
          } else {
            insertComponent.run(
              `cmp-${randomUUID()}`, id, component.component_type, component.designation,
              component.brand || null, component.model || null, component.serial_number || null,
              compInvNum, compCatId || null,
              component.notes || null, component.sort_order ?? cIdx + 1, id, equipment.inventory_number
            );
          }
        });
        logAudit(session.userId, 'EQUIPMENT_INFO_UPDATE', 'Equipment', id,
          `تحديث بيانات ${equipment.inventory_number} ومكوّناته (${savedComponents.length})`);
      });
      updateTx.immediate();
      return NextResponse.json({ success: true, message: `تم تحديث بيانات العتاد و${savedComponents.length} مكوّنًا بنجاح` });
    }

    // Update single component
    if (action === 'update_component') {
      const { equipment_id, component_id, designation, category_id, brand, model, serial_number, inventory_number, notes } = body;
      const targetEqId = equipment_id || id;
      if (!component_id) {
        return NextResponse.json({ error: 'معرف المكوّن مطلوب' }, { status: 400 });
      }
      let targetEq = targetEqId ? db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId) : null;
      if (!targetEq && component_id) {
        targetEq = db.prepare('SELECT e.* FROM equipment e JOIN equipment_components ec ON ec.equipment_id = e.id WHERE ec.id = ?').get(component_id);
      }
      if (!targetEq) {
        return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });
      }
      const targetComp = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
      if (!targetComp) {
        return NextResponse.json({ error: 'المكوّن غير موجود' }, { status: 404 });
      }

      const cleanDesig = String(designation || targetComp.designation).trim();
      const cleanSn = serial_number !== undefined ? String(serial_number || '').trim() || null : targetComp.serial_number;
      const cleanInv = inventory_number !== undefined ? String(inventory_number || '').trim() || null : targetComp.inventory_number;
      const targetCatId = category_id !== undefined ? (category_id || null) : targetComp.category_id;

      db.transaction(() => {
        db.prepare(`
          UPDATE equipment_components
          SET designation = ?, category_id = ?, brand = ?, model = ?, serial_number = ?, inventory_number = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND equipment_id = ?
        `).run(
          cleanDesig,
          targetCatId,
          brand !== undefined ? (String(brand || '').trim() || null) : targetComp.brand,
          model !== undefined ? (String(model || '').trim() || null) : targetComp.model,
          cleanSn,
          cleanInv || `${targetEq.inventory_number}/${String(targetComp.sort_order || 1).padStart(2, '0')}`,
          notes !== undefined ? (String(notes || '').trim() || null) : targetComp.notes,
          component_id,
          targetEq.id
        );

        logAudit(session.userId, 'EQUIPMENT_COMPONENT_UPDATE', 'Equipment', targetEq.id,
          `تم تعديل بيانات المكوّن ${cleanDesig} (رقم الجرد: ${cleanInv || '—'}، S/N: ${cleanSn || '—'}) في العتاد ${targetEq.inventory_number}`);
      })();

      return NextResponse.json({ success: true, message: `تم تحديث المكوّن «${cleanDesig}» بنجاح` });
    }

    // Add a single component to equipment
    if (action === 'add_component') {
      const {
        equipment_id, component_type, designation, category_id, brand, model,
        serial_number, inventory_number, notes,
        source_type, source_item_id
      } = body;
      const targetEqId = equipment_id || id;
      if (!targetEqId || !designation?.trim()) {
        return NextResponse.json({ error: 'معرف العتاد وتسمية المكوّن مطلوبان' }, { status: 400 });
      }
      const targetEq = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId);
      if (!targetEq) return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });

      const nextOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_so FROM equipment_components WHERE equipment_id = ?').get(targetEq.id)?.max_so || 0) + 1;
      const compInv = String(inventory_number || '').trim() || `${targetEq.inventory_number}/${String(nextOrder).padStart(2, '0')}`;

      let effectiveCatId = category_id || null;
      if (!effectiveCatId) {
        if (component_type === 'MONITOR') {
          effectiveCatId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'DISPLAYS' LIMIT 1").get()?.id;
        } else if (component_type === 'SYSTEM_UNIT') {
          effectiveCatId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PC-DESK' LIMIT 1").get()?.id;
        } else if (component_type === 'STORAGE_DRIVE') {
          effectiveCatId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'STORAGE' LIMIT 1").get()?.id || targetEq.category_id;
        } else if (['KEYBOARD', 'MOUSE', 'VIDEO_CABLE', 'POWER_CABLE'].includes(component_type)) {
          effectiveCatId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'PERIPHERALS' LIMIT 1").get()?.id || targetEq.category_id;
        } else if (['POWER_ADAPTER', 'BATTERY'].includes(component_type)) {
          effectiveCatId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'UPS' LIMIT 1").get()?.id || targetEq.category_id;
        } else if (component_type === 'NETWORK_MODULE') {
          effectiveCatId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'NETWORK' LIMIT 1").get()?.id || targetEq.category_id;
        } else if (component_type === 'RAM') {
          effectiveCatId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'COMPONENTS' LIMIT 1").get()?.id || targetEq.category_id;
        }
        if (!effectiveCatId) effectiveCatId = targetEq.category_id;
      }

      db.transaction(() => {
        if (source_type === 'detached_component' && source_item_id) {
          // Re-attach / integrate existing detached component from warehouse into this lot
          db.prepare(`
            UPDATE equipment_components
            SET equipment_id = ?,
                component_type = ?,
                category_id = COALESCE(?, category_id),
                designation = ?,
                brand = ?,
                model = ?,
                serial_number = ?,
                inventory_number = ?,
                notes = ?,
                sort_order = ?,
                is_active = 1,
                status = 'InLot',
                source_notes = COALESCE(source_notes, '') || ' | تم ضمه إلى الحزمة: ' || ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(
            targetEq.id,
            component_type || 'OTHER',
            effectiveCatId,
            designation.trim(),
            brand?.trim() || null,
            model?.trim() || null,
            serial_number?.trim() || null,
            compInv,
            notes?.trim() || null,
            nextOrder,
            targetEq.inventory_number,
            source_item_id
          );

          logAudit(session.userId, 'EQUIPMENT_COMPONENT_REINTEGRATE', 'Equipment', targetEq.id,
            `تم ضم مكوّن من رصيد المخزن ${designation.trim()} (S/N: ${serial_number || 'بدون'}، رقم الجرد: ${compInv}) إلى العتاد ${targetEq.inventory_number}`);
        } else if (source_type === 'standalone_equipment' && source_item_id) {
          // Convert standalone equipment from warehouse into a sub-component of this lot
          const sourceEq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(source_item_id);
          const compId = `cmp-${randomUUID()}`;
          const noteText = sourceEq
            ? `تم ضمه من عتاد مستقل بالمخزن (رقم الجرد السابق: ${sourceEq.inventory_number})`
            : 'تم ضمه من عتاد مستقل بالمخزن';

          db.prepare(`
            INSERT INTO equipment_components (
              id, equipment_id, component_type, designation, brand, model,
              serial_number, inventory_number, category_id, notes, sort_order, original_equipment_id, parent_lot_number, status, source_notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'InLot', ?)
          `).run(
            compId,
            targetEq.id,
            component_type || 'OTHER',
            designation.trim(),
            brand?.trim() || null,
            model?.trim() || null,
            serial_number?.trim() || null,
            compInv,
            sourceEq?.category_id || effectiveCatId,
            notes?.trim() || null,
            nextOrder,
            targetEq.id,
            targetEq.inventory_number,
            noteText
          );

          if (sourceEq) {
            db.prepare(`
              UPDATE equipment
              SET logistic_state = 'InLot',
                  accounting_state = 'Archived',
                  parent_lot_number = ?,
                  notes = COALESCE(notes, '') || ' | تم ضمه كعنصر داخل الحزمة ' || ?,
                  updated_at = CURRENT_TIMESTAMP
              WHERE id = ?
            `).run(targetEq.inventory_number, targetEq.inventory_number, source_item_id);
          }

          logAudit(session.userId, 'EQUIPMENT_COMPONENT_ABSORB', 'Equipment', targetEq.id,
            `تم ضم العتاد المستقل ${sourceEq?.inventory_number || source_item_id} كعنصر داخل الحزمة ${targetEq.inventory_number}`);
        } else {
          // Standard creation of a new component
          const compId = `cmp-${randomUUID()}`;
          db.prepare(`
            INSERT INTO equipment_components (
              id, equipment_id, component_type, designation, brand, model,
              serial_number, inventory_number, category_id, notes, sort_order, original_equipment_id, parent_lot_number, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'InLot')
          `).run(
            compId,
            targetEq.id,
            component_type || 'OTHER',
            designation.trim(),
            brand?.trim() || null,
            model?.trim() || null,
            serial_number?.trim() || null,
            compInv,
            effectiveCatId,
            notes?.trim() || null,
            nextOrder,
            targetEq.id,
            targetEq.inventory_number
          );

          logAudit(session.userId, 'EQUIPMENT_COMPONENT_ADD', 'Equipment', targetEq.id,
            `تمت إضافة المكوّن ${designation.trim()} (رقم الجرد: ${compInv}) إلى العتاد ${targetEq.inventory_number}`);
        }
      })();

      return NextResponse.json({ success: true, message: `تمت إضافة المكوّن «${designation.trim()}» بنجاح` });
    }

    // Delete a single component from equipment
    if (action === 'delete_component') {
      const { equipment_id, component_id } = body;
      const targetEqId = equipment_id || id;
      if (!component_id) {
        return NextResponse.json({ error: 'معرف المكوّن مطلوب' }, { status: 400 });
      }
      let targetEq = targetEqId ? db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId) : null;
      if (!targetEq && component_id) {
        targetEq = db.prepare('SELECT e.* FROM equipment e JOIN equipment_components ec ON ec.equipment_id = e.id WHERE ec.id = ?').get(component_id);
      }
      if (!targetEq) return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });
      const targetComp = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
      if (!targetComp) return NextResponse.json({ error: 'المكوّن غير موجود' }, { status: 404 });

      db.transaction(() => {
        db.prepare(`
          UPDATE equipment_components
          SET is_active = 0, status = 'Removed', removed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND equipment_id = ?
        `).run(component_id, targetEq.id);

        logAudit(session.userId, 'EQUIPMENT_COMPONENT_DELETE', 'Equipment', targetEq.id,
          `تم حذف المكوّن ${targetComp.designation} من العتاد ${targetEq.inventory_number}`);
      })();

      return NextResponse.json({ success: true, message: `تم حذف المكوّن «${targetComp.designation}» من الحزمة بنجاح` });
    }

    // Detach component from equipment lot into stock
    if (action === 'detach_component') {
      const { equipment_id, component_id, reason } = body;
      const targetEqId = equipment_id || id;
      if (!component_id) {
        return NextResponse.json({ error: 'معرف المكوّن مطلوب' }, { status: 400 });
      }
      let equipment = targetEqId ? db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId) : null;
      if (!equipment && component_id) {
        equipment = db.prepare('SELECT e.* FROM equipment e JOIN equipment_components ec ON ec.equipment_id = e.id WHERE ec.id = ?').get(component_id);
      }
      if (!equipment) {
        return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });
      }
      const component = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
      if (!component) {
        return NextResponse.json({ error: 'المكوّن المطلوب غير موجود' }, { status: 404 });
      }

      db.transaction(() => {
        db.prepare(`
          UPDATE equipment_components
          SET is_active = 0,
              status = 'Detached',
              detached_at = CURRENT_TIMESTAMP,
              original_equipment_id = COALESCE(original_equipment_id, ?),
              parent_lot_number = COALESCE(parent_lot_number, ?),
              source_notes = COALESCE(source_notes, '') || ' | تم اقتطاعه من الحزمة: ' || ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(equipment.id, equipment.inventory_number, reason || 'اقتطاع مكوّن بالمخزن', component_id);

        logAudit(session.userId, 'EQUIPMENT_COMPONENT_DETACH', 'Equipment', equipment.id,
          `تم اقتطاع المكوّن ${component.designation} (S/N: ${component.serial_number || 'بدون'}) من العتاد ${equipment.inventory_number}. السبب: ${reason || 'اقتطاع بالمخزن'}`);
      })();

      return NextResponse.json({ success: true, message: `تم اقتطاع المكوّن «${component.designation}» بنجاح وإبقاؤه بالمخزن` });
    }

    // Transfer component between equipments
    if (action === 'transfer_component') {
      const { source_equipment_id, target_equipment_id, component_id, notes } = body;
      const sId = source_equipment_id || body.equipment_id || id;
      const tId = target_equipment_id;
      if (!tId || !component_id) {
        return NextResponse.json({ error: 'معرف العتاد المستهدف والمكوّن مطلوبان' }, { status: 400 });
      }
      let sourceEq = sId ? db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(sId, sId) : null;
      if (!sourceEq && component_id) {
        sourceEq = db.prepare('SELECT e.* FROM equipment e JOIN equipment_components ec ON ec.equipment_id = e.id WHERE ec.id = ?').get(component_id);
      }
      const targetEq = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(tId, tId);
      if (!sourceEq) return NextResponse.json({ error: 'العتاد المصدر غير موجود' }, { status: 404 });
      if (!targetEq) return NextResponse.json({ error: 'العتاد المستهدف غير موجود' }, { status: 404 });
      const component = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
      if (!component) return NextResponse.json({ error: 'المكوّن المطلوب غير موجود' }, { status: 404 });

      db.transaction(() => {
        const nextSortOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_so FROM equipment_components WHERE equipment_id = ?').get(targetEq.id)?.max_so || 0) + 1;
        db.prepare(`
          UPDATE equipment_components
          SET equipment_id = ?,
              original_equipment_id = COALESCE(original_equipment_id, ?),
              parent_lot_number = COALESCE(parent_lot_number, ?),
              status = 'InLot',
              is_active = 1,
              sort_order = ?,
              source_notes = COALESCE(source_notes, '') || ' | تم نقله من العتاد ' || ? || ' إلى ' || ?,
              notes = COALESCE(notes, '') || ' | منقول من ' || ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          targetEq.id,
          sourceEq.id,
          sourceEq.inventory_number,
          nextSortOrder,
          sourceEq.inventory_number,
          targetEq.inventory_number,
          sourceEq.inventory_number,
          component_id
        );

        logAudit(session.userId, 'EQUIPMENT_COMPONENT_TRANSFER', 'Equipment', targetEq.id,
          `تم نقل المكوّن ${component.designation} (S/N: ${component.serial_number || 'بدون'}) من العتاد ${sourceEq.inventory_number} إلى العتاد ${targetEq.inventory_number}`);
      })();

      return NextResponse.json({ success: true, message: `تم نقل المكوّن «${component.designation}» إلى العتاد ${targetEq.inventory_number} بنجاح` });
    }

    // Convert component to standalone asset
    if (action === 'convert_component_to_asset') {
      const { equipment_id, component_id, category_id, inventory_number, location_id, designation } = body;
      const targetEqId = equipment_id || id;
      if (!component_id) {
        return NextResponse.json({ error: 'معرف المكوّن مطلوب' }, { status: 400 });
      }
      let equipment = targetEqId ? db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(targetEqId, targetEqId) : null;
      if (!equipment && component_id) {
        equipment = db.prepare('SELECT e.* FROM equipment e JOIN equipment_components ec ON ec.equipment_id = e.id WHERE ec.id = ?').get(component_id);
      }
      if (!equipment) return NextResponse.json({ error: 'العتاد المطلوب غير موجود' }, { status: 404 });
      const component = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
      if (!component) return NextResponse.json({ error: 'المكوّن المطلوب غير موجود' }, { status: 404 });

      // Determine category
      let targetCategoryId = category_id || component.category_id;
      if (!targetCategoryId) {
        if (component.component_type === 'MONITOR') {
          targetCategoryId = db.prepare("SELECT id FROM equipment_categories WHERE code = 'DISPLAYS' OR name LIKE '%شاش%' LIMIT 1").get()?.id;
        }
        if (!targetCategoryId) targetCategoryId = equipment.category_id;
      }

      let invNum = inventory_number?.trim();
      if (!invNum) {
        const candidate = component.inventory_number?.trim();
        const existing = candidate ? db.prepare('SELECT id FROM equipment WHERE inventory_number = ?').get(candidate) : null;
        if (candidate && !existing) {
          invNum = candidate;
        } else {
          invNum = `${equipment.inventory_number}-${component.component_type === 'MONITOR' ? 'ECR' : 'CMP'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        }
      }
      const newEqId = `eq-${randomUUID()}`;
      const parentLotNum = component.parent_lot_number || equipment.inventory_number;

      db.transaction(() => {
        db.prepare(`
          INSERT INTO equipment (
            id, inventory_number, designation, category_id, brand, model, serial_number,
            accounting_unit_id, custodian_unit_id, location_id,
            technical_state, accounting_state, logistic_state, parent_lot_number, notes, metadata_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Functional', 'Registered', 'InStock', ?, ?, '{}')
        `).run(
          newEqId,
          invNum,
          designation?.trim() || component.designation,
          targetCategoryId,
          component.brand || equipment.brand || null,
          component.model || equipment.model || null,
          component.serial_number || null,
          equipment.accounting_unit_id,
          equipment.custodian_unit_id,
          location_id || equipment.location_id,
          parentLotNum,
          `مقتطع من الحزمة رقم ${parentLotNum} (تحويل مكوّن إلى عتاد مستقل)`
        );

        db.prepare(`
          UPDATE equipment_components
          SET is_active = 0, status = 'ConvertedToAsset', detached_at = CURRENT_TIMESTAMP,
              source_notes = COALESCE(source_notes, '') || ' | تم تحويله إلى عتاد مستقل برقم جرد ' || ?,
              parent_lot_number = COALESCE(parent_lot_number, ?),
              original_equipment_id = COALESCE(original_equipment_id, ?),
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(invNum, parentLotNum, equipment.id, component_id);

        logAudit(session.userId, 'EQUIPMENT_COMPONENT_CONVERT', 'Equipment', newEqId,
          `تم تحويل المكوّن ${component.designation} من العتاد ${equipment.inventory_number} إلى عتاد مستقل رقم ${invNum} (أصل الحزمة: ${parentLotNum})`);
      })();

      return NextResponse.json({
        success: true,
        message: `تم تحويل المكوّن «${component.designation}» إلى عتاد مستقل برقم جرد ${invNum}`,
        new_equipment_id: newEqId,
        inventory_number: invNum,
      });
    }

    // Reintegrate component back into its original lot (إعادة لم الشمل وإرجاعه للمجموعة)
    if (action === 'reintegrate_component') {
      const { component_id, standalone_equipment_id, reason } = body;
      if (!component_id && !standalone_equipment_id) {
        return NextResponse.json({ error: 'معرف المكوّن أو العتاد المستقل مطلوب' }, { status: 400 });
      }

      let component = null;
      let standaloneEq = null;

      if (standalone_equipment_id) {
        standaloneEq = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(standalone_equipment_id, standalone_equipment_id);
      }

      if (component_id) {
        component = db.prepare('SELECT * FROM equipment_components WHERE id = ?').get(component_id);
      } else if (standaloneEq) {
        component = db.prepare(`
          SELECT * FROM equipment_components 
          WHERE (
            inventory_number = ? 
            OR source_notes LIKE '%' || ? || '%'
            OR (serial_number = ? AND serial_number IS NOT NULL AND serial_number != '')
          )
          ORDER BY updated_at DESC LIMIT 1
        `).get(standaloneEq.inventory_number, standaloneEq.inventory_number, standaloneEq.serial_number || '___NONE___');
      }

      if (!component && !standaloneEq) {
        return NextResponse.json({ error: 'المكوّن أو العتاد المطلوب غير موجود' }, { status: 404 });
      }

      // If component is ConvertedToAsset, resolve standaloneEq if needed
      if (component && component.status === 'ConvertedToAsset' && !standaloneEq) {
        const match = component.source_notes?.match(/تم تحويله إلى عتاد مستقل برقم جرد ([^\s|]+)/);
        const assetInvNum = match ? match[1] : component.inventory_number;
        if (assetInvNum) {
          standaloneEq = db.prepare('SELECT * FROM equipment WHERE inventory_number = ?').get(assetInvNum);
        }
        if (!standaloneEq && component.serial_number) {
          standaloneEq = db.prepare('SELECT * FROM equipment WHERE serial_number = ? AND parent_lot_number = ?').get(component.serial_number, component.parent_lot_number);
        }
      }

      // If standaloneEq exists, check that it is in Magasin (InStock) before reintegration
      if (standaloneEq && standaloneEq.logistic_state !== 'InStock' && standaloneEq.logistic_state !== 'Reintegrated') {
        return NextResponse.json({
          error: `لا يمكن إعادة ضم هذا العتاد حالياً لأنه في وضعية (${standaloneEq.logistic_state}). يجب إرجاعه واستلامه بالمخزن بسند استرجاع C12 أولاً.`
        }, { status: 400 });
      }

      // Find original parent lot
      const parentLotId = component?.original_equipment_id;
      const parentLotNum = component?.parent_lot_number || standaloneEq?.parent_lot_number;
      let parentLot = parentLotId ? db.prepare('SELECT * FROM equipment WHERE id = ?').get(parentLotId) : null;
      if (!parentLot && parentLotNum) {
        parentLot = db.prepare('SELECT * FROM equipment WHERE inventory_number = ?').get(parentLotNum);
      }

      if (!parentLot) {
        return NextResponse.json({ error: 'الحزمة الأصلية (Lot) غير موجودة' }, { status: 404 });
      }

      db.transaction(() => {
        // If standalone equipment exists, archive it
        if (standaloneEq) {
          db.prepare(`
            UPDATE equipment
            SET logistic_state = 'Reintegrated',
                accounting_state = 'Archived',
                notes = COALESCE(notes, '') || ' | ' || ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(`تمت إعادة لم الشمل وضمه كعنصر داخل الحزمة الأصلية ${parentLot.inventory_number}`, standaloneEq.id);
        }

        // Reactivate component in parent lot
        if (component) {
          const nextSortOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_so FROM equipment_components WHERE equipment_id = ?').get(parentLot.id)?.max_so || 0) + 1;
          db.prepare(`
            UPDATE equipment_components
            SET equipment_id = ?,
                is_active = 1,
                status = 'InLot',
                detached_at = NULL,
                sort_order = ?,
                source_notes = COALESCE(source_notes, '') || ' | تم إعادة لم الشمل وإرجاعه للحزمة الأصلية بالمخزن: ' || ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(parentLot.id, nextSortOrder, reason || 'إعادة لم الشمل بالمخزن', component.id);
        } else if (standaloneEq) {
          const nextSortOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_so FROM equipment_components WHERE equipment_id = ?').get(parentLot.id)?.max_so || 0) + 1;
          db.prepare(`
            INSERT INTO equipment_components (
              id, equipment_id, component_type, designation, brand, model,
              serial_number, inventory_number, notes, sort_order, is_active,
              original_equipment_id, parent_lot_number, status, source_notes
            ) VALUES (?, ?, 'OTHER', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'InLot', ?)
          `).run(
            `comp-${randomUUID()}`,
            parentLot.id,
            standaloneEq.designation,
            standaloneEq.brand,
            standaloneEq.model,
            standaloneEq.serial_number,
            standaloneEq.inventory_number,
            standaloneEq.notes,
            nextSortOrder,
            parentLot.id,
            parentLot.inventory_number,
            'تمت إعادة الضم من عتad مستقل'
          );
        }

        logAudit(session.userId, 'EQUIPMENT_COMPONENT_REINTEGRATE', 'Equipment', parentLot.id,
          `تمت إعادة لم الشمل وضم المكوّن ${component?.designation || standaloneEq?.designation} إلى الحزمة الأصلية ${parentLot.inventory_number}`);
      })();

      return NextResponse.json({
        success: true,
        message: `تمت إعادة لم الشمل وإرجاع المكوّن بنجاح إلى الحزمة الأصلية «${parentLot.inventory_number}»`,
        parent_lot_id: parentLot.id,
        parent_lot_number: parentLot.inventory_number,
      });
    }

    return NextResponse.json({ error: 'إجراء غير مدعوم' }, { status: 400 });
  } catch (error) {
    console.error('Equipment PUT error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء تعديل حالة العتاد' }, { status: error.status || 500 });
  }
}
