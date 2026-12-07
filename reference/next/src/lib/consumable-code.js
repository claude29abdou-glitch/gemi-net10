const DEFAULT_PREFIX = 'CONS';

function normalizePrefix(categoryCode) {
  const normalized = String(categoryCode ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized || DEFAULT_PREFIX;
}

export function suggestNextConsumableCode(categoryCode, existingCodes = []) {
  const prefix = normalizePrefix(categoryCode);
  const expression = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  const usedCodes = new Set(existingCodes.map((code) => String(code ?? '').toUpperCase()));
  let sequence = 0;

  for (const code of existingCodes) {
    const match = String(code ?? '').match(expression);
    if (match) sequence = Math.max(sequence, Number.parseInt(match[1], 10) || 0);
  }

  let candidate;
  do {
    sequence += 1;
    candidate = `${prefix}-${String(sequence).padStart(4, '0')}`;
  } while (usedCodes.has(candidate));

  return candidate;
}
