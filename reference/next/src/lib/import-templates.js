import { downloadExcel, downloadWord } from './excel-client.js';

export const IMPORT_TEMPLATES = {
  equipment_om: {
    id: 'equipment_om',
    title_fr: 'Équipement + Ordre de Mouvement (O.M) & C11',
    title_ar: 'العتاد والتجهيزات + أمر التحرك (O.M) وسند C11',
    description_fr: 'Importation groupée de matériel informatique avec liaison automatique à l\'ordre de mouvement (O.M), création du سند C11 et inscription au journal C13.',
    description_ar: 'استيراد جماعي للعتاد والتجهيزات الإعلامية وربطها التلقائي بأمر التحرك (O.M) مع إنشاء سند C11 والتقييد في دفتر C13.',
    fileBaseName: 'LOGECI_Modele_Equipement_OM',
    badge: 'C11 / O.M',
    badgeColor: 'teal',
    fields: [
      { key: 'inventory_number', fr: 'N° Inventaire', ar: 'رقم الجرد', required: false, exampleFr: 'INV-2026-1001', exampleAr: 'INV-2026-1001' },
      { key: 'designation', fr: 'Désignation', ar: 'التسمية', required: true, exampleFr: 'Micro-ordinateur Dell OptiPlex 7090 i7 16GB', exampleAr: 'حاسوب مكتبي Dell OptiPlex 7090 Core i7 16GB 512GB SSD' },
      { key: 'document_number', fr: 'N° C11', ar: 'رقم سند C11', required: false, exampleFr: '2026/15 (vide = numéro automatique)', exampleAr: '2026/15' },
      { key: 'brand', fr: 'Marque', ar: 'العلامة', required: false, exampleFr: 'Dell', exampleAr: 'Dell' },
      { key: 'model', fr: 'Modèle', ar: 'النموذج', required: false, exampleFr: 'OptiPlex 7090', exampleAr: 'OptiPlex 7090' },
      { key: 'serial_number', fr: 'N° Série', ar: 'الرقم التسلسلي', required: false, exampleFr: 'SN-DELL-9001', exampleAr: 'SN-DELL-9001' },
      { key: 'category_code', fr: 'Catégorie', ar: 'رمز الصنف', required: false, exampleFr: 'PC-DESK', exampleAr: 'PC-DESK' },
      { key: 'om_number', fr: 'N° O.M', ar: 'رقم أمر التحرك', required: false, exampleFr: 'OM-2026-042', exampleAr: 'OM-2026-042' },
      { key: 'om_date', fr: 'Date O.M', ar: 'تاريخ أمر التحرك', required: false, exampleFr: '2026-03-15', exampleAr: '2026-03-15' },
      { key: 'plan_year', fr: 'Année Plan', ar: 'سنة مخطط التجهيز', required: false, exampleFr: '2026', exampleAr: '2026' },
      { key: 'exit_voucher_number', fr: 'N° Bon Sortie', ar: 'رقم وثيقة الخروج', required: false, exampleFr: 'BS-8891', exampleAr: 'BS-8891' },
      { key: 'exit_voucher_date', fr: 'Date Bon Sortie', ar: 'تاريخ وثيقة الخروج', required: false, exampleFr: '2026-03-20', exampleAr: '2026-03-20' },
      { key: 'supplier_unit', fr: 'Unité Fournisseur', ar: 'الجهة الممونة', required: false, exampleFr: 'ESG-HQ', exampleAr: 'ESG-HQ' },
      { key: 'recipient_unit', fr: 'Unité Bénéficiaire', ar: 'الجهة المستلمة', required: false, exampleFr: 'DID', exampleAr: 'DID' },
      { key: 'holder_unit', fr: 'Unité Détentrice', ar: 'الجهة الحائزة', required: false, exampleFr: 'C.I (vide = unité bénéficiaire)', exampleAr: 'C.I' },
      { key: 'location_code', fr: 'Emplacement', ar: 'موقع التخزين', required: false, exampleFr: 'LOC-MAG-01', exampleAr: 'المخزن الرئيسي' },
      { key: 'unit_price', fr: 'Prix Unitaire', ar: 'السعر الأحادي', required: false, exampleFr: '125000.00', exampleAr: '125000.00' },
      { key: 'notes', fr: 'Observations', ar: 'ملاحظات', required: false, exampleFr: 'Dotation plan équipement 2026', exampleAr: 'دفعة مخطط التجهيز 2026' },
    ],
    sampleRowsFr: [
      {
        'N° Inventaire': 'INV-2026-1001',
        'Désignation': 'Micro-ordinateur Dell OptiPlex 7090 i7 16GB',
        'Marque': 'Dell',
        'Modèle': 'OptiPlex 7090',
        'N° Série': 'SN-DELL-9001',
        'Catégorie': 'PC-DESK',
        'N° O.M': 'OM-2026-042',
        'Date O.M': '2026-03-15',
        'Année Plan': '2026',
        'N° Bon Sortie': 'BS-8891',
        'Date Bon Sortie': '2026-03-20',
        'Unité Fournisseur': 'ESG-HQ',
        'Unité Bénéficiaire': 'DID',
        'Emplacement': 'Magasin Principal',
        'Prix Unitaire': '125000.00',
        'Observations': 'Lot 1 - Ordinateurs bureaux',
      },
      {
        'N° Inventaire': 'INV-2026-1002',
        'Désignation': 'Imprimante réseau HP LaserJet Pro M404dn',
        'Marque': 'HP',
        'Modèle': 'M404dn',
        'N° Série': 'SN-HP-8822',
        'Catégorie': 'PRINTERS',
        'N° O.M': 'OM-2026-042',
        'Date O.M': '2026-03-15',
        'Année Plan': '2026',
        'N° Bon Sortie': 'BS-8891',
        'Date Bon Sortie': '2026-03-20',
        'Unité Fournisseur': 'ESG-HQ',
        'Unité Bénéficiaire': 'DID',
        'Emplacement': 'Magasin Principal',
        'Prix Unitaire': '42000.00',
        'Observations': 'Imprimantes pour bureaux division',
      },
    ],
    sampleRowsAr: [
      {
        'رقم الجرد': 'INV-2026-1001',
        'التسمية': 'حاسوب مكتبي Dell OptiPlex 7090 Core i7 16GB',
        'العلامة': 'Dell',
        'النموذج': 'OptiPlex 7090',
        'الرقم التسلسلي': 'SN-DELL-9001',
        'رمز الصنف': 'PC-DESK',
        'رقم أمر التحرك': 'OM-2026-042',
        'تاريخ أمر التحرك': '2026-03-15',
        'سنة مخطط التجهيز': '2026',
        'رقم وثيقة الخروج': 'BS-8891',
        'تاريخ وثيقة الخروج': '2026-03-20',
        'الجهة الممونة': 'القيادة العامة',
        'الجهة المستلمة': 'قسم الإعلام الآلي',
        'موقع التخزين': 'المخزن الرئيسي',
        'السعر الأحادي': '125000.00',
        'ملاحظات': 'الدفعة الأولى حواسيب مكتبية',
      },
      {
        'رقم الجرد': 'INV-2026-1002',
        'التسمية': 'طابعة ليزرية شبكية HP LaserJet Pro M404dn',
        'العلامة': 'HP',
        'النموذج': 'M404dn',
        'الرقم التسلسلي': 'SN-HP-8822',
        'رمز الصنف': 'PRINTERS',
        'رقم أمر التحرك': 'OM-2026-042',
        'تاريخ أمر التحرك': '2026-03-15',
        'سنة مخطط التجهيز': '2026',
        'رقم وثيقة الخروج': 'BS-8891',
        'تاريخ وثيقة الخروج': '2026-03-20',
        'الجهة الممونة': 'القيادة العامة',
        'الجهة المستلمة': 'قسم الإعلام الآلي',
        'موقع التخزين': 'المخزن الرئيسي',
        'السعر الأحادي': '42000.00',
        'ملاحظات': 'طابعات مكاتب القسم',
      },
    ],
  },

  acquisition_om: {
    id: 'acquisition_om',
    title_fr: 'Ordre de Mouvement (O.M) - Acquisitions',
    title_ar: 'أمر التحرك (O.M) - تحقيق العتاد',
    description_fr: 'Création d\'un dossier d\'acquisition avec ordre de mouvement et ses lignes prévues (désignation × quantité).',
    description_ar: 'إنشاء ملف تحقيق العتاد انطلاقاً من أمر التحرك وأسطره المبرمجة (التسمية × الكمية).',
    fileBaseName: 'LOGECI_Modele_Ordre_Mouvement_OM',
    badge: 'O.M',
    badgeColor: 'blue',
    fields: [
      { key: 'om_number', fr: 'N° O.M', ar: 'رقم أمر التحرك', required: true, exampleFr: 'OM-2026-105', exampleAr: 'OM-2026-105' },
      { key: 'om_date', fr: 'Date O.M', ar: 'تاريخ أمر التحرك', required: false, exampleFr: '2026-04-10', exampleAr: '2026-04-10' },
      { key: 'plan_year', fr: 'Année Plan', ar: 'سنة المخطط', required: false, exampleFr: '2026', exampleAr: '2026' },
      { key: 'is_out_of_plan', fr: 'Hors Plan (Oui/Non)', ar: 'خارج المخطط', required: false, exampleFr: 'Non', exampleAr: 'لا' },
      { key: 'supplier_unit', fr: 'Unité Fournisseur', ar: 'الجهة الممونة', required: true, exampleFr: 'ESG-HQ', exampleAr: 'ESG-HQ' },
      { key: 'recipient_unit', fr: 'Unité Bénéficiaire', ar: 'الجهة المستلمة', required: true, exampleFr: 'DID', exampleAr: 'DID' },
      { key: 'designation', fr: 'Désignation Article', ar: 'تسمية العتاد', required: true, exampleFr: 'Ordinateur Portable Dell Latitude 5420 i7', exampleAr: 'حاسوب محمول Dell Latitude 5420 Core i7 16GB' },
      { key: 'quantity', fr: 'Quantité', ar: 'الكمية', required: true, exampleFr: '10', exampleAr: '10' },
      { key: 'category_code', fr: 'Catégorie', ar: 'الصنف', required: false, exampleFr: 'PC-PORT', exampleAr: 'PC-PORT' },
      { key: 'notes', fr: 'Observations', ar: 'ملاحظات', required: false, exampleFr: 'Plan d\'équipement annuel', exampleAr: 'مخطط التجهيز السنوي' },
    ],
    sampleRowsFr: [
      {
        'N° O.M': 'OM-2026-105',
        'Date O.M': '2026-04-10',
        'Année Plan': '2026',
        'Hors Plan (Oui/Non)': 'Non',
        'Unité Fournisseur': 'ESG-HQ',
        'Unité Bénéficiaire': 'DID',
        'Désignation Article': 'Ordinateur Portable Dell Latitude 5420 Core i7 16GB',
        'Quantité': 10,
        'Catégorie': 'PC-PORT',
        'Observations': 'Dotation officiers stagiaires',
      },
      {
        'N° O.M': 'OM-2026-105',
        'Date O.M': '2026-04-10',
        'Année Plan': '2026',
        'Hors Plan (Oui/Non)': 'Non',
        'Unité Fournisseur': 'ESG-HQ',
        'Unité Bénéficiaire': 'DID',
        'Désignation Article': 'Vidéoprojecteur Epson Full HD 4000 Lumens',
        'Quantité': 4,
        'Catégorie': 'ACCESSORIES',
        'Observations': 'Équipement salles de cours',
      },
    ],
    sampleRowsAr: [
      {
        'رقم أمر التحرك': 'OM-2026-105',
        'تاريخ أمر التحرك': '2026-04-10',
        'سنة المخطط': '2026',
        'خارج المخطط': 'لا',
        'الجهة الممونة': 'القيادة العامة',
        'الجهة المستلمة': 'قسم الإعلام الآلي والتوثيق',
        'تسمية العتاد': 'حاسوب محمول Dell Latitude 5420 Core i7 16GB',
        'الكمية': 10,
        'الصنف': 'PC-PORT',
        'ملاحظات': 'تجهيز الضباط الدارسين',
      },
      {
        'رقم أمر التحرك': 'OM-2026-105',
        'تاريخ أمر التحرك': '2026-04-10',
        'سنة المخطط': '2026',
        'خارج المخطط': 'لا',
        'الجهة الممونة': 'القيادة العامة',
        'الجهة المستلمة': 'قسم الإعلام الآلي والتوثيق',
        'تسمية العتاد': 'جهاز عرض فيديو Epson Full HD 4000 Lumens',
        'الكمية': 4,
        'الصنف': 'ACCESSORIES',
        'ملاحظات': 'تجهيز قاعات التدريس',
      },
    ],
  },

  bon_de_sortie: {
    id: 'bon_de_sortie',
    title_fr: 'Bon de Sortie (B.S) - Réception d\'acquisition',
    title_ar: 'وثيقة الخروج (B.S) - استلام وتفصيل العتاد',
    description_fr: 'Saisie détaillée des équipements livrés avec numéros de série, lots et composants.',
    description_ar: 'التسجيل المفصل للعتاد المستلم مع الأرقام التسلسلية ومكونات الحصص ومواقع التخزين.',
    fileBaseName: 'LOGECI_Modele_Bon_de_Sortie',
    badge: 'B.S',
    badgeColor: 'amber',
    fields: [
      { key: 'exit_voucher_number', fr: 'N° Bon Sortie', ar: 'رقم وثيقة الخروج', required: true, exampleFr: 'BS-2026-088', exampleAr: 'BS-2026-088' },
      { key: 'exit_voucher_date', fr: 'Date Bon Sortie', ar: 'تاريخ وثيقة الخروج', required: false, exampleFr: '2026-04-18', exampleAr: '2026-04-18' },
      { key: 'inventory_number', fr: 'N° Inventaire', ar: 'رقم الجرد', required: false, exampleFr: 'INV-2026-1050', exampleAr: 'INV-2026-1050' },
      { key: 'designation', fr: 'Désignation', ar: 'التسمية', required: true, exampleFr: 'Station de travail HP Z4 G4 Xeon 32GB', exampleAr: 'محطة عمل رسومية HP Z4 G4 Xeon 32GB' },
      { key: 'brand', fr: 'Marque', ar: 'العلامة', required: false, exampleFr: 'HP', exampleAr: 'HP' },
      { key: 'model', fr: 'Modèle', ar: 'النموذج', required: false, exampleFr: 'Z4 G4', exampleAr: 'Z4 G4' },
      { key: 'serial_number', fr: 'N° Série', ar: 'الرقم التسلسلي', required: false, exampleFr: 'SN-HP-Z4-001', exampleAr: 'SN-HP-Z4-001' },
      { key: 'category_code', fr: 'Catégorie', ar: 'رمز الصنف', required: false, exampleFr: 'SERVERS', exampleAr: 'SERVERS' },
      { key: 'location_code', fr: 'Emplacement', ar: 'موقع التخزين', required: false, exampleFr: 'LOC-MAG-01', exampleAr: 'المخزن الرئيسي' },
      { key: 'components', fr: 'Composants', ar: 'المكونات', required: false, exampleFr: 'Ecran 27": SN-SCR-01; Clavier: SN-KB-01', exampleAr: 'شاشة 27: SN-SCR-01؛ لوحة مفاتيح: SN-KB-01' },
    ],
    sampleRowsFr: [
      {
        'N° Bon Sortie': 'BS-2026-088',
        'Date Bon Sortie': '2026-04-18',
        'N° Inventaire': 'INV-2026-1050',
        'Désignation': 'Station de travail HP Z4 G4 Xeon 32GB',
        'Marque': 'HP',
        'Modèle': 'Z4 G4',
        'N° Série': 'SN-HP-Z4-001',
        'Catégorie': 'SERVERS',
        'Emplacement': 'Magasin Principal',
        'Composants': 'Ecran 27": SN-SCR-01; Clavier: SN-KB-01',
      },
      {
        'N° Bon Sortie': 'BS-2026-088',
        'Date Bon Sortie': '2026-04-18',
        'N° Inventaire': 'INV-2026-1051',
        'Désignation': 'Station de travail HP Z4 G4 Xeon 32GB',
        'Marque': 'HP',
        'Modèle': 'Z4 G4',
        'N° Série': 'SN-HP-Z4-002',
        'Catégorie': 'SERVERS',
        'Emplacement': 'Magasin Principal',
        'Composants': 'Ecran 27": SN-SCR-02; Clavier: SN-KB-02',
      },
    ],
    sampleRowsAr: [
      {
        'رقم وثيقة الخروج': 'BS-2026-088',
        'تاريخ وثيقة الخروج': '2026-04-18',
        'رقم الجرد': 'INV-2026-1050',
        'التسمية': 'محطة عمل رسومية HP Z4 G4 Xeon 32GB',
        'العلامة': 'HP',
        'النموذج': 'Z4 G4',
        'الرقم التسلسلي': 'SN-HP-Z4-001',
        'رمز الصنف': 'SERVERS',
        'موقع التخزين': 'المخزن الرئيسي',
        'المكونات': 'شاشة 27: SN-SCR-01؛ لوحة مفاتيح: SN-KB-01',
      },
      {
        'رقم وثيقة الخروج': 'BS-2026-088',
        'تاريخ وثيقة الخروج': '2026-04-18',
        'رقم الجرد': 'INV-2026-1051',
        'التسمية': 'محطة عمل رسومية HP Z4 G4 Xeon 32GB',
        'العلامة': 'HP',
        'النموذج': 'Z4 G4',
        'الرقم التسلسلي': 'SN-HP-Z4-002',
        'رمز الصنف': 'SERVERS',
        'موقع التخزين': 'المخزن الرئيسي',
        'المكونات': 'شاشة 27: SN-SCR-02؛ لوحة مفاتيح: SN-KB-02',
      },
    ],
  },

  bon_de_commande: {
    id: 'bon_de_commande',
    title_fr: 'Bon de Commande (B.C) - Achats & Consommables',
    title_ar: 'سند الطلب (B.C) - مشتريات ومستهلكات',
    description_fr: 'Saisie de commande fournisseur pour consommables informatiques avec prix unitaire, TVA et augmentation du stock.',
    description_ar: 'تسجيل سند طلب ممون لاقتناء مستهلكات الإعلام الآلي مع الأسعار والرسوم وزيادة المخزون.',
    fileBaseName: 'LOGECI_Modele_Bon_de_Commande',
    badge: 'B.C',
    badgeColor: 'cyan',
    fields: [
      { key: 'order_number', fr: 'N° Bon Commande', ar: 'رقم سند الطلب', required: true, exampleFr: 'BC-2026-012', exampleAr: 'BC-2026-012' },
      { key: 'order_date', fr: 'Date Commande', ar: 'تاريخ السند', required: false, exampleFr: '2026-02-14', exampleAr: '2026-02-14' },
      { key: 'supplier_name', fr: 'Fournisseur', ar: 'المورد', required: false, exampleFr: 'SARL Info Pro Alger', exampleAr: 'مؤسسة التجهيزات التقنية الحديثة' },
      { key: 'invoice_number', fr: 'N° Facture', ar: 'رقم الفاتورة', required: false, exampleFr: 'FAC-2026-904', exampleAr: 'FAC-2026-904' },
      { key: 'vat_rate', fr: 'Taux TVA (%)', ar: 'نسبة الرسم TVA', required: false, exampleFr: '19', exampleAr: '19' },
      { key: 'discount_rate', fr: 'Taux Remise (%)', ar: 'نسبة التخفيض', required: false, exampleFr: '0', exampleAr: '0' },
      { key: 'consumable_code', fr: 'Code Article', ar: 'رمز المادة', required: false, exampleFr: 'TON-HP-85A', exampleAr: 'TON-HP-85A' },
      { key: 'designation', fr: 'Désignation', ar: 'التسمية', required: true, exampleFr: 'Cartouche de toner HP LaserJet CE285A', exampleAr: 'خرطوشة حبر أسود HP LaserJet CE285A' },
      { key: 'quantity', fr: 'Quantité', ar: 'الكمية', required: true, exampleFr: '20', exampleAr: '20' },
      { key: 'unit_price', fr: 'Prix Unitaire HT', ar: 'السعر الأحادي', required: false, exampleFr: '4500.00', exampleAr: '4500.00' },
      { key: 'unit_of_measure', fr: 'Unité de Mesure', ar: 'وحدة القياس', required: false, exampleFr: 'Unité', exampleAr: 'Unité' },
      { key: 'category_code', fr: 'Catégorie', ar: 'الصنف', required: false, exampleFr: 'TONER', exampleAr: 'TONER' },
      { key: 'brand', fr: 'Marque', ar: 'العلامة', required: false, exampleFr: 'HP', exampleAr: 'HP' },
    ],
    sampleRowsFr: [
      {
        'N° Bon Commande': 'BC-2026-012',
        'Date Commande': '2026-02-14',
        'Fournisseur': 'SARL Info Pro Alger',
        'N° Facture': 'FAC-2026-904',
        'Taux TVA (%)': 19,
        'Taux Remise (%)': 0,
        'Code Article': 'TON-HP-85A',
        'Désignation': 'Cartouche de toner HP LaserJet CE285A Noir',
        'Quantité': 25,
        'Prix Unitaire HT': 4500.00,
        'Unité de Mesure': 'Unité',
        'Catégorie': 'TONER',
        'Marque': 'HP',
      },
      {
        'N° Bon Commande': 'BC-2026-012',
        'Date Commande': '2026-02-14',
        'Fournisseur': 'SARL Info Pro Alger',
        'N° Facture': 'FAC-2026-904',
        'Taux TVA (%)': 19,
        'Taux Remise (%)': 0,
        'Code Article': 'PAP-A4-80G',
        'Désignation': 'Rame de papier A4 80g blanc Double A',
        'Quantité': 60,
        'Prix Unitaire HT': 850.00,
        'Unité de Mesure': 'Rame',
        'Catégorie': 'PAPER',
        'Marque': 'Double A',
      },
    ],
    sampleRowsAr: [
      {
        'رقم سند الطلب': 'BC-2026-012',
        'تاريخ السند': '2026-02-14',
        'المورد': 'مؤسسة التجهيزات التقنية الحديثة',
        'رقم الفاتورة': 'FAC-2026-904',
        'نسبة الرسم TVA': 19,
        'نسبة التخفيض': 0,
        'رمز المادة': 'TON-HP-85A',
        'التسمية': 'خرطوشة حبر أسود HP LaserJet CE285A',
        'الكمية': 25,
        'السعر الأحادي': 4500.00,
        'وحدة القياس': 'Unité',
        'الصنف': 'TONER',
        'العلامة': 'HP',
      },
      {
        'رقم سند الطلب': 'BC-2026-012',
        'تاريخ السند': '2026-02-14',
        'المورد': 'مؤسسة التجهيزات التقنية الحديثة',
        'رقم الفاتورة': 'FAC-2026-904',
        'نسبة الرسم TVA': 19,
        'نسبة التخفيض': 0,
        'رمز المادة': 'PAP-A4-80G',
        'التسمية': 'حزمة ورق طباعة A4 80g أبيض (Double A)',
        'الكمية': 60,
        'السعر الأحادي': 850.00,
        'وحدة القياس': 'Rame',
        'الصنف': 'PAPER',
        'العلامة': 'Double A',
      },
    ],
  },

  c11: {
    id: 'c11',
    title_fr: 'Bon d\'Entrée C11 (Comptabilité Matière)',
    title_ar: 'سند الإدخال في المخزن C11 (المحاسبة المادية)',
    description_fr: 'Document officiel C11 d\'entrée de matériel externe avec enregistrement dans le journal des mouvements C13.',
    description_ar: 'السند الرسمي للإدخال الخارجي C11 مع تسجيل كل مادة في سجل C1 ودفتر اليومية C13.',
    fileBaseName: 'LOGECI_Modele_Bon_Entree_C11',
    badge: 'C11',
    badgeColor: 'emerald',
    fields: [
      { key: 'document_number', fr: 'N° C11', ar: 'رقم سند C11', required: false, exampleFr: 'C11 15/2026', exampleAr: 'C11 15/2026' },
      { key: 'document_date', fr: 'Date C11', ar: 'تاريخ سند C11', required: false, exampleFr: '2026-05-02', exampleAr: '2026-05-02' },
      { key: 'supplier_unit', fr: 'Unité Fournisseur', ar: 'الجهة الممونة', required: false, exampleFr: 'ESG-HQ', exampleAr: 'ESG-HQ' },
      { key: 'recipient_unit', fr: 'Unité Réceptrice', ar: 'الجهة المستلمة', required: false, exampleFr: 'DID', exampleAr: 'DID' },
      { key: 'om_number', fr: 'N° O.M', ar: 'رقم أمر التحرك', required: false, exampleFr: 'OM-2026-055', exampleAr: 'OM-2026-055' },
      { key: 'om_date', fr: 'Date O.M', ar: 'تاريخ أمر التحرك', required: false, exampleFr: '2026-04-25', exampleAr: '2026-04-25' },
      { key: 'plan_year', fr: 'Année Plan', ar: 'سنة المخطط', required: false, exampleFr: '2026', exampleAr: '2026' },
      { key: 'exit_voucher_number', fr: 'N° Bon Sortie', ar: 'رقم وثيقة الخروج', required: false, exampleFr: 'BS-4401', exampleAr: 'BS-4401' },
      { key: 'exit_voucher_date', fr: 'Date Bon Sortie', ar: 'تاريخ وثيقة الخروج', required: false, exampleFr: '2026-05-01', exampleAr: '2026-05-01' },
      { key: 'inventory_number', fr: 'N° Inventaire', ar: 'رقم الجرد', required: false, exampleFr: 'INV-2026-1100', exampleAr: 'INV-2026-1100' },
      { key: 'designation', fr: 'Désignation', ar: 'التسمية', required: true, exampleFr: 'Écran Dell 24 pouces IPS', exampleAr: 'شاشة حاسوب Dell 24 بوصة IPS' },
      { key: 'brand', fr: 'Marque', ar: 'العلامة', required: false, exampleFr: 'Dell', exampleAr: 'Dell' },
      { key: 'model', fr: 'Modèle', ar: 'النموذج', required: false, exampleFr: 'P2419H', exampleAr: 'P2419H' },
      { key: 'serial_number', fr: 'N° Série', ar: 'الرقم التسلسلي', required: false, exampleFr: 'SN-DELL-MON-441', exampleAr: 'SN-DELL-MON-441' },
      { key: 'category_code', fr: 'Catégorie', ar: 'رمز الصنف', required: false, exampleFr: 'PC-DESK', exampleAr: 'PC-DESK' },
      { key: 'location_code', fr: 'Emplacement', ar: 'موقع التخزين', required: false, exampleFr: 'LOC-MAG-01', exampleAr: 'المخزن الرئيسي' },
      { key: 'unit_price', fr: 'Prix Unitaire', ar: 'السعر الأحادي', required: false, exampleFr: '28000.00', exampleAr: '28000.00' },
    ],
    sampleRowsFr: [
      {
        'N° C11': 'C11 15/2026',
        'Date C11': '2026-05-02',
        'Unité Fournisseur': 'ESG-HQ',
        'Unité Réceptrice': 'DID',
        'N° O.M': 'OM-2026-055',
        'Date O.M': '2026-04-25',
        'Année Plan': '2026',
        'N° Bon Sortie': 'BS-4401',
        'Date Bon Sortie': '2026-05-01',
        'N° Inventaire': 'INV-2026-1100',
        'Désignation': 'Écran Dell 24 pouces IPS Full HD',
        'Marque': 'Dell',
        'Modèle': 'P2419H',
        'N° Série': 'SN-DELL-MON-441',
        'Catégorie': 'PC-DESK',
        'Emplacement': 'Magasin Principal',
        'Prix Unitaire': '28000.00',
      },
    ],
    sampleRowsAr: [
      {
        'رقم سند C11': 'C11 15/2026',
        'تاريخ سند C11': '2026-05-02',
        'الجهة الممونة': 'القيادة العامة',
        'الجهة المستلمة': 'قسم الإعلام الآلي',
        'رقم أمر التحرك': 'OM-2026-055',
        'تاريخ أمر التحرك': '2026-04-25',
        'سنة المخطط': '2026',
        'رقم وثيقة الخروج': 'BS-4401',
        'تاريخ وثيقة الخروج': '2026-05-01',
        'رقم الجرد': 'INV-2026-1100',
        'التسمية': 'شاشة حاسوب Dell 24 بوصة IPS Full HD',
        'العلامة': 'Dell',
        'النموذج': 'P2419H',
        'الرقم التسلسلي': 'SN-DELL-MON-441',
        'رمز الصنف': 'PC-DESK',
        'موقع التخزين': 'المخزن الرئيسي',
        'السعر الأحادي': '28000.00',
      },
    ],
  },

  c12: {
    id: 'c12',
    title_fr: 'Bon de Sortie / Décharge C12 (Distribution interne)',
    title_ar: 'سند الخروج والتوزيع الداخلي C12 (بطاقة الحيازة U1)',
    description_fr: 'Distribution de matériel et consommables aux services et personnels avec mise à jour du détenteur.',
    description_ar: 'توزيع العتاد والمستهلكات على المصالح والأفراد وتحديث الحائز وبطاقة U1.',
    fileBaseName: 'LOGECI_Modele_Bon_Sortie_C12',
    badge: 'C12',
    badgeColor: 'purple',
    fields: [
      { key: 'document_number', fr: 'N° C12', ar: 'رقم السند C12', required: false, exampleFr: 'C12 25/2026', exampleAr: 'C12 25/2026' },
      { key: 'document_date', fr: 'Date C12', ar: 'تاريخ السند C12', required: false, exampleFr: '2026-05-10', exampleAr: '2026-05-10' },
      { key: 'recipient_unit', fr: 'Service Bénéficiaire', ar: 'المصلحة المستفيدة', required: true, exampleFr: 'D.E', exampleAr: 'قسم التعليم' },
      { key: 'personnel_matricule', fr: 'Bénéficiaire (Matricule ou Nom)', ar: 'المستفيد / رقم القيد', required: false, exampleFr: 'MTR-2041', exampleAr: 'MTR-2041' },
      { key: 'movement_kind', fr: 'Type Mouvement', ar: 'نوع الحركة', required: false, exampleFr: 'Distribution', exampleAr: 'توزيع' },
      { key: 'inventory_number', fr: 'N° Inventaire Équipement', ar: 'رقم جرد العتاد', required: false, exampleFr: 'INV-2026-1001', exampleAr: 'INV-2026-1001' },
      { key: 'designation', fr: 'Désignation', ar: 'التسمية', required: false, exampleFr: 'Micro-ordinateur Dell OptiPlex 7090', exampleAr: 'حاسوب مكتبي Dell OptiPlex 7090' },
      { key: 'consumable_code', fr: 'Code Consommable', ar: 'رمز المستهلك', required: false, exampleFr: 'TON-HP-85A', exampleAr: 'TON-HP-85A' },
      { key: 'consumable_quantity', fr: 'Quantité Consommable', ar: 'كمية المستهلك', required: false, exampleFr: '2', exampleAr: '2' },
      { key: 'notes', fr: 'Observations', ar: 'ملاحظات', required: false, exampleFr: 'Dotation bureau 12', exampleAr: 'تجهيز مكتب رقم 12' },
    ],
    sampleRowsFr: [
      {
        'N° C12': 'C12 25/2026',
        'Date C12': '2026-05-10',
        'Service Bénéficiaire': 'D.E',
        'Bénéficiaire (Matricule ou Nom)': 'MTR-2041',
        'Type Mouvement': 'Distribution',
        'N° Inventaire Équipement': 'INV-2026-1001',
        'Désignation': 'Micro-ordinateur Dell OptiPlex 7090',
        'Code Consommable': 'TON-HP-85A',
        'Quantité Consommable': 2,
        'Observations': 'Affectation bureau salle de cours',
      },
    ],
    sampleRowsAr: [
      {
        'رقم السند C12': 'C12 25/2026',
        'تاريخ السند C12': '2026-05-10',
        'المصلحة المستفيدة': 'قسم التعليم',
        'المستفيد / رقم القيد': 'MTR-2041',
        'نوع الحركة': 'توزيع',
        'رقم جرد العتاد': 'INV-2026-1001',
        'التسمية': 'حاسوب مكتبي Dell OptiPlex 7090',
        'رمز المستهلك': 'TON-HP-85A',
        'كمية المستهلك': 2,
        'ملاحظات': 'تجهيز مكتب قاعة التدريس',
      },
    ],
  },

  consumables_stock: {
    id: 'consumables_stock',
    title_fr: 'Inventaire des Consommables (Stock initial)',
    title_ar: 'جرد المواد المستهلكة (المخزون الأولي)',
    description_fr: 'Importation du catalogue des consommables avec quantités initiales et seuils d\'alerte.',
    description_ar: 'استيراد دليل المواد المستهلكة والكميات الأولية في المخزن مع حدود التنبيه.',
    fileBaseName: 'LOGECI_Modele_Import_Consommables',
    badge: 'Stock',
    badgeColor: 'emerald',
    fields: [
      { key: 'consumable_code', fr: 'Code Article', ar: 'رمز المادة', required: false, exampleFr: 'TON-HP-85A', exampleAr: 'TON-HP-85A' },
      { key: 'designation', fr: 'Désignation', ar: 'التسمية', required: true, exampleFr: 'Cartouche de toner HP LaserJet CE285A', exampleAr: 'خرطوشة حبر أسود HP LaserJet CE285A' },
      { key: 'category_code', fr: 'Catégorie', ar: 'رمز الصنف', required: false, exampleFr: 'TONER', exampleAr: 'TONER' },
      { key: 'unit_of_measure', fr: 'Unité de Mesure', ar: 'وحدة القياس', required: false, exampleFr: 'Unité', exampleAr: 'Unité' },
      { key: 'quantity', fr: 'Quantité Initiale', ar: 'الكمية الأولية', required: false, exampleFr: '15', exampleAr: '15' },
      { key: 'minimum_stock', fr: 'Stock Minimum', ar: 'الحد الأدنى للتنبيه', required: false, exampleFr: '3', exampleAr: '3' },
      { key: 'notes', fr: 'Observations', ar: 'ملاحظات', required: false, exampleFr: 'Pour HP P1102 / M1212', exampleAr: 'متوافق مع طابعات HP P1102' },
    ],
    sampleRowsFr: [
      {
        'Code Article': 'TON-HP-85A',
        'Désignation': 'Cartouche de toner HP LaserJet CE285A Noir',
        'Catégorie': 'TONER',
        'Unité de Mesure': 'Unité',
        'Quantité Initiale': 15,
        'Stock Minimum': 3,
        'Observations': 'Compatible HP P1102 / M1212',
      },
      {
        'Code Article': 'PAP-A4-80G',
        'Désignation': 'Rame de papier A4 80g blanc Double A (500 f.)',
        'Catégorie': 'PAPER',
        'Unité de Mesure': 'Rame',
        'Quantité Initiale': 50,
        'Stock Minimum': 10,
        'Observations': 'Marque Double A',
      },
      {
        'Code Article': 'CAB-RJ45-3M',
        'Désignation': 'Câble réseau RJ45 Cat6 surmoulé 3m',
        'Catégorie': 'CABLES',
        'Unité de Mesure': 'Unité',
        'Quantité Initiale': 30,
        'Stock Minimum': 5,
        'Observations': 'Câbles de brassage postes',
      },
    ],
    sampleRowsAr: [
      {
        'رمز المادة': 'TON-HP-85A',
        'التسمية': 'خرطوشة حبر أسود HP LaserJet CE285A',
        'رمز الصنف': 'TONER',
        'وحدة القياس': 'Unité',
        'الكمية الأولية': 15,
        'الحد الأدنى للتنبيه': 3,
        'ملاحظات': 'متوافق مع طابعات HP P1102 / M1212',
      },
      {
        'رمز المادة': 'PAP-A4-80G',
        'التسمية': 'حزمة ورق طباعة A4 80g أبيض (500 ورقة)',
        'رمز الصنف': 'PAPER',
        'وحدة القياس': 'Rame',
        'الكمية الأولية': 50,
        'الحد الأدنى للتنبيه': 10,
        'ملاحظات': 'ماركة Double A',
      },
      {
        'رمز المادة': 'CAB-RJ45-3M',
        'التسمية': 'كابل شبكة إيثرنت RJ45 Cat6 بطول 3 أمتار',
        'رمز الصنف': 'CABLES',
        'وحدة القياس': 'Unité',
        'الكمية الأولية': 30,
        'الحد الأدنى للتنبيه': 5,
        'ملاحظات': 'كوابل توصيل مكاتب',
      },
    ],
  },
};

// Aliases mapping for flexible column matching (French & Arabic)
export const COLUMN_ALIASES = {
  inventory_number: ['رقم الجرد', 'رقم_الجرد', 'الجرد', 'inventorynumber', 'inventory_number', 'n° inventaire', 'n° d\'inventaire', 'inventaire', 'inv', 'num_inventaire'],
  designation: ['التسمية', 'تسمية', 'اسم العتاد', 'تسمية العتاد', 'تسمية المادة', 'المادة', 'designation', 'désignation', 'nom', 'article', 'description', 'libelle', 'libellé'],
  brand: ['العلامة', 'الماركة', 'المصنع', 'brand', 'marque', 'fabricant', 'constructeur'],
  model: ['النموذج', 'الموديل', 'الطراز', 'model', 'modèle', 'modele', 'version'],
  serial_number: ['الرقم التسلسلي', 'الرقم_التسلسلي', 'تسلسلي', 'serial', 'serialnumber', 'serial_number', 'n° série', 'n° serie', 's/n', 'sn', 'num_serie'],
  category_code: ['رمز الصنف', 'الصنف', 'صنف', 'فئة', 'رمز_الصنف', 'category', 'catégorie', 'categorie', 'code_categorie', 'code categorie', 'type'],
  om_number: ['رقم أمر التحرك', 'رقم أمر بالتحرك', 'رقم_أمر_التحرك', 'أمر التحرك', 'رقم om', 'n° o.m', 'n° om', 'ordre de mouvement', 'om', 'ref om', 'num_om'],
  om_date: ['تاريخ أمر التحرك', 'تاريخ_أمر_التحرك', 'تاريخ أمر بالتحرك', 'تاريخ om', 'date o.m', 'date om', 'date ordre de mouvement'],
  plan_year: ['سنة مخطط التجهيز', 'سنة المخطط', 'سنة_المخطط', 'المخطط', 'année plan', 'annee plan', 'plan_year', 'annee', 'année'],
  exit_voucher_number: ['رقم وثيقة الخروج', 'رقم سند الخروج', 'وثيقة الخروج', 'سند الخروج', 'n° bon sortie', 'n° bon de sortie', 'bon de sortie', 'bon sortie', 'bs', 'num_bs'],
  exit_voucher_date: ['تاريخ وثيقة الخروج', 'تاريخ سند الخروج', 'تاريخ الخروج', 'date bon sortie', 'date bon de sortie', 'date sortie', 'date bs'],
  supplier_unit: ['الجهة الممونة', 'الممون', 'الهيكل الممون', 'الوحدة الممونة', 'fournisseur', 'unité fournisseur', 'unite fournisseur', 'structure fournisseur', 'source'],
  recipient_unit: ['الجهة المستلمة', 'المستلم', 'الهيكل المستلم', 'الوحدة المستلمة', 'المصلحة المستفيدة', 'المستفيد', 'destinataire', 'bénéficiaire', 'beneficiaire', 'unité bénéficiaire', 'unite beneficiaire', 'service bénéficiaire', 'unité réceptrice', 'unite receptrice', 'service'],
  holder_unit: ['الجهة الحائزة', 'الوحدة الحائزة', 'unité détentrice', 'unite detentrice', 'structure détentrice', 'détenteur gestionnaire', 'unité gestionnaire'],
  location_code: ['موقع التخزين', 'مكان التخزين', 'الموقع', 'المخزن', 'emplacement', 'lieu', 'stockage', 'magasin', 'location'],
  unit_price: ['السعر الأحادي', 'السعر', 'سعر الوحدة', 'ثمن الوحدة', 'prix unitaire', 'prix unitaire ht', 'prix', 'pu', 'pu ht', 'prix_unitaire'],
  notes: ['ملاحظات', 'ملاحظة', 'الملاحظات', 'observations', 'remarques', 'notes', 'obs', 'commentaires'],
  technical_state: ['الحالة التقنية', 'état technique', 'etat technique', 'technical_state'],
  is_out_of_plan: ['خارج المخطط', 'خارج_المخطط', 'hors plan', 'hors plan (oui/non)', 'hors_plan'],
  quantity: ['الكمية', 'الكمية الأولية', 'العدد', 'الكمية المطلوبة', 'الكمية المستلمة', 'quantité', 'quantité initiale', 'quantite', 'quantite initiale', 'qte', 'qty', 'nombre'],
  order_number: ['رقم سند الطلب', 'سند الطلب', 'رقم الطلب', 'n° bon commande', 'n° bon de commande', 'bon commande', 'bon de commande', 'bc', 'ref commande'],
  order_date: ['تاريخ السند', 'تاريخ سند الطلب', 'تاريخ الطلب', 'date commande', 'date bon commande', 'date'],
  supplier_name: ['المورد', 'اسم المورد', 'المتعامل', 'fournisseur', 'nom fournisseur', 'tiers'],
  invoice_number: ['رقم الفاتورة', 'الفاتورة', 'n° facture', 'facture', 'num_facture'],
  vat_rate: ['نسبة الرسم tva', 'نسبة الرسم', 'tva', 'taux tva', 'taux tva (%)', 'tva %'],
  discount_rate: ['نسبة التخفيض', 'التخفيض', 'remise', 'taux remise', 'taux remise (%)', 'remise %'],
  consumable_code: ['رمز المادة', 'رمز المستهلك', 'رمز_المادة', 'كود المادة', 'code article', 'code consommable', 'code', 'ref article', 'ref'],
  unit_of_measure: ['وحدة القياس', 'الوحدة', 'وحدة_القياس', 'unité de mesure', 'unite de mesure', 'unité', 'unite', 'uom'],
  minimum_stock: ['الحد الأدنى للتنبيه', 'الحد الأدنى', 'حد التنبيه', 'stock minimum', 'seuil alerte', 'stock min', 'min'],
  components: ['المكونات', 'مكونات العتاد', 'مكونات', 'composants', 'pieces', 'accessoires'],
  document_number: ['رقم السند', 'رقم الوثيقة', 'رقم سند c11', 'رقم السند c12', 'n° document', 'n° c11', 'n° c12', 'numero'],
  document_date: ['تاريخ السند', 'تاريخ الوثيقة', 'تاريخ سند c11', 'تاريخ السند c12', 'date document', 'date c11', 'date c12'],
  personnel_matricule: ['المستفيد / رقم القيد', 'رقم القيد', 'الحائز', 'المستفيد', 'bénéficiaire (matricule ou nom)', 'matricule', 'agent', 'personnel', 'detenteur'],
  movement_kind: ['نوع الحركة', 'الحركة', 'type mouvement', 'mouvement', 'action'],
  consumable_quantity: ['كمية المستهلك', 'كمية المادة', 'quantité consommable', 'quantite consommable', 'qte consommable'],
};

// Normalize text for alias lookup
export function normalizeKey(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[_\s\-\/]+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[éèêë]/g, 'e')
    .replace(/[àâä]/g, 'a')
    .replace(/[îï]/g, 'i')
    .replace(/[ôö]/g, 'o')
    .replace(/[ùûü]/g, 'u')
    .replace(/[ç]/g, 'c');
}

// Map a raw row object to canonical field keys
export function mapRowFields(rawRow) {
  const result = {};
  const entries = Object.entries(rawRow || {});

  for (const [colName, val] of entries) {
    const normCol = normalizeKey(colName);
    let matchedKey = null;

    for (const [canonKey, aliases] of Object.entries(COLUMN_ALIASES)) {
      if (aliases.some((alias) => normalizeKey(alias) === normCol)) {
        matchedKey = canonKey;
        break;
      }
    }

    if (matchedKey) {
      result[matchedKey] = typeof val === 'string' ? val.trim() : val;
    } else {
      result[colName] = typeof val === 'string' ? val.trim() : val;
    }
  }

  return result;
}

// Download Excel template
export async function downloadTemplateExcel(templateKey, language = 'fr') {
  const template = IMPORT_TEMPLATES[templateKey];
  if (!template) throw new Error(`Modèle introuvable : ${templateKey}`);

  const isAr = language === 'ar';
  const rows = isAr ? template.sampleRowsAr : template.sampleRowsFr;
  const sheetName = isAr ? 'نموذج_الاستيراد' : 'Modele_Import';
  const fileName = `${template.fileBaseName}_${language}.xlsx`;

  await downloadExcel(rows, sheetName, fileName);
}

// Download Word template
export async function downloadTemplateWord(templateKey, language = 'fr') {
  const template = IMPORT_TEMPLATES[templateKey];
  if (!template) throw new Error(`Modèle introuvable : ${templateKey}`);

  const isAr = language === 'ar';
  const rows = isAr ? template.sampleRowsAr : template.sampleRowsFr;
  const headers = Object.keys(rows[0] || {});
  const title = isAr ? template.title_ar : template.title_fr;
  const fileName = `${template.fileBaseName}_${language}.docx`;

  await downloadWord(headers, rows, title, fileName);
}

// Entity Matchers
export function matchUnit(term, units = []) {
  if (!term || !Array.isArray(units) || units.length === 0) return null;
  const cleanTerm = String(term).trim().toLowerCase();
  const normTerm = normalizeKey(cleanTerm);

  // 1. Direct ID match
  let found = units.find((u) => u.id === term);
  if (found) return found;

  // 2. Code match
  found = units.find((u) => (u.code || '').trim().toLowerCase() === cleanTerm);
  if (found) return found;

  // 3. Name exact match
  found = units.find((u) =>
    (u.name && u.name.trim().toLowerCase() === cleanTerm) ||
    (u.name_fr && u.name_fr.trim().toLowerCase() === cleanTerm) ||
    (u.name_ar && u.name_ar.trim() === term.trim()) ||
    normalizeKey(u.name) === normTerm ||
    normalizeKey(u.name_fr) === normTerm ||
    normalizeKey(u.name_ar) === normTerm
  );
  if (found) return found;

  // 4. Substring match
  return units.find((u) =>
    (u.name && u.name.toLowerCase().includes(cleanTerm)) ||
    (u.name_fr && u.name_fr.toLowerCase().includes(cleanTerm)) ||
    (u.name_ar && u.name_ar.includes(term.trim()))
  ) || null;
}

export function matchCategory(term, categories = []) {
  if (!term || !Array.isArray(categories) || categories.length === 0) return null;
  const cleanTerm = String(term).trim().toLowerCase();
  const normTerm = normalizeKey(cleanTerm);

  // 1. Direct ID match
  let found = categories.find((c) => c.id === term);
  if (found) return found;

  // 2. Code match
  found = categories.find((c) => (c.code || '').trim().toLowerCase() === cleanTerm);
  if (found) return found;

  // 3. Name match
  found = categories.find((c) =>
    (c.name && c.name.trim().toLowerCase() === cleanTerm) ||
    (c.name_fr && c.name_fr.trim().toLowerCase() === cleanTerm) ||
    (c.name_ar && c.name_ar.trim() === term.trim()) ||
    normalizeKey(c.name) === normTerm ||
    normalizeKey(c.name_fr) === normTerm ||
    normalizeKey(c.name_ar) === normTerm
  );
  if (found) return found;

  // 4. Substring
  return categories.find((c) =>
    (c.name && c.name.toLowerCase().includes(cleanTerm)) ||
    (c.name_fr && c.name_fr.toLowerCase().includes(cleanTerm)) ||
    (c.name_ar && c.name_ar.includes(term.trim()))
  ) || null;
}

export function matchLocation(term, locations = []) {
  if (!term || !Array.isArray(locations) || locations.length === 0) return null;
  const cleanTerm = String(term).trim().toLowerCase();
  const normTerm = normalizeKey(cleanTerm);

  let found = locations.find((l) => l.id === term);
  if (found) return found;

  found = locations.find((l) => (l.code || '').trim().toLowerCase() === cleanTerm);
  if (found) return found;

  return locations.find((l) =>
    (l.name && l.name.trim().toLowerCase() === cleanTerm) ||
    (l.name_fr && l.name_fr.trim().toLowerCase() === cleanTerm) ||
    (l.name_ar && l.name_ar.trim() === term.trim()) ||
    normalizeKey(l.name) === normTerm ||
    normalizeKey(l.name_fr) === normTerm ||
    normalizeKey(l.name_ar) === normTerm
  ) || null;
}
