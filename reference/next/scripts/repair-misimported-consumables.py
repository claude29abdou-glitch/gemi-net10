"""Repair the three verified 2026 consumable batches imported as equipment.

Run without --apply to inspect. The apply mode first makes a SQLite backup,
then replaces only the identified 496 equipment/C11 records in one transaction.
"""

import argparse
import datetime as dt
import json
import sqlite3
import uuid
from pathlib import Path

import openpyxl


ROOT = Path(__file__).resolve().parents[1]
FILES = (
    (ROOT / "outputs/2026-11-15-consumables-import/المستهلكات_للاستيراد_2026.xlsx", 137, 1181, "EURL SAFETY DISTRIBUTION"),
    (ROOT / "outputs/2026-11-15-stock-consumables-import/مخزون_المستهلكات_المخزن_2_للاستيراد.xlsx", 222, 2012, None),
)
PREFIXES = ("طلب شراء 2026 مستلم بالمخزن%", "جرد المخزن 2 بتاريخ%")
EXPECTED_DOCS = {"C11 05/2026": 137, "C11 12/2026": 137, "C11 13/2026": 222}


def load_rows(path):
    sheet = openpyxl.load_workbook(path, read_only=True, data_only=True).active
    rows = list(sheet.values)
    assert tuple(rows[0][:7]) == (
        "رمز المادة", "التسمية", "رمز الصنف", "وحدة القياس",
        "الكمية الأولية", "الحد الأدنى للتنبيه", "ملاحظات",
    )
    return [dict(zip(("code", "designation", "category", "unit", "quantity", "minimum", "notes"), row[:7]))
            for row in rows[1:] if row[0]]


def table_refs(db, target, ids):
    refs = []
    for (table,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
        for foreign_key in db.execute(f'PRAGMA foreign_key_list("{table}")'):
            if foreign_key[2] != target:
                continue
            column = foreign_key[3]
            count = db.execute(
                f'SELECT count(*) FROM "{table}" WHERE "{column}" IN ({",".join("?" * len(ids))})', ids
            ).fetchone()[0]
            if count:
                refs.append((table, column, count))
    return refs


def inspect(db, batches):
    db.row_factory = sqlite3.Row
    bad = db.execute("SELECT id, created_at, updated_at FROM equipment WHERE notes LIKE ? OR notes LIKE ?", PREFIXES).fetchall()
    ids = [row["id"] for row in bad]
    if len(ids) != 496 or any(row["created_at"] != row["updated_at"] for row in bad):
        raise RuntimeError("Les 496 fiches ciblées ont changé ; réparation automatique refusée")
    existing = {row["code"]: row for row in db.execute(
        "SELECT code,stock_quantity,warehouse_id FROM consumables")}
    stock_rows = batches[FILES[1][0]]
    expected_stock = {row["code"]: float(row["quantity"] or 0) for row in stock_rows}
    if existing and (set(existing) != set(expected_stock)
                     or any(row["stock_quantity"] != expected_stock[code] or row["warehouse_id"] != "wh-cons-02"
                            for code, row in existing.items())):
        raise RuntimeError("Les consommables existants ne correspondent pas exactement au relevé du magasin 2")
    stock_already_imported = bool(existing)
    expected = db.execute("SELECT created_at,count(*) FROM equipment WHERE notes LIKE ? OR notes LIKE ? GROUP BY created_at", PREFIXES).fetchall()
    if sorted(row[1] for row in expected) != [137, 137, 222]:
        raise RuntimeError("Les trois lots importés ne correspondent plus aux fichiers")

    docs = db.execute(f"""SELECT d.id,d.number,count(l.id) AS lines
        FROM accounting_documents d JOIN accounting_document_lines l ON l.document_id=d.id
        WHERE l.equipment_id IN ({','.join('?' * len(ids))}) GROUP BY d.id""", ids).fetchall()
    if {row["number"]: row["lines"] for row in docs} != EXPECTED_DOCS:
        raise RuntimeError("Les C11 liés aux consommables ont changé ; réparation refusée")
    doc_ids = [row["id"] for row in docs]
    orders = db.execute(f"SELECT id,kind,reference_number FROM acquisition_orders WHERE c11_document_id IN ({','.join('?' * len(doc_ids))})", doc_ids).fetchall()
    if len(orders) != 3 or any(row["kind"] != "equipment" or row["reference_number"] for row in orders):
        raise RuntimeError("Les trois acquisitions liées ont changé")
    order_ids = [row["id"] for row in orders]
    order_refs = table_refs(db, "acquisition_orders", order_ids)
    if order_refs != [("acquisition_order_lines", "order_id", 496)]:
        raise RuntimeError(f"Liens imprévus vers les acquisitions : {order_refs}")
    for row in docs:
        total = db.execute("SELECT count(*) FROM accounting_document_lines WHERE document_id=?", (row["id"],)).fetchone()[0]
        if total != row["lines"]:
            raise RuntimeError("Un C11 contient aussi du véritable équipement")

    equipment_refs = table_refs(db, "equipment", ids)
    if sorted(equipment_refs) != sorted([
        ("accounting_document_lines", "equipment_id", 496),
        ("accounting_movements", "equipment_id", 496),
        ("journal_c13", "equipment_id", 496),
    ]):
        raise RuntimeError(f"Liens imprévus vers les fiches à réparer : {equipment_refs}")
    document_refs = table_refs(db, "accounting_documents", doc_ids)
    if sorted(document_refs) != sorted([
        ("accounting_document_snapshots", "document_id", 3),
        ("accounting_document_lines", "document_id", 496),
        ("accounting_movements", "document_id", 496),
        ("acquisition_orders", "c11_document_id", 3),
    ]):
        raise RuntimeError(f"Liens imprévus vers les C11 à retirer : {document_refs}")

    for path, count, total, _ in FILES:
        rows = batches[path]
        if len(rows) != count or sum(float(row["quantity"] or 0) for row in rows) != total:
            raise RuntimeError(f"Le fichier {path.name} ne correspond plus à l'inventaire validé")
        if len({row["code"] for row in rows}) != count:
            raise RuntimeError(f"Codes en double dans {path.name}")
    codes = [{row["code"] for row in batches[path]} for path, *_ in FILES]
    if len(codes[0] & codes[1]) != 64 or len(codes[0] | codes[1]) != 295:
        raise RuntimeError("Le rapprochement des 64 références communes a changé")
    return ids, doc_ids, order_ids, stock_already_imported


def repair(db, batches, ids, doc_ids, order_ids, stock_already_imported):
    categories = {row["code"]: row for row in db.execute(
        "SELECT id,code,name_ar,name_fr FROM consumable_categories WHERE is_active=1")}
    if any(row["category"] not in categories for rows in batches.values() for row in rows):
        raise RuntimeError("Une catégorie de consommables est absente")
    admin = db.execute("SELECT id FROM users WHERE username='admin'").fetchone()
    actor = admin[0] if admin else None
    today = dt.date.today().isoformat()
    codes = {row["code"]: row["id"] for row in db.execute("SELECT id,code FROM consumables")}
    db.execute("BEGIN IMMEDIATE")
    try:
        files_to_import = FILES[:1] if stock_already_imported else FILES
        for path, _, _, supplier in files_to_import:
            for row in batches[path]:
                code = row["code"]
                quantity = float(row["quantity"] or 0)
                category = categories[row["category"]]
                if code not in codes:
                    consumable_id = f"cons-{uuid.uuid4()}"
                    codes[code] = consumable_id
                    db.execute("""INSERT INTO consumables
                        (id,code,designation,category_id,category,warehouse_id,unit_of_measure,
                         stock_quantity,minimum_stock,notes)
                        VALUES (?,?,?,?,?,'wh-cons-02',?,?,?,?)""",
                        (consumable_id, code, row["designation"], category["id"], category["name_ar"] or category["name_fr"],
                         row["unit"], quantity, row["minimum"] or 0, row["notes"]))
                else:
                    consumable_id = codes[code]
                    db.execute("UPDATE consumables SET stock_quantity=stock_quantity+?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
                               (quantity, consumable_id))
                if quantity > 0:
                    db.execute("""INSERT INTO consumable_receipts
                        (id,consumable_id,purchase_order_number,supplier_name,receipt_date,quantity,notes,actor_user_id)
                        VALUES (?,?,'',?,?,?,?,?)""",
                        (f"rcpt-{uuid.uuid4()}", consumable_id, supplier, today, quantity, row["notes"], actor))
                    db.execute("""INSERT INTO consumable_movements
                        (id,consumable_id,movement_type,quantity,occurred_at,notes,actor_user_id)
                        VALUES (?,?,'RECEIPT',?,CURRENT_TIMESTAMP,?,?)""",
                        (f"move-{uuid.uuid4()}", consumable_id, quantity, row["notes"], actor))

        db.executemany("DELETE FROM journal_c13 WHERE equipment_id=?", ((value,) for value in ids))
        db.executemany("DELETE FROM accounting_document_lines WHERE equipment_id=?", ((value,) for value in ids))
        db.executemany("DELETE FROM accounting_movements WHERE equipment_id=?", ((value,) for value in ids))
        db.executemany("DELETE FROM acquisition_order_lines WHERE order_id=?", ((value,) for value in order_ids))
        db.executemany("DELETE FROM acquisition_orders WHERE id=?", ((value,) for value in order_ids))
        db.executemany("DELETE FROM accounting_document_snapshots WHERE document_id=?", ((value,) for value in doc_ids))
        db.executemany("DELETE FROM accounting_documents WHERE id=?", ((value,) for value in doc_ids))
        db.executemany("DELETE FROM equipment WHERE id=?", ((value,) for value in ids))
        if db.execute("SELECT count(*) FROM consumables").fetchone()[0] != 295:
            raise RuntimeError("Le nombre de fiches corrigées ne correspond pas")
        if db.execute("SELECT sum(stock_quantity) FROM consumables").fetchone()[0] != 3193:
            raise RuntimeError("Le total de stock corrigé ne correspond pas")
        if db.execute("PRAGMA foreign_key_check").fetchall():
            raise RuntimeError("La réparation crée une référence invalide")
        db.commit()
    except Exception:
        db.rollback()
        raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("database", type=Path)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--backup-dir", type=Path, default=ROOT / "backups")
    args = parser.parse_args()
    db = sqlite3.connect(args.database, timeout=30)
    db.execute("PRAGMA foreign_keys=ON")
    batches = {path: load_rows(path) for path, *_ in FILES}
    ids, doc_ids, order_ids, stock_already_imported = inspect(db, batches)
    result = {"equipment_to_remove": len(ids), "wrong_c11_to_remove": len(doc_ids),
              "consumables_after_repair": 295, "stock_quantity_after_repair": 3193,
              "stock_file_already_imported": stock_already_imported}
    if args.apply:
        args.backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        backup_path = args.backup_dir / f"gemi-before-consumables-repair-{stamp}.db"
        with sqlite3.connect(backup_path) as backup:
            db.backup(backup)
        repair(db, batches, ids, doc_ids, order_ids, stock_already_imported)
        result["backup"] = str(backup_path)
        result["status"] = "repaired"
    else:
        result["status"] = "dry-run"
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
