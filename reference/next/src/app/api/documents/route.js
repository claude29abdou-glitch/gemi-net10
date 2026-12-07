import { formatDocumentNumber } from '@/lib/c12-display';
import { componentBrandModel, itemCarriesOwnSerial } from '@/lib/equipment-components';
import { NextResponse } from 'next/server';
import { historicalDocumentFields } from '@/lib/document-history';
import { randomUUID } from 'node:crypto';
import db from '@/lib/db';
import { canPerform, getCurrentSession, verifyPassword } from '@/lib/auth';
import {
  documentYear,
  freeCancelledDocumentNumbers,
  isAnnualDocumentType,
  nextAnnualDocumentNumber,
  nextSequentialDocumentNumber,
} from '@/lib/document-number';
import { C12_EXECUTION_MESSAGES, reverseC12Execution, runC12Execution } from '@/lib/c12-execution';
import { RETURN_TECHNICAL_STATES } from '@/lib/equipment-states';
import {
  deleteAcquisitionOrderCascade,
  deleteMaintenanceCaseCascade,
  purgeAccountingDocument,
} from '@/lib/cascade-delete';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;

function parseJson(value, fallback = {}) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function nullableText(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

function nextDocumentNumber(type) {
  return nextSequentialDocumentNumber(db, type);
}

function getDocumentItems(documentId) {
  // Brand / model are read from the equipment (or the lot component) so the printed
  // designation can show them: "Micro portable - HP ProBook 450". Only a system unit
  // takes the device's brand / model; an accessory shows its own. Older C12s copied the
  // device's brand + model into accessories: that exact copy is not shown.
  const savedLines = db.prepare(`
    SELECT l.*,
      CASE
        WHEN l.component_id IS NULL THEN NULLIF(TRIM(e.brand), '')
        WHEN UPPER(COALESCE(ec.component_type, '')) IN ('SYSTEM_UNIT', 'CENTRAL_UNIT')
          THEN COALESCE(NULLIF(TRIM(ec.brand), ''), NULLIF(TRIM(e.brand), ''))
        WHEN COALESCE(TRIM(ec.brand), '') = COALESCE(TRIM(e.brand), '')
          AND COALESCE(TRIM(ec.model), '') = COALESCE(TRIM(e.model), '') THEN NULL
        ELSE NULLIF(TRIM(ec.brand), '')
      END AS brand,
      CASE
        WHEN l.component_id IS NULL THEN NULLIF(TRIM(e.model), '')
        WHEN UPPER(COALESCE(ec.component_type, '')) IN ('SYSTEM_UNIT', 'CENTRAL_UNIT')
          THEN COALESCE(NULLIF(TRIM(ec.model), ''), NULLIF(TRIM(e.model), ''))
        WHEN COALESCE(TRIM(ec.brand), '') = COALESCE(TRIM(e.brand), '')
          AND COALESCE(TRIM(ec.model), '') = COALESCE(TRIM(e.model), '') THEN NULL
        ELSE NULLIF(TRIM(ec.model), '')
      END AS model
    FROM accounting_document_lines l
    LEFT JOIN equipment e ON e.id = l.equipment_id
    LEFT JOIN equipment_components ec ON ec.id = l.component_id
    WHERE l.document_id = ?
    ORDER BY l.line_order, l.created_at
  `).all(documentId);

  if (savedLines.length > 0) {
    return savedLines.map((line) => ({
      ...line,
      inventory_number: line.registration_number || line.inventory_number,
      designation: line.nomenclature || line.designation,
    }));
  }

  // Compatibility for C12 records produced before immutable lines existed.
  return db.prepare(`
    SELECT
      m.id,
      m.equipment_id,
      m.movement_type,
      m.before_state,
      m.after_state,
      e.inventory_number AS registration_number,
      e.designation AS nomenclature,
      e.brand,
      e.model,
      e.serial_number,
      c.code AS article_code,
      1 AS quantity_requested,
      1 AS quantity_delivered,
      0 AS quantity_remaining
    FROM accounting_movements m
    JOIN equipment e ON e.id = m.equipment_id
    LEFT JOIN equipment_categories c ON c.id = e.category_id
    WHERE m.document_id = ?
    ORDER BY m.occurred_at, m.created_at
  `).all(documentId).map((line) => {
    const historical = parseJson(line.after_state, parseJson(line.before_state, {}));
    return {
      ...line,
      article_code: line.article_code || historical.category_code || '',
      nomenclature: historical.designation || line.nomenclature,
      material_details: [
        historical.brand || line.brand,
        historical.model || line.model,
        historical.serial_number || line.serial_number,
      ].filter(Boolean).join(' - '),
      serial_number: historical.serial_number || line.serial_number || '',
      registration_number: historical.inventory_number || line.registration_number,
      quantity_after: 1,
    };
  });
}

function getC12ReintegrationInfo(docId, docNumber, docTitle, movementKind, docStatus, items) {
  if (movementKind === 'restitution' || /restitution|reintegration|استرجاع/i.test(docTitle || '') || docStatus === 'Cancelled') {
    return null;
  }

  const equipmentLines = (items || []).filter((item) => item.equipment_id);
  const eqIds = [...new Set(equipmentLines.map((item) => item.equipment_id))];
  if (eqIds.length === 0) return null;

  // 1. Find all restitution C12 documents referencing this distribution document
  const relatedRestitutions = db.prepare(`
    SELECT d2.id, d2.number, d2.status, d2.title, s2.payload_json
    FROM accounting_documents d2
    LEFT JOIN accounting_document_snapshots s2 ON s2.document_id = d2.id
    WHERE d2.type = 'C12' AND d2.status != 'Cancelled'
      AND (
        s2.payload_json LIKE '%"cloned_from_document_id":"' || ? || '"%'
        OR d2.title LIKE '%' || ? || '%'
        OR d2.notes LIKE '%' || ? || '%'
      )
  `).all(docId, docNumber, docNumber);

  const returnedEquipmentIds = new Set();
  const executingRestitutionNumbers = [];
  const inProgressRestitutionNumbers = [];

  for (const r of relatedRestitutions) {
    const rLines = db.prepare(`
      SELECT DISTINCT equipment_id FROM accounting_document_lines 
      WHERE document_id = ? AND equipment_id IS NOT NULL
    `).all(r.id);
    for (const line of rLines) {
      if (eqIds.includes(line.equipment_id)) {
        returnedEquipmentIds.add(line.equipment_id);
      }
    }
    if (r.status === 'Executed') {
      executingRestitutionNumbers.push(r.number);
    } else {
      inProgressRestitutionNumbers.push(r.number);
    }
  }

  // 2. Also check equipment assignments directly in case restitution was logged under another C12 reference
  for (const eqId of eqIds) {
    if (!returnedEquipmentIds.has(eqId)) {
      const restAssignment = db.prepare(`
        SELECT ea.document_id, ad.number, ad.status
        FROM equipment_assignments ea
        JOIN accounting_documents ad ON ad.id = ea.document_id
        WHERE ea.equipment_id = ?
          AND ea.assignment_type = 'RESTITUTION'
          AND ad.status <> 'Cancelled'
          AND ea.created_at >= (
            SELECT COALESCE(MIN(created_at), '1970-01-01') FROM equipment_assignments 
            WHERE equipment_id = ? AND document_id = ?
          )
        LIMIT 1
      `).get(eqId, eqId, docId);
      if (restAssignment) {
        returnedEquipmentIds.add(eqId);
        if (restAssignment.status === 'Executed') {
          if (!executingRestitutionNumbers.includes(restAssignment.number)) {
            executingRestitutionNumbers.push(restAssignment.number);
          }
        }
      }
    }
  }

  const isFullyReintegrated = eqIds.length > 0 && eqIds.every((id) => returnedEquipmentIds.has(id));
  const isPartiallyReintegrated = !isFullyReintegrated && returnedEquipmentIds.size > 0;
  const isExecuted = executingRestitutionNumbers.length > 0;

  return {
    total_equipment_count: eqIds.length,
    reintegrated_equipment_count: returnedEquipmentIds.size,
    is_fully_reintegrated: isFullyReintegrated,
    is_partially_reintegrated: isPartiallyReintegrated,
    reintegration_numbers: (executingRestitutionNumbers.length > 0 ? executingRestitutionNumbers : inProgressRestitutionNumbers).map(formatDocumentNumber),
    reintegration_state: isFullyReintegrated
      ? (isExecuted ? 'fully_reintegrated' : 'reintegration_pending_execution')
      : isPartiallyReintegrated
        ? 'partially_reintegrated'
        : 'active',
  };
}

export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    if (searchParams.get('numberPreview') === 'C12') {
      const movementKind = searchParams.get('movementKind') === 'restitution' ? 'restitution' : 'distribution';
      const consumablesOnly = movementKind === 'distribution' && searchParams.get('consumablesOnly') === '1';
      const suggested = nextAnnualDocumentNumber(db, 'C12', documentYear(), { movementKind, consumablesOnly });
      const candidate = nullableText(searchParams.get('candidate'));
      const currentId = nullableText(searchParams.get('documentId'));
      const current = currentId ? db.prepare("SELECT number FROM accounting_documents WHERE id = ? AND type = 'C12'").get(currentId) : null;
      if (currentId && !current) return NextResponse.json({ error: 'C12 introuvable' }, { status: 404 });
      try {
        const normalized = candidate
          ? normalizeManualC12Number(candidate, current?.number || suggested, currentId || '')
          : suggested;
        return NextResponse.json({ suggested, normalized, available: true });
      } catch (error) {
        return NextResponse.json({ suggested, available: false, error: error.message });
      }
    }
    const type = searchParams.get('type');
    const status = searchParams.get('status');
    const search = nullableText(searchParams.get('search'));
    const documentId = nullableText(searchParams.get('id'));
    const requestedSortBy = nullableText(searchParams.get('sortBy')) || 'issued_at';
    const sortDirection = searchParams.get('sortDirection') === 'asc' ? 'ASC' : 'DESC';
    const page = Math.max(1, Math.floor(Number(searchParams.get('page')) || 1));
    const pageSize = Math.min(50, Math.max(1, Math.floor(Number(searchParams.get('pageSize')) || 20)));

    // Specific handler for Journal C13 entries
    if (type === 'journal_c13') {
      let jSql = `
        SELECT 
          j.*,
          e.inventory_number,
          e.designation as equipment_designation,
          e.brand,
          e.model,
          e.serial_number,
          d.id as doc_id,
          d.number as doc_number,
          d.type as doc_type,
          d.status as doc_status
        FROM journal_c13 j
        LEFT JOIN equipment e ON e.id = j.equipment_id
        LEFT JOIN accounting_documents d ON d.number = j.document_number
        WHERE 1=1
      `;
      const jParams = [];
      if (search) {
        const term = `%${search}%`;
        jSql += ` AND (j.document_number LIKE ? OR j.details LIKE ? OR e.inventory_number LIKE ? OR e.designation LIKE ? OR j.direction LIKE ?)`;
        jParams.push(term, term, term, term, term);
      }
      jSql += ` ORDER BY j.recorded_at DESC`;
      const journalEntries = db.prepare(jSql).all(...jParams);
      return NextResponse.json({
        documents: [],
        journalEntries,
        isJournalC13: true,
        total: journalEntries.length,
        page: 1,
        pageSize: 50,
      });
    }

    let query = `
      SELECT 
        d.*,
        u1.name as source_unit_name,
        u1.code as source_unit_code,
        u1.name_fr as source_unit_name_fr,
        u1.name_ar as source_unit_name_ar,
        up1.name as source_unit_parent_name,
        up1.name_ar as source_unit_parent_name_ar,
        up1.name_fr as source_unit_parent_name_fr,
        u2.name as target_unit_name,
        u2.code as target_unit_code,
        u2.name_fr as target_unit_name_fr,
        u2.name_ar as target_unit_name_ar,
        up2.name as target_unit_parent_name,
        up2.name_ar as target_unit_parent_name_ar,
        up2.name_fr as target_unit_parent_name_fr,
        pe.full_name_ar as personnel_full_name_ar,
        pe.first_name as personnel_first_name,
        pe.last_name as personnel_last_name,
        pe.matricule as personnel_matricule,
        pr.label_ar as personnel_rank_label_ar,
        pr.label_fr as personnel_rank_label_fr,
        ppos.label_ar as personnel_position_label_ar,
        pjob.label_ar as personnel_job_post_label_ar,
        (SELECT ao.id FROM acquisition_orders ao WHERE ao.c11_document_id = d.id LIMIT 1) AS acquisition_order_id,
        (SELECT COUNT(*) FROM accounting_movements WHERE document_id = d.id) as movements_count
      FROM accounting_documents d
      LEFT JOIN organizational_units u1 ON d.source_unit_id = u1.id
      LEFT JOIN organizational_units up1 ON u1.parent_id = up1.id
      LEFT JOIN organizational_units u2 ON d.target_unit_id = u2.id
      LEFT JOIN organizational_units up2 ON u2.parent_id = up2.id
      LEFT JOIN personnel pe ON pe.id = d.personnel_id
      LEFT JOIN ranks pr ON pr.id = pe.rank_id
      LEFT JOIN positions ppos ON ppos.id = pe.position_id
      LEFT JOIN job_posts pjob ON pjob.id = pe.job_post_id
      WHERE 1=1
    `;
    const params = [];

    const serviceId = nullableText(searchParams.get('serviceId') || searchParams.get('unit_id'));
    if (serviceId) {
      query += ` AND (d.target_unit_id = ? OR d.source_unit_id = ?)`;
      params.push(serviceId, serviceId);
    }

    if (type && type !== 'C13' && type !== 'all') {
      query += ` AND d.type = ?`;
      params.push(type);
    }
    if (documentId) {
      query += ` AND d.id = ?`;
      params.push(documentId);
    }
    if (status) {
      query += ` AND d.status = ?`;
      params.push(status);
    }
    if (search) {
      const term = `%${search}%`;
      query += ` AND (
        d.number LIKE ? OR d.title LIKE ? OR d.notes LIKE ?
        OR d.movement_order_number LIKE ? OR d.exit_voucher_number LIKE ?
        OR u2.code LIKE ? OR u2.name LIKE ? OR u2.name_fr LIKE ? OR u2.name_ar LIKE ?
        OR u1.code LIKE ? OR u1.name LIKE ? OR u1.name_fr LIKE ? OR u1.name_ar LIKE ?
        OR EXISTS (
          SELECT 1 FROM accounting_document_lines l
          LEFT JOIN equipment e ON e.id = l.equipment_id
          LEFT JOIN consumables c ON c.id = l.consumable_id
          WHERE l.document_id = d.id AND (
            l.registration_number LIKE ? OR l.nomenclature LIKE ? OR
            l.material_details LIKE ? OR e.serial_number LIKE ? OR c.code LIKE ?
          )
        )
        OR EXISTS (
          SELECT 1 FROM personnel p WHERE p.id = d.personnel_id AND (
            p.matricule LIKE ? OR (p.last_name || ' ' || p.first_name) LIKE ? OR p.full_name_ar LIKE ?
          )
        )
      )`;
      params.push(
        term, term, term, term, term,
        term, term, term, term,
        term, term, term, term,
        term, term, term, term, term,
        term, term, term
      );
    }

    const total = db.prepare(`SELECT COUNT(*) AS count FROM (${query})`).get(...params).count;
    const sortColumns = {
      type: 'd.type COLLATE NOCASE',
      number: 'd.number COLLATE NOCASE',
      issued_at: 'd.issued_at',
      units: "(COALESCE(u1.name, '') || ' ' || COALESCE(u2.name, '')) COLLATE NOCASE",
      status: 'd.status COLLATE NOCASE',
    };
    const orderColumn = sortColumns[requestedSortBy] || sortColumns.issued_at;
    query += ` ORDER BY ${orderColumn} ${sortDirection}, d.created_at ${sortDirection} LIMIT ? OFFSET ?`;
    const rows = db.prepare(query).all(...params, pageSize, (page - 1) * pageSize);
    const snapshotStmt = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?');
    const documents = rows.map((document) => {
      const snapshot = parseJson(snapshotStmt.get(document.id)?.payload_json, {});
      const savedPersonnel = snapshot.personnel || snapshot.beneficiary_personnel || {};
      if (document.type === 'C12') {
        snapshot.beneficiary_personnel = {
          ...savedPersonnel,
          full_name_ar: savedPersonnel.full_name_ar || snapshot.receiver_name_ar || document.personnel_full_name_ar || '',
          rank_label_ar: savedPersonnel.rank_label_ar || snapshot.receiver_rank_ar || document.personnel_rank_label_ar || '',
          position_label_ar: savedPersonnel.position_label_ar || document.personnel_position_label_ar || '',
          job_post_label_ar: savedPersonnel.job_post_label_ar || document.personnel_job_post_label_ar || '',
        };
      }
      const movementKind = snapshot.movement_kind || (document.type === 'C12' ? (/restitution|reintegration|استرجاع/i.test(document.title || '') ? 'restitution' : 'distribution') : null);
      const items = getDocumentItems(document.id);
      const reintegrationInfo = document.type === 'C12'
        ? getC12ReintegrationInfo(document.id, document.number, document.title, movementKind, document.status, items)
        : null;

      return {
        ...historicalDocumentFields(document, snapshot),
        display_number: document.cancelled_original_number || document.number,
        snapshot,
        movement_kind: movementKind,
        items,
        reintegration_info: reintegrationInfo,
      };
    });

    return NextResponse.json({ documents, total, page, pageSize });
  } catch (error) {
    console.error('Documents GET error:', error);
    return NextResponse.json({ error: 'تعذر جلب قائمة السندات' }, { status: 500 });
  }
}

function executeC12Document(doc, session) {
  const { movementKind } = runC12Execution(doc, session);
  return NextResponse.json({ success: true, message: C12_EXECUTION_MESSAGES[movementKind] });
}

export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (!canPerform(session, 'documents')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية إنشاء السندات' }, { status: 403 });
    }
    const body = await req.json();
    const { id } = createDocumentCore(body, session);
    return NextResponse.json({ success: true, message: 'تم إنشاء السند واعتماده بنجاح، وهو جاهز للطباعة والإمضاء والإرسال', id });
  } catch (error) {
    console.error('Documents POST error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء إنشاء السند' }, { status: error.status || 500 });
  }
}

function httpError(message, status) {
  return Object.assign(new Error(message), { status });
}

// "C12 05/2026" → "C12|5|2026", "C12C 05/2026" → "C12C|5|2026", "05/2026" → "C12|5|2026".
function c12SeriesKey(number) {
  const match = String(number || '').trim().toUpperCase().match(/^(?:(C12[RC]?)[\s-]*)?(\d+)\s*\/\s*(\d{4})$/);
  return match ? `${match[1] || 'C12'}|${Number(match[2])}|${match[3]}` : null;
}

// A number typed by hand ("7/2026", "C12 07/2026") is stored in the document's own series
// (C12, C12R réintégration, C12C consommables) and must not be used by another C12 of it.
function normalizeManualC12Number(input, currentNumber, documentId) {
  const prefix = (String(currentNumber || '').match(/^(C12[RC]?)(?=[\s-])/i)?.[1] || 'C12').toUpperCase();
  const raw = String(input || '').trim().toUpperCase().replace(/^C\s*12\s*[RC]?[\s-]*/, '');
  const match = raw.match(/^(\d{1,4})\s*\/\s*(\d{4})$/);
  if (!match || Number(match[1]) < 1) {
    throw httpError('Numéro C12 invalide : saisissez NN/AAAA (ex. 07/2026)', 400);
  }
  const normalized = `${prefix} ${String(Number(match[1])).padStart(2, '0')}/${match[2]}`;
  const key = c12SeriesKey(normalized);
  const clash = db.prepare(`
    SELECT id, number FROM accounting_documents
    WHERE type = 'C12' AND id <> ? AND status <> 'Cancelled' AND number NOT LIKE '%_ANNULE_%'
  `).all(documentId).find((row) => c12SeriesKey(row.number) === key);
  if (clash) {
    throw httpError(`Le numéro ${normalized.replace(/^C12[RC]/, 'C12')} est déjà utilisé par un autre C12 de la même série`, 409);
  }
  return normalized;
}

// Add / remove items of an existing C12 (and optionally change its number by hand).
// Everything runs in one transaction: the C12 is reverted (equipment and consumables go
// back to where they were), its lines are rebuilt from the new selection, then it is
// executed again. Its id, issue date and execution date are kept.
function editC12Items(doc, body, session) {
  if (doc.type !== 'C12') throw httpError('Seuls les bons C12 peuvent être modifiés ici', 400);
  if (doc.status === 'Cancelled') throw httpError('Un C12 annulé ne peut pas être modifié', 400);
  const maintenanceLink = db.prepare('SELECT id FROM maintenance_cases WHERE reintegration_document_id = ?').get(doc.id);
  if (maintenanceLink) {
    throw httpError('Ce C12 a été généré par un dossier de maintenance : modifiez-le depuis la maintenance', 409);
  }

  const snapshot = parseJson(db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(doc.id)?.payload_json, {});
  const movementKind = ['distribution', 'restitution', 'reassignment'].includes(body.movement_kind)
    ? body.movement_kind
    : (['restitution', 'reassignment'].includes(snapshot.movement_kind) ? snapshot.movement_kind : 'distribution');
  const issuedAt = nullableText(body.issued_at) || doc.issued_at;
  if (!/^\d{4}-\d{2}-\d{2}/.test(issuedAt)) throw httpError('Date du C12 invalide', 400);
  const number = nullableText(body.number) && comparableDocNumber(body.number) !== comparableDocNumber(doc.number)
    ? normalizeManualC12Number(body.number, doc.number, doc.id)
    : doc.number;
  const before = getDocumentItems(doc.id).map((line) => line.registration_number || line.nomenclature);

  db.transaction(() => {
    if (doc.status === 'Executed') revertDocumentExecution(doc);
    db.prepare('DELETE FROM journal_c13 WHERE movement_id IN (SELECT id FROM accounting_movements WHERE document_id = ?)').run(doc.id);
    db.prepare('DELETE FROM accounting_movements WHERE document_id = ?').run(doc.id);
    db.prepare('DELETE FROM consumable_movements WHERE document_id = ?').run(doc.id);
    db.prepare('DELETE FROM accounting_document_lines WHERE document_id = ?').run(doc.id);
    db.prepare('DELETE FROM accounting_document_snapshots WHERE document_id = ?').run(doc.id);

    createDocumentCore({
      ...body,
      type: 'C12',
      movement_kind: movementKind,
      clone_from_document_id: snapshot.cloned_from_document_id || null,
    }, session, { id: doc.id, number });

    db.prepare('UPDATE accounting_documents SET issued_at = ? WHERE id = ?').run(issuedAt, doc.id);
    // The execution date stays the original one (it is printed on the C12).
    if (doc.executed_at) {
      db.prepare('UPDATE accounting_documents SET executed_at = ? WHERE id = ?').run(doc.executed_at, doc.id);
    }
    const after = getDocumentItems(doc.id).map((line) => line.registration_number || line.nomenclature);
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, 'EDIT_C12_ITEMS', 'AccountingDocument', ?, ?)
    `).run(makeId('audit'), session.userId, doc.id, JSON.stringify({
      number: doc.number,
      new_number: number !== doc.number ? number : undefined,
      removed: before.filter((item) => !after.includes(item)),
      added: after.filter((item) => !before.includes(item)),
    }));
  }).immediate();

  return NextResponse.json({ success: true, id: doc.id, number, message: `${formatDocumentNumber(number)} modifié` });
}

function reorderC12Lines(doc, body, session) {
  if (doc.type !== 'C12' || doc.status === 'Cancelled') {
    throw httpError('Ce C12 ne peut pas être réordonné', 400);
  }
  const current = db.prepare('SELECT id FROM accounting_document_lines WHERE document_id = ? ORDER BY line_order, created_at').all(doc.id).map((line) => line.id);
  const requested = body.line_ids;
  if (!Array.isArray(requested) || current.length === 0 || requested.length !== current.length
    || new Set(requested).size !== current.length || requested.some((id) => !current.includes(id))) {
    throw httpError('La liste des lignes du C12 est invalide ou a changé', 409);
  }
  db.transaction(() => {
    const update = db.prepare('UPDATE accounting_document_lines SET line_order = ? WHERE id = ? AND document_id = ?');
    requested.forEach((id, index) => update.run(index + 1, id, doc.id));
    db.prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, 'REORDER_C12_LINES', 'AccountingDocument', ?, ?)`)
      .run(makeId('audit'), session.userId, doc.id, JSON.stringify({ before: current, after: requested }));
  }).immediate();
  return NextResponse.json({ success: true, line_ids: requested });
}

// Standalone C11/C7 documents have no stock movements. Rebuild their printable
// snapshot in place so corrected articles and parties remain on the same document.
function editStandaloneDocument(doc, body, session) {
  if (!['C11', 'C7'].includes(doc.type) || doc.status === 'Cancelled') {
    throw httpError('Ce document ne peut pas être modifié ici', 400);
  }
  if (doc.type === 'C11' && db.prepare('SELECT id FROM acquisition_orders WHERE c11_document_id = ?').get(doc.id)) {
    throw httpError('Modifiez ce C11 depuis le dossier d’acquisition lié', 409);
  }
  if (doc.type === 'C7' && db.prepare('SELECT id FROM maintenance_cases WHERE c7_document_id = ?').get(doc.id)) {
    throw httpError('Modifiez ce C7 depuis le dossier de maintenance lié', 409);
  }
  const number = nullableText(body.number).toUpperCase();
  if (!number) throw httpError('Le numéro du document est obligatoire', 400);
  if (db.prepare("SELECT id FROM accounting_documents WHERE number = ? AND id <> ? AND status != 'Cancelled'").get(number, doc.id)) {
    throw httpError(`Le numéro ${number} est déjà utilisé`, 409);
  }
  const issuedAt = doc.type === 'C11' ? nullableText(body.c11_document_date) : nullableText(body.issued_at);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedAt)) throw httpError('Date du document invalide', 400);
  db.transaction(() => {
    db.prepare('DELETE FROM accounting_document_lines WHERE document_id = ?').run(doc.id);
    db.prepare('DELETE FROM accounting_document_snapshots WHERE document_id = ?').run(doc.id);
    createDocumentCore({ ...body, type: doc.type }, session, { id: doc.id, number });
    db.prepare(`UPDATE accounting_documents SET status = 'Approved', issued_at = ?,
      movement_order_number = ?, movement_order_date = ?, equipment_plan_year = ?,
      exit_voucher_number = ?, exit_voucher_date = ?, is_out_of_plan = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`).run(
      issuedAt,
      doc.type === 'C11' ? nullableText(body.c11_movement_order_number) || null : null,
      doc.type === 'C11' ? nullableText(body.c11_movement_order_date) || null : null,
      doc.type === 'C11' ? nullableText(body.c11_plan_year) || null : null,
      doc.type === 'C11' ? nullableText(body.c11_exit_voucher_number) || null : null,
      doc.type === 'C11' ? nullableText(body.c11_exit_voucher_date) || null : null,
      doc.type === 'C11' && body.c11_is_out_of_plan ? 1 : 0,
      doc.id,
    );
    db.prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, 'EDIT_STANDALONE_DOCUMENT', 'AccountingDocument', ?, ?)`)
      .run(makeId('audit'), session.userId, doc.id, JSON.stringify({ old_number: doc.number, number, type: doc.type }));
  }).immediate();
  return NextResponse.json({ success: true, id: doc.id, number, message: `${doc.type} ${number} modifié` });
}

// Creates a document from the form body. Errors are thrown (with .status) so a caller
// running it inside a transaction rolls everything back.
// `reuse` rebuilds an existing C12 in place (same id, number and issue date): used to
// add or remove items of a C12 after its creation.
function createDocumentCore(body, session, reuse = null) {
  {
    const {
      type, number, title, issued_at, source_unit_id, target_unit_id, notes,
      personnel_id, source_personnel_id, position_id, movement_kind, movement_reason,
      c11_operation, c11_supplier_name, c11_recipient_name,
      c11_supporting_document, c11_registry_number,
      c11_dispatch_reference, c11_transfer_reference,
      c11_movement_order_number, c11_movement_order_date, c11_plan_year,
      c11_document_date, c11_exit_voucher_number, c11_exit_voucher_date,
      c11_is_out_of_plan, c11_expected_lines,
      equipment_ids, equipment_return_states, consumable_quantities, clone_from_document_id,
      equipment_components_selection,
      equipment_components_customizations,
    } = body;

    if (!type) {
      throw httpError('نوع السند حقل إجباري', 400);
    }

    freeCancelledDocumentNumbers(db, type);
    const usesAnnualSequence = isAnnualDocumentType(type);
    const annualYear = type === 'C11' ? documentYear(c11_document_date)
      : ['C7', 'C12'].includes(type) ? documentYear(issued_at) : documentYear();
    let cleanNum = reuse
      ? reuse.number
      : usesAnnualSequence
        ? ''
        : nullableText(number).toUpperCase() || nextDocumentNumber(type);
    if (cleanNum && !reuse) {
      const existing = db.prepare("SELECT id FROM accounting_documents WHERE number = ? AND status != 'Cancelled' AND number NOT LIKE '%_ANNULE_%'").get(cleanNum);
      if (existing) {
        throw httpError(`رقم السند ${cleanNum} مستعمل مسبقاً وغير قابل لإعادة الاستعمال`, 400);
      }
    }

    const docId = reuse?.id || `doc-${Date.now()}`;
    const sourceUnit = source_unit_id
      ? db.prepare(`
          SELECT u.id, u.code, u.name, u.name_ar, u.name_fr, u.parent_id, u.is_accounting_entity,
                 p.name AS parent_name, p.name_ar AS parent_name_ar, p.name_fr AS parent_name_fr
          FROM organizational_units u
          LEFT JOIN organizational_units p ON p.id = u.parent_id
          WHERE u.id = ?
        `).get(source_unit_id)
      : null;
    const targetUnit = target_unit_id
      ? db.prepare(`
          SELECT u.id, u.code, u.name, u.name_ar, u.name_fr, u.parent_id, u.is_accounting_entity,
                 p.name AS parent_name, p.name_ar AS parent_name_ar, p.name_fr AS parent_name_fr
          FROM organizational_units u
          LEFT JOIN organizational_units p ON p.id = u.parent_id
          WHERE u.id = ?
        `).get(target_unit_id)
      : null;
    // A C12 is issued by an internal accounting unit (with a parent), never by an external supplier
    if (type === 'C12' && (!sourceUnit || !Number(sourceUnit.is_accounting_entity) || !sourceUnit.parent_id)) {
      throw httpError('يرجى اختيار وحدة محاسبة معتمدة لسند C12', 400);
    }
    const organization = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get() || {};
    const selectedPerson = personnel_id ? db.prepare(`
      SELECT pe.*, po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
        jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
        r.label_fr AS rank_label_fr, r.label_ar AS rank_label_ar
      FROM personnel pe
      LEFT JOIN positions po ON po.id = pe.position_id
      LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
      LEFT JOIN ranks r ON r.id = pe.rank_id
      WHERE pe.id = ? AND pe.status != 'ARCHIVED'
    `).get(personnel_id) : null;
    if (personnel_id && !selectedPerson) {
      throw httpError('Le bénéficiaire sélectionné est introuvable ou archivé', 400);
    }
    const sourcePerson = source_personnel_id ? db.prepare(`
      SELECT pe.*, po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
        jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
        r.label_fr AS rank_label_fr, r.label_ar AS rank_label_ar
      FROM personnel pe
      LEFT JOIN positions po ON po.id = pe.position_id
      LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
      LEFT JOIN ranks r ON r.id = pe.rank_id
      WHERE pe.id = ? AND pe.status != 'ARCHIVED'
    `).get(source_personnel_id) : null;
    if (source_personnel_id && !sourcePerson) {
      throw httpError('Le détenteur actuel sélectionné est introuvable ou archivé', 400);
    }
    const effectivePositionId = position_id || selectedPerson?.position_id || null;
    const c11Operations = {
      receipt: 'تحميل - استلام',
      delivery: 'تسليم - إرسال',
      free_transfer: 'تحويل مجاني - عطية',
      reform: 'إخراج عتاد للإصلاح أو الشطب',
    };
    const effectiveC11Operation = c11Operations[c11_operation] ? c11_operation : 'receipt';
    const selectedEquipmentIds = Array.isArray(equipment_ids)
      ? [...new Set(equipment_ids.map((value) => nullableText(value)).filter(Boolean))]
      : [];
    let selectedEquipment = [];
    const requestedConsumables = consumable_quantities && typeof consumable_quantities === 'object'
      ? Object.entries(consumable_quantities).map(([id, quantity]) => ({
          id: nullableText(id),
          quantity: Math.max(0, Math.floor(Number(quantity) || 0)),
        })).filter((item) => item.id && item.quantity > 0)
      : [];
    let selectedConsumables = [];
    const effectiveMovementKind = ['restitution', 'reassignment'].includes(movement_kind)
      ? movement_kind
      : 'distribution';
    const allowedReturnStates = new Set(RETURN_TECHNICAL_STATES);
    const returnStates = equipment_return_states && typeof equipment_return_states === 'object'
      ? equipment_return_states
      : {};
    const expectedC11Lines = type === 'C11' && Array.isArray(c11_expected_lines)
      ? c11_expected_lines.map((line) => ({
          designation: nullableText(line?.designation),
          quantity: Math.max(0, Number(line?.quantity) || 0),
          serial_number: effectiveC11Operation === 'reform' ? nullableText(line?.serial_number) : '',
        })).filter((line) => line.designation && line.quantity > 0)
      : [];
    if (type === 'C11' && effectiveC11Operation === 'reform' &&
      (expectedC11Lines.length === 0 || expectedC11Lines.some((line) => line.quantity !== 1 || !line.serial_number))) {
      throw httpError('Pour une réforme, saisissez chaque équipement sur une ligne avec quantité 1 et son N° de série.', 400);
    }
    if (type === 'C12') {
      if (!selectedPerson) {
        throw httpError('Le bénéficiaire ou détenteur est obligatoire pour un C12', 400);
      }
      if (!target_unit_id) {
        throw httpError('La structure destinataire est obligatoire pour un C12', 400);
      }
      if (selectedEquipmentIds.length === 0 && requestedConsumables.length === 0) {
        throw httpError('Sélectionnez au moins un équipement ou article consommable pour le C12', 400);
      }
      if (effectiveMovementKind === 'restitution' && requestedConsumables.length > 0) {
        throw httpError('لا يوجد استرجاع (إعادة إدماج) للمستهلكات: سند C12 الاسترجاع خاص بالعتاد غير المستهلك', 400);
      }
      if (effectiveMovementKind === 'reassignment' && requestedConsumables.length > 0) {
        throw httpError('La réaffectation directe des consommables n’est pas prise en charge', 400);
      }
      if (effectiveMovementKind === 'reassignment') {
        if (!sourcePerson) {
          throw httpError('Sélectionnez le détenteur actuel pour une réaffectation directe', 400);
        }
        if (sourcePerson.id === selectedPerson.id) {
          throw httpError('Le nouveau bénéficiaire doit être différent du détenteur actuel', 400);
        }
      }
      if (selectedEquipmentIds.length > 0) {
        const placeholders = selectedEquipmentIds.map(() => '?').join(',');
        selectedEquipment = db.prepare(`
          SELECT e.*, c.code AS category_code,
            (SELECT ea.personnel_id FROM equipment_assignments ea
              WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
              ORDER BY ea.created_at DESC LIMIT 1) AS assigned_personnel_id
          FROM equipment e
          LEFT JOIN equipment_categories c ON c.id = e.category_id
          WHERE e.id IN (${placeholders})
        `).all(...selectedEquipmentIds);
      }
      if (selectedEquipment.length !== selectedEquipmentIds.length) {
        throw httpError('Un ou plusieurs équipements sélectionnés sont introuvables', 400);
      }
      if (effectiveMovementKind === 'restitution' && selectedEquipment.some((item) => item.assigned_personnel_id !== personnel_id)) {
        throw httpError("La réintégration ne peut contenir que les équipements actuellement affectés à cette personne", 400);
      }
      if (effectiveMovementKind === 'reassignment' && selectedEquipment.some((item) => item.assigned_personnel_id !== sourcePerson.id)) {
        throw httpError("La réaffectation ne peut contenir que les équipements détenus par la personne source", 400);
      }
      if (effectiveMovementKind === 'distribution' && selectedEquipment.some((item) => item.assigned_personnel_id)) {
        throw httpError("Un équipement sélectionné est déjà affecté à une personne", 409);
      }
      if (effectiveMovementKind === 'restitution') {
        for (const equipmentId of selectedEquipmentIds) {
          if (!allowedReturnStates.has(returnStates[equipmentId])) returnStates[equipmentId] = 'Functional';
        }
      }
      if (requestedConsumables.length > 0) {
        const consumablePlaceholders = requestedConsumables.map(() => '?').join(',');
        const consumableRows = db.prepare(`
          SELECT * FROM consumables WHERE is_active = 1 AND id IN (${consumablePlaceholders})
        `).all(...requestedConsumables.map((item) => item.id));
        if (consumableRows.length !== requestedConsumables.length) {
          throw httpError('Un ou plusieurs articles consommables sont introuvables', 400);
        }
        selectedConsumables = requestedConsumables.map((requested) => {
          const article = consumableRows.find((row) => row.id === requested.id);
          return { ...article, requested_quantity: requested.quantity };
        });
        if (effectiveMovementKind === 'distribution') {
          const unavailable = selectedConsumables.find((item) => item.requested_quantity > Number(item.stock_quantity));
          if (unavailable) {
            throw httpError(`Stock insuffisant pour ${unavailable.designation}`, 409);
          }
        }
        if (effectiveMovementKind === 'restitution') {
          const outstandingStmt = db.prepare(`
            SELECT MAX(0, -COALESCE(SUM(quantity), 0)) AS outstanding_quantity
            FROM consumable_movements
            WHERE consumable_id = ? AND personnel_id = ?
          `);
          const excessive = selectedConsumables.find((item) => {
            const outstanding = Number(outstandingStmt.get(item.id, selectedPerson.id)?.outstanding_quantity || 0);
            item.outstanding_quantity = outstanding;
            return item.requested_quantity > outstanding;
          });
          if (excessive) {
            throw httpError(`La quantité à réintégrer pour ${excessive.designation} dépasse la dotation restante (${excessive.outstanding_quantity})`, 409);
          }
        }
      }
    }

    const createDocument = db.transaction(() => {
      if (usesAnnualSequence && !reuse) {
        const suggested = nextAnnualDocumentNumber(db, type, annualYear, {
          movementKind: type === 'C12' ? effectiveMovementKind : null,
          // Consumable-only distributions have their own series; mixed C12 count as equipment.
          consumablesOnly: type === 'C12' && selectedEquipmentIds.length === 0 && requestedConsumables.length > 0,
        });
        cleanNum = type === 'C12' && nullableText(number)
          ? normalizeManualC12Number(number, suggested, '')
          : suggested;
      }
      if (reuse) {
        // Rebuilt in place: the row keeps its id, number, issue date and send/approval data.
        db.prepare(`
          UPDATE accounting_documents
          SET number = ?, title = ?, status = 'Draft', source_unit_id = ?, target_unit_id = ?, personnel_id = ?,
              position_id = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          cleanNum,
          title ? title.trim() : `سند ${type}`,
          source_unit_id || null,
          target_unit_id || null,
          personnel_id || null,
          effectivePositionId,
          notes ? notes.trim() : null,
          docId,
        );
      } else db.prepare(`
        INSERT INTO accounting_documents (
          id, type, number, title, status, source_unit_id, target_unit_id, personnel_id, position_id,
          movement_order_number, movement_order_date, equipment_plan_year,
          exit_voucher_number, exit_voucher_date, is_out_of_plan, notes, issued_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        docId,
        type,
        cleanNum,
        title ? title.trim() : `سند ${type}`,
        type === 'C12' ? 'Draft' : 'Approved',
        source_unit_id || null,
        target_unit_id || null,
        personnel_id || null,
        effectivePositionId,
        type === 'C11' ? nullableText(c11_movement_order_number) || null : null,
        type === 'C11' ? nullableText(c11_movement_order_date) || null : null,
        type === 'C11' ? nullableText(c11_plan_year) || null : null,
        type === 'C11' ? nullableText(c11_exit_voucher_number) || null : null,
        type === 'C11' ? nullableText(c11_exit_voucher_date) || null : null,
        type === 'C11' && c11_is_out_of_plan ? 1 : 0,
        notes ? notes.trim() : null,
        type === 'C11' && nullableText(c11_document_date) ? nullableText(c11_document_date)
          : nullableText(issued_at) || new Date().toISOString()
      );

      const lotSnapshots = type === 'C12'
        ? selectedEquipment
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
            })
        : [];

      db.prepare(`
        INSERT INTO accounting_document_snapshots (document_id, payload_json)
        VALUES (?, ?)
      `).run(docId, JSON.stringify({
        lots: lotSnapshots.length > 0 ? lotSnapshots : undefined,
        organization: {
          institution_name: organization.institution_name || '',
          institution_name_fr: organization.institution_name_fr || '',
          institution_acronym_fr: organization.institution_acronym_fr || 'E.S.G',
          unit_name: organization.unit_name || '',
          managing_service: organization.managing_service || '',
        },
        source_unit: sourceUnit,
        target_unit: targetUnit,
        movement_kind: effectiveMovementKind,
        movement_reason: nullableText(movement_reason) || (notes ? notes.trim() : ''),
        receiver_name: selectedPerson ? `${selectedPerson.last_name} ${selectedPerson.first_name}`.trim() : '',
        receiver_name_ar: selectedPerson?.full_name_ar || '',
        receiver_rank: selectedPerson?.rank_label_ar || '',
        receiver_rank_ar: selectedPerson?.rank_label_ar || '',
        personnel: selectedPerson ? {
          id: selectedPerson.id,
          matricule: selectedPerson.matricule,
          last_name: selectedPerson.last_name,
          first_name: selectedPerson.first_name,
          full_name_ar: selectedPerson.full_name_ar || '',
          rank_label_ar: selectedPerson.rank_label_ar || '',
          rank_label_fr: selectedPerson.rank_label_fr || '',
          position_id: effectivePositionId,
          position_label_fr: selectedPerson.position_label_fr || '',
          position_label_ar: selectedPerson.position_label_ar || '',
          job_post_label_fr: selectedPerson.job_post_label_fr || '',
          job_post_label_ar: selectedPerson.job_post_label_ar || '',
        } : null,
        source_personnel: sourcePerson ? {
          id: sourcePerson.id,
          matricule: sourcePerson.matricule,
          last_name: sourcePerson.last_name,
          first_name: sourcePerson.first_name,
          full_name_ar: sourcePerson.full_name_ar || '',
          rank_label_ar: sourcePerson.rank_label_ar || '',
          rank_label_fr: sourcePerson.rank_label_fr || '',
          organizational_unit_id: sourcePerson.organizational_unit_id || null,
          position_label_fr: sourcePerson.position_label_fr || '',
          position_label_ar: sourcePerson.position_label_ar || '',
        } : null,
        equipment_return_states: effectiveMovementKind === 'restitution' ? returnStates : undefined,
        cloned_from_document_id: nullableText(clone_from_document_id) || undefined,
        c11_operation: type === 'C11' ? effectiveC11Operation : undefined,
        c11_operation_label: type === 'C11' ? c11Operations[effectiveC11Operation] : undefined,
        c11_supplier_name: type === 'C11' ? nullableText(c11_supplier_name) : undefined,
        c11_recipient_name: type === 'C11' ? nullableText(c11_recipient_name) : undefined,
        c11_supporting_document: type === 'C11' ? nullableText(c11_supporting_document) : undefined,
        c11_registry_number: type === 'C11' ? nullableText(c11_registry_number) : undefined,
        c11_dispatch_reference: type === 'C11' ? nullableText(c11_dispatch_reference) : undefined,
        c11_transfer_reference: type === 'C11' ? (nullableText(c11_transfer_reference) || nullableText(notes) || nullableText(title)) : undefined,
        c11_movement_order_number: type === 'C11' ? nullableText(c11_movement_order_number) : undefined,
        c11_movement_order_date: type === 'C11' ? nullableText(c11_movement_order_date) : undefined,
        c11_plan_year: type === 'C11' ? nullableText(c11_plan_year) : undefined,
        c11_document_date: type === 'C11' ? (nullableText(c11_document_date) || new Date().toISOString().slice(0, 10)) : undefined,
        c11_exit_voucher_number: type === 'C11' ? nullableText(c11_exit_voucher_number) : undefined,
        c11_exit_voucher_date: type === 'C11' ? nullableText(c11_exit_voucher_date) : undefined,
        c11_is_out_of_plan: type === 'C11' ? Boolean(c11_is_out_of_plan) : undefined,
        c11_expected_lines: type === 'C11' ? expectedC11Lines : undefined,
        selected_equipment_ids: type === 'C12' ? selectedEquipmentIds : undefined,
        consumable_quantities: type === 'C12' ? Object.fromEntries(
          selectedConsumables.map((item) => [item.id, item.requested_quantity])
        ) : undefined,
      }));

      if (type === 'C12') {
        const insertLine = db.prepare(`
          INSERT INTO accounting_document_lines (
            id, document_id, equipment_id, component_id, line_order, article_code,
            nomenclature, material_details, registration_number, serial_number,
            quantity_requested, quantity_delivered, quantity_remaining,
            quantity_invoiced, unit_price, quantity_after, audit_note,
            account_code, storage_position, unit_or_service, resulting_technical_state,
            parent_inventory_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?)
        `);

        let currentLineOrder = 0;
        selectedEquipment.forEach((equipment) => {
          const activeComponents = db.prepare(`
            SELECT * FROM equipment_components
            WHERE equipment_id = ? AND is_active = 1
            ORDER BY sort_order, created_at
          `).all(equipment.id);

          const selection = equipment_components_selection?.[equipment.id];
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
                    original_equipment_id = COALESCE(original_equipment_id, ?),
                    source_notes = COALESCE(notes, '') || ' | مقتطع من الحزمة عند التوزيع بسند C12 رقم ' || ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
              `).run(equipment.inventory_number, equipment.id, cleanNum || docId, c.id);
            }
          }

          if (componentsToInclude.length > 0) {
            // A laptop / all-in-one is the device itself plus accessories: it gets its own
            // line (designation + its serial number) before them. A desktop set has none:
            // its system unit line carries the serial number.
            if (itemCarriesOwnSerial(activeComponents)) {
              currentLineOrder += 1;
              insertLine.run(
                makeId('line'), docId, equipment.id, null, currentLineOrder, equipment.category_code || '',
                equipment.designation,
                [equipment.brand, equipment.model, equipment.serial_number].filter(Boolean).join(' - '),
                equipment.inventory_number,
                equipment.serial_number || null,
                1,
                1,
                equipment.category_code || '',
                equipment.location_id || '',
                targetUnit?.name || '',
                effectiveMovementKind === 'restitution' ? returnStates[equipment.id] : null,
                equipment.parent_lot_number || equipment.inventory_number
              );
            }
            componentsToInclude.forEach((component) => {
              currentLineOrder += 1;
              const custom = equipment_components_customizations?.[component.id];
              const effectiveDesig = custom?.designation?.trim() || component.designation;
              const effectiveSerial = custom?.serial_number !== undefined
                ? (custom.serial_number?.trim() || null)
                : (component.serial_number || (component.component_type === 'SYSTEM_UNIT' ? equipment.serial_number : null));
              const { brand: effectiveBrand, model: effectiveModel } = componentBrandModel(component, equipment, custom);
              const effectiveInvNumber = custom?.inventory_number?.trim()
                || component.inventory_number
                || `${equipment.inventory_number}/${String(component.sort_order || currentLineOrder).padStart(2, '0')}`;

              if (custom) {
                db.prepare(`
                  UPDATE equipment_components
                  SET designation = ?, serial_number = ?, brand = ?, model = ?, inventory_number = ?, updated_at = CURRENT_TIMESTAMP
                  WHERE id = ?
                `).run(effectiveDesig, effectiveSerial, effectiveBrand, effectiveModel, effectiveInvNumber, component.id);
              }

              const compParentLot = component.parent_lot_number || equipment.parent_lot_number || equipment.inventory_number;
              const isDetachedOrPartial = hasSelection && componentsToInclude.length < activeComponents.length;
              const showOriginTag = compParentLot && (compParentLot !== equipment.inventory_number || isDetachedOrPartial);
              const compNomenclature = showOriginTag
                ? `${equipment.designation} (${effectiveDesig}) [أصل: ${compParentLot}]`
                : `${equipment.designation} (${effectiveDesig})`;
              const compDetails = [
                effectiveBrand,
                effectiveModel,
                showOriginTag ? `أصل الحزمة: ${compParentLot}` : null,
                custom?.notes?.trim() || component.notes
              ].filter(Boolean).join(' - ');

              insertLine.run(
                makeId('line'), docId, equipment.id, component.id, currentLineOrder, equipment.category_code || '',
                compNomenclature,
                compDetails,
                effectiveInvNumber,
                effectiveSerial,
                // Counted accessories (cables...) carry their quantity; serial-tracked items are 1.
                effectiveSerial ? 1 : Math.max(1, Number(component.quantity) || 1),
                effectiveSerial ? 1 : Math.max(1, Number(component.quantity) || 1),
                equipment.category_code || '',
                equipment.location_id || '',
                targetUnit?.name || '',
                effectiveMovementKind === 'restitution' ? returnStates[equipment.id] : null,
                compParentLot
              );
            });
          } else {
            currentLineOrder += 1;
            const eqParentLot = equipment.parent_lot_number || equipment.inventory_number;
            const eqNomenclature = equipment.parent_lot_number
              ? `${equipment.designation} [أصل: ${equipment.parent_lot_number}]`
              : equipment.designation;
            const eqDetails = [
              equipment.brand,
              equipment.model,
              equipment.serial_number,
              equipment.parent_lot_number ? `مقتطع من الحزمة: ${equipment.parent_lot_number}` : null
            ].filter(Boolean).join(' - ');

            insertLine.run(
              makeId('line'), docId, equipment.id, null, currentLineOrder, equipment.category_code || '',
              eqNomenclature,
              eqDetails,
              equipment.inventory_number,
              equipment.serial_number || null,
              1,
              1,
              equipment.category_code || '',
              equipment.location_id || '',
              targetUnit?.name || '',
              effectiveMovementKind === 'restitution' ? returnStates[equipment.id] : null,
              eqParentLot
            );
          }
        });

        const insertConsumableLine = db.prepare(`
          INSERT INTO accounting_document_lines (
            id, document_id, consumable_id, line_order, article_code,
            nomenclature, material_details, registration_number,
            quantity_requested, quantity_delivered, quantity_remaining,
            quantity_invoiced, unit_price, quantity_after, audit_note,
            account_code, storage_position, unit_or_service
          ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 0, NULL, NULL, ?, NULL, ?, '', ?)
        `);
        selectedConsumables.forEach((article, index) => {
          insertConsumableLine.run(
            makeId('line'), docId, article.id, currentLineOrder + index + 1,
            article.code, article.designation, article.unit_of_measure,
            article.requested_quantity, article.requested_quantity,
            effectiveMovementKind === 'restitution'
              ? Number(article.stock_quantity) + article.requested_quantity
              : Number(article.stock_quantity) - article.requested_quantity,
            article.code, targetUnit?.name || '',
          );
        });
        // The document and its stock/custody movements succeed or fail together.
        const created = db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(docId);
        executeC12Document(created, session);
      }
    });
    if (reuse) createDocument();
    else createDocument.immediate();

    return { id: docId };
  }
}

// Undo the effects of an executed document: equipment, components and consumables come back
// to the state they had before it (a distribution puts everything back in the store).
// Throws (status 409) if an equipment was moved again by a later C12.
function revertDocumentExecution(doc) {
  const id = doc.id;
  const snapshot = parseJson(db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(id)?.payload_json, {});
  const movementKind = snapshot.movement_kind || 'distribution';

  // 1. Revert equipment: the holder, unit, states and location come back to what they were
  //    before this C12 (a cancelled réintégration gives the equipment back to its holder).
  if (doc.type === 'C12') {
    reverseC12Execution(doc);
    // A réintégration generated by the maintenance workflow (irreparable equipment)
    // puts the maintenance file back to "external repair".
    db.prepare(`
      UPDATE maintenance_cases
      SET status = 'External', reintegration_document_id = NULL, closed_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE reintegration_document_id = ?
    `).run(id);
  } else {
    const lines = db.prepare('SELECT * FROM accounting_document_lines WHERE document_id = ? AND equipment_id IS NOT NULL').all(id);
    const uniqueEqIds = [...new Set(lines.map((l) => l.equipment_id).filter(Boolean))];
    for (const eqId of uniqueEqIds) {
      db.prepare('UPDATE equipment_assignments SET effective_to = CURRENT_TIMESTAMP WHERE equipment_id = ? AND document_id = ?').run(eqId, id);
      db.prepare(`
        UPDATE equipment
        SET logistic_state = ?, custodian_unit_id = COALESCE(?, custodian_unit_id), updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(movementKind === 'restitution' ? 'InService' : 'InStock', doc.source_unit_id || null, eqId);
    }
  }

  // 2. Revert components
  db.prepare("UPDATE equipment_components SET status = 'InStock', c12_document_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE c12_document_id = ?").run(id);
  db.prepare(`
    UPDATE equipment_components
    SET is_active = 1, status = 'InStock', detached_at = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE source_notes LIKE '%بسند C12 رقم ' || ?
  `).run(doc.number);

  // 3. Revert consumables (a distribution gives the quantities back to the store)
  const consumableLines = db.prepare('SELECT * FROM accounting_document_lines WHERE document_id = ? AND consumable_id IS NOT NULL').all(id);
  for (const line of consumableLines) {
    const qty = Number(line.quantity_delivered || 0);
    if (qty > 0) {
      if (movementKind === 'restitution') {
        db.prepare('UPDATE consumables SET stock_quantity = MAX(0, stock_quantity - ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(qty, line.consumable_id);
      } else {
        db.prepare('UPDATE consumables SET stock_quantity = stock_quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(qty, line.consumable_id);
      }
    }
  }
  db.prepare('DELETE FROM consumable_movements WHERE document_id = ?').run(id);
}

// Remove a document and everything that points to it
function purgeDocument(id) {
  purgeAccountingDocument(id);
}

// "C12 05/2026", "c12r 5/2026", "05/2026" -> "5/2026"
function comparableDocNumber(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/_ANNULE_.*$/, '')
    .replace(/^C\s*12\s*R?[\s-]*/, '')
    .replace(/\s+/g, '')
    .replace(/^0+(\d)/, '$1');
}

// Secure deletion of a C12: restricted roles, typed confirmation of the number, password
// re-entry and a mandatory reason. An executed C12 is first reverted (equipment and
// consumables go back to the store), then the document is erased. A full trace is kept
// in the audit log.
function deleteC12Secure(doc, body, session) {
  if (doc.type !== 'C12') {
    return NextResponse.json({ error: 'Seuls les bons C12 peuvent être supprimés ici' }, { status: 400 });
  }
  if (!canPerform(session, 'audit')) {
    return NextResponse.json({ error: 'Suppression réservée à l’administrateur et au comptable matières' }, { status: 403 });
  }
  const reason = nullableText(body.reason);
  if (reason.length < 5) {
    return NextResponse.json({ error: 'Indiquez le motif de la suppression (5 caractères minimum)' }, { status: 400 });
  }
  const typed = comparableDocNumber(body.confirm_number);
  const accepted = [doc.number, doc.cancelled_original_number].filter(Boolean).map(comparableDocNumber);
  if (!typed || !accepted.includes(typed)) {
    return NextResponse.json({ error: 'Le numéro saisi ne correspond pas à ce C12' }, { status: 400 });
  }
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(session.userId);
  if (!user || !verifyPassword(String(body.password || ''), user.password_hash)) {
    return NextResponse.json({ error: 'Mot de passe incorrect' }, { status: 403 });
  }

  // Trace of what the document contained, kept in the audit log after deletion
  const lines = db.prepare(`
    SELECT l.equipment_id, l.consumable_id, l.registration_number, l.nomenclature, l.quantity_delivered,
           e.inventory_number, c.code AS consumable_code
    FROM accounting_document_lines l
    LEFT JOIN equipment e ON e.id = l.equipment_id
    LEFT JOIN consumables c ON c.id = l.consumable_id
    WHERE l.document_id = ?
  `).all(doc.id);
  const equipmentCount = new Set(lines.filter((l) => l.equipment_id).map((l) => l.equipment_id)).size;
  const consumableCount = lines.filter((l) => l.consumable_id).length;
  const wasExecuted = doc.status === 'Executed';

  db.transaction(() => {
    if (wasExecuted) revertDocumentExecution(doc);
    purgeDocument(doc.id);
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, 'DELETE_C12_RESTORE_STOCK', 'AccountingDocument', ?, ?)
    `).run(makeId('audit'), session.userId, doc.id, JSON.stringify({
      number: doc.cancelled_original_number || doc.number,
      status: doc.status,
      was_sent: Boolean(doc.sent_at),
      reason,
      restored_to_store: wasExecuted,
      equipment: lines.filter((l) => l.equipment_id).map((l) => l.inventory_number || l.registration_number),
      consumables: lines.filter((l) => l.consumable_id).map((l) => ({ code: l.consumable_code, quantity: l.quantity_delivered })),
    }));
  })();

  const number = String(doc.cancelled_original_number || doc.number).replace(/^C\s*12\s*R?\s*/i, '');
  return NextResponse.json({
    success: true,
    restoredEquipment: wasExecuted ? equipmentCount : 0,
    restoredConsumables: wasExecuted ? consumableCount : 0,
    message: wasExecuted
      ? `C12 ${number} supprimé : ${equipmentCount} équipement(s) et ${consumableCount} ligne(s) de consommables remis au magasin`
      : `C12 ${number} supprimé`,
  });
}

function comparableAnyDocumentNumber(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '').replace(/_ANNULE_.*$/, '');
}

function deleteDocumentCascadeSecure(doc, body, session) {
  if (doc.type === 'C12') return deleteC12Secure(doc, body, session);
  if (!['C11', 'C7'].includes(doc.type)) {
    return NextResponse.json({ error: 'Ce type de document ne peut pas être supprimé en cascade' }, { status: 400 });
  }
  if (!canPerform(session, 'audit')) {
    return NextResponse.json({ error: 'Suppression réservée à l’administrateur et au comptable matières' }, { status: 403 });
  }
  const reason = nullableText(body.reason);
  if (reason.length < 5) {
    return NextResponse.json({ error: 'Indiquez le motif de la suppression (5 caractères minimum)' }, { status: 400 });
  }
  const accepted = [doc.number, doc.cancelled_original_number].filter(Boolean).map(comparableAnyDocumentNumber);
  if (!accepted.includes(comparableAnyDocumentNumber(body.confirm_number))) {
    return NextResponse.json({ error: 'Le numéro saisi ne correspond pas au document' }, { status: 400 });
  }
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(session.userId);
  if (!user || !verifyPassword(String(body.password || ''), user.password_hash)) {
    return NextResponse.json({ error: 'Mot de passe incorrect' }, { status: 403 });
  }

  if (doc.type === 'C11') {
    const order = db.prepare('SELECT id FROM acquisition_orders WHERE c11_document_id = ?').get(doc.id);
    if (order) {
      const result = deleteAcquisitionOrderCascade(order.id, session, reason);
      return NextResponse.json({ success: true, ...result, message: `C11 ${doc.number} et O.M lié supprimés en cascade` });
    }
  }
  if (doc.type === 'C7') {
    const maintenanceCase = db.prepare('SELECT id FROM maintenance_cases WHERE c7_document_id = ?').get(doc.id);
    if (maintenanceCase) {
      const result = deleteMaintenanceCaseCascade(maintenanceCase.id, session, reason);
      return NextResponse.json({ success: true, ...result, message: `C7 ${doc.number} et dossier de réparation lié supprimés en cascade` });
    }
  }

  db.transaction(() => {
    purgeDocument(doc.id);
    db.prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, 'DELETE_DOCUMENT_CASCADE', 'AccountingDocument', ?, ?)`)
      .run(makeId('audit'), session.userId, doc.id, JSON.stringify({
        number: doc.cancelled_original_number || doc.number,
        type: doc.type,
        was_sent: Boolean(doc.sent_at),
        reason,
      }));
  }).immediate();
  return NextResponse.json({ success: true, message: `${doc.type} ${doc.number} supprimé` });
}

export async function PUT(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (!canPerform(session, 'documents')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية تعديل السندات' }, { status: 403 });
    }

    const body = await req.json();
    const { id, action } = body;

    const doc = db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(id);
    if (!doc) {
      return NextResponse.json({ error: 'السند غير موجود' }, { status: 404 });
    }

    if (action === 'execute') return executeC12Document(doc, session);
    if (action === 'delete_c12') return deleteC12Secure(doc, body, session);
    if (action === 'delete_document_cascade') return deleteDocumentCascadeSecure(doc, body, session);
    if (action === 'edit_items') return editC12Items(doc, body, session);
    if (action === 'reorder_lines') return reorderC12Lines(doc, body, session);
    if (action === 'edit_standalone') return editStandaloneDocument(doc, body, session);

    if (action === 'mark_sent') {
      if (!['Executed', 'Approved'].includes(doc.status)) {
        return NextResponse.json({ error: 'يجب إتمام السند قبل تسجيل إرساله' }, { status: 400 });
      }
      if (doc.sent_at) {
        return NextResponse.json({ success: true, message: 'هذا السند مسجل كمرسل بالفعل' });
      }
      db.transaction(() => {
        db.prepare(`
          UPDATE accounting_documents
          SET sent_at = COALESCE(sent_at, CURRENT_TIMESTAMP),
              sent_by_user_id = COALESCE(sent_by_user_id, ?), updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(session.userId, id);
        db.prepare(`
          INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
          VALUES (?, ?, 'MARK_DOCUMENT_SENT', 'AccountingDocument', ?, ?)
        `).run(makeId('audit'), session.userId, id, JSON.stringify({ number: doc.number }));
      })();
      return NextResponse.json({ success: true, message: 'تم تسجيل إرسال السند إلى المستلم' });
    }


    if (action === 'cancel') {
      if (doc.sent_at) {
        return NextResponse.json({ error: 'لا يمكن إلغاء سند مسجل كمرسل للمستلم' }, { status: 400 });
      }
      if (!['Draft', 'Submitted', 'Verified', 'Approved', 'Executed'].includes(doc.status)) {
        return NextResponse.json({ error: 'حالة هذا السند لا تسمح بإلغائه' }, { status: 400 });
      }

      db.transaction(() => {
        if (doc.status === 'Executed') revertDocumentExecution(doc);

        // 4. Free the document number and set status to Cancelled
        db.prepare(`
          UPDATE accounting_documents
          SET cancelled_original_number = COALESCE(cancelled_original_number, number),
              number = number || '_ANNULE_' || substr(id, -6),
              status = 'Cancelled',
              notes = COALESCE(notes, '') || ' [ملغى - تم تحرير الرقم لإعادة الاستعمال]',
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(id);

        db.prepare(`
          INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
          VALUES (?, ?, 'CANCEL_DOCUMENT', 'AccountingDocument', ?, ?)
        `).run(makeId('audit'), session.userId, id, JSON.stringify({ number: doc.number }));
      })();

      return NextResponse.json({ success: true, message: 'تم إلغاء السند بنجاح وتحرير رقمه لإعادة استعماله مجدداً بصفة عادية' });
    }

    return NextResponse.json({ error: 'إجراء غير مدعوم' }, { status: 400 });
  } catch (error) {
    console.error('Documents PUT error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء تعديل السند' }, { status: error.status || 500 });
  }
}

export async function DELETE(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (!canPerform(session, 'documents')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية حذف السندات' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'معرف السند مطلوب' }, { status: 400 });
    }

    const doc = db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(id);
    if (!doc) {
      return NextResponse.json({ error: 'السند غير موجود' }, { status: 404 });
    }

    if (doc.status !== 'Cancelled') {
      return NextResponse.json({ error: 'يمكن فقط الحذف التام للسندات التي تم إلغاؤها مسبقاً' }, { status: 400 });
    }

    db.transaction(() => {
      // 1-4. Lines, snapshot, movements, references and the document itself
      purgeDocument(id);

      // 5. Audit log
      db.prepare(`
        INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
        VALUES (?, ?, 'DELETE_DOCUMENT', 'AccountingDocument', ?, ?)
      `).run(makeId('audit'), session.userId, id, JSON.stringify({
        number: doc.number,
        cancelled_original_number: doc.cancelled_original_number,
        type: doc.type
      }));
    })();

    return NextResponse.json({ success: true, message: 'تم الحذف التام للسند الملغى بنجاح' });
  } catch (error) {
    console.error('Documents DELETE error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء حذف السند' }, { status: error.status || 500 });
  }
}
