import { NextResponse } from 'next/server';
import db, { resetDatabaseToFactory, logAudit } from '@/lib/db';
import { AUTH_COOKIE_NAME, createSessionToken, getCurrentSession, getSessionCookieOptions, hashPassword, verifyPassword } from '@/lib/auth';
import { resolveBackupDir } from '@/lib/backup-dir';
import { autoBackupStatus } from '@/lib/auto-backup';
import { ACQ_UPLOADS_DIR } from '@/lib/uploads-dir';
import { EQUIPMENT_FAMILIES, CONSUMABLE_FAMILIES } from '@/lib/comprehensive-categories';
import fs from 'fs';
import path from 'path';
import { freezeDocumentReferences } from '@/lib/document-history';
import { managedEquipment, transferEquipmentManagement } from '@/lib/management-transfer';

const USER_ROLES = ['ADMIN', 'MATERIAL_ACCOUNTANT', 'STOREKEEPER', 'TECHNICIAN', 'VIEWER'];
const RESET_CONFIRMATION_PHRASE = 'REINITIALISER';
const RESET_MAX_FAILURES = 3;
const RESET_LOCK_MS = 15 * 60 * 1000;
const RESET_SCOPE = 'database_reset';

function getResetLock(userId) {
  return db.prepare('SELECT failures, locked_until FROM security_lockouts WHERE scope = ? AND user_id = ?')
    .get(RESET_SCOPE, userId) || { failures: 0, locked_until: 0 };
}

function saveResetLock(userId, failures, lockedUntil) {
  db.prepare(`
    INSERT INTO security_lockouts (scope, user_id, failures, locked_until, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(scope, user_id) DO UPDATE SET
      failures = excluded.failures, locked_until = excluded.locked_until, updated_at = CURRENT_TIMESTAMP
  `).run(RESET_SCOPE, userId, failures, lockedUntil);
}

// Moves uploaded attachment files next to the safety backup instead of deleting them.
function archiveUploads(targetDir) {
  const uploadsDir = ACQ_UPLOADS_DIR;
  if (!fs.existsSync(uploadsDir) || fs.readdirSync(uploadsDir).length === 0) return null;
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  try {
    fs.renameSync(uploadsDir, targetDir);
  } catch {
    fs.cpSync(uploadsDir, targetDir, { recursive: true });
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  }
  fs.mkdirSync(uploadsDir, { recursive: true });
  return targetDir;
}

export async function GET() {
  try {
    const session = await getCurrentSession({ allowPasswordChangeRequired: true });
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (session.mustChangePassword) {
      return NextResponse.json({ passwordChangeRequired: true });
    }

    // Organization profile
    const org = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get() || {
      institution_name: 'المدرسة العليا الحربية',
      institution_name_fr: 'École supérieure de guerre',
      institution_name_ar: 'المدرسة العليا الحربية',
      institution_acronym_fr: 'E.S.G',
      unit_name: 'المديرية العامة',
      unit_name_fr: 'Direction générale',
      unit_name_ar: 'المديرية العامة',
      managing_service: 'مصلحة منظومات الإعلام الآلي',
      managing_service_fr: 'Service des systèmes d’information',
      managing_service_ar: 'مصلحة منظومات الإعلام الآلي',
      language_code: 'fr',
      backup_directory: path.join(path.dirname(process.env.DATABASE_PATH || path.join(process.cwd(), 'gemi.db')), 'backups'),
    };

    // Organizational Units
    const units = db.prepare(`
      SELECT u.*, p.name as parent_name,
        (SELECT COUNT(*) FROM equipment WHERE custodian_unit_id = u.id) as equipment_count,
        (SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = u.id) as warehouse_count
      FROM organizational_units u
      LEFT JOIN organizational_units p ON u.parent_id = p.id
      ORDER BY u.created_at ASC
    `).all();

    // Warehouses
    const warehouses = db.prepare(`
      SELECT w.*, u.name as unit_name, u.name_fr as unit_name_fr,
        (SELECT COUNT(*) FROM storage_locations WHERE warehouse_id = w.id) as location_count
      FROM warehouses w
      LEFT JOIN organizational_units u ON w.organizational_unit_id = u.id
      ORDER BY w.created_at ASC
    `).all();

    // Locations
    const locations = db.prepare(`
      SELECT l.*, w.name as warehouse_name, w.name_ar as warehouse_name_ar, w.name_fr as warehouse_name_fr,
        (SELECT COUNT(*) FROM equipment WHERE location_id = l.id) as equipment_count
      FROM storage_locations l
      LEFT JOIN warehouses w ON l.warehouse_id = w.id
      ORDER BY l.created_at ASC
    `).all();

    // Categories
    const categories = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM equipment WHERE category_id = c.id) as equipment_count
      FROM equipment_categories c
      ORDER BY c.created_at ASC
    `).all();

    // Consumable Categories (أصناف المستهلكات)
    const consumableCategories = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM consumables WHERE category_id = c.id OR category = c.code OR category = c.name_ar) as articles_count
      FROM consumable_categories c
      ORDER BY c.code ASC
    `).all();

    // Users
    const users = db.prepare(`
      SELECT id, username, display_name, role, must_change_password, is_active, last_login_at, created_at
      FROM users
      ORDER BY created_at ASC
    `).all();

    // System Settings
    const systemSettings = db.prepare('SELECT * FROM settings').all();

    // Ranks (الرتب العسكرية)
    const ranks = db.prepare('SELECT * FROM ranks ORDER BY sort_order ASC, code ASC').all();

    // Database statistics
    const stats = {
      totalEquipment: db.prepare('SELECT COUNT(*) as count FROM equipment').get().count,
      totalDocuments: db.prepare('SELECT COUNT(*) as count FROM accounting_documents').get().count,
      totalMovements: db.prepare('SELECT COUNT(*) as count FROM accounting_movements').get().count,
      autoBackup: session.role === 'ADMIN' ? autoBackupStatus() : null,
    };

    return NextResponse.json({
      organization: session.role === 'ADMIN' ? org : { ...org, backup_directory: '' },
      units,
      warehouses,
      locations,
      categories,
      consumableCategories,
      users: session.role === 'ADMIN' ? users : [],
      ranks,
      systemSettings: session.role === 'ADMIN' ? systemSettings : [],
      stats,
    });
  } catch (error) {
    console.error('Settings GET error:', error);
    return NextResponse.json({ error: 'فشل تحميل بيانات الإعدادات' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }

    if (session.role !== 'ADMIN') {
      return NextResponse.json({ error: 'فقط المسؤول يمكنه تعديل الإعدادات' }, { status: 403 });
    }

    const body = await req.json();
    const { action } = body;

    // 1. Update Organization Profile (إعدادات المؤسسة والمصلحة)
    if (action === 'update_profile') {
      const institutionNameFr = String(body.institution_name_fr || body.institution_name || '').trim();
      const institutionNameAr = String(body.institution_name_ar || body.institution_name || '').trim();
      const institutionAcronymFr = String(body.institution_acronym_fr || '').trim().toUpperCase();
      const unitNameFr = String(body.unit_name_fr || body.unit_name || '').trim();
      const unitNameAr = String(body.unit_name_ar || body.unit_name || '').trim();
      const managingServiceFr = String(body.managing_service_fr || body.managing_service || '').trim();
      const managingServiceAr = String(body.managing_service_ar || body.managing_service || '').trim();
      const { language_code, backup_directory } = body;

      if ((!institutionNameFr && !institutionNameAr) || (!managingServiceFr && !managingServiceAr)) {
        return NextResponse.json({ error: 'اسم المؤسسة والمصلحة المسيرة حقول إجبارية' }, { status: 400 });
      }

      const institutionName = institutionNameAr || institutionNameFr;
      const unitName = unitNameAr || unitNameFr;
      const managingService = managingServiceAr || managingServiceFr;

      db.prepare(`
        UPDATE organization_profile
        SET institution_name = ?, institution_name_fr = ?, institution_name_ar = ?,
            institution_acronym_fr = ?,
            unit_name = ?, unit_name_fr = ?, unit_name_ar = ?,
            managing_service = ?, managing_service_fr = ?, managing_service_ar = ?,
            language_code = ?, backup_directory = ?, updated_at = CURRENT_TIMESTAMP
        WHERE singleton_key = 1
      `).run(
        institutionName,
        institutionNameFr || institutionNameAr,
        institutionNameAr || institutionNameFr,
        institutionAcronymFr || 'E.S.G',
        unitName,
        unitNameFr || unitNameAr,
        unitNameAr || unitNameFr,
        managingService,
        managingServiceFr || managingServiceAr,
        managingServiceAr || managingServiceFr,
        language_code || 'fr',
        (backup_directory || '').trim()
      );

      // Audit log
      db.prepare(`
        INSERT INTO audit_logs (id, user_id, action, entity_type, details)
        VALUES (?, ?, 'UPDATE_ORG_PROFILE', 'OrganizationProfile', ?)
      `).run(`audit-${Date.now()}`, session.userId, `تحديث بيانات المؤسسة والمصلحة: ${institutionName}`);

      const organization = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get();
      return NextResponse.json({ success: true, message: 'تم تحديث بيانات المؤسسة والمصلحة بنجاح', organization });
    }

    // 2. Units Management (إدارة الوحدات)
    if (action === 'save_unit') {
      const { id, code, name, is_accounting_entity, parent_id } = body;
      if (!code || !name) {
        return NextResponse.json({ error: 'رمز واسم الوحدة إجباريان' }, { status: 400 });
      }

      const cleanCode = code.trim().toUpperCase();
      const cleanName = name.trim();

      if (id) {
        // Update
        const warehouseCount = db.prepare('SELECT COUNT(*) AS count FROM warehouses WHERE organizational_unit_id = ?').get(id).count;
        if (warehouseCount && !is_accounting_entity) return NextResponse.json({ error: 'لا يمكن إلغاء صفة المصلحة المسيرة ما دامت مسؤولة عن مخزن' }, { status: 400 });
        db.transaction(() => {
          freezeDocumentReferences(db);
          db.prepare(`
          UPDATE organizational_units
          SET code = ?, name = ?, is_accounting_entity = ?, parent_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          `).run(cleanCode, cleanName, is_accounting_entity ? 1 : 0, parent_id || null, id);
        }).immediate();
        return NextResponse.json({ success: true, message: 'تم تعديل الوحدة بنجاح' });
      } else {
        // Create
        const existing = db.prepare('SELECT id FROM organizational_units WHERE code = ?').get(cleanCode);
        if (existing) {
          return NextResponse.json({ error: 'رمز الوحدة موجود مسبقاً' }, { status: 400 });
        }
        const newId = `unit-${Date.now()}`;
        db.prepare(`
          INSERT INTO organizational_units (id, code, name, is_accounting_entity, parent_id)
          VALUES (?, ?, ?, ?, ?)
        `).run(newId, cleanCode, cleanName, is_accounting_entity ? 1 : 0, parent_id || null);
        return NextResponse.json({ success: true, message: 'تمت إضافة الوحدة بنجاح' });
      }
    }

    if (action === 'delete_unit') {
      const { id } = body;
      const managedWarehouses = db.prepare('SELECT COUNT(*) AS count FROM warehouses WHERE organizational_unit_id = ?').get(id).count;
      if (managedWarehouses) return NextResponse.json({ error: 'انقل مسؤولية المخازن والعتاد إلى مصلحة أخرى قبل أرشفة هذه المصلحة' }, { status: 409 });
      const count = db.prepare(`
        SELECT
          (SELECT COUNT(*) FROM equipment WHERE custodian_unit_id = ? OR accounting_unit_id = ?) +
          (SELECT COUNT(*) FROM personnel WHERE organizational_unit_id = ?) +
          (SELECT COUNT(*) FROM personnel_assignment_history WHERE organizational_unit_id = ?) +
          (SELECT COUNT(*) FROM accounting_documents WHERE source_unit_id = ? OR target_unit_id = ?) +
          (SELECT COUNT(*) FROM organizational_units WHERE parent_id = ?) +
          (SELECT COUNT(*) FROM warehouses WHERE organizational_unit_id = ?) AS count
      `).get(id, id, id, id, id, id, id, id).count;
      if (count > 0) {
        db.prepare('UPDATE organizational_units SET is_active = 0, archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
        return NextResponse.json({ success: true, archived: true, message: 'تمت أرشفة الوحدة لارتباطها بسجلات تاريخية' });
      }
      db.prepare('DELETE FROM organizational_units WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'تم حذف الوحدة' });
    }

    // 3. Warehouses Management (إدارة المخازن)
    if (action === 'save_warehouse') {
      const { id, code, name, name_ar, name_fr, organizational_unit_id } = body;
      const cleanCode = code ? code.trim().toUpperCase() : '';
      const cleanNameAr = (name_ar || name || '').trim();
      const cleanNameFr = (name_fr || '').trim() || null;
      const cleanName = cleanNameAr || cleanNameFr;

      if (!cleanCode || !cleanName || !organizational_unit_id) {
        return NextResponse.json({ error: 'رمز المخزن واسمه والهيكل التابع له حقول إجبارية' }, { status: 400 });
      }
      const targetUnit = db.prepare(`SELECT id, name, name_ar FROM organizational_units
        WHERE id = ? AND is_active = 1 AND is_accounting_entity = 1 AND parent_id IS NOT NULL`).get(organizational_unit_id);
      if (!targetUnit) return NextResponse.json({ error: 'اختر مصلحة داخلية نشطة ومسؤولة عن تسيير العتاد' }, { status: 400 });

      if (id) {
        const previous = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(id);
        if (!previous) return NextResponse.json({ error: 'المخزن غير موجود' }, { status: 404 });
        const changing = previous.organizational_unit_id !== targetUnit.id;
        const equipment = changing ? managedEquipment(db, id) : [];
        if (changing && (!body.confirmed_transfer || body.expected_old_unit_id !== previous.organizational_unit_id
          || Number(body.expected_equipment_count) !== equipment.length)) {
          return NextResponse.json({ requires_confirmation: true, previous_unit_id: previous.organizational_unit_id,
            affected_equipment_count: equipment.length,
            error: 'تغيير المصلحة المسيرة سينقل المخزن والعتاد المسجل فيه إلى المصلحة الجديدة. تبقى السندات السابقة محفوظة.' }, { status: 409 });
        }
        db.transaction(() => {
          db.prepare(`
          UPDATE warehouses
          SET code = ?, name = ?, name_ar = ?, name_fr = ?, organizational_unit_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          `).run(cleanCode, cleanName, cleanNameAr, cleanNameFr, organizational_unit_id, id);

          db.prepare(`
          UPDATE storage_locations
          SET name = ?, name_ar = ?, name_fr = ?, updated_at = CURRENT_TIMESTAMP
          WHERE warehouse_id = ? AND code = ?
          `).run(cleanName, cleanNameAr, cleanNameFr, id, cleanCode);
          if (changing) {
            transferEquipmentManagement(db, { equipment, oldUnitId: previous.organizational_unit_id,
              newUnit: targetUnit, warehouseId: id, actorUserId: session.userId });
            logAudit(session.userId, 'TRANSFER_WAREHOUSE_MANAGEMENT', 'Warehouse', id,
              `نقل مسؤولية المخزن إلى ${targetUnit.name_ar || targetUnit.name}؛ عدد قطع العتاد: ${equipment.length}`);
          }
        }).immediate();

        return NextResponse.json({ success: true, message: 'تم تعديل بيانات المخزن' });
      } else {
        const existing = db.prepare('SELECT id FROM warehouses WHERE code = ?').get(cleanCode);
        if (existing) {
          return NextResponse.json({ error: 'رمز المخزن موجود مسبقاً' }, { status: 400 });
        }
        const newId = `wh-${Date.now()}`;
        db.prepare(`
          INSERT INTO warehouses (id, code, name, name_ar, name_fr, organizational_unit_id)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(newId, cleanCode, cleanName, cleanNameAr, cleanNameFr, organizational_unit_id);

        const newLocId = `loc-${Date.now()}`;
        db.prepare(`
          INSERT INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(newLocId, cleanCode, cleanName, cleanNameAr, cleanNameFr, newId);

        return NextResponse.json({ success: true, message: 'تمت إضافة المخزن بنجاح' });
      }
    }

    if (action === 'delete_warehouse') {
      const { id } = body;
      if (id === 'wh-main-01' || id === 'wh-cons-02') {
        return NextResponse.json({ error: 'لا يمكن حذف المخزن الرئيسي أو المخزن 2' }, { status: 400 });
      }
      const locCount = db.prepare('SELECT COUNT(*) as count FROM storage_locations WHERE warehouse_id = ?').get(id).count;
      if (locCount > 0) {
        return NextResponse.json({ error: 'لا يمكن حذف المخزن لأنه يحتوي على أماكن تخزين فرعية' }, { status: 400 });
      }
      db.prepare('DELETE FROM warehouses WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'تم حذف المخزن' });
    }

    // 4. Storage Locations Management (إدارة الأماكن والمكاتب)
    if (action === 'save_location') {
      const { id, code, name, name_ar, name_fr, warehouse_id } = body;
      const cleanCode = code ? code.trim().toUpperCase() : '';
      const cleanNameAr = (name_ar || name || '').trim();
      const cleanNameFr = (name_fr || '').trim() || null;
      const cleanName = cleanNameAr || cleanNameFr;

      if (!cleanCode || !cleanName || !warehouse_id) {
        return NextResponse.json({ error: 'جميع حقول مكان التخزين إجبارية' }, { status: 400 });
      }
      const targetWarehouse = db.prepare(`SELECT w.*, u.id AS unit_id, u.name AS unit_name, u.name_ar AS unit_name_ar
        FROM warehouses w JOIN organizational_units u ON u.id = w.organizational_unit_id
        WHERE w.id = ? AND u.is_active = 1`).get(warehouse_id);
      if (!targetWarehouse) return NextResponse.json({ error: 'المخزن المحدد غير موجود أو غير نشط' }, { status: 400 });

      if (id) {
        const previous = db.prepare(`SELECT l.*, w.organizational_unit_id AS unit_id
          FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id WHERE l.id = ?`).get(id);
        if (!previous) return NextResponse.json({ error: 'مكان التخزين غير موجود' }, { status: 404 });
        const changing = previous.warehouse_id !== warehouse_id && previous.unit_id !== targetWarehouse.unit_id;
        const equipment = changing ? managedEquipment(db, previous.warehouse_id, id) : [];
        if (changing && (!body.confirmed_transfer || body.expected_old_warehouse_id !== previous.warehouse_id
          || Number(body.expected_equipment_count) !== equipment.length)) {
          return NextResponse.json({ requires_confirmation: true, previous_warehouse_id: previous.warehouse_id,
            affected_equipment_count: equipment.length,
            error: 'نقل مكان التخزين سينقل مسؤولية العتاد الموجود فيه. تبقى السندات السابقة محفوظة.' }, { status: 409 });
        }
        db.transaction(() => {
          db.prepare(`
          UPDATE storage_locations
          SET code = ?, name = ?, name_ar = ?, name_fr = ?, warehouse_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          `).run(cleanCode, cleanName, cleanNameAr, cleanNameFr, warehouse_id, id);
          if (changing) transferEquipmentManagement(db, { equipment, oldUnitId: previous.unit_id,
            newUnit: { id: targetWarehouse.unit_id, name: targetWarehouse.unit_name, name_ar: targetWarehouse.unit_name_ar },
            warehouseId: warehouse_id, actorUserId: session.userId });
        }).immediate();
        return NextResponse.json({ success: true, message: 'تم تعديل مكان التخزين' });
      } else {
        const existing = db.prepare('SELECT id FROM storage_locations WHERE code = ?').get(cleanCode);
        if (existing) {
          return NextResponse.json({ error: 'رمز مكان التخزين موجود مسبقاً' }, { status: 400 });
        }
        const newId = `loc-${Date.now()}`;
        db.prepare(`
          INSERT INTO storage_locations (id, code, name, name_ar, name_fr, warehouse_id)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(newId, cleanCode, cleanName, cleanNameAr, cleanNameFr, warehouse_id);
        return NextResponse.json({ success: true, message: 'تمت إضافة مكان التخزين بنجاح' });
      }
    }

    if (action === 'delete_location') {
      const { id } = body;
      const count = db.prepare('SELECT COUNT(*) as count FROM equipment WHERE location_id = ?').get(id).count;
      if (count > 0) {
        return NextResponse.json({ error: 'لا يمكن حذف هذا المكان لأنه يحتوي على عتاد مودع به' }, { status: 400 });
      }
      db.prepare('DELETE FROM storage_locations WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'تم حذف مكان التخزين' });
    }

    // 5. Equipment Categories Management (إدارة أصناف العتاد)
    if (action === 'save_category') {
      const { id, code, name, name_ar, name_fr, family_key, requires_inventory_number, requires_serial_number } = body;
      const cleanNameAr = (name_ar || name || '').trim();
      const cleanNameFr = (name_fr || '').trim() || null;
      const cleanName = cleanNameAr || cleanNameFr || (name || '').trim();

      if (!code || (!cleanNameAr && !cleanNameFr && !cleanName)) {
        return NextResponse.json({ error: 'رمز وتسمية الصنف إجباريان' }, { status: 400 });
      }

      const cleanCode = code.trim().toUpperCase();
      const matchedFam = EQUIPMENT_FAMILIES.find(f => f.key === family_key);
      const famKey = matchedFam ? matchedFam.key : null;
      const famAr = matchedFam ? matchedFam.label_ar : null;
      const famFr = matchedFam ? matchedFam.label_fr : null;
      const famIcon = matchedFam ? matchedFam.icon : null;

      if (id) {
        db.prepare(`
          UPDATE equipment_categories
          SET code = ?, name = ?, name_ar = ?, name_fr = ?, family_key = COALESCE(?, family_key), family_ar = COALESCE(?, family_ar), family_fr = COALESCE(?, family_fr), family_icon = COALESCE(?, family_icon), requires_inventory_number = ?, requires_serial_number = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(cleanCode, cleanName, cleanNameAr, cleanNameFr, famKey, famAr, famFr, famIcon, requires_inventory_number ? 1 : 0, requires_serial_number ? 1 : 0, id);
        return NextResponse.json({ success: true, message: 'تم تعديل صنف العتاد' });
      } else {
        const existing = db.prepare('SELECT id FROM equipment_categories WHERE code = ?').get(cleanCode);
        if (existing) {
          return NextResponse.json({ error: 'رمز الصنف موجود مسبقاً' }, { status: 400 });
        }
        const newId = `cat-${Date.now()}`;
        db.prepare(`
          INSERT INTO equipment_categories (id, code, name, name_ar, name_fr, family_key, family_ar, family_fr, family_icon, requires_inventory_number, requires_serial_number)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(newId, cleanCode, cleanName, cleanNameAr, cleanNameFr, famKey, famAr, famFr, famIcon, requires_inventory_number ? 1 : 0, requires_serial_number ? 1 : 0);
        return NextResponse.json({ success: true, message: 'تمت إضافة صنف العتاد بنجاح' });
      }
    }

    if (action === 'delete_category') {
      const { id } = body;
      const count = db.prepare('SELECT COUNT(*) as count FROM equipment WHERE category_id = ?').get(id).count;
      if (count > 0) {
        return NextResponse.json({ error: 'لا يمكن حذف هذا الصنف لأنه مستخدم في عتاد مسجل' }, { status: 400 });
      }
      db.prepare('DELETE FROM equipment_categories WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'تم حذف صنف العتاد' });
    }

    // 5.b Consumable Categories Management (إدارة أصناف المستهلكات)
    if (action === 'save_consumable_category') {
      const { id, code, name_ar, name_fr, family_key, description } = body;
      if (!code || !name_ar) {
        return NextResponse.json({ error: 'رمز وتسمية الصنف بالعربية حقول إجبارية' }, { status: 400 });
      }
      const cleanCode = code.trim().toUpperCase();
      const cleanNameAr = name_ar.trim();
      const cleanNameFr = name_fr?.trim() || null;
      const cleanDesc = description?.trim() || null;

      const matchedFam = CONSUMABLE_FAMILIES.find(f => f.key === family_key);
      const famKey = matchedFam ? matchedFam.key : null;
      const famAr = matchedFam ? matchedFam.label_ar : null;
      const famFr = matchedFam ? matchedFam.label_fr : null;
      const famIcon = matchedFam ? matchedFam.icon : null;

      if (id) {
        const existing = db.prepare('SELECT id FROM consumable_categories WHERE code = ? AND id != ?').get(cleanCode, id);
        if (existing) {
          return NextResponse.json({ error: 'رمز الصنف مستعمل مسبقاً لصنف آخر' }, { status: 409 });
        }
        db.prepare(`
          UPDATE consumable_categories
          SET code = ?, name_ar = ?, name_fr = ?, family_key = COALESCE(?, family_key), family_ar = COALESCE(?, family_ar), family_fr = COALESCE(?, family_fr), family_icon = COALESCE(?, family_icon), description = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(cleanCode, cleanNameAr, cleanNameFr, famKey, famAr, famFr, famIcon, cleanDesc, id);
        return NextResponse.json({ success: true, message: 'تم تعديل صنف المستهلكات' });
      } else {
        const existing = db.prepare('SELECT id FROM consumable_categories WHERE code = ?').get(cleanCode);
        if (existing) {
          return NextResponse.json({ error: 'رمز الصنف موجود مسبقاً' }, { status: 409 });
        }
        const newId = `cat-cons-${Date.now()}`;
        db.prepare(`
          INSERT INTO consumable_categories (id, code, name_ar, name_fr, family_key, family_ar, family_fr, family_icon, description, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `).run(newId, cleanCode, cleanNameAr, cleanNameFr, famKey, famAr, famFr, famIcon, cleanDesc);
        return NextResponse.json({ success: true, message: 'تمت إضافة صنف المستهلكات بنجاح' });
      }
    }

    if (action === 'delete_consumable_category') {
      const { id } = body;
      const cat = db.prepare('SELECT * FROM consumable_categories WHERE id = ?').get(id);
      if (!cat) return NextResponse.json({ error: 'الصنف غير موجود' }, { status: 404 });
      const count = db.prepare(`
        SELECT COUNT(*) as count FROM consumables
        WHERE is_active = 1 AND (category_id = ? OR category = ? OR category = ?)
      `).get(id, cat.code, cat.name_ar).count;
      if (count > 0) {
        return NextResponse.json({
          error: `لا يمكن حذف هذا الصنف لأنه مرتبط بـ (${count}) مادة مستهلكة مسجلة في المخزون`,
        }, { status: 400 });
      }
      db.prepare('DELETE FROM consumable_categories WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'تم حذف صنف المستهلكات' });
    }

    // 6. User Accounts Management (إدارة المستخدمين والأمان)
    if (action === 'save_user') {
      const { id, username, display_name, role, password, must_change_password, is_active } = body;
      if (!username || !display_name) {
        return NextResponse.json({ error: 'اسم المستخدم والاسم الكامل إجباريان' }, { status: 400 });
      }

      const cleanUser = String(username).trim().toLowerCase();
      const cleanDisplay = String(display_name).trim();
      const cleanRole = USER_ROLES.includes(role) ? role : 'VIEWER';
      const newPassword = typeof password === 'string' && password.trim() ? password : '';
      if (newPassword && newPassword.trim().length < 8) {
        return NextResponse.json({ error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل / 8 caractères minimum' }, { status: 400 });
      }
      const duplicate = db.prepare('SELECT id FROM users WHERE LOWER(username) = ? AND id <> ?').get(cleanUser, id || '');
      if (duplicate) {
        return NextResponse.json({ error: 'اسم المستخدم مسجل مسبقاً' }, { status: 400 });
      }

      if (id) {
        const existingUser = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
        if (!existingUser) return NextResponse.json({ error: 'المستخدم غير موجود' }, { status: 404 });
        const isSelf = id === session.userId;
        const active = isSelf ? true : Boolean(is_active);
        // Never leave the installation without an active administrator.
        if (existingUser.role === 'ADMIN' && existingUser.is_active && (cleanRole !== 'ADMIN' || !active)) {
          const otherAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN' AND is_active = 1 AND id <> ?").get(id).count;
          if (otherAdmins === 0) {
            return NextResponse.json({ error: 'لا يمكن نزع صلاحية أو تعطيل المسؤول الوحيد / Impossible : c’est le seul administrateur actif' }, { status: 400 });
          }
        }
        if (isSelf && cleanRole !== existingUser.role) {
          return NextResponse.json({ error: 'لا يمكنك تغيير دورك بنفسك / Vous ne pouvez pas changer votre propre rôle' }, { status: 400 });
        }
        // Your own session would be cut immediately: forcing a change only applies to others.
        const mustChange = isSelf ? 0 : (must_change_password ? 1 : 0);
        const passHash = newPassword ? hashPassword(newPassword) : existingUser.password_hash;

        db.prepare(`
          UPDATE users
          SET username = ?, display_name = ?, role = ?, password_hash = ?, must_change_password = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(cleanUser, cleanDisplay, cleanRole, passHash, mustChange, active ? 1 : 0, id);
        if (newPassword) {
          db.prepare("DELETE FROM security_lockouts WHERE scope = 'login' AND user_id IN (?, ?)").run(cleanUser, String(existingUser.username).toLowerCase());
          logAudit(session.userId, 'PASSWORD_RESET', 'User', id, { username: cleanUser, must_change_password: Boolean(mustChange) });
        }

        const response = NextResponse.json({ success: true, message: 'تم تعديل بيانات المستخدم' });
        if (isSelf) {
          // The session is bound to the username and password: renew it instead of logging out.
          const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
          response.cookies.set(AUTH_COOKIE_NAME, createSessionToken(updated), getSessionCookieOptions());
        }
        return response;
      } else {
        const newId = `user-${Date.now()}`;
        const passHash = newPassword ? hashPassword(newPassword) : '';
        const mustChange = newPassword ? (must_change_password ? 1 : 0) : 1;

        db.prepare(`
          INSERT INTO users (id, username, display_name, password_hash, must_change_password, role, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(newId, cleanUser, cleanDisplay, passHash, mustChange, cleanRole, is_active !== false ? 1 : 0);
        return NextResponse.json({ success: true, message: 'تم إنشاء المستخدم بنجاح' });
      }
    }

    if (action === 'delete_user') {
      const { id } = body;
      if (id === session.userId) {
        return NextResponse.json({ error: 'لا يمكنك حذف حسابك الحالي' }, { status: 400 });
      }
      const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'ADMIN'").get().count;
      const targetUser = db.prepare('SELECT role FROM users WHERE id = ?').get(id);
      if (targetUser?.role === 'ADMIN' && adminCount <= 1) {
        return NextResponse.json({ error: 'لا يمكن حذف المسؤول الوحيد في النظام' }, { status: 400 });
      }
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'تم حذف المستخدم' });
    }

    // 7. System Settings Key-Value Updates
    if (action === 'update_system_settings') {
      const { settings } = body; // array of { key, value }
      if (Array.isArray(settings)) {
        const stmt = db.prepare(`
          INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
        `);
        const updateMany = db.transaction((items) => {
          for (const item of items) {
            stmt.run(item.key, String(item.value));
          }
        });
        updateMany(settings);
      }
      return NextResponse.json({ success: true, message: 'تم حفظ إعدادات النظام' });
    }

    // 8. Ranks Management (إدارة الرتب العسكرية)
    if (action === 'save_rank') {
      const { id, code, label_ar, label_fr, category, sort_order, is_active } = body;
      if (!code || !label_ar) {
        return NextResponse.json({ error: 'رمز الرتبة والتسمية بالعربية إجباريان' }, { status: 400 });
      }

      const cleanCode = code.trim().toUpperCase();
      const cleanLabelAr = label_ar.trim();
      const cleanLabelFr = (label_fr || '').trim();
      const cleanCategory = category || 'OFFICER';
      const cleanSort = Number(sort_order) || 0;

      if (id) {
        db.prepare(`
          UPDATE ranks
          SET code = ?, label_ar = ?, label_fr = ?, category = ?, sort_order = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(cleanCode, cleanLabelAr, cleanLabelFr || null, cleanCategory, cleanSort, is_active === false ? 0 : 1, id);
        return NextResponse.json({ success: true, message: 'تم تعديل الرتبة بنجاح' });
      } else {
        const existing = db.prepare('SELECT id FROM ranks WHERE code = ?').get(cleanCode);
        if (existing) {
          return NextResponse.json({ error: 'رمز الرتبة موجود مسبقاً' }, { status: 400 });
        }
        const newId = `rnk-${Date.now()}`;
        db.prepare(`
          INSERT INTO ranks (id, code, label_ar, label_fr, category, sort_order, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(newId, cleanCode, cleanLabelAr, cleanLabelFr || null, cleanCategory, cleanSort, is_active === false ? 0 : 1);
        return NextResponse.json({ success: true, message: 'تمت إضافة الرتبة بنجاح' });
      }
    }

    if (action === 'delete_rank') {
      const { id } = body;
      const count = db.prepare('SELECT COUNT(*) as count FROM personnel WHERE rank_id = ?').get(id)?.count || 0;
      if (count > 0) {
        db.prepare('UPDATE ranks SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
        return NextResponse.json({ success: true, archived: true, message: 'تم تعطيل الرتبة لارتباطها بأفراد مسجلين' });
      }
      db.prepare('DELETE FROM ranks WHERE id = ?').run(id);
      return NextResponse.json({ success: true, message: 'تم حذف الرتبة' });
    }

    // 9. Database Backup Trigger
    // 10. Factory reset of the whole database (admin + password + typed phrase + forced backup)
    if (action === 'reset_database') {
      const now = Date.now();
      const failure = getResetLock(session.userId);
      if (failure.locked_until > now) {
        const minutes = Math.ceil((failure.locked_until - now) / 60000);
        return NextResponse.json({ error: `Trop de tentatives. Réessayez dans ${minutes} min. / محاولات كثيرة، أعد المحاولة بعد ${minutes} دقيقة.` }, { status: 429 });
      }
      if (String(body.confirmation || '').trim() !== RESET_CONFIRMATION_PHRASE) {
        return NextResponse.json({ error: `Saisissez exactement ${RESET_CONFIRMATION_PHRASE} pour confirmer. / اكتب ${RESET_CONFIRMATION_PHRASE} حرفياً للتأكيد.` }, { status: 400 });
      }
      const user = db.prepare('SELECT id, username, password_hash FROM users WHERE id = ?').get(session.userId);
      if (!user?.password_hash || !verifyPassword(String(body.password || ''), user.password_hash)) {
        const count = (failure.locked_until > 0 ? 0 : failure.failures) + 1;
        if (count >= RESET_MAX_FAILURES) saveResetLock(session.userId, 0, now + RESET_LOCK_MS);
        else saveResetLock(session.userId, count, 0);
        logAudit(session.userId, 'DATABASE_RESET_DENIED', 'Database', null, { reason: 'wrong_password', attempt: count });
        return NextResponse.json({ error: 'Mot de passe incorrect. / كلمة المرور غير صحيحة.' }, { status: 403 });
      }
      saveResetLock(session.userId, 0, 0);

      // Mandatory safety backup: if it cannot be written, nothing is erased.
      const backupDir = resolveBackupDir();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.join(backupDir, `logeci-avant-reinitialisation-${stamp}.db`);
      await db.backup(backupPath);
      if (!fs.existsSync(backupPath) || fs.statSync(backupPath).size === 0) {
        throw new Error('La sauvegarde de sécurité a échoué : réinitialisation annulée.');
      }

      const result = resetDatabaseToFactory(session.userId);
      let uploadsArchive = null;
      try {
        uploadsArchive = archiveUploads(path.join(backupDir, `logeci-avant-reinitialisation-${stamp}-pieces-jointes`));
      } catch (error) {
        console.error('Attachment archiving after reset failed:', error);
      }
      logAudit(session.userId, 'DATABASE_RESET', 'Database', null, {
        backup: backupPath, uploads_archive: uploadsArchive, cleared_tables: result.clearedTables, by: user.username,
      });
      return NextResponse.json({
        success: true,
        backupPath,
        uploadsArchive,
        message: `Base réinitialisée. Sauvegarde de sécurité : ${backupPath}`,
      });
    }

    if (action === 'create_backup') {
      const backupDir = resolveBackupDir();
      const backupName = `logeci-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
      const targetPath = path.join(backupDir, backupName);
      await db.backup(targetPath);
      return NextResponse.json({ success: true, message: `تم إنشاء النسخة الاحتياطية بنجاح في: ${targetPath}`, fileName: backupName });
    }

    return NextResponse.json({ error: 'إجراء غير معروف' }, { status: 400 });
  } catch (error) {
    console.error('Settings POST error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء حفظ الإعدادات' }, { status: 500 });
  }
}
