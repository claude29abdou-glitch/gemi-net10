import assert from 'node:assert/strict';
import { formatDate, formatDateTime } from '../src/lib/date-format.js';

assert.equal(formatDate('2026-11-16'), '16-11-2026');
assert.equal(formatDate('2026-1-5'), '05-01-2026');
assert.equal(formatDate('2026-11-16 08:30:00'), '16-11-2026');
assert.equal(formatDate('16/11/2026'), '16-11-2026');
assert.equal(formatDate(new Date(2026, 10, 16, 12)), '16-11-2026');
assert.equal(formatDate(''), '');
assert.equal(formatDate(null, '—'), '—');
assert.equal(formatDate('pas une date'), 'pas une date');
assert.equal(formatDateTime('2026-11-16 08:30:00'), '16-11-2026 08:30');
assert.equal(formatDateTime('2026-11-16'), '16-11-2026');
console.log('✓ Dates affichées au format jj-mm-aaaa');
