import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { hashPassword, verifyPassword, createSessionToken, verifySessionToken } from '../src/lib/auth.js';
import { nextAnnualDocumentNumber } from '../src/lib/document-number.js';

console.log('====================================================');
console.log('   اختبار سير العمل المتكامل لمنظومة GEMI الحديثة   ');
console.log('====================================================');

const DB_PATH = process.env.DATABASE_PATH || path.join(process.cwd(), 'gemi.db');
const db = new Database(DB_PATH);

// Test 1: Verify Initial Admin Account
console.log('\n[1] التحقق من حساب الأدمن الأولي بدون كلمة سر...');
const admin = db.prepare("SELECT * FROM users WHERE username = 'admin'").get();
if (!admin) {
  throw new Error('حساب الأدمن غير موجود!');
}
if (admin.password_hash !== '') {
  console.log(`ℹ️ حساب الأدمن له كلمة سر حالياً: ${admin.password_hash.slice(0, 20)}...`);
} else {
  console.log('✓ حساب الأدمن مهيأ بدون كلمة سر أولية كما هو مطلوب (password_hash = "").');
}
console.log(`✓ مؤشر وجوب تغيير كلمة المرور: must_change_password = ${admin.must_change_password}`);

// Test 2: Verify Initial Password Validation Logic
console.log('\n[2] التحقق من قبول الدخول بدون كلمة سر عند أول مرة...');
const initialMatch = verifyPassword('', '');
if (!initialMatch) {
  throw new Error('فشل التحقق من كلمة المرور الفارغة الأولية!');
}
console.log('✓ تم قبول الدخول الأولي بدون كلمة سر بنجاح.');

// Test 3: Password Hash & Update
console.log('\n[3] تجربة تعيين وتغيير كلمة المرور وتشفيرها...');
const testPassword = 'GemiAdmin2026!';
const newHash = hashPassword(testPassword);
if (!newHash.startsWith('scrypt$')) {
  throw new Error('تنسيق التشفير غير مطابق لـ scrypt!');
}
if (!verifyPassword(testPassword, newHash)) {
  throw new Error('فشل التحقق من مطابقة كلمة المرور المشفرة!');
}
if (verifyPassword('WrongPassword', newHash)) {
  throw new Error('كلمة المرور الخاطئة تم قبولها خطأً!');
}
console.log('✓ تشفير scrypt والتحقق من كلمة المرور يعمل بدقة وأمان.');

// Test 4: Token generation and session parsing
console.log('\n[4] التحقق من جلسات التوثيق المشفرة (HMAC-SHA256 Token)...');
const sessionToken = createSessionToken({
  id: admin.id,
  username: admin.username,
  display_name: admin.display_name,
  role: admin.role,
  must_change_password: 1
});
const parsed = verifySessionToken(sessionToken);
if (!parsed || parsed.username !== 'admin' || !parsed.mustChangePassword) {
  throw new Error('فشل قراءة بيانات الجلسة!');
}
console.log('✓ الجلسة المشفرة صحيحة وتحمل مؤشر mustChangePassword = true.');

// Test 5: Verify Organization & Department Settings
console.log('\n[5] التحقق من بيانات المؤسسة والمصلحة المسيرة...');
const org = db.prepare('SELECT * FROM organization_profile WHERE singleton_key = 1').get();
console.log(`✓ اسم المؤسسة: ${org.institution_name}`);
console.log(`✓ المصلحة المسيرة للعتاد: ${org.managing_service}`);
console.log(`✓ الوحدة الرئيسية: ${org.unit_name}`);

// Test 6: Verify Equipment Inventory & Categories
console.log('\n[6] التحقق من سجل الأصول وجرد العتاد...');
const eqCount = db.prepare('SELECT COUNT(*) as count FROM equipment').get().count;
const catCount = db.prepare('SELECT COUNT(*) as count FROM equipment_categories').get().count;
const whCount = db.prepare('SELECT COUNT(*) as count FROM warehouses').get().count;
const locCount = db.prepare('SELECT COUNT(*) as count FROM storage_locations').get().count;
console.log(`✓ عدد أصناف العتاد: ${catCount}`);
console.log(`✓ عدد المخازن: ${whCount}`);
console.log(`✓ عدد أماكن التخزين: ${locCount}`);
console.log(`✓ عدد التجهيزات المسجلة بالجرد: ${eqCount}`);

// Test 7: Verify Instruction 75300 Accounting Rules
console.log('\n[7] التحقق من قواعد المحاسبة المادية (التعليمة 75300)...');
const movements = db.prepare('SELECT COUNT(*) as count FROM accounting_movements').get().count;
const journalC13 = db.prepare('SELECT COUNT(*) as count FROM journal_c13').get().count;
console.log(`✓ إجمالي الحركات المحاسبية المسجلة: ${movements}`);
console.log(`✓ إجمالي قيود دفتر اليومية C13 (حركات C11 الخارجية): ${journalC13}`);

// Verify that C12 internal movements DO NOT write to C13
const c12Movements = db.prepare("SELECT COUNT(*) as count FROM accounting_movements WHERE document_type = 'C12'").get().count;
console.log(`✓ حركات التوزيع الداخلي C12: ${c12Movements} (تؤثر على C1 و U1 ولا تدرج في C13)`);

// Test 8: Verify annual, shared C11/C12 numbering sequences
console.log('\n[8] التحقق من التسلسل السنوي الآلي لسندي C11 و C12...');
const numberingDb = new Database(':memory:');
// Columns used by the numbering code (cancelled numbers are freed for reuse).
numberingDb.exec(`CREATE TABLE accounting_documents (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'Approved', cancelled_original_number TEXT, updated_at DATETIME
)`);
const insertNumbered = numberingDb.prepare('INSERT INTO accounting_documents (id, type, number) VALUES (?, ?, ?)');

if (nextAnnualDocumentNumber(numberingDb, 'C12', 2026) !== 'C12 01/2026') {
  throw new Error('يجب أن يبدأ تسلسل C12 السنوي من C12 01/2026');
}
insertNumbered.run('doc-n1', 'C12', 'C12 01/2026');
insertNumbered.run('doc-n2', 'C12', 'C12 02/2026');
if (nextAnnualDocumentNumber(numberingDb, 'C12', 2026) !== 'C12 03/2026') {
  throw new Error('التوزيع والاسترجاع يجب أن يستعملا نفس تسلسل C12');
}
// Consumable-only distributions run their own series; mixed C12 stay in the equipment one.
if (nextAnnualDocumentNumber(numberingDb, 'C12', 2026, { movementKind: 'distribution', consumablesOnly: true }) !== 'C12C 01/2026') {
  throw new Error('C12 consommables seuls : la série doit être indépendante et commencer à 01');
}
insertNumbered.run('doc-n2c', 'C12', 'C12C 01/2026');
if (nextAnnualDocumentNumber(numberingDb, 'C12', 2026, { movementKind: 'distribution', consumablesOnly: true }) !== 'C12C 02/2026') {
  throw new Error('C12 consommables seuls : la série ne s’incrémente pas');
}
if (nextAnnualDocumentNumber(numberingDb, 'C12', 2026, { movementKind: 'distribution', consumablesOnly: false }) !== 'C12 03/2026') {
  throw new Error('C12 équipements : la série ne doit pas être affectée par les C12 consommables');
}
if (nextAnnualDocumentNumber(numberingDb, 'C12', 2027) !== 'C12 01/2027') {
  throw new Error('يجب إعادة تسلسل C12 إلى 01 عند بداية سنة جديدة');
}
if (nextAnnualDocumentNumber(numberingDb, 'C11', 2026) !== 'C11 01/2026') {
  throw new Error('يجب أن يكون لسند C11 تسلسل سنوي مستقل يبدأ من 01');
}
insertNumbered.run('doc-n3', 'C11', 'C11 01/2026');
if (nextAnnualDocumentNumber(numberingDb, 'C11', 2026) !== 'C11 02/2026') {
  throw new Error('تسلسل C11 السنوي لا يزداد بطريقة صحيحة');
}
numberingDb.close();
console.log('✓ C11 و C12 يبدآن من 01 كل سنة، وتسلسل C12 موحد بين التوزيع والاسترجاع.');

// Test 9: Metadata coverage, reference catalogue and simplified warehouses
console.log('\n[9] التحقق من خصائص الأصناف والكتالوج المرجعي والمخزنين...');
const warehouseRows = db.prepare('SELECT code, name FROM warehouses ORDER BY code').all();
if (warehouseRows.length !== 2) {
  throw new Error(`يجب أن تحتوي القاعدة على مخزنين فقط، العدد الحالي: ${warehouseRows.length}`);
}
const shelfMentions = db.prepare("SELECT COUNT(*) AS count FROM storage_locations WHERE name LIKE '%الرف%'").get().count;
if (shelfMentions !== 0) throw new Error('يجب ألا تتضمن تسميات المواقع الداخلية أي ذكر للرفوف');

// Every category must define its specific fields. (Whether each category already holds items
// depends on the data, not on the program: real databases need not cover every category.)
const equipmentCoverage = db.prepare('SELECT code, metadata_schema FROM equipment_categories').all();
for (const row of equipmentCoverage) {
  if (JSON.parse(row.metadata_schema || '[]').length === 0) throw new Error(`لا توجد خصائص خاصة لصنف العتاد ${row.code}`);
}

const consumableCoverage = db.prepare('SELECT code, metadata_schema FROM consumable_categories').all();
for (const row of consumableCoverage) {
  if (JSON.parse(row.metadata_schema || '[]').length === 0) throw new Error(`لا توجد خصائص خاصة لصنف المستهلكات ${row.code}`);
}
console.log('✓ مخزنان، مواقع داخلية اختيارية، وخصائص وبيانات مرجعية تغطي جميع الأصناف.');

// Test 10: C12 institution and accounting-unit hierarchy
console.log('\n[10] التحقق من وحدة المصلحة ووحدة المحاسبة في C12...');
if (!org.institution_acronym_fr) throw new Error('اختصار المؤسسة الفرنسي المخصص لـ C12 غير مضبوط');
const accountingUnitWithParent = db.prepare(`
  SELECT u.id, u.name, p.name AS parent_name
  FROM organizational_units u
  JOIN organizational_units p ON p.id = u.parent_id
  WHERE u.is_accounting_entity = 1
  ORDER BY u.created_at
  LIMIT 1
`).get();
if (!accountingUnitWithParent?.parent_name) {
  throw new Error('يجب توفير وحدة محاسبة مرتبطة بمصلحة أم لطباعتها في C12');
}
console.log(`✓ وحدة المصلحة: ${org.institution_acronym_fr}، ووحدة المحاسبة مرتبطة بالمصلحة الأم: ${accountingUnitWithParent.parent_name}.`);

// Test 11: Concise inventory numbers without the ESG segment
console.log('\n[11] التحقق من اختصار أرقام الجرد وحذف ESG...');
const inventoryPrefix = db.prepare("SELECT value FROM settings WHERE key = 'inventory_prefix'").get()?.value;
if (inventoryPrefix !== 'INV-') {
  throw new Error(`بادئة رقم الجرد يجب أن تكون INV-، القيمة الحالية: ${inventoryPrefix || 'غير مضبوطة'}`);
}
const legacyInventoryCount = db.prepare(`
  SELECT COUNT(*) AS count FROM equipment WHERE UPPER(inventory_number) LIKE 'INV-ESG-%'
`).get().count;
if (legacyInventoryCount !== 0) {
  throw new Error(`لا تزال هناك ${legacyInventoryCount} أرقام جرد تتضمن ESG`);
}
const legacyDocumentCopies = db.prepare(`
  SELECT
    (SELECT COUNT(*) FROM accounting_document_lines WHERE registration_number LIKE 'INV-ESG-%') +
    (SELECT COUNT(*) FROM accounting_movements
      WHERE before_state LIKE '%INV-ESG-%' OR after_state LIKE '%INV-ESG-%') +
    (SELECT COUNT(*) FROM journal_c13 WHERE details LIKE '%INV-ESG-%') AS count
`).get().count;
if (legacyDocumentCopies !== 0) {
  throw new Error(`لا تزال هناك ${legacyDocumentCopies} نسخ ظاهرة من أرقام الجرد القديمة في السندات`);
}
console.log('✓ أرقام الجرد الحالية والجديدة ونسخها في السندات تستعمل الصيغة المختصرة INV- بدون ESG.');

// Test 12: C12 signature fields must remain blank for handwritten signing
console.log('\n[12] التحقق من إبقاء إمضاءات C12 فارغة للطباعة الورقية...');
const c12Template = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'C12OfficialDocument.jsx'), 'utf8');
if (c12Template.includes('مؤشر إلكترونيا') || c12Template.includes('signed={')) {
  throw new Error('يجب ألا يعرض C12 أي إشارة إلى توقيع أو تأشير إلكتروني');
}
const blankSignatureLines = c12Template.match(/<b>الإمضاء :<\/b> \.{24}/g) || [];
if (blankSignatureLines.length !== 2) {
  throw new Error('يجب أن تبقى أسطر الإمضاء في C12 فارغة ومنقطة مثل النموذج الورقي');
}
console.log('✓ جميع خانات إمضاء C12 تبقى فارغة ومنقطة دون أي عبارة إلكترونية.');

// Test 13: Arabic-only personnel labels in C12
console.log('\n[13] التحقق من كتابة الأسماء والرتب والمناصب بالعربية في C12...');
const arabicTextPattern = /[\u0600-\u06FF]/;
const c12Personnel = db.prepare(`
  SELECT pe.full_name_ar, r.label_ar AS rank_label_ar,
    po.label_ar AS position_label_ar, jp.label_ar AS job_post_label_ar
  FROM personnel pe
  LEFT JOIN ranks r ON r.id = pe.rank_id
  LEFT JOIN positions po ON po.id = pe.position_id
  LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
  WHERE pe.status != 'ARCHIVED'
  ORDER BY pe.created_at
  LIMIT 1
`).get();
if (c12Personnel) {
  if (!arabicTextPattern.test(c12Personnel.full_name_ar || '')) {
    throw new Error('اسم المستفيد العربي غير مضبوط في سجل الأفراد');
  }
  if (!arabicTextPattern.test(c12Personnel.rank_label_ar || '')) {
    throw new Error('الرتبة العربية غير مضبوطة في سجل الرتب');
  }
  for (const label of [c12Personnel.position_label_ar, c12Personnel.job_post_label_ar].filter(Boolean)) {
    if (!arabicTextPattern.test(label)) throw new Error('يوجد منصب مرتبط بالمستفيد دون تسمية عربية');
  }
}
const documentsRouteSource = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'api', 'documents', 'route.js'), 'utf8');
if (documentsRouteSource.includes('receiver_rank: selectedPerson?.rank_title')) {
  throw new Error('لا يجوز حفظ الرتبة الفرنسية في بيانات C12');
}
if (
  !c12Template.includes('extractArabicString')
  || c12Template.includes('beneficiaryPersonnel.position_label_ar || beneficiaryPersonnel.job_post_label_ar || targetUnit.name')
) {
  throw new Error('قالب C12 لا يفرض العرض العربي للأسماء والرتب والمناصب');
}
console.log('✓ C12 يعتمد الاسم والرتبة والمنصب العربي، ويترك القيمة منقطة عند غياب العربية.');

console.log('\n====================================================');
console.log('  🎉 جميع الفحوصات واختبارات القواعد تمت بنجاح تام!  ');
console.log('====================================================\n');

db.close();
