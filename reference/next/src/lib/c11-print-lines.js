// C11 is a quantitative document. Serial numbers remain on equipment and in
// accounting history, but are only printed for an explicit reform operation.
export function printableC11Lines(doc) {
  const snapshot = doc.snapshot || {};
  const reform = snapshot.c11_operation === 'reform';
  const expected = (snapshot.c11_expected_lines || []).map((line, index) => {
    const delivered = Number(line.quantity_delivered) || 0;
    return {
      line_id: line.line_id || `expected-${index}`,
      designation: line.designation,
      serial_number: reform ? (line.serial_number || '') : '',
      quantity_requested: Number(line.quantity) || 0,
      quantity_delivered: delivered || '',
      quantity_invoiced: delivered || '',
    };
  });
  if (snapshot.acquisition_order_id && expected.length) return expected;
  const items = doc.items?.length ? doc.items : expected;
  if (reform) return items.map((item) => ({
    ...item,
    designation: item.nomenclature || item.designation,
    quantity_requested: item.quantity_requested ?? 1,
    quantity_delivered: item.quantity_delivered ?? 1,
    quantity_invoiced: item.quantity_invoiced ?? item.quantity_delivered ?? 1,
  }));

  const groups = new Map();
  for (const item of items) {
    const designation = item.nomenclature || item.designation || '';
    // Imported rows carry the same serial in material_details. Remove that
    // exact value before grouping, without changing the persisted document.
    const serial = String(item.serial_number || '').trim();
    const details = String(item.material_details || '').split(/\s+-\s+/)
      .filter((part) => !serial || part.trim().toLocaleUpperCase() !== serial.toLocaleUpperCase())
      .join(' - ');
    const unitPrice = item.unit_price ?? null;
    const key = JSON.stringify([item.article_code || '', designation, details, unitPrice,
      item.account_code || '']);
    const quantity = (field, fallback) => {
      const value = item[field];
      return value === null || value === undefined || value === '' ? fallback : Number(value) || 0;
    };
    if (!groups.has(key)) groups.set(key, {
      ...item, designation, material_details: details, serial_number: '',
      quantity_requested: 0, quantity_delivered: 0, quantity_invoiced: 0,
      _has_delivered: false, _has_invoiced: false,
    });
    const group = groups.get(key);
    group.quantity_requested += quantity('quantity_requested', 1);
    group.quantity_delivered += quantity('quantity_delivered', 1);
    group.quantity_invoiced += quantity('quantity_invoiced', quantity('quantity_delivered', 1));
    group._has_delivered ||= item.quantity_delivered !== null && item.quantity_delivered !== undefined && item.quantity_delivered !== '';
    group._has_invoiced ||= (item.quantity_invoiced !== null && item.quantity_invoiced !== undefined && item.quantity_invoiced !== '') ||
      (item.quantity_delivered !== null && item.quantity_delivered !== undefined && item.quantity_delivered !== '');
  }
  return [...groups.values()].map(({ _has_delivered, _has_invoiced, ...group }) => ({
    ...group,
    quantity_delivered: _has_delivered ? group.quantity_delivered : '',
    quantity_invoiced: _has_invoiced ? group.quantity_invoiced : '',
  }));
}
