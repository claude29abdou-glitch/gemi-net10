import assert from 'node:assert/strict';
import {
  defineArabicRank,
  formatC12BeneficiaryIdentity,
  formatC12DisplayNumber,
  formatC12LineDesignation,
  hasC12ConsumableItems,
  cleanLineNomenclature,
  extractC12LotHeaders,
  toArabicUnitName,
} from '../src/lib/c12-display.js';

assert.equal(formatC12DisplayNumber('C12 05/2026'), '05/2026');
assert.equal(formatC12LineDesignation('Micro portable', 'HP', 'ProBook 500'), 'Micro portable - HP ProBook 500');
assert.equal(formatC12LineDesignation('Micro portable', '', 'ProBook 500'), 'Micro portable - ProBook 500');
assert.equal(formatC12LineDesignation('Micro portable', null, null), 'Micro portable');
assert.equal(formatC12LineDesignation('Laptop Dell Latitude 5420', 'Dell', 'Latitude 5420'), 'Laptop Dell Latitude 5420');
assert.equal(formatC12LineDesignation('Écran HP', 'HP', 'P24 G5'), 'Écran HP - P24 G5');
assert.equal(formatC12DisplayNumber('C12C 05/2026'), '05/2026');
assert.equal(formatC12DisplayNumber('C12R 05/2026'), '05/2026');
assert.equal(formatC12DisplayNumber('C12-865901'), '865901');
assert.equal(formatC12DisplayNumber('C 12 / 07/2026'), '07/2026');
assert.equal(formatC12DisplayNumber('C12'), '');
assert.equal(formatC12DisplayNumber('120235'), '120235');
assert.equal(defineArabicRank('رائد'), 'الرائد');
assert.equal(defineArabicRank('العقيد'), 'العقيد');
assert.equal(
  formatC12BeneficiaryIdentity('ملازم أول', 'أحمد بن محمد'),
  'الملازم أول أحمد بن محمد',
);
assert.equal(hasC12ConsumableItems([{ equipment_id: 'equipment-1' }]), false);
assert.equal(hasC12ConsumableItems([{ consumable_id: 'consumable-1' }]), true);
assert.equal(
  hasC12ConsumableItems([{ equipment_id: 'equipment-1' }, { consumable_id: 'consumable-1' }]),
  true,
);

// Test cleanLineNomenclature
assert.equal(cleanLineNomenclature('حاسوب مكتبي HP EliteDesk (الوحدة المركزية)', true), 'الوحدة المركزية');
assert.equal(cleanLineNomenclature('Desktop Fujitsu Z4 (الشاشة) [أصل: 2026/0015]', true), 'الشاشة');
assert.equal(cleanLineNomenclature('لوحة المفاتيح mc'), 'لوحة المفاتيح mc');
assert.equal(cleanLineNomenclature('طابعة متعددة الوظائف OKI'), 'طابعة متعددة الوظائف OKI');
assert.equal(
  cleanLineNomenclature('Cartouche de toner noir (Réf : E260A11E)', false),
  'Cartouche de toner noir (Réf : E260A11E)',
);

// Test extractC12LotHeaders
const mockDocWithLines = {
  snapshot: {},
  items: [
    { nomenclature: 'حاسوب مكتبي HP EliteDesk (الوحدة المركزية)', parent_inventory_number: '2026/0042', registration_number: '2026/0042/01' },
    { nomenclature: 'حاسوب مكتبي HP EliteDesk (الشاشة)', parent_inventory_number: '2026/0042', registration_number: '2026/0042/02' },
  ],
};
const headers1 = extractC12LotHeaders(mockDocWithLines);
assert.equal(headers1.length, 1);
assert.equal(headers1[0].text, 'حاسوب مكتبي HP EliteDesk');

const mockDocWithSnapshot = {
  snapshot: {
    lots: [
      { designation: 'Desktop Fujitsu Z4', inventory_number: 'INV-2026-0015', title: 'Desktop Fujitsu Z4 [INV-2026-0015]' }
    ]
  },
  items: []
};
const headers2 = extractC12LotHeaders(mockDocWithSnapshot);
assert.equal(headers2.length, 1);
assert.equal(headers2[0].text, 'Desktop Fujitsu Z4');

// Test toArabicUnitName
assert.equal(toArabicUnitName('Division Informatique et Documentation'), 'قسم الإعلام الآلي والتوثيق');
assert.equal(toArabicUnitName('Centre Informatique'), 'مركز الإعلام الآلي');
assert.equal(toArabicUnitName('قسم التعليم'), 'قسم التعليم');
assert.equal(toArabicUnitName({ name_ar: 'مركز الإعلام الآلي', name: 'Centre Informatique' }), 'مركز الإعلام الآلي');

console.log('C12 display formatting: passed');

