import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db, { logAudit } from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';
import {
  cleanMetadata,
  CONSUMABLE_METADATA_TEMPLATES,
  metadataFieldsForCategory,
} from '@/lib/metadata-fields';
import { suggestNextConsumableCode } from '@/lib/consumable-code';
import { editConflictResponse } from '@/lib/edit-conflict';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;
const clean = (value) => String(value ?? '').trim();
const numberValue = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const existingConsumableCodes = () => db.prepare('SELECT code FROM consumables').all().map((item) => item.code);

export async function GET(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const search = clean(searchParams.get('search'));
    const categoryId = clean(searchParams.get('categoryId'));
    const year = clean(searchParams.get('year'));
    const personnelId = clean(searchParams.get('personnelId'));
    const positionId = clean(searchParams.get('positionId'));
    const jobPostId = clean(searchParams.get('jobPostId'));
    const documentNumber = clean(searchParams.get('documentNumber'));
    const articleId = clean(searchParams.get('articleId'));
    const location = clean(searchParams.get('location'));

    let articleQuery = `
      SELECT c.*,
        cat.code AS category_code,
        cat.name_ar AS category_name_ar,
        cat.name_fr AS category_name_fr,
        cat.metadata_schema AS category_metadata_schema,
        COALESCE(w.name, 'المخزن 2') AS warehouse_name,
        COALESCE(w.name_ar, w.name, 'المخزن 2') AS warehouse_name_ar,
        COALESCE(w.name_fr, CASE WHEN w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي' THEN 'Magasin Principal' ELSE 'Magasin 2' END) AS warehouse_name_fr,
        CASE
          WHEN c.stock_quantity <= 0 AND COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0) > 0 THEN 'موزع'
          WHEN w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي' THEN 'المخزن الرئيسي'
          ELSE 'المخزن 2'
        END AS location_name,
        CASE
          WHEN c.stock_quantity <= 0 AND COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0) > 0 THEN 'موزع'
          WHEN w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي' THEN 'المخزن الرئيسي'
          ELSE 'المخزن 2'
        END AS location_name_ar,
        CASE
          WHEN c.stock_quantity <= 0 AND COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0) > 0 THEN 'Déployé'
          WHEN w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي' THEN 'Magasin Principal'
          ELSE 'Magasin 2'
        END AS location_name_fr,
        COALESCE((SELECT SUM(r.quantity) FROM consumable_receipts r WHERE r.consumable_id = c.id), 0) AS total_received,
        COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m
          WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0) AS total_distributed,
        (SELECT MAX(r.receipt_date) FROM consumable_receipts r WHERE r.consumable_id = c.id) AS last_receipt_date,
        COALESCE((SELECT SUM(r.total_including_tax) FROM consumable_receipts r WHERE r.consumable_id = c.id), 0) AS acquisition_value,
        ${personnelId ? `MAX(0, -COALESCE((
          SELECT SUM(m.quantity) FROM consumable_movements m
          WHERE m.consumable_id = c.id AND m.personnel_id = ?
        ), 0))` : '0'} AS outstanding_quantity
      FROM consumables c
      LEFT JOIN consumable_categories cat ON cat.id = c.category_id
      LEFT JOIN warehouses w ON w.id = c.warehouse_id
      WHERE c.is_active = 1
    `;
    const articleParams = personnelId ? [personnelId] : [];
    if (search) {
      articleQuery += ` AND (c.code LIKE ? OR c.designation LIKE ? OR c.category LIKE ? OR cat.name_ar LIKE ? OR cat.name_fr LIKE ?)`;
      const term = `%${search}%`;
      articleParams.push(term, term, term, term, term);
    }
    if (categoryId) {
      articleQuery += ` AND (c.category_id = ? OR c.category = ? OR cat.code = ?)`;
      articleParams.push(categoryId, categoryId, categoryId);
    }
    if (location === 'موزع') {
      articleQuery += ` AND c.stock_quantity <= 0 AND COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0) > 0`;
    } else if (location === 'المخزن الرئيسي') {
      articleQuery += ` AND (c.stock_quantity > 0 OR COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0) = 0) AND (w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي')`;
    } else if (location === 'المخزن 2') {
      articleQuery += ` AND (c.stock_quantity > 0 OR COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0) = 0) AND (w.id = 'wh-cons-02' OR w.name = 'المخزن 2' OR w.id IS NULL)`;
    }
    articleQuery += ' ORDER BY c.designation, c.code';
    const items = db.prepare(articleQuery).all(...articleParams);

    const categories = db.prepare(`
      SELECT cat.*,
        (SELECT COUNT(*) FROM consumables c 
         WHERE c.is_active = 1 AND (c.category_id = cat.id OR c.category = cat.code OR c.category = cat.name_ar)) as articles_count
      FROM consumable_categories cat
      WHERE cat.is_active = 1
      ORDER BY cat.code ASC
    `).all();
    const codes = existingConsumableCodes();
    const codeSuggestions = Object.fromEntries([
      ['default', suggestNextConsumableCode('', codes)],
      ...categories.map((category) => [category.id, suggestNextConsumableCode(category.code, codes)]),
    ]);

    let movementQuery = `
      SELECT m.*, c.code, c.designation, c.unit_of_measure,
        d.number AS document_number,
        p.matricule,
        p.last_name,
        p.first_name,
        TRIM(COALESCE(p.last_name, '') || ' ' || COALESCE(p.first_name, '')) AS personnel_name,
        p.full_name_ar AS personnel_name_ar,
        po.label_fr AS position_label_fr,
        po.label_ar AS position_label_ar,
        jp.label_fr AS job_post_label_fr,
        jp.label_ar AS job_post_label_ar,
        u.name AS organizational_unit_name,
        u.name_fr AS organizational_unit_name_fr,
        CASE
          WHEN m.movement_type = 'DISTRIBUTION' THEN 'موزع'
          WHEN w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي' THEN 'المخزن الرئيسي'
          ELSE 'المخزن 2'
        END AS location_name
      FROM consumable_movements m
      JOIN consumables c ON c.id = m.consumable_id
      LEFT JOIN warehouses w ON w.id = c.warehouse_id
      LEFT JOIN accounting_documents d ON d.id = m.document_id
      LEFT JOIN personnel p ON p.id = COALESCE(m.personnel_id, d.personnel_id)
      LEFT JOIN positions po ON po.id = p.position_id
      LEFT JOIN job_posts jp ON jp.id = p.job_post_id
      LEFT JOIN organizational_units u ON u.id = COALESCE(m.organizational_unit_id, d.target_unit_id)
      WHERE 1=1
    `;
    const movementParams = [];
    if (year) {
      movementQuery += ` AND substr(m.occurred_at, 1, 4) = ?`;
      movementParams.push(year);
    }
    if (personnelId) {
      movementQuery += ` AND m.personnel_id = ?`;
      movementParams.push(personnelId);
    }
    if (positionId) {
      movementQuery += ` AND p.position_id = ?`;
      movementParams.push(positionId);
    }
    if (jobPostId) {
      movementQuery += ` AND p.job_post_id = ?`;
      movementParams.push(jobPostId);
    }
    if (documentNumber) {
      movementQuery += ` AND (d.number LIKE ? OR m.reference_number LIKE ?)`;
      const term = `%${documentNumber}%`;
      movementParams.push(term, term);
    }
    if (articleId) {
      movementQuery += ` AND m.consumable_id = ?`;
      movementParams.push(articleId);
    }
    if (search) {
      movementQuery += ` AND (c.code LIKE ? OR c.designation LIKE ? OR d.number LIKE ? OR p.matricule LIKE ? OR p.full_name_ar LIKE ? OR (p.last_name || ' ' || p.first_name) LIKE ?)`;
      const term = `%${search}%`;
      movementParams.push(term, term, term, term, term, term);
    }
    movementQuery += ` ORDER BY m.occurred_at DESC, m.created_at DESC LIMIT 1000`;
    const movements = db.prepare(movementQuery).all(...movementParams);

    const receipts = db.prepare(`
      SELECT r.*, c.code, c.designation, c.unit_of_measure
      FROM consumable_receipts r
      JOIN consumables c ON c.id = r.consumable_id
      ORDER BY r.receipt_date DESC, r.created_at DESC
      LIMIT 500
    `).all();

    const unassignedReceipts = db.prepare(`
      SELECT r.id, r.consumable_id, r.quantity, r.receipt_date, r.notes,
        c.code, c.designation, c.unit_of_measure
      FROM consumable_receipts r
      JOIN consumables c ON c.id = r.consumable_id
      WHERE TRIM(r.purchase_order_number) = '' AND r.quantity > 0
      ORDER BY c.code, r.created_at, r.id
    `).all();

    const warehouses = db.prepare(`
      SELECT id, code, name, name_ar, name_fr FROM warehouses WHERE is_active = 1 ORDER BY code ASC
    `).all();

    return NextResponse.json({
      items,
      categories,
      movements,
      receipts,
      unassignedReceipts,
      warehouses,
      codeSuggestions,
      summary: {
        articles: items.length,
        stock_quantity: items.reduce((sum, item) => sum + numberValue(item.stock_quantity), 0),
        low_stock: items.filter((item) => numberValue(item.stock_quantity) <= numberValue(item.minimum_stock)).length,
      },
    });
  } catch (error) {
    console.error('Consumables GET error:', error);
    return NextResponse.json({ error: 'تعذر تحميل مخزون المواد المستهلكة' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    if (!canPerform(session, 'consumables')) return NextResponse.json({ error: 'ليس لديك صلاحية تعديل المستهلكات' }, { status: 403 });

    const body = await req.json();
    const action = clean(body.action);

    if (action === 'create_article') {
      const designation = clean(body.designation);
      const categoryId = clean(body.category_id);
      let category = clean(body.category);

      if (!designation) {
        return NextResponse.json({ error: 'تسمية المادة إجبارية' }, { status: 400 });
      }

      const categoryRecord = categoryId
        ? db.prepare('SELECT * FROM consumable_categories WHERE id = ?').get(categoryId)
        : null;
      if (categoryRecord && !category) category = categoryRecord.name_ar || categoryRecord.code;
      const code = suggestNextConsumableCode(categoryRecord?.code, existingConsumableCodes());
      const metadataFields = metadataFieldsForCategory(categoryRecord, CONSUMABLE_METADATA_TEMPLATES);
      const savedMetadata = cleanMetadata(body.metadata, metadataFields);

      const warehouseId = clean(body.warehouse_id) || 'wh-cons-02';
      const id = makeId('consumable');
      db.prepare(`
        INSERT INTO consumables (
          id, code, designation, category, category_id, warehouse_id, unit_of_measure, minimum_stock, notes, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        code,
        designation,
        category || null,
        categoryId || null,
        warehouseId,
        clean(body.unit_of_measure) || 'Unité',
        Math.max(0, Math.floor(numberValue(body.minimum_stock))),
        clean(body.notes) || null,
        JSON.stringify(savedMetadata),
      );
      logAudit(session.userId, 'CREATE_CONSUMABLE', 'Consumable', id, { code, designation });
      return NextResponse.json({ success: true, id, code, message: `تم إنشاء بطاقة المادة المستهلكة بالرمز ${code}` });
    }

    if (action === 'save_category') {
      const id = clean(body.id);
      const code = clean(body.code).toUpperCase();
      const name_ar = clean(body.name_ar);
      const name_fr = clean(body.name_fr);
      const description = clean(body.description);

      if (!code || !name_ar) {
        return NextResponse.json({ error: 'رمز وتسمية الصنف بالعربية حقول إجبارية' }, { status: 400 });
      }

      if (id) {
        const existing = db.prepare('SELECT id FROM consumable_categories WHERE code = ? AND id != ?').get(code, id);
        if (existing) {
          return NextResponse.json({ error: 'رمز الصنف مستعمل مسبقاً لصنف آخر' }, { status: 409 });
        }
        db.prepare(`
          UPDATE consumable_categories
          SET code = ?, name_ar = ?, name_fr = ?, description = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(code, name_ar, name_fr || null, description || null, id);
        logAudit(session.userId, 'UPDATE_CONSUMABLE_CATEGORY', 'ConsumableCategory', id, { code, name_ar });
        return NextResponse.json({ success: true, message: 'تم تعديل صنف المستهلكات بنجاح' });
      } else {
        const existing = db.prepare('SELECT id FROM consumable_categories WHERE code = ?').get(code);
        if (existing) {
          return NextResponse.json({ error: 'رمز الصنف موجود مسبقاً' }, { status: 409 });
        }
        const newId = makeId('cat-cons');
        db.prepare(`
          INSERT INTO consumable_categories (id, code, name_ar, name_fr, description, is_active)
          VALUES (?, ?, ?, ?, ?, 1)
        `).run(newId, code, name_ar, name_fr || null, description || null);
        logAudit(session.userId, 'CREATE_CONSUMABLE_CATEGORY', 'ConsumableCategory', newId, { code, name_ar });
        return NextResponse.json({ success: true, id: newId, message: 'تمت إضافة صنف المستهلكات بنجاح' });
      }
    }

    if (action === 'delete_category') {
      const id = clean(body.id);
      if (!id) return NextResponse.json({ error: 'معرف الصنف مطلوب' }, { status: 400 });
      const cat = db.prepare('SELECT * FROM consumable_categories WHERE id = ?').get(id);
      if (!cat) return NextResponse.json({ error: 'الصنف المطلوب غير موجود' }, { status: 404 });

      const count = db.prepare(`
        SELECT COUNT(*) as count FROM consumables
        WHERE is_active = 1 AND (category_id = ? OR category = ? OR category = ?)
      `).get(id, cat.code, cat.name_ar).count;

      if (count > 0) {
        return NextResponse.json({
          error: `لا يمكن حذف هذا الصنف لأنه مرتبط بـ (${count}) مادة مستهلكة مسجلة في المخزون. يرجى تعديل أصناف المواد المرتبطة أولاً.`,
        }, { status: 400 });
      }

      db.prepare('DELETE FROM consumable_categories WHERE id = ?').run(id);
      logAudit(session.userId, 'DELETE_CONSUMABLE_CATEGORY', 'ConsumableCategory', id, { code: cat.code });
      return NextResponse.json({ success: true, message: 'تم حذف صنف المستهلكات بنجاح' });
    }

    if (action === 'receive_stock') {
      const consumable = db.prepare('SELECT * FROM consumables WHERE id = ? AND is_active = 1').get(clean(body.consumable_id));
      const quantity = Math.floor(numberValue(body.quantity));
      const purchaseOrder = clean(body.purchase_order_number);
      if (!consumable) return NextResponse.json({ error: 'المادة المستهلكة غير موجودة' }, { status: 404 });
      if (!(quantity > 0)) return NextResponse.json({ error: 'يجب أن تكون الكمية المستلمة أكبر من صفر' }, { status: 400 });
      if (!purchaseOrder) return NextResponse.json({ error: 'رقم طلب الشراء إجباري' }, { status: 400 });

      const unitPrice = Math.max(0, numberValue(body.unit_price));
      const vatRate = Math.min(100, Math.max(0, numberValue(body.vat_rate)));
      const discountRate = Math.min(100, Math.max(0, numberValue(body.discount_rate)));
      const gross = quantity * unitPrice;
      const totalExcludingTax = gross * (1 - discountRate / 100);
      const totalIncludingTax = totalExcludingTax * (1 + vatRate / 100);
      const receiptDate = clean(body.receipt_date) || new Date().toISOString().slice(0, 10);
      const receiptId = makeId('cons-receipt');
      const movementId = makeId('cons-movement');

      db.transaction(() => {
        db.prepare(`
          INSERT INTO consumable_receipts (
            id, consumable_id, purchase_order_number, supplier_name, invoice_number,
            receipt_date, quantity, unit_price, vat_rate, discount_rate,
            total_excluding_tax, total_including_tax, notes, actor_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          receiptId, consumable.id, purchaseOrder, clean(body.supplier_name) || null,
          clean(body.invoice_number) || null, receiptDate, quantity, unitPrice,
          vatRate, discountRate, totalExcludingTax, totalIncludingTax,
          clean(body.notes) || null, session.userId,
        );
        db.prepare(`
          UPDATE consumables
          SET stock_quantity = stock_quantity + ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(quantity, consumable.id);
        db.prepare(`
          INSERT INTO consumable_movements (
            id, consumable_id, movement_type, quantity, reference_number,
            occurred_at, notes, actor_user_id
          ) VALUES (?, ?, 'ACQUISITION', ?, ?, ?, ?, ?)
        `).run(movementId, consumable.id, quantity, purchaseOrder, receiptDate, clean(body.notes) || null, session.userId);
      })();

      logAudit(session.userId, 'RECEIVE_CONSUMABLE_STOCK', 'Consumable', consumable.id, {
        quantity, purchaseOrder, vatRate, discountRate, totalIncludingTax,
      });
      return NextResponse.json({
        success: true,
        message: 'تم تسجيل الاقتناء وتحيين رصيد المخزون',
        totals: { total_excluding_tax: totalExcludingTax, total_including_tax: totalIncludingTax },
      });
    }

    if (action === 'assign_existing_receipt') {
      const receiptId = clean(body.receipt_id);
      const purchaseOrder = clean(body.purchase_order_number);
      const quantity = Number(body.quantity);
      const unitPrice = Number(body.unit_price ?? 0);
      const vatRate = Number(body.vat_rate ?? 0);
      const discountRate = Number(body.discount_rate ?? 0);
      const receiptDate = clean(body.receipt_date);
      if (!purchaseOrder) return NextResponse.json({ error: 'رقم سند الطلب إجباري' }, { status: 400 });
      if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0
        || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100
        || !Number.isFinite(discountRate) || discountRate < 0 || discountRate > 100
        || (receiptDate && !/^\d{4}-\d{2}-\d{2}$/.test(receiptDate))) {
        return NextResponse.json({ error: 'تحقق من الكمية والسعر والتاريخ ونسب الرسوم' }, { status: 400 });
      }

      const receipt = db.prepare('SELECT * FROM consumable_receipts WHERE id = ?').get(receiptId);
      if (!receipt || clean(receipt.purchase_order_number) || Number(receipt.quantity) < quantity) {
        return NextResponse.json({ error: 'الوصل غير متاح أو الكمية تتجاوز الرصيد غير الموثق' }, { status: 409 });
      }
      if (Number(receipt.unit_price) !== 0) {
        return NextResponse.json({ error: 'هذا الوصل مسعر بالفعل؛ راجعه قبل تقسيمه' }, { status: 400 });
      }

      const totalHT = quantity * unitPrice * (1 - discountRate / 100);
      const totalTTC = totalHT * (1 + vatRate / 100);
      const supplierName = clean(body.supplier_name) || null;
      const invoiceNumber = clean(body.invoice_number) || null;
      const assignedDate = receiptDate || receipt.receipt_date;
      const assignedNotes = clean(body.notes) || receipt.notes;
      db.transaction(() => {
        if (quantity === Number(receipt.quantity)) {
          db.prepare(`UPDATE consumable_receipts
            SET purchase_order_number = ?, supplier_name = ?, invoice_number = ?, receipt_date = ?,
              unit_price = ?, vat_rate = ?, discount_rate = ?, total_excluding_tax = ?,
              total_including_tax = ?, notes = ? WHERE id = ?`).run(
            purchaseOrder, supplierName, invoiceNumber, assignedDate, unitPrice, vatRate,
            discountRate, totalHT, totalTTC, assignedNotes, receiptId
          );
        } else {
          db.prepare('UPDATE consumable_receipts SET quantity = ? WHERE id = ?')
            .run(Number(receipt.quantity) - quantity, receiptId);
          db.prepare(`INSERT INTO consumable_receipts (
            id, consumable_id, purchase_order_number, supplier_name, invoice_number,
            receipt_date, quantity, unit_price, vat_rate, discount_rate,
            total_excluding_tax, total_including_tax, notes, actor_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
            makeId('cons-receipt'), receipt.consumable_id, purchaseOrder, supplierName,
            invoiceNumber, assignedDate, quantity, unitPrice, vatRate, discountRate,
            totalHT, totalTTC, assignedNotes, session.userId
          );
        }
      })();
      logAudit(session.userId, 'ASSIGN_CONSUMABLE_RECEIPT', 'ConsumableReceipt', receiptId,
        { quantity, purchaseOrder, remaining: Number(receipt.quantity) - quantity });
      return NextResponse.json({ success: true, message: 'تم ربط الكمية بسند الطلب دون تغيير رصيد المخزون' });
    }

    return NextResponse.json({ error: 'إجراء غير مدعوم' }, { status: 400 });
  } catch (error) {
    console.error('Consumables POST error:', error);
    return NextResponse.json({ error: error.message || 'تعذر حفظ العملية' }, { status: 500 });
  }
}

export async function PUT(req) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    if (!canPerform(session, 'consumables')) return NextResponse.json({ error: 'ليس لديك صلاحية تعديل المستهلكات' }, { status: 403 });
    const body = await req.json();
    const item = db.prepare('SELECT * FROM consumables WHERE id = ?').get(clean(body.id));
    if (!item) return NextResponse.json({ error: 'المادة غير موجودة' }, { status: 404 });
    const conflict = editConflictResponse(item.updated_at, body.expected_updated_at);
    if (conflict) return conflict;
    const designation = clean(body.designation);
    if (!designation) return NextResponse.json({ error: 'تسمية المادة إجبارية' }, { status: 400 });
    const categoryId = clean(body.category_id);
    let category = clean(body.category);
    if (categoryId && !category) {
      const cat = db.prepare('SELECT code, name_ar FROM consumable_categories WHERE id = ?').get(categoryId);
      if (cat) category = cat.name_ar || cat.code;
    }
    const categoryRecord = categoryId
      ? db.prepare('SELECT * FROM consumable_categories WHERE id = ?').get(categoryId)
      : null;
    const metadataFields = metadataFieldsForCategory(categoryRecord, CONSUMABLE_METADATA_TEMPLATES);
    const savedMetadata = cleanMetadata(body.metadata, metadataFields);
    const warehouseId = clean(body.warehouse_id) || item.warehouse_id || 'wh-cons-02';
    db.prepare(`
      UPDATE consumables SET designation = ?, category = ?, category_id = ?, warehouse_id = ?, unit_of_measure = ?,
        minimum_stock = ?, notes = ?, metadata_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(
      designation, category || null, categoryId || null, warehouseId, clean(body.unit_of_measure) || 'Unité',
      Math.max(0, numberValue(body.minimum_stock)), clean(body.notes) || null,
      JSON.stringify(savedMetadata), item.id,
    );
    logAudit(session.userId, 'UPDATE_CONSUMABLE', 'Consumable', item.id, { designation });
    return NextResponse.json({ success: true, message: 'تم تحيين بطاقة المادة' });
  } catch (error) {
    console.error('Consumables PUT error:', error);
    return NextResponse.json({ error: error.message || 'تعذر تحيين المادة' }, { status: 500 });
  }
}
