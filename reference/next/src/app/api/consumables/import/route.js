import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import db, { logAudit } from '@/lib/db';
import { canPerform, getCurrentSession } from '@/lib/auth';
import { suggestNextConsumableCode } from '@/lib/consumable-code';
import { confirmImportDestination } from '@/lib/import-destination';

const makeId = (prefix) => `${prefix}-${randomUUID()}`;
const clean = (val) => String(val ?? '').trim();

export async function POST(req) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
    }
    if (!canPerform(session, 'consumables')) {
      return NextResponse.json({ error: 'ليس لديك صلاحية استيراد المستهلكات' }, { status: 403 });
    }

    const body = await req.json();
    const { items, warehouse_id, purchase_order_number, supplier_name } = body;
    const snapshotMode = body.stock_import_mode === 'snapshot';

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'لم يتم العثور على مواد مستهلكة صالحة للاستيراد' }, { status: 400 });
    }

    const categories = db.prepare('SELECT id, code, name_ar, name_fr FROM consumable_categories WHERE is_active = 1').all();
    const defCat = categories[0];
    const defWh = db.prepare("SELECT id FROM warehouses WHERE id = 'wh-cons-02' AND is_active = 1").get()?.id;
    const requestedWh = clean(warehouse_id);
    const validWh = requestedWh ? db.prepare('SELECT id FROM warehouses WHERE id = ? AND is_active = 1').get(requestedWh)?.id : null;
    if (requestedWh && !validWh) return NextResponse.json({ error: 'المخزن المحدد غير متاح' }, { status: 400 });
    const targetWarehouse = validWh || defWh;
    if (!targetWarehouse) return NextResponse.json({ error: 'المخزن 2 غير متاح؛ يرجى تفعيله قبل الاستيراد' }, { status: 400 });
    const destination = db.prepare('SELECT id, name, name_ar, name_fr FROM warehouses WHERE id = ?').get(targetWarehouse);
    const destinationWarning = confirmImportDestination(body, 'consumables', [destination], items.length);
    if (destinationWarning) return destinationWarning;

    let importedCount = 0;
    let updatedCount = 0;
    const errors = [];

    const importTransaction = db.transaction(() => {
      const existingCodes = db.prepare('SELECT code FROM consumables').all().map((c) => c.code);

      for (let i = 0; i < items.length; i++) {
        const row = items[i];
        const des = clean(row.designation || row['التسمية'] || row['Désignation'] || row['Nom'] || row['Article']);
        if (!des) continue;

        // Resolve category
        const catInput = clean(row.category_code || row.category_id || row['رمز الصنف'] || row['الصنف'] || row['Catégorie'] || row['Categorie']);
        const matchedCat = categories.find((c) =>
          c.id === catInput ||
          c.code.toLowerCase() === catInput.toLowerCase() ||
          c.name_ar === catInput ||
          (c.name_fr && c.name_fr.toLowerCase() === catInput.toLowerCase())
        ) || defCat;

        // Resolve code
        let code = clean(row.code || row['رمز المادة'] || row['Code'] || row['Code Article']).toUpperCase();
        if (!code) {
          code = suggestNextConsumableCode(matchedCat?.code || 'CONS', existingCodes);
        }
        existingCodes.push(code);

        const uom = clean(row.unit_of_measure || row['وحدة القياس'] || row['Unité'] || row['Unite']) || 'Unité';
        const stockQty = Math.max(0, Number(row.stock_quantity ?? row['الكمية'] ?? row['الكمية الأولية'] ?? row['Quantité'] ?? row['Quantite'] ?? 0) || 0);
        const quantityKnown = row.quantity_known !== false;
        const minStock = Math.max(0, Number(row.minimum_stock ?? row['الحد الأدنى'] ?? row['الحد الأدنى للتنبيه'] ?? row['Stock minimum'] ?? 0) || 0);
        const notes = clean(row.notes || row['ملاحظات'] || row['Observations']) || null;

        // Check if existing
        const existing = db.prepare('SELECT id, stock_quantity FROM consumables WHERE code = ?').get(code);

        if (existing) {
          db.prepare('UPDATE consumables SET designation = ?, warehouse_id = ?, notes = COALESCE(?, notes), updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(des, targetWarehouse, notes, existing.id);
          const alreadyImported = snapshotMode && notes && db.prepare(`
            SELECT id FROM consumable_receipts WHERE consumable_id = ? AND notes = ? LIMIT 1
          `).get(existing.id, notes);
          const receiptQuantity = quantityKnown && stockQty > 0 && !alreadyImported ? stockQty : 0;
          if (receiptQuantity > 0) {
            if (!snapshotMode) db.prepare('UPDATE consumables SET stock_quantity = stock_quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(stockQty, existing.id);

            // Log receipt and movement
            const receiptId = makeId('rcpt');
            const poNum = clean(purchase_order_number);
            db.prepare(`
              INSERT INTO consumable_receipts (
                id, consumable_id, purchase_order_number, supplier_name, receipt_date, quantity, notes, actor_user_id
              ) VALUES (?, ?, ?, ?, date('now'), ?, ?, ?)
            `).run(receiptId, existing.id, poNum, clean(supplier_name) || null, receiptQuantity,
              notes || 'استيراد جماعي وتزويد مخزون', session.userId);

            db.prepare(`
              INSERT INTO consumable_movements (
                id, consumable_id, movement_type, quantity, occurred_at, reference_number, notes
              ) VALUES (?, ?, 'RECEIPT', ?, CURRENT_TIMESTAMP, ?, ?)
            `).run(makeId('move'), existing.id, receiptQuantity, poNum || null,
              notes || 'استيراد رصيد عبر ملف');
          }
          if (snapshotMode && quantityKnown) {
            db.prepare('UPDATE consumables SET stock_quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
              .run(stockQty, existing.id);
            const correction = stockQty - Number(existing.stock_quantity) - receiptQuantity;
            if (correction !== 0) {
              db.prepare(`INSERT INTO consumable_movements (
                id, consumable_id, movement_type, quantity, occurred_at, notes
              ) VALUES (?, ?, 'ADJUSTMENT', ?, CURRENT_TIMESTAMP, 'تسوية رصيد وفق الجرد المستورد')`)
                .run(makeId('move'), existing.id, correction);
            }
          }
          updatedCount += 1;
        } else {
          const newId = makeId('consumable');
          db.prepare(`
            INSERT INTO consumables (
              id, code, designation, category, category_id, warehouse_id, unit_of_measure,
              stock_quantity, minimum_stock, notes, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
          `).run(
            newId,
            code,
            des,
            matchedCat?.name_ar || matchedCat?.code || null,
            matchedCat?.id || null,
            targetWarehouse,
            uom,
            quantityKnown ? stockQty : 0,
            minStock,
            notes
          );

          if (quantityKnown && stockQty > 0) {
            const receiptId = makeId('rcpt');
            const poNum = clean(purchase_order_number);
            db.prepare(`
              INSERT INTO consumable_receipts (
                id, consumable_id, purchase_order_number, supplier_name, receipt_date, quantity, notes, actor_user_id
              ) VALUES (?, ?, ?, ?, date('now'), ?, ?, ?)
            `).run(receiptId, newId, poNum, clean(supplier_name) || null, stockQty,
              notes || 'استيراد رصيد أولي', session.userId);

            db.prepare(`
              INSERT INTO consumable_movements (
                id, consumable_id, movement_type, quantity, occurred_at, reference_number, notes
              ) VALUES (?, ?, 'RECEIPT', ?, CURRENT_TIMESTAMP, ?, 'رصيد أولي عبر الاستيراد الجماعي')
            `).run(makeId('move'), newId, stockQty, poNum || null);
          }

          importedCount += 1;
        }
      }

      logAudit(session.userId, 'IMPORT_CONSUMABLES', 'Consumable', 'batch', {
        imported: importedCount,
        updated: updatedCount,
        totalRows: items.length
      });
    });

    importTransaction();

    return NextResponse.json({
      success: true,
      importedCount,
      updatedCount,
      message: `تم بنجاح استيراد ${importedCount} مادة مستهلكة جديدة وتحديث رصيد ${updatedCount} مادة قائمة.`,
    });
  } catch (error) {
    console.error('Consumables import error:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء استيراد المستهلكات' }, { status: 500 });
  }
}
