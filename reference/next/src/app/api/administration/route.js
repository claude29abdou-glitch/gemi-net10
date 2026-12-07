import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';
import { editConflictResponse } from '@/lib/edit-conflict';
import { freezeDocumentReferences } from '@/lib/document-history';
import { importStructures } from '@/lib/structures-import-server';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;
const nullable = (value) => (value === undefined || value === null || String(value).trim() === '' ? null : String(value).trim());

function audit(session, action, entityType, entityId, details) {
  db.prepare(`
    INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(makeId('audit'), session.userId, action, entityType, entityId, JSON.stringify(details));
}

function personSnapshot(person) {
  return JSON.stringify({
    matricule: person.matricule,
    last_name: person.last_name,
    first_name: person.first_name,
    full_name_ar: person.full_name_ar || '',
    rank_id: person.rank_id || null,
    rank_title: person.rank_title || '',
    is_unit_head: person.is_unit_head ? 1 : 0,
    organizational_unit_id: person.organizational_unit_id || null,
    position_id: person.position_id || null,
    job_post_id: person.job_post_id || null,
    status: person.status,
  });
}

async function requireAdmin() {
  const session = await getCurrentSession();
  if (!session) return { response: NextResponse.json({ error: 'Authentification requise' }, { status: 401 }) };
  if (session.role !== 'ADMIN') {
    return { response: NextResponse.json({ error: 'Accès réservé aux administrateurs' }, { status: 403 }) };
  }
  return { session };
}

export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const personnelId = searchParams.get('personnel_id');

    const structures = db.prepare(`
      SELECT u.*, p.name AS parent_name,
        COALESCE(NULLIF(u.name_fr, ''), u.name) AS display_name_fr,
        COALESCE(NULLIF(u.name_ar, ''), u.name) AS display_name_ar,
        resp.last_name || ' ' || resp.first_name AS responsible_person_name,
        resp.full_name_ar AS responsible_person_name_ar,
        rr.label_ar AS responsible_rank_ar,
        (SELECT COUNT(*) FROM personnel pe WHERE pe.organizational_unit_id = u.id AND pe.status != 'ARCHIVED') AS personnel_count,
        (SELECT COUNT(*) FROM equipment e WHERE e.custodian_unit_id = u.id) AS equipment_count
      FROM organizational_units u
      LEFT JOIN organizational_units p ON p.id = u.parent_id
      LEFT JOIN personnel resp ON resp.id = u.responsible_person_id
      LEFT JOIN ranks rr ON rr.id = resp.rank_id
      ORDER BY u.is_active DESC, u.code
    `).all();

    const positions = db.prepare(`
      SELECT p.*,
        (SELECT COUNT(*) FROM personnel pe WHERE pe.position_id = p.id AND pe.status != 'ARCHIVED') AS personnel_count
      FROM positions p ORDER BY p.is_active DESC, p.code
    `).all();

    const jobPosts = db.prepare(`
      SELECT p.*,
        (SELECT COUNT(*) FROM personnel pe WHERE pe.job_post_id = p.id AND pe.status != 'ARCHIVED') AS personnel_count
      FROM job_posts p ORDER BY p.is_active DESC, p.code
    `).all();

    const ranks = db.prepare(`
      SELECT * FROM ranks WHERE is_active = 1 ORDER BY sort_order ASC, code ASC
    `).all();

    const personnel = db.prepare(`
      SELECT pe.*,
        u.code AS structure_code,
        COALESCE(NULLIF(u.name_fr, ''), u.name) AS structure_name_fr,
        COALESCE(NULLIF(u.name_ar, ''), u.name) AS structure_name_ar,
        po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
        jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
        r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr, r.code AS rank_code,
        (SELECT COUNT(*) FROM equipment_assignments ea
          WHERE ea.personnel_id = pe.id AND ea.effective_to IS NULL) AS equipment_count,
        (SELECT COUNT(*) FROM accounting_documents d
          WHERE d.personnel_id = pe.id AND d.type = 'C12') AS c12_count
      FROM personnel pe
      LEFT JOIN organizational_units u ON u.id = pe.organizational_unit_id
      LEFT JOIN positions po ON po.id = pe.position_id
      LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
      LEFT JOIN ranks r ON r.id = pe.rank_id
      ORDER BY CASE pe.status WHEN 'ACTIVE' THEN 0 WHEN 'INACTIVE' THEN 1 ELSE 2 END,
        pe.last_name, pe.first_name
    `).all();

    const references = db.prepare(`
      SELECT r.*, p.label_fr AS parent_label_fr, p.label_ar AS parent_label_ar
      FROM reference_values r
      LEFT JOIN reference_values p ON p.id = r.parent_id
      ORDER BY r.reference_type, r.is_active DESC, r.sort_order, r.code
    `).all();

    const history = personnelId ? db.prepare(`
      SELECT h.*,
        COALESCE(NULLIF(u.name_fr, ''), u.name) AS structure_name_fr,
        COALESCE(NULLIF(u.name_ar, ''), u.name) AS structure_name_ar,
        po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
        jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar
      FROM personnel_assignment_history h
      LEFT JOIN organizational_units u ON u.id = h.organizational_unit_id
      LEFT JOIN positions po ON po.id = h.position_id
      LEFT JOIN job_posts jp ON jp.id = h.job_post_id
      WHERE h.personnel_id = ?
      ORDER BY h.effective_from DESC, h.created_at DESC
    `).all(personnelId) : [];

    const assignedEquipment = personnelId ? db.prepare(`
      SELECT e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number,
        e.logistic_state, ea.effective_from, ea.document_id, d.number AS document_number,
        COALESCE(NULLIF(u.name_fr, ''), u.name) AS structure_name_fr,
        COALESCE(NULLIF(u.name_ar, ''), u.name) AS structure_name_ar
      FROM equipment_assignments ea
      JOIN equipment e ON e.id = ea.equipment_id
      LEFT JOIN accounting_documents d ON d.id = ea.document_id
      LEFT JOIN organizational_units u ON u.id = ea.organizational_unit_id
      WHERE ea.personnel_id = ? AND ea.effective_to IS NULL
      ORDER BY ea.effective_from DESC, e.inventory_number
    `).all(personnelId) : [];

    const equipmentHistory = personnelId ? db.prepare(`
      SELECT ea.*, e.inventory_number, e.designation, d.number AS document_number,
        COALESCE(NULLIF(u.name_fr, ''), u.name) AS structure_name_fr,
        COALESCE(NULLIF(u.name_ar, ''), u.name) AS structure_name_ar
      FROM equipment_assignments ea
      JOIN equipment e ON e.id = ea.equipment_id
      LEFT JOIN accounting_documents d ON d.id = ea.document_id
      LEFT JOIN organizational_units u ON u.id = ea.organizational_unit_id
      WHERE ea.personnel_id = ?
      ORDER BY ea.effective_from DESC, ea.created_at DESC
    `).all(personnelId) : [];

    const personnelDocuments = personnelId ? db.prepare(`
      SELECT id, number, type, title, status, issued_at, executed_at
      FROM accounting_documents
      WHERE personnel_id = ?
      ORDER BY issued_at DESC, created_at DESC
    `).all(personnelId) : [];

    return NextResponse.json({
      structures, positions, jobPosts, ranks, personnel, references, history,
      assignedEquipment, equipmentHistory, personnelDocuments,
    });
  } catch (error) {
    console.error('Administration GET error:', error);
    return NextResponse.json({ error: 'Impossible de charger les référentiels administratifs' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const access = await requireAdmin();
    if (access.response) return access.response;
    const { session } = access;
    const body = await req.json();
    const { action } = body;

    if (action === 'save_structure') {
      const code = nullable(body.code)?.toUpperCase();
      const nameFr = nullable(body.name_fr);
      const nameAr = nullable(body.name_ar);
      if (!code || (!nameFr && !nameAr)) {
        return NextResponse.json({ error: 'Le code et au moins une désignation sont obligatoires' }, { status: 400 });
      }
      if (body.id && body.parent_id === body.id) {
        return NextResponse.json({ error: 'Une structure ne peut pas être sa propre parente' }, { status: 400 });
      }
      if (body.parent_id && !db.prepare('SELECT id FROM organizational_units WHERE id = ?').get(body.parent_id)) {
        return NextResponse.json({ error: 'La structure parente est introuvable' }, { status: 400 });
      }
      if (body.id && body.parent_id) {
        let parentId = body.parent_id;
        const seenParents = new Set();
        while (parentId) {
          if (seenParents.has(parentId)) return NextResponse.json({ error: 'La hiérarchie contient une boucle' }, { status: 400 });
          seenParents.add(parentId);
          if (parentId === body.id) return NextResponse.json({ error: 'Une structure ne peut pas dépendre de sa propre branche' }, { status: 400 });
          parentId = db.prepare('SELECT parent_id FROM organizational_units WHERE id = ?').get(parentId)?.parent_id || null;
        }
      }
      if (body.id && (!body.is_accounting_entity || body.is_active === false)) {
        const managed = db.prepare('SELECT COUNT(*) AS count FROM warehouses WHERE organizational_unit_id = ?').get(body.id).count;
        if (managed) return NextResponse.json({ error: 'Réaffectez d’abord les magasins de cette structure à une autre entité comptable active.' }, { status: 409 });
      }

      const duplicate = db.prepare('SELECT id FROM organizational_units WHERE code = ? AND id != COALESCE(?, \'\')')
        .get(code, body.id || null);
      if (duplicate) return NextResponse.json({ error: 'Ce code structure existe déjà' }, { status: 409 });

      const id = body.id || makeId('unit');
      const displayName = nameFr || nameAr;
      if (body.id) {
        db.transaction(() => {
          freezeDocumentReferences(db);
          db.prepare(`
          UPDATE organizational_units SET code = ?, name = ?, name_fr = ?, name_ar = ?,
            parent_id = ?, responsible_person_id = ?, observations = ?,
            is_accounting_entity = ?, is_active = ?, archived_at = CASE WHEN ? = 1 THEN NULL ELSE archived_at END,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(code, displayName, nameFr, nameAr, nullable(body.parent_id), nullable(body.responsible_person_id),
          nullable(body.observations), body.is_accounting_entity ? 1 : 0, body.is_active === false ? 0 : 1,
          body.is_active === false ? 0 : 1, id);
        }).immediate();
      } else {
        db.prepare(`
          INSERT INTO organizational_units
            (id, code, name, name_fr, name_ar, parent_id, responsible_person_id, observations, is_accounting_entity, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, code, displayName, nameFr, nameAr, nullable(body.parent_id), nullable(body.responsible_person_id),
          nullable(body.observations), body.is_accounting_entity ? 1 : 0, body.is_active === false ? 0 : 1);
      }
      audit(session, body.id ? 'UPDATE_STRUCTURE' : 'CREATE_STRUCTURE', 'OrganizationalUnit', id, { code, nameFr, nameAr });
      return NextResponse.json({ success: true, id, message: body.id ? 'Structure modifiée' : 'Structure ajoutée' });
    }

    if (action === 'import_structures') {
      const report = importStructures(db, body, (details) => audit(session, 'IMPORT_STRUCTURES', 'OrganizationalUnit', null, details));
      return NextResponse.json(report, { status: report.error ? 400 : 200 });
    }

    if (action === 'delete_structure') {
      const id = nullable(body.id);
      const target = db.prepare('SELECT id, code FROM organizational_units WHERE id = ?').get(id);
      if (!target) return NextResponse.json({ error: 'Structure introuvable' }, { status: 404 });
      if (target.code === 'ESG') return NextResponse.json({ error: 'La structure ESG principale ne peut pas être supprimée' }, { status: 409 });
      const branch = db.prepare(`WITH RECURSIVE branch(id) AS (
        SELECT id FROM organizational_units WHERE id = ?
        UNION ALL SELECT u.id FROM organizational_units u JOIN branch b ON u.parent_id = b.id
      ) SELECT id FROM branch`).all(id).map((row) => row.id);
      const ids = branch.map(() => '?').join(',');
      const managedWarehouses = db.prepare(`SELECT COUNT(*) AS count FROM warehouses WHERE organizational_unit_id IN (${ids})`).get(...branch).count;
      if (managedWarehouses) return NextResponse.json({ error: 'Réaffectez les magasins et leur matériel avant d’archiver ce service / انقل مسؤولية المخازن والعتاد قبل الأرشفة' }, { status: 409 });
      const usage = db.prepare(`
        SELECT
          (SELECT COUNT(*) FROM equipment WHERE custodian_unit_id = ? OR accounting_unit_id = ?) +
          (SELECT COUNT(*) FROM personnel WHERE organizational_unit_id = ?) +
          (SELECT COUNT(*) FROM personnel_assignment_history WHERE organizational_unit_id = ?) +
          (SELECT COUNT(*) FROM accounting_documents WHERE source_unit_id = ? OR target_unit_id = ?) +
          (SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = ?) +
          (SELECT COUNT(*) FROM organizational_units WHERE parent_id = ?) AS total
      `).get(id, id, id, id, id, id, id, id).total;
      db.transaction(() => {
        db.prepare(`UPDATE organizational_units SET is_active = 0, archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id IN (${ids})`).run(...branch);
        audit(session, 'ARCHIVE_STRUCTURE', 'OrganizationalUnit', id, { usage, branch });
      }).immediate();
      return NextResponse.json({ success: true, archived: true, message: branch.length > 1 ? 'Structure et sous-services archivés' : 'Structure archivée' });
    }

    if (action === 'save_position' || action === 'save_job_post') {
      const table = action === 'save_position' ? 'positions' : 'job_posts';
      const entityType = action === 'save_position' ? 'Position' : 'JobPost';
      const code = nullable(body.code)?.toUpperCase();
      const labelFr = nullable(body.label_fr);
      if (!code || !labelFr) {
        return NextResponse.json({ error: 'Le code et le libellé français sont obligatoires' }, { status: 400 });
      }
      const duplicate = db.prepare(`SELECT id FROM ${table} WHERE code = ? AND id != COALESCE(?, '')`).get(code, body.id || null);
      if (duplicate) return NextResponse.json({ error: 'Ce code existe déjà' }, { status: 409 });
      const id = body.id || makeId(action === 'save_position' ? 'pos' : 'post');
      if (body.id) {
        db.prepare(`UPDATE ${table} SET code = ?, label_fr = ?, label_ar = ?, description = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .run(code, labelFr, nullable(body.label_ar), nullable(body.description), body.is_active === false ? 0 : 1, id);
      } else {
        db.prepare(`INSERT INTO ${table} (id, code, label_fr, label_ar, description, is_active) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(id, code, labelFr, nullable(body.label_ar), nullable(body.description), body.is_active === false ? 0 : 1);
      }
      audit(session, body.id ? `UPDATE_${entityType.toUpperCase()}` : `CREATE_${entityType.toUpperCase()}`, entityType, id, { code });
      return NextResponse.json({ success: true, id, message: body.id ? 'Référentiel modifié' : 'Référentiel ajouté' });
    }

    if (action === 'delete_position' || action === 'delete_job_post') {
      const isPosition = action === 'delete_position';
      const table = isPosition ? 'positions' : 'job_posts';
      const column = isPosition ? 'position_id' : 'job_post_id';
      const id = nullable(body.id);
      const usage = db.prepare(`SELECT COUNT(*) AS count FROM personnel WHERE ${column} = ?`).get(id).count
        + db.prepare(`SELECT COUNT(*) AS count FROM personnel_assignment_history WHERE ${column} = ?`).get(id).count;
      if (usage > 0) {
        db.prepare(`UPDATE ${table} SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(id);
        return NextResponse.json({ success: true, archived: true, message: 'Valeur désactivée car elle possède un historique' });
      }
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
      return NextResponse.json({ success: true, message: 'Valeur supprimée' });
    }

    if (action === 'save_personnel') {
      let matricule = nullable(body.matricule)?.toUpperCase();
      const lastName = nullable(body.last_name) || '';
      const firstName = nullable(body.first_name) || '';
      const fullNameAr = nullable(body.full_name_ar);
      if (!fullNameAr && !lastName && !firstName) {
        return NextResponse.json({ error: 'يرجى إدخال اسم واحد على الأقل بالعربية أو الفرنسية' }, { status: 400 });
      }

      // Generate automatic ID if not provided
      if (!matricule) {
        if (body.id) {
          const existing = db.prepare('SELECT matricule FROM personnel WHERE id = ?').get(body.id);
          matricule = existing?.matricule;
        }
        if (!matricule) {
          const countRow = db.prepare('SELECT COUNT(*) as cnt FROM personnel').get();
          let nextNum = (countRow?.cnt || 0) + 1;
          let candidate = `ID-${String(nextNum).padStart(4, '0')}`;
          while (db.prepare('SELECT id FROM personnel WHERE matricule = ?').get(candidate)) {
            nextNum++;
            candidate = `ID-${String(nextNum).padStart(4, '0')}`;
          }
          matricule = candidate;
        }
      }

      const duplicate = db.prepare('SELECT id FROM personnel WHERE matricule = ? AND id != COALESCE(?, \'\')').get(matricule, body.id || null);
      if (duplicate) return NextResponse.json({ error: 'هذا المعرف مستخدم مسبقاً' }, { status: 409 });

      const assignmentDate = nullable(body.assignment_date) || new Date().toISOString().slice(0, 10);
      const rankId = nullable(body.rank_id);
      let rankTitle = nullable(body.rank_title);
      if (rankId && !rankTitle) {
        const rnk = db.prepare('SELECT label_ar, label_fr FROM ranks WHERE id = ?').get(rankId);
        if (rnk) rankTitle = rnk.label_ar || rnk.label_fr;
      }
      const isUnitHead = body.is_unit_head ? 1 : 0;

      const next = {
        matricule,
        last_name: lastName,
        first_name: firstName,
        full_name_ar: fullNameAr,
        rank_id: rankId,
        rank_title: rankTitle,
        is_unit_head: isUnitHead,
        organizational_unit_id: nullable(body.organizational_unit_id),
        position_id: nullable(body.position_id),
        job_post_id: nullable(body.job_post_id),
        status: nullable(body.status) || 'ACTIVE',
        assignment_date: assignmentDate,
        observations: nullable(body.observations),
      };
      const id = body.id || makeId('person');
      if (body.id) {
        const current = db.prepare('SELECT updated_at FROM personnel WHERE id = ?').get(id);
        const conflict = current && editConflictResponse(current.updated_at, body.expected_updated_at);
        if (conflict) return conflict;
      }

      db.transaction(() => {
        const previous = body.id ? db.prepare('SELECT * FROM personnel WHERE id = ?').get(id) : null;
        if (previous) {
          freezeDocumentReferences(db);
          db.prepare(`
            UPDATE personnel SET matricule = ?, last_name = ?, first_name = ?, full_name_ar = ?, rank_id = ?, rank_title = ?,
              is_unit_head = ?, organizational_unit_id = ?, position_id = ?, job_post_id = ?, status = ?, assignment_date = ?,
              observations = ?, archived_at = CASE WHEN ? = 'ARCHIVED' THEN COALESCE(archived_at, CURRENT_TIMESTAMP) ELSE NULL END,
              updated_at = CURRENT_TIMESTAMP WHERE id = ?
          `).run(next.matricule, next.last_name, next.first_name, next.full_name_ar, next.rank_id, next.rank_title,
            next.is_unit_head, next.organizational_unit_id, next.position_id, next.job_post_id, next.status, next.assignment_date,
            next.observations, next.status, id);

          const assignmentChanged = previous.organizational_unit_id !== next.organizational_unit_id
            || previous.position_id !== next.position_id || previous.job_post_id !== next.job_post_id;
          if (assignmentChanged) {
            db.prepare(`UPDATE personnel_assignment_history SET effective_to = ? WHERE personnel_id = ? AND effective_to IS NULL`)
              .run(assignmentDate, id);
            db.prepare(`
              INSERT INTO personnel_assignment_history
                (id, personnel_id, organizational_unit_id, position_id, job_post_id, effective_from, change_reason, snapshot_json)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(makeId('history'), id, next.organizational_unit_id, next.position_id, next.job_post_id,
              assignmentDate, nullable(body.change_reason) || 'Modification administrative', personSnapshot(next));
          }
        } else {
          db.prepare(`
            INSERT INTO personnel
              (id, matricule, last_name, first_name, full_name_ar, rank_id, rank_title, is_unit_head, organizational_unit_id,
               position_id, job_post_id, status, assignment_date, observations)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(id, next.matricule, next.last_name, next.first_name, next.full_name_ar, next.rank_id, next.rank_title,
            next.is_unit_head, next.organizational_unit_id, next.position_id, next.job_post_id, next.status, next.assignment_date, next.observations);
          db.prepare(`
            INSERT INTO personnel_assignment_history
              (id, personnel_id, organizational_unit_id, position_id, job_post_id, effective_from, change_reason, snapshot_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(makeId('history'), id, next.organizational_unit_id, next.position_id, next.job_post_id,
            assignmentDate, nullable(body.change_reason) || 'Affectation initiale', personSnapshot(next));
        }

        if (next.organizational_unit_id) {
          if (next.is_unit_head === 1) {
            db.prepare('UPDATE organizational_units SET responsible_person_id = ? WHERE id = ?').run(id, next.organizational_unit_id);
          } else if (previous && previous.is_unit_head === 1 && previous.organizational_unit_id === next.organizational_unit_id) {
            db.prepare('UPDATE organizational_units SET responsible_person_id = NULL WHERE id = ? AND responsible_person_id = ?').run(next.organizational_unit_id, id);
          }
        }
        audit(session, body.id ? 'UPDATE_PERSONNEL' : 'CREATE_PERSONNEL', 'Personnel', id, { matricule, assignmentDate });
      })();
      return NextResponse.json({ success: true, id, message: body.id ? 'Personnel modifié' : 'Personnel ajouté' });
    }

    if (action === 'archive_personnel') {
      const id = nullable(body.id);
      db.prepare("UPDATE personnel SET status = 'ARCHIVED', archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
      db.prepare("UPDATE personnel_assignment_history SET effective_to = COALESCE(effective_to, date('now')) WHERE personnel_id = ? AND effective_to IS NULL").run(id);
      db.prepare("UPDATE equipment_assignments SET effective_to = COALESCE(effective_to, date('now')) WHERE personnel_id = ? AND effective_to IS NULL").run(id);
      audit(session, 'ARCHIVE_PERSONNEL', 'Personnel', id, {});
      return NextResponse.json({ success: true, message: 'Personnel archivé; son historique est conservé' });
    }

    if (action === 'save_reference') {
      const referenceType = nullable(body.reference_type)?.toUpperCase();
      const code = nullable(body.code)?.toUpperCase();
      const labelFr = nullable(body.label_fr);
      if (!referenceType || !code || !labelFr) {
        return NextResponse.json({ error: 'Type, code et libellé français sont obligatoires' }, { status: 400 });
      }
      const duplicate = db.prepare(`
        SELECT id FROM reference_values WHERE reference_type = ? AND code = ? AND id != COALESCE(?, '')
      `).get(referenceType, code, body.id || null);
      if (duplicate) return NextResponse.json({ error: 'Ce code existe déjà dans ce référentiel' }, { status: 409 });
      const id = body.id || makeId('ref');
      if (body.id) {
        db.prepare(`
          UPDATE reference_values SET reference_type = ?, code = ?, label_fr = ?, label_ar = ?, description = ?,
            parent_id = ?, is_active = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
        `).run(referenceType, code, labelFr, nullable(body.label_ar), nullable(body.description), nullable(body.parent_id),
          body.is_active === false ? 0 : 1, Number(body.sort_order) || 0, id);
      } else {
        db.prepare(`
          INSERT INTO reference_values
            (id, reference_type, code, label_fr, label_ar, description, parent_id, is_active, sort_order)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, referenceType, code, labelFr, nullable(body.label_ar), nullable(body.description), nullable(body.parent_id),
          body.is_active === false ? 0 : 1, Number(body.sort_order) || 0);
      }
      audit(session, body.id ? 'UPDATE_REFERENCE' : 'CREATE_REFERENCE', 'ReferenceValue', id, { referenceType, code });
      return NextResponse.json({ success: true, id, message: body.id ? 'Valeur modifiée' : 'Valeur ajoutée' });
    }

    if (action === 'delete_reference') {
      const id = nullable(body.id);
      const hasChildren = db.prepare('SELECT COUNT(*) AS count FROM reference_values WHERE parent_id = ?').get(id).count > 0;
      if (hasChildren) {
        db.prepare('UPDATE reference_values SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
        return NextResponse.json({ success: true, archived: true, message: 'Valeur désactivée car elle possède des valeurs dépendantes' });
      }
      db.prepare('DELETE FROM reference_values WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'Valeur supprimée' });
    }

    return NextResponse.json({ error: 'Action administrative inconnue' }, { status: 400 });
  } catch (error) {
    console.error('Administration POST error:', error);
    return NextResponse.json({ error: error.message || 'Erreur lors de la mise à jour administrative' }, { status: 500 });
  }
}
