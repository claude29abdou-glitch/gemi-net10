import db from '../src/lib/db.js';

const equipmentCatalog = [
  ['PC-DESK', 'PCD-01', 'حاسوب مكتبي احترافي', 'Dell', 'OptiPlex 7090', { processor: 'Intel Core i7-11700', ram_gb: 16, storage_type: 'NVMe SSD', storage_capacity_gb: 512, operating_system: 'Windows 11 Pro', graphics_card: 'Intel UHD 750' }],
  ['PC-DESK', 'PCD-02', 'حاسوب مكتبي إداري', 'HP', 'EliteDesk 800 G8', { processor: 'Intel Core i5-11500', ram_gb: 16, storage_type: 'NVMe SSD', storage_capacity_gb: 512, operating_system: 'Windows 11 Pro', graphics_card: 'Intel UHD 750' }],
  ['PC-DESK', 'PCD-03', 'حاسوب مكتبي مصغر', 'Lenovo', 'ThinkCentre M90q', { processor: 'Intel Core i5-12500T', ram_gb: 16, storage_type: 'NVMe SSD', storage_capacity_gb: 512, operating_system: 'Windows 11 Pro', graphics_card: 'Intel UHD 770' }],
  ['PC-PORT', 'PCL-01', 'حاسوب محمول مهني', 'Lenovo', 'ThinkPad T14 Gen 3', { processor: 'Intel Core i7-1260P', ram_gb: 16, storage_type: 'NVMe SSD', storage_capacity_gb: 512, screen_size_inch: 14, battery_condition: 'جيدة', operating_system: 'Windows 11 Pro' }],
  ['PC-PORT', 'PCL-02', 'حاسوب محمول إداري', 'Dell', 'Latitude 5430', { processor: 'Intel Core i5-1245U', ram_gb: 16, storage_type: 'NVMe SSD', storage_capacity_gb: 512, screen_size_inch: 14, battery_condition: 'ممتازة', operating_system: 'Windows 11 Pro' }],
  ['PC-PORT', 'PCL-03', 'حاسوب محمول متعدد الاستعمالات', 'HP', 'ProBook 450 G9', { processor: 'Intel Core i5-1235U', ram_gb: 16, storage_type: 'NVMe SSD', storage_capacity_gb: 512, screen_size_inch: 15.6, battery_condition: 'جيدة', operating_system: 'Windows 11 Pro' }],
  ['SERVERS', 'SRV-01', 'خادم تطبيقات مركزي', 'Dell', 'PowerEdge R740', { processor: '2× Intel Xeon Silver 4210', cpu_count: 2, ram_gb: 128, storage_configuration: '8× 1.2TB SAS', raid_level: 'RAID 10', rack_units: 2, operating_system: 'Windows Server 2022' }],
  ['SERVERS', 'SRV-02', 'خادم افتراضي متعدد الخدمات', 'HPE', 'ProLiant DL380 Gen10', { processor: '2× Intel Xeon Gold 5220', cpu_count: 2, ram_gb: 256, storage_configuration: '8× 1.92TB SSD', raid_level: 'RAID 10', rack_units: 2, operating_system: 'VMware ESXi 8' }],
  ['SERVERS', 'SRV-03', 'خادم نسخ احتياطي', 'Lenovo', 'ThinkSystem SR650', { processor: '2× Intel Xeon Silver 4214', cpu_count: 2, ram_gb: 128, storage_configuration: '12× 4TB SAS', raid_level: 'RAID 6', rack_units: 2, operating_system: 'Ubuntu Server 24.04 LTS' }],
  ['PRINTERS', 'PRN-01', 'طابعة ليزر أحادية اللون', 'HP', 'LaserJet Pro M404dn', { printing_technology: 'Laser', color_mode: 'أحادي اللون', paper_size: 'A4', print_speed_ppm: 38, duplex: 'نعم', network_enabled: 'Ethernet' }],
  ['PRINTERS', 'PRN-02', 'طابعة متعددة الوظائف', 'Canon', 'i-SENSYS MF445dw', { printing_technology: 'Laser', color_mode: 'أحادي اللون', paper_size: 'A4', print_speed_ppm: 38, duplex: 'نعم', network_enabled: 'Ethernet / Wi‑Fi' }],
  ['PRINTERS', 'PRN-03', 'طابعة ألوان اقتصادية', 'Epson', 'EcoTank L6270', { printing_technology: 'Jet d’encre', color_mode: 'ألوان', paper_size: 'A4', print_speed_ppm: 15, duplex: 'نعم', network_enabled: 'Ethernet / Wi‑Fi' }],
  ['NETWORK', 'NET-01', 'موزع شبكات مُدار', 'Cisco', 'Catalyst C9200L-24P-4G', { device_type: 'Switch', port_count: 24, port_speed: '1 Gbps', poe_support: 'PoE+', management_type: 'Managed', wifi_standard: '' }],
  ['NETWORK', 'NET-02', 'موزع شبكات طبقة ثالثة', 'Aruba', '2930F 48G PoE+', { device_type: 'Switch L3', port_count: 48, port_speed: '1 Gbps', poe_support: 'PoE+', management_type: 'Managed', wifi_standard: '' }],
  ['NETWORK', 'NET-03', 'موجّه ونقطة تحكم لاسلكية', 'Ubiquiti', 'UniFi Dream Machine Pro', { device_type: 'Gateway / Controller', port_count: 8, port_speed: '1/10 Gbps', poe_support: 'لا', management_type: 'Cloud Managed', wifi_standard: 'UniFi' }],
  ['UPS', 'UPS-01', 'مغذي كهربائي احتياطي', 'APC', 'Smart-UPS SMT1500IC', { power_va: 1500, power_w: 1000, battery_count: 2, autonomy_minutes: 12, input_voltage: 230, output_voltage: 230 }],
  ['UPS', 'UPS-02', 'مغذي احتياطي للخوادم', 'Eaton', '5PX 2200i RT2U', { power_va: 2200, power_w: 2200, battery_count: 4, autonomy_minutes: 15, input_voltage: 230, output_voltage: 230 }],
  ['UPS', 'UPS-03', 'مغذي احتياطي مزدوج التحويل', 'Vertiv', 'Liebert GXT5 3000VA', { power_va: 3000, power_w: 3000, battery_count: 6, autonomy_minutes: 18, input_voltage: 230, output_voltage: 230 }],
  ['DISPLAYS', 'DSP-01', 'شاشة مكتبية احترافية', 'Dell', 'P2422H', { display_type: 'Monitor LED', screen_size_inch: 24, resolution: '1920×1080', panel_type: 'IPS', connectivity: 'HDMI / DisplayPort / USB', brightness_nits: 250 }],
  ['DISPLAYS', 'DSP-02', 'شاشة عالية الدقة', 'Samsung', 'S27A600', { display_type: 'Monitor LED', screen_size_inch: 27, resolution: '2560×1440', panel_type: 'IPS', connectivity: 'HDMI / DisplayPort', brightness_nits: 300 }],
  ['DISPLAYS', 'DSP-03', 'جهاز عرض قاعات', 'Epson', 'EB-X49', { display_type: 'Projector 3LCD', screen_size_inch: '', resolution: 'XGA 1024×768', panel_type: '3LCD', connectivity: 'HDMI / VGA / USB', brightness_nits: 3600 }],
];

const consumableCatalog = [
  ['TONER', 'TON-HP-05A', 'خرطوشة حبر HP 05A أصلية', 'وحدة', 12, 4, { manufacturer: 'HP', compatible_models: 'LaserJet P2035 / P2055', color: 'أسود', yield_pages: 2300, cartridge_type: 'Laser' }],
  ['TONER', 'TON-CAN-057', 'خرطوشة حبر Canon 057', 'وحدة', 10, 3, { manufacturer: 'Canon', compatible_models: 'LBP223 / MF445', color: 'أسود', yield_pages: 3100, cartridge_type: 'Laser' }],
  ['TONER', 'INK-EPS-101', 'طقم حبر Epson 101', 'طقم', 15, 5, { manufacturer: 'Epson', compatible_models: 'EcoTank L6270 / L6160', color: 'CMYK', yield_pages: 7500, cartridge_type: 'Ink Bottle' }],
  ['CABLES', 'CBL-HDMI-2M', 'كابل HDMI عالي السرعة 2 متر', 'وحدة', 35, 10, { connector_a: 'HDMI Type A', connector_b: 'HDMI Type A', length_m: 2, standard: 'HDMI 2.0', shielding: 'مزدوج' }],
  ['CABLES', 'CBL-USBC-1M', 'كابل USB-C لنقل البيانات والطاقة', 'وحدة', 30, 8, { connector_a: 'USB-C', connector_b: 'USB-C', length_m: 1, standard: 'USB 3.2 Gen 2', shielding: 'نعم' }],
  ['CABLES', 'CBL-DP-2M', 'كابل DisplayPort للشاشات', 'وحدة', 24, 6, { connector_a: 'DisplayPort', connector_b: 'DisplayPort', length_m: 2, standard: 'DisplayPort 1.4', shielding: 'نعم' }],
  ['STORAGE', 'USB-SD-64', 'ذاكرة USB محمولة 64GB', 'وحدة', 25, 6, { storage_type: 'USB Flash', capacity_gb: 64, interface: 'USB 3.2', read_speed: '150 MB/s', write_speed: '60 MB/s' }],
  ['STORAGE', 'SSD-SAM-1T', 'قرص SSD خارجي 1TB', 'وحدة', 8, 2, { storage_type: 'External SSD', capacity_gb: 1000, interface: 'USB-C 3.2', read_speed: '1050 MB/s', write_speed: '1000 MB/s' }],
  ['STORAGE', 'MSD-KNG-128', 'بطاقة ذاكرة microSD 128GB', 'وحدة', 18, 5, { storage_type: 'microSDXC', capacity_gb: 128, interface: 'UHS-I', read_speed: '100 MB/s', write_speed: '85 MB/s' }],
  ['ACCESSORIES', 'ACC-LOG-KB', 'لوحة مفاتيح مكتبية', 'وحدة', 20, 5, { accessory_type: 'Keyboard', connectivity: 'USB', compatibility: 'Windows / Linux', color: 'أسود' }],
  ['ACCESSORIES', 'ACC-DELL-MS', 'فأرة بصرية سلكية', 'وحدة', 25, 6, { accessory_type: 'Mouse', connectivity: 'USB', compatibility: 'PC / Laptop', color: 'أسود' }],
  ['ACCESSORIES', 'ACC-JAB-HS', 'سماعة رأس للمؤتمرات', 'وحدة', 10, 3, { accessory_type: 'Headset', connectivity: 'USB / Bluetooth', compatibility: 'Teams / Zoom', color: 'أسود' }],
  ['PAPER', 'PAP-A4-80', 'رزمة ورق A4 أبيض 80غ', 'رزمة', 120, 30, { paper_size: 'A4', weight_gsm: 80, color: 'أبيض', sheets_per_pack: 500, finish: 'Mat' }],
  ['PAPER', 'PAP-A3-80', 'رزمة ورق A3 أبيض 80غ', 'رزمة', 45, 10, { paper_size: 'A3', weight_gsm: 80, color: 'أبيض', sheets_per_pack: 500, finish: 'Mat' }],
  ['PAPER', 'LBL-ZEB-50', 'ملصقات باركود حرارية', 'لفة', 30, 8, { paper_size: '50×30 mm', weight_gsm: 70, color: 'أبيض', sheets_per_pack: 1000, finish: 'Thermal' }],
  ['NETWORK', 'NET-CAT6-3M', 'كابل شبكة Cat6 بطول 3م', 'وحدة', 50, 12, { connector_type: 'RJ45', category_standard: 'Cat6 UTP', length_m: 3, shielding: 'UTP', pack_size: 1 }],
  ['NETWORK', 'NET-RJ45-100', 'رؤوس توصيل RJ45', 'علبة', 16, 4, { connector_type: 'RJ45 8P8C', category_standard: 'Cat6', length_m: '', shielding: 'UTP', pack_size: 100 }],
  ['NETWORK', 'NET-TIE-200', 'روابط تنظيم كوابل الشبكة', 'علبة', 22, 5, { connector_type: 'Cable Tie', category_standard: 'Nylon', length_m: 0.2, shielding: '', pack_size: 100 }],
  ['MAINTENANCE', 'MNT-AIR-400', 'عبوة هواء مضغوط للتنظيف', 'عبوة', 18, 5, { product_type: 'Compressed Air', volume_ml: 400, usage: 'تنظيف المكونات الإلكترونية', safety_notes: 'قابل للاشتعال', expiration_date: '2029-12-31' }],
  ['MAINTENANCE', 'MNT-IPA-1L', 'كحول إيزوبروبيلي تقني', 'قارورة', 12, 3, { product_type: 'Isopropyl Alcohol 99%', volume_ml: 1000, usage: 'تنظيف اللوحات والمكونات', safety_notes: 'يستعمل في مكان مهوّى', expiration_date: '2030-06-30' }],
  ['MAINTENANCE', 'MNT-PASTE-4G', 'معجون حراري للمعالجات', 'وحدة', 20, 5, { product_type: 'Thermal Paste', volume_ml: 4, usage: 'تبريد المعالجات', safety_notes: 'تجنب ملامسة العين', expiration_date: '2029-09-30' }],
];

const unit = db.prepare("SELECT id FROM organizational_units WHERE code = 'DIV-INF'").get()
  || db.prepare('SELECT id FROM organizational_units ORDER BY created_at LIMIT 1').get();
const defaultLocation = db.prepare("SELECT id FROM storage_locations WHERE id = 'loc-01'").get()
  || db.prepare('SELECT id FROM storage_locations ORDER BY created_at LIMIT 1').get();
if (!unit || !defaultLocation) throw new Error('الوحدة أو الموقع الافتراضي غير متوفر');

let addedEquipment = 0;
let addedConsumables = 0;

db.transaction(() => {
  const findEquipmentCategory = db.prepare('SELECT id FROM equipment_categories WHERE code = ?');
  const insertEquipment = db.prepare(`
    INSERT OR IGNORE INTO equipment (
      id, inventory_number, designation, category_id, brand, model, serial_number,
      accounting_unit_id, custodian_unit_id, location_id,
      technical_state, accounting_state, logistic_state, notes, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Functional', 'Registered', 'InStock', ?, ?)
  `);
  for (const [categoryCode, shortCode, designation, brand, model, metadata] of equipmentCatalog) {
    const category = findEquipmentCategory.get(categoryCode);
    if (!category) continue;
    const result = insertEquipment.run(
      `demo-eq-${shortCode.toLowerCase()}`,
      `INV-DEMO-${shortCode}`,
      designation,
      category.id,
      brand,
      model,
      `SN-${shortCode}-2026`,
      unit.id,
      unit.id,
      defaultLocation.id,
      'بيانات مرجعية متنوعة قابلة للتعديل',
      JSON.stringify(metadata),
    );
    addedEquipment += result.changes;
  }

  const findConsumableCategory = db.prepare('SELECT id, name_ar FROM consumable_categories WHERE code = ?');
  const insertConsumable = db.prepare(`
    INSERT OR IGNORE INTO consumables (
      id, code, designation, category, category_id, unit_of_measure,
      stock_quantity, minimum_stock, is_active, notes, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const insertReceipt = db.prepare(`
    INSERT OR IGNORE INTO consumable_receipts (
      id, consumable_id, purchase_order_number, supplier_name, invoice_number,
      receipt_date, quantity, unit_price, vat_rate, discount_rate,
      total_excluding_tax, total_including_tax, notes, actor_user_id
    ) VALUES (?, ?, ?, 'كتالوج الموردين المرجعي', ?, '2026-01-15', ?, 0, 0, 0, 0, 0, ?, 'admin-user-id')
  `);
  const insertMovement = db.prepare(`
    INSERT OR IGNORE INTO consumable_movements (
      id, consumable_id, movement_type, quantity, reference_number,
      occurred_at, notes, actor_user_id
    ) VALUES (?, ?, 'ACQUISITION', ?, ?, '2026-01-15', ?, 'admin-user-id')
  `);
  for (const [categoryCode, code, designation, unitOfMeasure, stock, minimum, metadata] of consumableCatalog) {
    const category = findConsumableCategory.get(categoryCode);
    if (!category) continue;
    const id = `demo-cons-${code.toLowerCase()}`;
    const result = insertConsumable.run(
      id, code, designation, category.name_ar, category.id, unitOfMeasure,
      stock, minimum, 'بيانات مرجعية متنوعة قابلة للتعديل', JSON.stringify(metadata),
    );
    if (result.changes) {
      insertReceipt.run(`demo-receipt-${code.toLowerCase()}`, id, `BC-DEMO-${code}`, `FAC-DEMO-${code}`, stock, 'إدخال أولي للكتالوج المرجعي');
      insertMovement.run(`demo-movement-${code.toLowerCase()}`, id, stock, `BC-DEMO-${code}`, 'إدخال أولي للكتالوج المرجعي');
    }
    addedConsumables += result.changes;
  }
}).immediate();

console.log(`Catalogue prêt: ${addedEquipment} équipements et ${addedConsumables} consommables ajoutés.`);
