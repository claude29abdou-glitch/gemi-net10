function compareValues(left, right, locale = 'ar') {
  if (left === right) return 0;
  if (left === null || left === undefined || left === '') return 1;
  if (right === null || right === undefined || right === '') return -1;

  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;

  return String(left).localeCompare(String(right), locale, { numeric: true, sensitivity: 'base' });
}

export function sortRows(rows, sortBy, sortDirection, valueGetters, locale = 'ar') {
  const getter = valueGetters[sortBy];
  if (!getter) return rows;
  const multiplier = sortDirection === 'desc' ? -1 : 1;
  return [...rows].sort((left, right) => multiplier * compareValues(getter(left), getter(right), locale));
}
