'use client';

import { formatDate } from '@/lib/date-format';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function newWorkbook() {
  const excelModule = await import('exceljs/dist/exceljs.min.js');
  const ExcelJS = excelModule.default || excelModule;
  return new ExcelJS.Workbook();
}

function escapeXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function styleSheet(worksheet, headers, isAr = true) {
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  headerRow.alignment = { vertical: 'middle', horizontal: isAr ? 'right' : 'left', wrapText: true };
  worksheet.views = [{ state: 'frozen', ySplit: 1, rightToLeft: isAr }];

  if (headers.length) {
    worksheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  }

  headers.forEach((header, index) => {
    let maxLen = String(header).length;
    worksheet.getColumn(index + 1).eachCell({ includeEmpty: false }, (cell) => {
      const len = String(cell.value || '').length;
      if (len > maxLen) maxLen = len;
    });
    worksheet.getColumn(index + 1).width = Math.min(50, Math.max(12, maxLen + 3));
  });
}

function triggerDownload(buffer, fileName, mimeType = XLSX_MIME) {
  const blobUrl = URL.createObjectURL(new Blob([buffer], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

/**
 * Exports current structures and personnel as a comprehensive multi-sheet Excel file.
 */
export async function downloadStructuresAndPersonnelExcel(structures = [], personnel = [], language = 'ar') {
  const isAr = language === 'ar';
  const workbook = await newWorkbook();

  // 1. Sheet 1: الهياكل والمصالح (Structures & Services)
  const sheet1Name = isAr ? 'الهياكل والمصالح' : 'Structures_Services';
  const ws1 = workbook.addWorksheet(sheet1Name);

  const structHeaders = isAr ? [
    'رمز الهيكل / المصلحة',
    'التسمية بالعربية',
    'التسمية بالفرنسية',
    'الهيكل الأعلى المباشر',
    'المسؤول / رئيس المصلحة',
    'رتبة المسؤول',
    'عدد الأفراد',
    'العتاد المسجل',
    'جهة محاسبية',
    'الحالة',
  ] : [
    'Code Structure',
    'Désignation (Arabe)',
    'Désignation (Français)',
    'Structure Parente',
    'Responsable / Chef de service',
    'Grade du Responsable',
    'Effectif (Personnel)',
    'Matériels rattachés',
    'Entité Comptable',
    'Statut',
  ];

  ws1.addRow(structHeaders);

  const parentMap = new Map(structures.map(s => [s.id, s]));

  structures.forEach((s) => {
    const parent = s.parent_id ? parentMap.get(s.parent_id) : null;
    const parentLabel = parent ? (isAr ? (parent.name_ar || parent.name) : (parent.name_fr || parent.name)) : (isAr ? '— (مستوى أول)' : '— (Niveau 1)');
    const respName = isAr 
      ? (s.responsible_person_name_ar || s.responsible_person_name || '—')
      : (s.responsible_person_name || s.responsible_person_name_ar || '—');
    const respRank = s.responsible_rank_ar || '—';

    ws1.addRow([
      s.code || '',
      s.name_ar || s.name || '',
      s.name_fr || '',
      parentLabel,
      respName,
      respRank,
      s.personnel_count || 0,
      s.equipment_count || 0,
      s.is_accounting_entity ? (isAr ? 'نعم' : 'Oui') : (isAr ? 'لا' : 'Non'),
      s.is_active ? (isAr ? 'نشط' : 'Actif') : (isAr ? 'مؤرشف' : 'Archivé'),
    ]);
  });

  styleSheet(ws1, structHeaders, isAr);

  // 2. Sheet 2: قائمة الأفراد (Personnel & Effectifs)
  const sheet2Name = isAr ? 'قائمة الأفراد' : 'Personnel_Effectifs';
  const ws2 = workbook.addWorksheet(sheet2Name);

  const persHeaders = isAr ? [
    'رقم القيد / المعرف',
    'الاسم واللقب بالعربية',
    'اللقب بالفرنسية',
    'الاسم بالفرنسية',
    'الرتبة العسكرية',
    'رمز المصلحة',
    'المصلحة التابع لها',
    'المنصب / الوظيفة',
    'الوضعية الإدارية',
    'رئيس المصلحة',
    'تاريخ التعيين',
    'العتاد بالعهدة',
    'الحالة',
  ] : [
    'Matricule',
    'Nom & Prénom (Arabe)',
    'Nom (Français)',
    'Prénom (Français)',
    'Grade',
    'Code Structure',
    'Structure d’affectation',
    'Poste / Fonction',
    'Position Administrative',
    'Chef de service',
    'Date d’affectation',
    'Matériels en dotation',
    'Statut',
  ];

  ws2.addRow(persHeaders);

  personnel.forEach((p) => {
    ws2.addRow([
      p.matricule || '',
      p.full_name_ar || '',
      p.last_name || '',
      p.first_name || '',
      isAr ? (p.rank_label_ar || p.rank_title || '—') : (p.rank_label_fr || p.rank_title || '—'),
      p.structure_code || '',
      isAr ? (p.structure_name_ar || '—') : (p.structure_name_fr || '—'),
      isAr ? (p.job_post_label_ar || '—') : (p.job_post_label_fr || '—'),
      isAr ? (p.position_label_ar || '—') : (p.position_label_fr || '—'),
      p.is_unit_head ? (isAr ? 'نعم (رئيس المصلحة)' : 'Oui (Chef de service)') : (isAr ? 'لا' : 'Non'),
      formatDate(p.assignment_date),
      p.equipment_count || 0,
      p.status === 'ACTIVE' ? (isAr ? 'في الخدمة' : 'Actif') : (isAr ? 'مؤرشف' : 'Inactif'),
    ]);
  });

  styleSheet(ws2, persHeaders, isAr);

  // 3. Sheet 3: كشف تركيبي مدمج (Synthèse globale الهيكل والأفراد)
  const sheet3Name = isAr ? 'كشف تركيبي للمصالح والأفراد' : 'Synthese_Structures_Personnel';
  const ws3 = workbook.addWorksheet(sheet3Name);

  const synthHeaders = isAr ? [
    'رمز الهيكل',
    'المصلحة / الهيكل التنظيمي',
    'رقم القيد',
    'الرتبة العسكرية',
    'الاسم واللقب',
    'الوظيفة / المنصب',
    'الصفة في المصلحة',
    'تاريخ التعيين',
  ] : [
    'Code Structure',
    'Structure / Service',
    'Matricule',
    'Grade',
    'Nom & Prénom',
    'Fonction / Poste',
    'Rôle dans la structure',
    'Date d’affectation',
  ];

  ws3.addRow(synthHeaders);

  // Group personnel by structure
  const persByStruct = new Map();
  personnel.forEach((p) => {
    const sId = p.organizational_unit_id || 'none';
    if (!persByStruct.has(sId)) persByStruct.set(sId, []);
    persByStruct.get(sId).push(p);
  });

  structures.forEach((s) => {
    const sName = isAr ? (s.name_ar || s.name) : (s.name_fr || s.name);
    const assigned = persByStruct.get(s.id) || [];

    if (assigned.length === 0) {
      ws3.addRow([
        s.code || '',
        sName,
        '—',
        '—',
        isAr ? '(لا يوجد أفراد معينون حالياً)' : '(Aucun personnel affecté)',
        '—',
        '—',
        '—',
      ]);
    } else {
      assigned.forEach((p) => {
        const pName = isAr 
          ? (p.full_name_ar || `${p.last_name} ${p.first_name}`) 
          : `${p.last_name?.toUpperCase() || ''} ${p.first_name || ''}`;
        const pRank = isAr ? (p.rank_label_ar || p.rank_title || '—') : (p.rank_label_fr || p.rank_title || '—');
        const role = p.is_unit_head 
          ? (isAr ? '⭐ رئيس المصلحة' : '⭐ Chef de service') 
          : (isAr ? 'عنصر / فرد' : 'Agent');

        ws3.addRow([
          s.code || '',
          sName,
          p.matricule || '',
          pRank,
          pName,
          isAr ? (p.job_post_label_ar || '—') : (p.job_post_label_fr || '—'),
          role,
          formatDate(p.assignment_date),
        ]);
      });
    }
  });

  styleSheet(ws3, synthHeaders, isAr);

  const buffer = await workbook.xlsx.writeBuffer();
  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = `LOGECI_Structures_Personnel_${dateStr}_${language}.xlsx`;
  triggerDownload(buffer, fileName);
}

/**
 * Downloads an empty standard template Excel file with guidelines and sample rows.
 */
export async function downloadStructuresTemplateExcel(language = 'ar') {
  const isAr = language === 'ar';
  const workbook = await newWorkbook();

  // 1. Sheet: نموذج المصالح (Modèle Structures)
  const wsStruct = workbook.addWorksheet(isAr ? 'نموذج_إدخال_المصالح' : 'Modele_Structures');
  const structHeaders = isAr ? [
    'رمز_المصلحة*',
    'التسمية_بالعربية*',
    'التسمية_بالفرنسية*',
    'رمز_المصلحة_الأعلى',
    'جهة_محاسبية_نعم_لا',
    'ملاحظات_ووصف',
  ] : [
    'Code_Structure*',
    'Nom_Arabe*',
    'Nom_Francais*',
    'Code_Structure_Parente',
    'Entite_Comptable_Oui_Non',
    'Observations',
  ];

  wsStruct.addRow(structHeaders);

  // Sample guidance rows
  const structSamples = isAr ? [
    ['DIR-INFRA', 'مديرية البنية التحتية والأنظمة', 'Direction des Infrastructures & Systèmes', '', 'نعم', 'مديرية مركزية (مستوى 1)'],
    ['SRV-RESEAUX', 'مصلحة الشبكات والاتصالات السلكية', 'Service Réseaux & Télécommunications', 'DIR-INFRA', 'لا', 'مصلحة تابعة لمديرية البنية التحتية'],
    ['SRV-DEV', 'مصلحة تطوير البرمجيات والأنظمة', 'Service Développement Logiciel', 'DIR-INFRA', 'لا', 'مصلحة البرمجة والتطوير'],
    ['BUR-MAINT', 'مكتب الصيانة والدعم التقني', 'Bureau Maintenance & Support', 'SRV-RESEAUX', 'لا', 'مكتب صيانة العتاد'],
  ] : [
    ['DIR-INFRA', 'مديرية البنية التحتية والأنظمة', 'Direction des Infrastructures & Systèmes', '', 'Oui', 'Direction principale'],
    ['SRV-RESEAUX', 'مصلحة الشبكات والاتصالات السلكية', 'Service Réseaux & Télécommunications', 'DIR-INFRA', 'Non', 'Rattaché à DIR-INFRA'],
    ['SRV-DEV', 'مصلحة تطوير البرمجيات والأنظمة', 'Service Développement Logiciel', 'DIR-INFRA', 'Non', 'Rattaché à DIR-INFRA'],
    ['BUR-MAINT', 'مكتب الصيانة والدعم التقني', 'Bureau Maintenance & Support', 'SRV-RESEAUX', 'Non', 'Rattaché à SRV-RESEAUX'],
  ];

  structSamples.forEach(r => wsStruct.addRow(r));
  styleSheet(wsStruct, structHeaders, isAr);

  // 2. Sheet: نموذج الأفراد (Modèle Personnel)
  const wsPers = workbook.addWorksheet(isAr ? 'نموذج_إدخال_الأفراد' : 'Modele_Personnel');
  const persHeaders = isAr ? [
    'رقم_القيد*',
    'الاسم_واللقب_بالعربية*',
    'اللقب_بالفرنسية*',
    'الاسم_بالفرنسية*',
    'الرتبة_العسكرية*',
    'رمز_المصلحة_التابعة*',
    'الوظيفة_المنصب',
    'رئيس_مصلحة_نعم_لا',
    'تاريخ_التعيين_YYYY-MM-DD',
  ] : [
    'Matricule*',
    'Nom_Prenom_Arabe*',
    'Nom_Francais*',
    'Prenom_Francais*',
    'Grade_Militaire*',
    'Code_Structure*',
    'Poste_Fonction',
    'Chef_Service_Oui_Non',
    'Date_Affectation_YYYY-MM-DD',
  ];

  wsPers.addRow(persHeaders);

  const persSamples = isAr ? [
    ['102948', 'قودة محمد أمين', 'KOUDA', 'Mohamed Amine', 'مقدم', 'DIR-INFRA', 'مدير البنية التحتية', 'نعم', '2024-01-15'],
    ['103552', 'بوشارب نبيل', 'BOUCHAREB', 'Nabil', 'رائد', 'SRV-RESEAUX', 'رئيس مصلحة الشبكات', 'نعم', '2024-03-01'],
    ['104889', 'سعيدي كريم', 'SAIDI', 'Karim', 'نقيب', 'SRV-DEV', 'مهندس برمجيات أول', 'لا', '2024-05-10'],
    ['105120', 'منصوري عبد النور', 'MANSOURI', 'Abdennour', 'مساعد أول', 'BUR-MAINT', 'تقني صيانة وتصليح عتاد', 'لا', '2024-06-01'],
  ] : [
    ['102948', 'قودة محمد أمين', 'KOUDA', 'Mohamed Amine', 'Lieutenant-colonel', 'DIR-INFRA', 'Directeur Infrastructures', 'Oui', '2024-01-15'],
    ['103552', 'بوشارب نبيل', 'BOUCHAREB', 'Nabil', 'Commandant', 'SRV-RESEAUX', 'Chef Service Réseaux', 'Oui', '2024-03-01'],
    ['104889', 'سعيدي كريم', 'SAIDI', 'Karim', 'Capitaine', 'SRV-DEV', 'Ingénieur Développeur', 'Non', '2024-05-10'],
    ['105120', 'منصوري عبد النور', 'MANSOURI', 'Abdennour', 'Adjudant-chef', 'BUR-MAINT', 'Technicien Maintenance', 'Non', '2024-06-01'],
  ];

  persSamples.forEach(r => wsPers.addRow(r));
  styleSheet(wsPers, persHeaders, isAr);

  // 3. Sheet: دليل التعليمات (Guide & Instructions)
  const wsGuide = workbook.addWorksheet(isAr ? 'دليل_التعليمات' : 'Instructions_Guide');
  wsGuide.addRow([isAr ? 'دليل تعبئة واستخدام نموذج الهياكل والمصالح والأفراد' : 'Guide de remplissage du modèle Structures et Personnel']);
  wsGuide.addRow(['']);
  if (isAr) {
    wsGuide.addRow(['1. رمز المصلحة يجب أن يكون فريداً بالأحرف اللاتينية الكبيرة مثل DIR-INFRA أو SRV-LOG.']);
    wsGuide.addRow(['2. لربط مصلحة فرعية بمصلحة رئيسية، ضع رمز المصلحة الرئيسية في عمود (رمز_المصلحة_الأعلى).']);
    wsGuide.addRow(['3. في عمود (جهة_محاسبية)، حدد "نعم" إذا كانت المصلحة تحتفظ بسجلات عتاد ووثائق C11/C12 مستقلة.']);
    wsGuide.addRow(['4. في صفحة الأفراد، رقم القيد (Matricule) يجب أن يكون فريداً لكل فرد.']);
    wsGuide.addRow(['5. عمود (رمز_المصلحة_التابعة) يجب أن يطابق تماماً رمز إحدى المصالح المعرفة في الورقة الأولى.']);
    wsGuide.addRow(['6. عمود (رئيس_مصلحة)، حدد "نعم" إذا كان الفرد هو المسؤول المعين رسمياً على رأس المصلحة.']);
    wsGuide.addRow(['7. التاريخ يكون بالصيغة القياسية YYYY-MM-DD (مثال: 2024-05-15).']);
  } else {
    wsGuide.addRow(['1. Le code de chaque structure doit être unique en majuscules (ex: DIR-INFRA, SRV-LOG).']);
    wsGuide.addRow(['2. Pour rattacher un sous-service à un service parent, renseignez le code parent dans la colonne dédiée.']);
    wsGuide.addRow(['3. Dans la colonne Entité Comptable, indiquez Oui si la structure gère des inventaires et pièces C11/C12.']);
    wsGuide.addRow(['4. Dans la feuille Personnel, le Matricule doit être unique pour chaque agent.']);
    wsGuide.addRow(['5. Le Code Structure doit correspondre exactement à un code défini dans la feuille des structures.']);
    wsGuide.addRow(['6. Indiquez Oui dans Chef de service si l’agent est le responsable officiel de la structure.']);
    wsGuide.addRow(['7. La date d’affectation doit respecter le format standard AAAA-MM-JJ (ex: 2024-05-15).']);
  }

  const guideRow = wsGuide.getRow(1);
  guideRow.font = { bold: true, color: { argb: 'FF0F766E' }, size: 14 };
  wsGuide.getColumn(1).width = 90;

  const buffer = await workbook.xlsx.writeBuffer();
  const fileName = `LOGECI_Modele_Vierge_Structures_Personnel_${language}.xlsx`;
  triggerDownload(buffer, fileName);
}

/**
 * Downloads Word document of structures and personnel.
 */
export async function downloadStructuresAndPersonnelWord(structures = [], personnel = [], language = 'ar') {
  const isAr = language === 'ar';
  const JSZipModule = await import('jszip');
  const JSZip = JSZipModule.default || JSZipModule;
  const zip = new JSZip();

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const title = isAr 
    ? 'الجمهورية الجزائرية الديمقراطية الشعبية — وزارة الدفاع الوطني\nكشف الهيكل التنظيمي، المصالح وقائمة الأفراد' 
    : 'RÉPUBLIQUE ALGÉRIENNE DÉMOCRATIQUE ET POPULAIRE — MINISTÈRE DE LA DÉFENSE NATIONALE\nÉtat de l’Organigramme des Structures et du Personnel';

  const structHeaders = isAr 
    ? ['رمز الهيكل', 'التسمية بالعربية', 'التسمية بالفرنسية', 'المسؤول / رئيس المصلحة', 'الرتبة', 'الأفراد']
    : ['Code', 'Désignation (Arabe)', 'Désignation (Français)', 'Responsable', 'Grade', 'Effectif'];

  let structTableXml = '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:left w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:right w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders></w:tblPr>';

  // Header
  structTableXml += '<w:tr><w:trPr><w:tblHeader/></w:trPr>' + structHeaders.map(h => 
    '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="0F766E"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="20"/></w:rPr><w:t>' + escapeXml(h) + '</w:t></w:r></w:p></w:tc>'
  ).join('') + '</w:tr>';

  structures.forEach(s => {
    const rowVals = [
      s.code || '',
      s.name_ar || s.name || '',
      s.name_fr || '',
      s.responsible_person_name_ar || s.responsible_person_name || '—',
      s.responsible_rank_ar || '—',
      String(s.personnel_count || 0),
    ];
    structTableXml += '<w:tr>' + rowVals.map(val => 
      '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:tcPr><w:p><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>' + escapeXml(val) + '</w:t></w:r></w:p></w:tc>'
    ).join('') + '</w:tr>';
  });
  structTableXml += '</w:tbl>';

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="0F172A"/></w:rPr><w:t>${escapeXml(title)}</w:t></w:r></w:p>
    <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>LOGECI — Système de Gestion de Parc Informatique | Document Officiel</w:t></w:r></w:p>
    <w:p><w:r><w:t> </w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="0F766E"/></w:rPr><w:t>${isAr ? '1. جدول الهياكل والمصالح الإدارية' : '1. Tableau des Structures et Services'}</w:t></w:r></w:p>
    ${structTableXml}
  </w:body>
</w:document>`;

  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rels);
  zip.file('word/document.xml', docXml);

  const buffer = await zip.generateAsync({ type: 'blob' });
  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = `LOGECI_Structures_Personnel_${dateStr}_${language}.docx`;
  triggerDownload(buffer, fileName, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
