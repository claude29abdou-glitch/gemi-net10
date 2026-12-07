function searchableUnitName(unit) {
  return [unit?.code, unit?.name, unit?.name_fr, unit?.name_ar]
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// The bon de dépôt belongs to the internal accounting unit responsible for
// IT. Prefer “Division informatique …” explicitly; keep sensible fallbacks
// for installations whose organization chart uses another wording.
export function preferredInternalMaintenanceUnit(units = []) {
  const active = units.filter((unit) => Number(unit?.is_active ?? 1) !== 0 && !unit?.archived_at);
  const internalAccounting = active.filter((unit) => Number(unit?.is_accounting_entity) === 1 && unit?.parent_id);
  const divisionInfo = (unit) => {
    const name = searchableUnitName(unit);
    const division = /\bdivision\b|\bdiv\.?\b|قسم/.test(name);
    const it = /informat|\binfo\b|systeme.*information|الاعلام|الإعلام|إعلام|المعلومات/.test(name);
    return division && it;
  };
  const maintenance = (unit) => /maint|صيان/.test(searchableUnitName(unit));
  const informationTechnology = (unit) => /informat|\binfo\b|systeme.*information|الاعلام|الإعلام|إعلام|المعلومات/.test(searchableUnitName(unit));

  return internalAccounting.find(divisionInfo)
    || active.find(divisionInfo)
    || internalAccounting.find(informationTechnology)
    || active.find(maintenance)
    || internalAccounting[0]
    || null;
}

