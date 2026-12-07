// Preserve the names that an issued document showed before an administrator
// edits a structure or a person. Existing snapshot values always win.
function mergeSavedValues(current, saved) {
  const merged = { ...current };
  for (const [key, value] of Object.entries(saved || {})) {
    if (value !== '' && value !== null && value !== undefined) merged[key] = value;
  }
  return merged;
}

export function freezeDocumentReferences(db) {
  const units = new Map(db.prepare(`
    SELECT u.*, p.name AS parent_name, p.name_ar AS parent_name_ar, p.name_fr AS parent_name_fr
    FROM organizational_units u LEFT JOIN organizational_units p ON p.id = u.parent_id
  `).all().map((unit) => [unit.id, unit]));
  const people = new Map(db.prepare(`
    SELECT pe.*, r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr
    FROM personnel pe LEFT JOIN ranks r ON r.id = pe.rank_id
  `).all().map((person) => [person.id, person]));
  const documents = db.prepare('SELECT id, type, source_unit_id, target_unit_id, personnel_id FROM accounting_documents').all();
  const read = db.prepare('SELECT payload_json FROM accounting_document_snapshots WHERE document_id = ?');
  const save = db.prepare(`
    INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (?, ?)
    ON CONFLICT(document_id) DO UPDATE SET payload_json = excluded.payload_json
  `);
  for (const document of documents) {
    const original = read.get(document.id)?.payload_json;
    let snapshot;
    try { snapshot = original ? JSON.parse(original) : {}; } catch { snapshot = {}; }
    if (document.source_unit_id && units.has(document.source_unit_id)) {
      snapshot.source_unit = mergeSavedValues(units.get(document.source_unit_id), snapshot.source_unit);
    }
    if (document.target_unit_id && units.has(document.target_unit_id)) {
      snapshot.target_unit = mergeSavedValues(units.get(document.target_unit_id), snapshot.target_unit);
    }
    if (document.personnel_id && people.has(document.personnel_id)) {
      const person = people.get(document.personnel_id);
      snapshot.personnel = mergeSavedValues(person, snapshot.personnel);
      if (document.type === 'C12') {
        snapshot.beneficiary_personnel = mergeSavedValues(person, snapshot.beneficiary_personnel);
      }
    }
    const payload = JSON.stringify(snapshot);
    if (payload !== original) save.run(document.id, payload);
  }
  const orders = db.prepare(`SELECT id, supplier_unit_id, receiving_unit_id, unit_snapshot_json
    FROM acquisition_orders WHERE kind = 'equipment'`).all();
  const saveOrder = db.prepare('UPDATE acquisition_orders SET unit_snapshot_json = ? WHERE id = ?');
  for (const order of orders) {
    let snapshot;
    try { snapshot = JSON.parse(order.unit_snapshot_json || '{}'); } catch { snapshot = {}; }
    if (order.supplier_unit_id && units.has(order.supplier_unit_id)) {
      snapshot.supplier_unit = mergeSavedValues(units.get(order.supplier_unit_id), snapshot.supplier_unit);
    }
    if (order.receiving_unit_id && units.has(order.receiving_unit_id)) {
      snapshot.receiving_unit = mergeSavedValues(units.get(order.receiving_unit_id), snapshot.receiving_unit);
    }
    const payload = JSON.stringify(snapshot);
    if (payload !== order.unit_snapshot_json) saveOrder.run(payload, order.id);
  }
}

export function historicalDocumentFields(document, snapshot) {
  const source = snapshot.source_unit || {};
  const target = snapshot.target_unit || {};
  const person = snapshot.beneficiary_personnel || snapshot.personnel || {};
  return {
    ...document,
    source_unit_name: source.name || document.source_unit_name,
    source_unit_name_ar: source.name_ar || document.source_unit_name_ar,
    source_unit_name_fr: source.name_fr || document.source_unit_name_fr,
    source_unit_parent_name: source.parent_name || document.source_unit_parent_name,
    source_unit_parent_name_ar: source.parent_name_ar || document.source_unit_parent_name_ar,
    source_unit_parent_name_fr: source.parent_name_fr || document.source_unit_parent_name_fr,
    target_unit_name: target.name || document.target_unit_name,
    target_unit_name_ar: target.name_ar || document.target_unit_name_ar,
    target_unit_name_fr: target.name_fr || document.target_unit_name_fr,
    target_unit_parent_name: target.parent_name || document.target_unit_parent_name,
    target_unit_parent_name_ar: target.parent_name_ar || document.target_unit_parent_name_ar,
    target_unit_parent_name_fr: target.parent_name_fr || document.target_unit_parent_name_fr,
    personnel_full_name_ar: person.full_name_ar || document.personnel_full_name_ar,
    personnel_first_name: person.first_name || document.personnel_first_name,
    personnel_last_name: person.last_name || document.personnel_last_name,
    personnel_rank_label_ar: person.rank_label_ar || document.personnel_rank_label_ar,
    personnel_rank_label_fr: person.rank_label_fr || document.personnel_rank_label_fr,
  };
}
