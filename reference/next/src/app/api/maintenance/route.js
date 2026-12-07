import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db, { logAudit } from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';
import { documentYear, nextAnnualDocumentNumber } from '@/lib/document-number';
import { runC12Execution } from '@/lib/c12-execution';
import { preferredInternalMaintenanceUnit } from '@/lib/maintenance-unit';
import { deleteMaintenanceCaseCascade } from '@/lib/cascade-delete';

// Maintenance workflow (prise en charge → maintenance interne → issue directe ou réparation externe)
//
//   deposit             Bon de dépôt            → En panne : maintenance interne
//   repaired_internal   Bon d'enlèvement        → En fonction (rendu au détenteur, C12 inchangé)
//   send_external       C7                      → En panne : réparation externe
//   external_repaired   Bon d'enlèvement        → En fonction (rendu au détenteur, C12 inchangé)
//   declare_irreparable C12 de réintégration    → Irréparable (détenteur déchargé, retour magasin de réforme)
//
// Equipment states: technical_state UnderRepair + logistic_state InInternalRepair / InExternalRepair
// while in maintenance; on return, the logistic state and location saved at deposit are restored.

const makeId = (prefix) => `${prefix}-${randomUUID()}`;
const clean = (value) => String(value ?? '').trim();
const today = () => new Date().toISOString().slice(0, 10);

const MAINTENANCE_STATUS_LABELS = {
  Internal: 'En panne : maintenance interne',
  External: 'En panne : réparation externe',
  Repaired: 'En fonction',
  Irreparable: 'Irréparable',
};

function httpError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function parseJson(value, fallback = {}) {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
}

// Annual numbering "NN/YYYY" for bons de dépôt / d'enlèvement (separate sequences).
function nextVoucherNumber(column, dateValue) {
  const year = documentYear(dateValue);
  const used = new Set(db.prepare(`SELECT ${column} AS number FROM maintenance_cases WHERE ${column} IS NOT NULL`).all()
    .map((row) => String(row.number).match(new RegExp(`^(\\d+)\\/${year}$`))?.[1])
    .filter(Boolean)
    .map(Number));
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return `${String(candidate).padStart(2, '0')}/${year}`;
}

function activeHolder(equipmentId) {
  return db.prepare(`
    SELECT ea.*, p.full_name_ar, p.last_name, p.first_name, p.matricule,
      r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr,
      po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
      jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
      u.name AS unit_name, u.name_fr AS unit_name_fr, u.name_ar AS unit_name_ar
    FROM equipment_assignments ea
    LEFT JOIN personnel p ON p.id = ea.personnel_id
    LEFT JOIN ranks r ON r.id = p.rank_id
    LEFT JOIN positions po ON po.id = p.position_id
    LEFT JOIN job_posts jp ON jp.id = p.job_post_id
    LEFT JOIN organizational_units u ON u.id = ea.organizational_unit_id
    WHERE ea.equipment_id = ? AND ea.effective_to IS NULL
    ORDER BY ea.created_at DESC LIMIT 1
  `).get(equipmentId) || null;
}

function holderLabel(holder) {
  if (!holder) return '';
  const name = [holder.last_name, holder.first_name].filter(Boolean).join(' ') || holder.full_name_ar || '';
  return [holder.rank_label_fr, name].filter(Boolean).join(' ');
}

function holderPosition(holder) {
  if (!holder) return '';
  return [holder.job_post_label_fr || holder.position_label_fr, holder.unit_name_fr || holder.unit_name]
    .filter(Boolean).join(' — ');
}

function recordEvent(caseRow, eventType, fromStatus, toStatus, details, session, documentId = null) {
  db.prepare(`
    INSERT INTO maintenance_case_events (
      id, case_id, equipment_id, event_type, from_status, to_status, details, document_id, actor_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(makeId('mevt'), caseRow.id, caseRow.equipment_id, eventType, fromStatus, toStatus,
    details || null, documentId, session.userId);
}

function loadCase(id) {
  const row = db.prepare('SELECT * FROM maintenance_cases WHERE id = ?').get(clean(id));
  if (!row) throw httpError('Dossier de maintenance introuvable', 404);
  return row;
}

function requireStatus(caseRow, allowed) {
  if (!allowed.includes(caseRow.status)) {
    throw httpError(`Action impossible : le dossier est « ${MAINTENANCE_STATUS_LABELS[caseRow.status] || caseRow.status} »`, 409);
  }
}

const CASE_SELECT = `
  SELECT mc.*,
    e.inventory_number,
    COALESCE(mc.equipment_designation_override, e.designation) AS designation,
    COALESCE(mc.equipment_serial_override, e.serial_number) AS serial_number,
    e.brand, e.model,
    e.technical_state, e.logistic_state,
    p.full_name_ar AS holder_full_name_ar, p.last_name AS holder_last_name, p.first_name AS holder_first_name,
    r.label_fr AS holder_rank_fr, r.label_ar AS holder_rank_ar,
    hu.name AS holder_unit_name, hu.name_fr AS holder_unit_name_fr, hu.name_ar AS holder_unit_name_ar,
    mu.name AS maintenance_unit_name, mu.name_fr AS maintenance_unit_name_fr, mu.name_ar AS maintenance_unit_name_ar,
    c7.number AS c7_number, c12.number AS reintegration_number, c12.status AS reintegration_status
  FROM maintenance_cases mc
  JOIN equipment e ON e.id = mc.equipment_id
  LEFT JOIN personnel p ON p.id = mc.holder_personnel_id
  LEFT JOIN ranks r ON r.id = p.rank_id
  LEFT JOIN organizational_units hu ON hu.id = mc.holder_unit_id
  LEFT JOIN organizational_units mu ON mu.id = mc.maintenance_unit_id
  LEFT JOIN accounting_documents c7 ON c7.id = mc.c7_document_id
  LEFT JOIN accounting_documents c12 ON c12.id = mc.reintegration_document_id
`;

function withEvents(rows) {
  const eventsStmt = db.prepare(`
    SELECT ev.*, u.display_name AS actor_name
    FROM maintenance_case_events ev
    LEFT JOIN users u ON u.id = ev.actor_user_id
    WHERE ev.case_id = ? ORDER BY ev.occurred_at, ev.rowid
  `);
  return rows.map((row) => ({ ...row, events: eventsStmt.all(row.id) }));
}

// ---------------------------------------------------------------------------
// GET
//   ?view=cases&status=open|closed|all   maintenance files with their history
//   ?view=candidates&search=…            equipment that can be deposited
//   ?equipmentId=…                       legacy: interventions of one equipment
// ---------------------------------------------------------------------------
export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const view = searchParams.get('view');

    if (view === 'cases') {
      const status = searchParams.get('status') || 'open';
      const equipmentId = clean(searchParams.get('equipmentId'));
      const where = [];
      const params = [];
      if (status === 'open') where.push(`mc.status IN ('Internal', 'External')`);
      if (status === 'closed') where.push(`mc.status IN ('Repaired', 'Irreparable')`);
      if (equipmentId) { where.push('mc.equipment_id = ?'); params.push(equipmentId); }
      const rows = db.prepare(`${CASE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY mc.created_at DESC LIMIT 300`).all(...params);
      const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM maintenance_cases GROUP BY status').all()
        .map((row) => [row.status, row.n]));
      return NextResponse.json({ cases: withEvents(rows), counts });
    }

    if (view === 'candidates') {
      const search = `%${clean(searchParams.get('search'))}%`;
      const rows = db.prepare(`
        SELECT e.id, e.inventory_number, e.designation, e.serial_number, e.brand, e.model,
          e.technical_state, e.logistic_state, e.custodian_unit_id
        FROM equipment e
        WHERE e.technical_state <> 'NotRepairable'
          AND NOT EXISTS (SELECT 1 FROM maintenance_cases mc WHERE mc.equipment_id = e.id AND mc.status IN ('Internal', 'External'))
          AND (
            e.inventory_number LIKE ? OR e.serial_number LIKE ? OR e.designation LIKE ?
            OR e.brand LIKE ? OR e.model LIKE ?
            OR EXISTS (
              SELECT 1 FROM equipment_assignments ea
              JOIN personnel p ON p.id = ea.personnel_id
              WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
                AND (p.full_name_ar LIKE ? OR p.last_name LIKE ? OR p.first_name LIKE ?
                  OR (COALESCE(p.last_name, '') || ' ' || COALESCE(p.first_name, '')) LIKE ?)
            )
          )
        ORDER BY e.inventory_number LIMIT 30
      `).all(search, search, search, search, search, search, search, search, search);
      // Equipment without a current holder (in the store): tell why, and use the
      // storage location as position.
      const lastReturnStmt = db.prepare(`
        SELECT d.number, ea.effective_from AS returned_at
        FROM equipment_assignments ea
        JOIN accounting_documents d ON d.id = ea.document_id
        WHERE ea.equipment_id = ? AND ea.assignment_type = 'RESTITUTION' AND d.status <> 'Cancelled'
        ORDER BY ea.effective_from DESC LIMIT 1
      `);
      const locationStmt = db.prepare(`
        SELECT COALESCE(l.name_fr, l.name) AS location_name, COALESCE(w.name_fr, w.name) AS warehouse_name
        FROM equipment e
        LEFT JOIN storage_locations l ON l.id = e.location_id
        LEFT JOIN warehouses w ON w.id = l.warehouse_id
        WHERE e.id = ?
      `);
      return NextResponse.json({
        equipment: rows.map((row) => {
          const holder = activeHolder(row.id);
          if (holder) {
            return { ...row, holder_label: holderLabel(holder), holder_position: holderPosition(holder), has_holder: true };
          }
          const location = locationStmt.get(row.id) || {};
          const lastReturn = lastReturnStmt.get(row.id);
          return {
            ...row,
            has_holder: false,
            holder_label: '',
            holder_position: ['Magasin', location.warehouse_name || location.location_name].filter(Boolean).join(' — '),
            last_return_number: lastReturn?.number || null,
            last_return_at: lastReturn?.returned_at ? String(lastReturn.returned_at).slice(0, 10) : null,
          };
        }),
      });
    }

    // Legacy: maintenance interventions list.
    const equipmentId = searchParams.get('equipmentId');
    let query = `
      SELECT m.*, e.inventory_number, e.designation as equipment_designation, e.serial_number
      FROM maintenance_interventions m
      JOIN equipment e ON m.equipment_id = e.id
      WHERE 1=1
    `;
    const params = [];
    if (equipmentId) {
      query += ` AND m.equipment_id = ?`;
      params.push(equipmentId);
    }
    query += ` ORDER BY m.created_at DESC LIMIT 100`;
    return NextResponse.json({ interventions: db.prepare(query).all(...params) });
  } catch (error) {
    console.error('Maintenance GET error:', error);
    return NextResponse.json({ error: 'تعذر جلب سجل التدخلات الفنية' }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// POST
// ---------------------------------------------------------------------------
export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (!canPerform(session, 'repair')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية تسجيل الصيانة' }, { status: 403 });
    }

    const body = await req.json();
    const actions = {
      deposit,
      edit_case: editCase,
      repaired_internal: repairedInternal,
      send_external: sendExternal,
      external_repaired: externalRepaired,
      declare_irreparable: declareIrreparable,
      delete_case: deleteCase,
    };
    if (body.action) {
      const handler = actions[body.action];
      if (!handler) return NextResponse.json({ error: 'إجراء غير مدعوم' }, { status: 400 });
      const result = handler(body, session);
      return NextResponse.json({ success: true, ...result });
    }
    return legacyIntervention(body, session);
  } catch (error) {
    if (error.status) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Maintenance POST error:', error);
    return NextResponse.json({ error: error.message || 'تعذر حفظ العملية' }, { status: 500 });
  }
}

function deleteCase(body, session) {
  const result = deleteMaintenanceCaseCascade(body.case_id, session, body.reason);
  return {
    ...result,
    message: `Dossier de maintenance et bon de dépôt N° ${result.depositNumber} supprimés en cascade`,
  };
}

// Étape 1 : dépôt — Bon de dépôt, état « En panne : maintenance interne ».
function deposit(body, session) {
  const equipment = db.prepare('SELECT * FROM equipment WHERE id = ? OR inventory_number = ?').get(clean(body.equipment_id), clean(body.equipment_id));
  if (!equipment) throw httpError('Équipement introuvable', 404);
  if (equipment.technical_state === 'NotRepairable') throw httpError('Cet équipement est déclaré irréparable', 409);
  const open = db.prepare(`SELECT deposit_number FROM maintenance_cases WHERE equipment_id = ? AND status IN ('Internal', 'External')`).get(equipment.id);
  if (open) throw httpError(`Cet équipement est déjà en maintenance (bon de dépôt N° ${open.deposit_number})`, 409);
  const fault = clean(body.fault_description);
  if (!fault) throw httpError('Décrivez la panne (résumé de la panne)');

  const depositedAt = clean(body.deposited_at) || today();
  const holder = activeHolder(equipment.id);
  const requestedMaintenanceUnitId = clean(body.maintenance_unit_id);
  const maintenanceUnits = db.prepare(`
    SELECT id, code, name, name_fr, name_ar, parent_id, is_accounting_entity, is_active, archived_at
    FROM organizational_units
    WHERE is_active = 1 AND archived_at IS NULL
  `).all();
  const maintenanceUnit = requestedMaintenanceUnitId
    ? maintenanceUnits.find((unit) => unit.id === requestedMaintenanceUnitId)
    : preferredInternalMaintenanceUnit(maintenanceUnits);
  if (requestedMaintenanceUnitId && !maintenanceUnit) throw httpError('Unité interne de maintenance introuvable', 404);
  const id = makeId('mcase');
  let depositNumber = '';

  db.transaction(() => {
    depositNumber = nextVoucherNumber('deposit_number', depositedAt);
    db.prepare(`
      INSERT INTO maintenance_cases (
        id, equipment_id, status, deposit_number, deposited_at, depositor_name,
        holder_personnel_id, holder_unit_id, holder_position, maintenance_unit_id,
        fault_description, accessories, previous_logistic_state, previous_technical_state, previous_location_id, created_by
      ) VALUES (?, ?, 'Internal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, equipment.id, depositNumber, depositedAt,
      clean(body.depositor_name) || holderLabel(holder) || null,
      holder?.personnel_id || null, holder?.organizational_unit_id || equipment.custodian_unit_id || null,
      clean(body.holder_position) || holderPosition(holder) || null,
      maintenanceUnit?.id || null,
      fault, clean(body.accessories) || null,
      equipment.logistic_state, equipment.technical_state, equipment.location_id, session.userId,
    );
    // Logical transfer to the internal maintenance service; holder assignment (C12) untouched.
    db.prepare(`
      UPDATE equipment SET technical_state = 'UnderRepair', logistic_state = 'InInternalRepair', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(equipment.id);
    recordEvent({ id, equipment_id: equipment.id }, 'DEPOSIT', null, 'Internal',
      `Bon de dépôt N° ${depositNumber} — panne : ${fault}`, session);
    logAudit(session.userId, 'MAINTENANCE_DEPOSIT', 'Equipment', equipment.id, { case_id: id, deposit_number: depositNumber, fault });
  }).immediate();

  return { id, depositNumber, message: `Bon de dépôt N° ${depositNumber} enregistré — ${equipment.inventory_number} en maintenance interne` };
}

// Correct the contents of an existing maintenance file and its printed vouchers.
// C7 references and its frozen print snapshot are updated in the same transaction.
function editCase(body, session) {
  const caseRow = loadCase(body.case_id);
  const equipment = db.prepare('SELECT * FROM equipment WHERE id = ?').get(caseRow.equipment_id);
  if (!equipment) throw httpError('Équipement introuvable', 404);
  const required = (key, label) => {
    const value = clean(body[key]);
    if (!value) throw httpError(`${label} est obligatoire`);
    return value;
  };
  const date = (key, label) => {
    const value = required(key, label);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
      throw httpError(`${label} est invalide`);
    }
    return value;
  };
  const depositNumber = required('deposit_number', 'Le numéro du bon de dépôt');
  const depositedAt = date('deposited_at', 'La date de dépôt');
  const fault = required('fault_description', 'Le résumé de la panne');
  const designation = required('designation', 'La désignation du matériel');
  const serial = clean(body.serial_number);
  const maintenanceUnitId = clean(body.maintenance_unit_id) || null;
  const maintenanceUnit = maintenanceUnitId
    ? db.prepare('SELECT id, name, name_ar FROM organizational_units WHERE id = ?').get(maintenanceUnitId)
    : null;
  if (maintenanceUnitId && !maintenanceUnit) throw httpError('Service de maintenance introuvable', 404);
  if (db.prepare('SELECT id FROM maintenance_cases WHERE deposit_number = ? AND id <> ?').get(depositNumber, caseRow.id)) {
    throw httpError(`Le bon de dépôt N° ${depositNumber} existe déjà`, 409);
  }

  const c7 = caseRow.c7_document_id
    ? db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(caseRow.c7_document_id)
    : null;
  if (caseRow.c7_document_id && !c7) throw httpError('Le C7 lié est introuvable', 409);
  const c7Number = c7 ? required('c7_number', 'Le numéro C7') : null;
  const c7Date = c7 ? date('external_sent_at', "La date d'envoi externe") : null;
  const externalService = c7 ? required('external_service', 'Le service externe') : null;
  const externalReason = c7 ? required('external_reason', "Le motif d'envoi externe") : null;
  if (c7 && db.prepare('SELECT id FROM accounting_documents WHERE number = ? AND id <> ?').get(c7Number, c7.id)) {
    throw httpError(`Le numéro C7 ${c7Number} est déjà utilisé`, 409);
  }

  const hasPickup = Boolean(caseRow.pickup_number);
  const pickupNumber = hasPickup ? required('pickup_number', "Le numéro du bon d'enlèvement") : null;
  const pickupAt = hasPickup ? date('pickup_at', "La date du bon d'enlèvement") : null;
  const intervention = hasPickup ? required('intervention_summary', "La nature de l'intervention") : null;
  if (hasPickup && db.prepare('SELECT id FROM maintenance_cases WHERE pickup_number = ? AND id <> ?').get(pickupNumber, caseRow.id)) {
    throw httpError(`Le bon d'enlèvement N° ${pickupNumber} existe déjà`, 409);
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE maintenance_cases SET deposit_number = ?, deposited_at = ?, depositor_name = ?, holder_position = ?,
        maintenance_unit_id = ?, fault_description = ?, accessories = ?,
        equipment_designation_override = ?, equipment_serial_override = ?,
        internal_diagnosis = ?, internal_work = ?, internal_technician = ?,
        external_reason = ?, external_service = ?, external_sent_at = ?,
        external_work = ?, external_cost = ?, external_return_at = ?, irreparable_report = ?,
        pickup_number = ?, pickup_at = ?, intervention_summary = ?,
        closed_at = CASE WHEN status IN ('Repaired', 'Irreparable') THEN COALESCE(?, closed_at) ELSE closed_at END,
        updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(
      depositNumber, depositedAt, clean(body.depositor_name) || null, clean(body.holder_position) || null,
      maintenanceUnitId, fault, clean(body.accessories) || null,
      designation === equipment.designation ? null : designation,
      serial === (equipment.serial_number || '') ? null : serial,
      clean(body.internal_diagnosis) || null, clean(body.internal_work) || null, clean(body.internal_technician) || null,
      c7 ? externalReason : caseRow.external_reason,
      c7 ? externalService : caseRow.external_service,
      c7 ? c7Date : caseRow.external_sent_at,
      clean(body.external_work) || null, Number(body.external_cost) || 0,
      clean(body.external_return_at) || null, clean(body.irreparable_report) || null,
      hasPickup ? pickupNumber : null, hasPickup ? pickupAt : null, hasPickup ? intervention : null,
      hasPickup ? pickupAt : null, caseRow.id,
    );

    if (c7) {
      db.prepare(`UPDATE accounting_documents
        SET number = ?, issued_at = ?, notes = ?, source_unit_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`).run(c7Number, c7Date, externalReason, maintenanceUnitId || c7.source_unit_id, c7.id);
      const oldSnapshot = parseJson(db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?').get(c7.id)?.payload_json);
      db.prepare('UPDATE accounting_document_snapshots SET payload_json = ? WHERE document_id = ?').run(JSON.stringify({
        ...oldSnapshot,
        c7_requester_name: maintenanceUnit?.name_ar || maintenanceUnit?.name || oldSnapshot.c7_requester_name || '',
        c7_repairer_name: externalService,
        c7_request: externalReason,
        deposit_number: depositNumber,
        fault_description: fault,
      }), c7.id);
      db.prepare(`UPDATE accounting_document_lines SET nomenclature = ?, material_details = ?, serial_number = ?,
        storage_position = ?, unit_or_service = ? WHERE document_id = ?`).run(
        designation, [equipment.brand, equipment.model, serial].filter(Boolean).join(' - '), serial,
        externalService, maintenanceUnit?.name || '', c7.id,
      );
      db.prepare('UPDATE accounting_movements SET document_number = ? WHERE document_id = ?').run(c7Number, c7.id);
      db.prepare('UPDATE journal_c13 SET document_number = ? WHERE equipment_id = ? AND document_number = ?')
        .run(c7Number, caseRow.equipment_id, c7.number);
      if (c7Number !== c7.number) {
        db.prepare(`UPDATE maintenance_case_events SET details = REPLACE(details, ?, ?)
          WHERE case_id = ? AND event_type = 'SEND_EXTERNAL'`).run(c7.number, c7Number, caseRow.id);
      }
    }
    if (hasPickup) {
      db.prepare(`UPDATE maintenance_interventions
        SET fault_description = ?, diagnostic = ?, work_performed = ?, technician_name = ?,
          started_at = ?, completed_at = ?
        WHERE id = (SELECT id FROM maintenance_interventions WHERE equipment_id = ? AND started_at = ?
          AND completed_at = ? ORDER BY created_at DESC LIMIT 1)`)
        .run(fault, clean(body.internal_diagnosis) || null, intervention,
          c7 ? externalService : clean(body.internal_technician) || null,
          depositedAt, pickupAt, caseRow.equipment_id, caseRow.deposited_at, caseRow.pickup_at);
      if (pickupNumber !== caseRow.pickup_number) {
        db.prepare(`UPDATE maintenance_case_events SET details = REPLACE(details, ?, ?)
          WHERE case_id = ? AND event_type IN ('INTERNAL_REPAIR', 'EXTERNAL_REPAIR')`)
          .run(caseRow.pickup_number, pickupNumber, caseRow.id);
      }
    }
    logAudit(session.userId, 'MAINTENANCE_CASE_EDITED', 'MaintenanceCase', caseRow.id, {
      deposit_number: [caseRow.deposit_number, depositNumber],
      c7_number: c7 ? [c7.number, c7Number] : null,
      pickup_number: hasPickup ? [caseRow.pickup_number, pickupNumber] : null,
    });
  }).immediate();
  return { id: caseRow.id, message: 'Dossier de maintenance et documents liés corrigés' };
}

// Back to the holder (internal or external repair success): Bon d'enlèvement, « En fonction ».
function returnToHolder(caseRow, { work, technician, cost, pickupAt, eventType, summary }, session) {
  const equipment = db.prepare('SELECT * FROM equipment WHERE id = ?').get(caseRow.equipment_id);
  const pickupNumber = nextVoucherNumber('pickup_number', pickupAt);
  const restoredLogistic = caseRow.previous_logistic_state && !['InInternalRepair', 'InExternalRepair'].includes(caseRow.previous_logistic_state)
    ? caseRow.previous_logistic_state
    : (activeHolder(caseRow.equipment_id) ? 'InService' : 'InStock');
  db.prepare(`
    UPDATE equipment
    SET technical_state = 'Functional', logistic_state = ?, location_id = COALESCE(?, location_id), updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(restoredLogistic, caseRow.previous_location_id, caseRow.equipment_id);
  db.prepare(`
    UPDATE maintenance_cases
    SET status = 'Repaired', pickup_number = ?, pickup_at = ?, intervention_summary = ?, closed_at = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(pickupNumber, pickupAt, summary, pickupAt, caseRow.id);
  db.prepare(`
    INSERT INTO maintenance_interventions (
      id, equipment_id, document_id, intervention_type, fault_description, diagnostic, work_performed,
      technician_name, cost, started_at, completed_at, result_status
    ) VALUES (?, ?, ?, 'Corrective', ?, ?, ?, ?, ?, ?, ?, 'Completed')
  `).run(makeId('maint'), caseRow.equipment_id, caseRow.c7_document_id || null, caseRow.fault_description,
    caseRow.internal_diagnosis || null, work, technician || null, Number(cost) || 0, caseRow.deposited_at, pickupAt);
  recordEvent(caseRow, eventType, caseRow.status, 'Repaired',
    `Bon d'enlèvement N° ${pickupNumber} — ${summary}. Équipement remis au détenteur (C12 inchangé).`, session);
  logAudit(session.userId, 'MAINTENANCE_PICKUP', 'Equipment', caseRow.equipment_id, {
    case_id: caseRow.id, pickup_number: pickupNumber, from: caseRow.status,
  });
  return { pickupNumber, inventory: equipment?.inventory_number };
}

// Étape 2 : réparation interne réussie.
function repairedInternal(body, session) {
  const caseRow = loadCase(body.case_id);
  requireStatus(caseRow, ['Internal']);
  const work = clean(body.internal_work);
  if (!work) throw httpError('Saisissez la nature de l’intervention');
  const pickupAt = clean(body.pickup_at) || today();
  let result;
  db.transaction(() => {
    db.prepare(`
      UPDATE maintenance_cases SET internal_diagnosis = ?, internal_work = ?, internal_technician = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(clean(body.internal_diagnosis) || null, work, clean(body.internal_technician) || null, caseRow.id);
    result = returnToHolder(
      { ...caseRow, internal_diagnosis: clean(body.internal_diagnosis) || null },
      { work, technician: clean(body.internal_technician), cost: 0, pickupAt, eventType: 'INTERNAL_REPAIR', summary: work },
      session,
    );
  }).immediate();
  return { pickupNumber: result.pickupNumber, message: `Réparé en interne — bon d'enlèvement N° ${result.pickupNumber}` };
}

// Étape 3 : échec interne → C7 vers le service externe compétent.
function sendExternal(body, session) {
  const caseRow = loadCase(body.case_id);
  requireStatus(caseRow, ['Internal']);
  const reason = clean(body.external_reason);
  const service = clean(body.external_service);
  if (!reason) throw httpError('Saisissez le motif d’envoi en réparation externe');
  if (!service) throw httpError('Indiquez le service externe compétent');
  const sentAt = clean(body.external_sent_at) || today();
  const equipment = db.prepare('SELECT * FROM equipment WHERE id = ?').get(caseRow.equipment_id);
  const category = equipment.category_id ? db.prepare('SELECT code FROM equipment_categories WHERE id = ?').get(equipment.category_id) : null;
  const requester = caseRow.maintenance_unit_id ? db.prepare('SELECT * FROM organizational_units WHERE id = ?').get(caseRow.maintenance_unit_id) : null;
  const docId = makeId('doc');
  let docNumber = '';

  db.transaction(() => {
    docNumber = clean(body.c7_number) || nextAnnualDocumentNumber(db, 'C7', documentYear(sentAt));
    if (db.prepare('SELECT id FROM accounting_documents WHERE number = ?').get(docNumber)) {
      throw httpError(`Le numéro C7 ${docNumber} est déjà utilisé`, 409);
    }
    db.prepare(`
      INSERT INTO accounting_documents (
        id, type, number, title, status, source_unit_id, target_unit_id, issued_at, executed_at, rule_version, notes
      ) VALUES (?, 'C7', ?, 'أمر وسند تصليح عتاد (C7)', 'Executed', ?, ?, ?, CURRENT_TIMESTAMP, 'C7-MAINT-1.0', ?)
    `).run(docId, docNumber, caseRow.maintenance_unit_id || equipment.custodian_unit_id || null,
      equipment.accounting_unit_id || null, sentAt, reason);
    db.prepare('INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)').run(docId, JSON.stringify({
      maintenance_case_id: caseRow.id,
      c7_operation: 'repair',
      c7_requester_name: requester ? (requester.name_ar || requester.name) : '',
      c7_repairer_name: service,
      c7_request: reason,
      deposit_number: caseRow.deposit_number,
      fault_description: caseRow.fault_description,
    }));
    db.prepare(`
      INSERT INTO accounting_document_lines (
        id, document_id, equipment_id, line_order, article_code, nomenclature, material_details,
        registration_number, serial_number, quantity_requested, quantity_delivered, quantity_remaining, quantity_after,
        storage_position, unit_or_service
      ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 1, 1, 0, 1, ?, ?)
    `).run(makeId('line'), docId, equipment.id, category?.code || '', equipment.designation,
      [equipment.brand, equipment.model, equipment.serial_number].filter(Boolean).join(' - '),
      equipment.inventory_number, equipment.serial_number || '', service, requester?.name || '');
    db.prepare(`
      INSERT INTO accounting_movements (
        id, document_id, document_number, document_type, equipment_id,
        movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
      ) VALUES (?, ?, ?, 'C7', ?, 'RepairSent', 'External', 'C1,Audit', ?, ?, 'C7-MAINT-1.0', ?, ?)
    `).run(makeId('mov'), docId, docNumber, equipment.id, session.userId, `c7-${caseRow.id}`,
      JSON.stringify({ state: equipment.logistic_state }), JSON.stringify({ state: 'InExternalRepair' }));
    db.prepare(`
      INSERT INTO journal_c13 (id, document_number, recorded_at, equipment_id, direction, details)
      VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
    `).run(makeId('j'), docNumber, equipment.id, 'خروج مؤقت للتصليح (C7)',
      `إرسال العتاد ${equipment.inventory_number} (${equipment.designation}) إلى ${service}: ${reason}`);
    db.prepare(`
      UPDATE equipment SET technical_state = 'UnderRepair', logistic_state = 'InExternalRepair', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(equipment.id);
    db.prepare(`
      UPDATE maintenance_cases
      SET status = 'External', internal_diagnosis = COALESCE(?, internal_diagnosis), external_reason = ?, external_service = ?,
          external_sent_at = ?, c7_document_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(clean(body.internal_diagnosis) || null, reason, service, sentAt, docId, caseRow.id);
    recordEvent(caseRow, 'SEND_EXTERNAL', 'Internal', 'External', `C7 N° ${docNumber} — ${service} : ${reason}`, session, docId);
    logAudit(session.userId, 'MAINTENANCE_SEND_EXTERNAL', 'Equipment', equipment.id, { case_id: caseRow.id, c7: docNumber, service });
  }).immediate();

  return { documentId: docId, documentNumber: docNumber, message: `C7 N° ${docNumber} établi — équipement en réparation externe` };
}

// Étape 4 : retour réparé du service externe.
function externalRepaired(body, session) {
  const caseRow = loadCase(body.case_id);
  requireStatus(caseRow, ['External']);
  const work = clean(body.external_work);
  if (!work) throw httpError('Saisissez les informations de réparation externe');
  if (!body.validated) throw httpError('Validez la réparation avant de remettre l’équipement');
  const returnAt = clean(body.external_return_at) || today();
  const pickupAt = clean(body.pickup_at) || returnAt;
  let result;
  db.transaction(() => {
    db.prepare(`
      UPDATE maintenance_cases SET external_work = ?, external_cost = ?, external_return_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(work, Number(body.external_cost) || 0, returnAt, caseRow.id);
    const c7 = caseRow.c7_document_id ? db.prepare('SELECT number FROM accounting_documents WHERE id = ?').get(caseRow.c7_document_id) : null;
    db.prepare(`
      INSERT INTO accounting_movements (
        id, document_id, document_number, document_type, equipment_id,
        movement_type, scope, impacts, actor_user_id, idempotency_key, rule_version, before_state, after_state
      ) VALUES (?, ?, ?, 'C7', ?, 'RepairReturned', 'External', 'C1,Audit', ?, ?, 'C7-MAINT-1.0', ?, ?)
    `).run(makeId('mov'), caseRow.c7_document_id, c7?.number || 'C7-RET', caseRow.equipment_id, session.userId,
      `c7-ret-${caseRow.id}`, JSON.stringify({ state: 'InExternalRepair' }), JSON.stringify({ technical_state: 'Functional' }));
    db.prepare(`
      INSERT INTO journal_c13 (id, document_number, recorded_at, equipment_id, direction, details)
      VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
    `).run(makeId('j'), c7?.number || 'C7-RET', caseRow.equipment_id, 'دخول بعد الصيانة (C7)', `عودة العتاد مصلحاً: ${work}`);
    result = returnToHolder(caseRow, {
      work, technician: caseRow.external_service, cost: body.external_cost, pickupAt,
      eventType: 'EXTERNAL_REPAIR', summary: work,
    }, session);
  }).immediate();
  return { pickupNumber: result.pickupNumber, message: `Réparation externe validée — bon d'enlèvement N° ${result.pickupNumber}` };
}

// Étape 5 : irréparable → C12 de réintégration (détenteur déchargé, retour magasin de réforme).
function declareIrreparable(body, session) {
  const caseRow = loadCase(body.case_id);
  requireStatus(caseRow, ['Internal', 'External']);
  const report = clean(body.irreparable_report);
  if (!report) throw httpError('Saisissez le rapport d’irréparabilité / motif de réforme');
  const returnAt = clean(body.external_return_at) || today();
  const equipment = db.prepare('SELECT * FROM equipment WHERE id = ?').get(caseRow.equipment_id);
  const holder = activeHolder(equipment.id);
  let reintegration = null;

  db.transaction(() => {
    db.prepare(`
      UPDATE maintenance_cases SET irreparable_report = ?, external_return_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(report, caseRow.status === 'External' ? returnAt : null, caseRow.id);

    if (holder) {
      reintegration = createReintegrationC12(equipment, holder, caseRow, report, returnAt, session);
    }
    // Irréparable, back in the store (réforme). Without holder there is no C12 to update.
    db.prepare(`
      UPDATE equipment
      SET technical_state = 'NotRepairable', logistic_state = 'InStock', location_id = COALESCE(?, location_id), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(caseRow.previous_location_id, equipment.id);
    db.prepare(`
      UPDATE maintenance_cases
      SET status = 'Irreparable', reintegration_document_id = ?, closed_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(reintegration?.id || null, returnAt, caseRow.id);
    db.prepare(`
      INSERT INTO maintenance_interventions (
        id, equipment_id, document_id, intervention_type, fault_description, work_performed, technician_name,
        started_at, completed_at, result_status
      ) VALUES (?, ?, ?, 'Corrective', ?, ?, ?, ?, ?, 'NotRepairable')
    `).run(makeId('maint'), equipment.id, caseRow.c7_document_id || null, caseRow.fault_description, report,
      caseRow.external_service || null, caseRow.deposited_at, returnAt);
    recordEvent(caseRow, 'IRREPARABLE', caseRow.status, 'Irreparable', reintegration
      ? `Déclaré irréparable : ${report}. C12 de réintégration N° ${reintegration.number} exécuté (détenteur déchargé).`
      : `Déclaré irréparable : ${report}. Équipement sans détenteur, aucun C12 à modifier.`, session, reintegration?.id || null);
    logAudit(session.userId, 'MAINTENANCE_IRREPARABLE', 'Equipment', equipment.id, {
      case_id: caseRow.id, reintegration: reintegration?.number || null,
    });
  }).immediate();

  return {
    documentId: reintegration?.id || null,
    documentNumber: reintegration?.number || null,
    message: reintegration
      ? `Équipement réformé — C12 de réintégration N° ${reintegration.number} exécuté`
      : 'Équipement déclaré irréparable (aucun détenteur à décharger)',
  };
}

function createReintegrationC12(equipment, holder, caseRow, report, returnAt, session) {
  const distribution = holder.document_id
    ? db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(holder.document_id)
    : null;
  const sourceUnitId = distribution?.source_unit_id
    || db.prepare('SELECT id FROM organizational_units WHERE is_accounting_entity = 1 AND is_active = 1 ORDER BY created_at LIMIT 1').get()?.id
    || null;
  const sourceUnit = sourceUnitId ? db.prepare('SELECT id, code, name, name_ar, name_fr FROM organizational_units WHERE id = ?').get(sourceUnitId) : null;
  const targetUnit = holder.organizational_unit_id
    ? db.prepare('SELECT id, code, name, name_ar, name_fr FROM organizational_units WHERE id = ?').get(holder.organizational_unit_id)
    : null;
  const organization = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get() || {};
  const category = equipment.category_id ? db.prepare('SELECT code FROM equipment_categories WHERE id = ?').get(equipment.category_id) : null;
  const person = db.prepare(`
    SELECT pe.*, po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
      jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
      r.label_fr AS rank_label_fr, r.label_ar AS rank_label_ar
    FROM personnel pe
    LEFT JOIN positions po ON po.id = pe.position_id
    LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
    LEFT JOIN ranks r ON r.id = pe.rank_id
    WHERE pe.id = ?
  `).get(holder.personnel_id);
  const reasonAr = `إصلاح غير ممكن — إرجاع للإصلاح (شطب): ${report}`;
  const id = makeId('doc');
  const number = nextAnnualDocumentNumber(db, 'C12', documentYear(returnAt), { movementKind: 'restitution' });

  db.prepare(`
    INSERT INTO accounting_documents (
      id, type, number, title, status, source_unit_id, target_unit_id, personnel_id, position_id, notes, issued_at, rule_version
    ) VALUES (?, 'C12', ?, ?, 'Draft', ?, ?, ?, ?, ?, ?, 'C12-MAINT-1.0')
  `).run(id, number, `سند استرجاع C12 — عتاد غير قابل للإصلاح (${equipment.inventory_number})`,
    sourceUnitId, holder.organizational_unit_id, holder.personnel_id, person?.position_id || null, reasonAr, returnAt);
  db.prepare('INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)').run(id, JSON.stringify({
    organization: {
      institution_name: organization.institution_name || '',
      institution_name_fr: organization.institution_name_fr || '',
      institution_acronym_fr: organization.institution_acronym_fr || 'E.S.G',
      unit_name: organization.unit_name || '',
      managing_service: organization.managing_service || '',
    },
    source_unit: sourceUnit,
    target_unit: targetUnit,
    movement_kind: 'restitution',
    movement_reason: reasonAr,
    maintenance_case_id: caseRow.id,
    cloned_from_document_id: distribution?.id || undefined,
    receiver_name: person ? `${person.last_name} ${person.first_name}`.trim() : '',
    receiver_name_ar: person?.full_name_ar || '',
    receiver_rank_ar: person?.rank_label_ar || '',
    personnel: person ? {
      id: person.id, matricule: person.matricule, last_name: person.last_name, first_name: person.first_name,
      full_name_ar: person.full_name_ar || '', rank_label_ar: person.rank_label_ar || '', rank_label_fr: person.rank_label_fr || '',
      position_id: person.position_id || null,
      position_label_fr: person.position_label_fr || '', position_label_ar: person.position_label_ar || '',
      job_post_label_fr: person.job_post_label_fr || '', job_post_label_ar: person.job_post_label_ar || '',
    } : null,
    equipment_return_states: { [equipment.id]: 'NotRepairable' },
  }));
  db.prepare(`
    INSERT INTO accounting_document_lines (
      id, document_id, equipment_id, line_order, article_code, nomenclature, material_details,
      registration_number, serial_number, quantity_requested, quantity_delivered, quantity_remaining,
      unit_or_service, resulting_technical_state
    ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 1, 1, 0, ?, 'NotRepairable')
  `).run(makeId('line'), id, equipment.id, category?.code || '', equipment.designation,
    [equipment.brand, equipment.model].filter(Boolean).join(' - '), equipment.inventory_number,
    equipment.serial_number || null, targetUnit?.name || '');

  runC12Execution(db.prepare('SELECT * FROM accounting_documents WHERE id = ?').get(id), session);
  return { id, number };
}

// Legacy free-form intervention card (kept for existing callers).
function legacyIntervention(body, session) {
  const {
    equipment_id, intervention_type, fault_description, diagnostic, work_performed,
    parts_replaced, technician_name, cost, result_status,
  } = body;
  if (!equipment_id || !fault_description) {
    return NextResponse.json({ error: 'يرجى تحديد العتاد ووصف العطل' }, { status: 400 });
  }
  const id = makeId('maint');
  db.prepare(`
    INSERT INTO maintenance_interventions (
      id, equipment_id, intervention_type, fault_description, diagnostic,
      work_performed, parts_replaced, technician_name, cost, completed_at, result_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?)
  `).run(
    id, equipment_id, intervention_type || 'Corrective', fault_description.trim(),
    diagnostic ? diagnostic.trim() : null, work_performed ? work_performed.trim() : null,
    parts_replaced ? parts_replaced.trim() : null, technician_name ? technician_name.trim() : 'ورشة الصيانة',
    cost ? Number(cost) : 0, result_status || 'Completed',
  );
  logAudit(session.userId, 'MAINTENANCE_INTERVENTION_CREATED', 'Equipment', equipment_id, `تسجيل بطاقة صيانة وتدخل فني: ${fault_description.trim()}`);
  return NextResponse.json({ success: true, message: 'تم حفظ بطاقة التدخل الفني بنجاح', id });
}
