import {
  EQUIPMENT_FAMILIES,
  CONSUMABLE_FAMILIES,
  COMPREHENSIVE_EQUIPMENT_CATEGORIES,
  COMPREHENSIVE_CONSUMABLE_CATEGORIES,
} from './comprehensive-categories.js';

const field = (key, label_ar, label_fr, type = 'text', unit = '') => ({
  key,
  label_ar,
  label_fr,
  type,
  unit,
});

export const EQUIPMENT_METADATA_TEMPLATES = {
  // --- العتاد المركب / المجموعات (Équipements Composés / Lots) ---
  'PC-DESK': [
    field('processor', 'المعالج', 'Processeur'),
    field('ram_gb', 'الذاكرة RAM', 'Mémoire RAM', 'number', 'GB'),
    field('storage_type', 'نوع التخزين', 'Type de stockage'),
    field('storage_capacity_gb', 'سعة التخزين', 'Capacité de stockage', 'number', 'GB'),
    field('operating_system', 'نظام التشغيل', "Système d’exploitation"),
    field('graphics_card', 'بطاقة الرسوميات', 'Carte graphique'),
  ],
  WORKSTATION: [
    field('processor', 'المعالج عالي الأداء', 'Processeur Haute Performance'),
    field('ram_gb', 'الذاكرة RAM', 'Mémoire RAM', 'number', 'GB'),
    field('storage_capacity_gb', 'سعة التخزين NVMe', 'Capacité SSD NVMe', 'number', 'GB'),
    field('graphics_card', 'بطاقة الرسوميات الاحترافية', 'Carte Graphique Pro / GPU'),
    field('vram_gb', 'ذاكرة الرسوميات VRAM', 'Mémoire Graphique VRAM', 'number', 'GB'),
    field('screen_size_inch', 'قياس الشاشة', "Taille de l’écran", 'number', '″'),
    field('operating_system', 'نظام التشغيل', "Système d’exploitation"),
  ],
  'SERVERS-RACK': [
    field('processor', 'نوع المعالجات', 'Modèle de Processeur'),
    field('cpu_count', 'عدد المعالجات', 'Nombre de processeurs', 'number'),
    field('ram_gb', 'الذاكرة RAM', 'Mémoire RAM', 'number', 'GB'),
    field('rack_units', 'الارتفاع داخل الخزانة', 'Unités de rack', 'number', 'U'),
    field('storage_configuration', 'تشكيلة التخزين', 'Configuration du stockage'),
    field('raid_level', 'مستوى RAID', 'Niveau RAID'),
    field('redundant_power', 'تكرار التغذية الكهربائية', 'Alimentation redondante'),
    field('operating_system', 'نظام التشغيل', "Système d’exploitation"),
  ],
  'BLADE-SYSTEM': [
    field('chassis_model', 'طراز الحاوية النصلية', 'Modèle du châssis Blade'),
    field('total_slots', 'إجمالي الفتحات', 'Nombre total de slots', 'number'),
    field('installed_blades', 'عدد النصال المثبتة', 'Nombre de lames installées', 'number'),
    field('network_modules', 'وحدات الربط والتبديل', 'Modules de commutation / Fabric'),
    field('power_supply_count', 'عدد وحدات التغذية', 'Nombre d’alimentations', 'number'),
  ],
  'BAY-RACK': [
    field('rack_units', 'الارتفاع بالوحدات', 'Hauteur en unités', 'number', 'U'),
    field('dimensions', 'الأبعاد (عرض × عمق)', 'Dimensions L×P'),
    field('door_type', 'نوع الباب', 'Type de porte avant/arrière'),
    field('pdu_installed', 'وحدات PDU المدمجة', 'PDU installés', 'number'),
    field('cooling_fans', 'مراوح التهوية', 'Ventilateurs intégrés', 'number'),
  ],
  'CCTV-SYSTEM': [
    field('nvr_channels', 'عدد قنوات التسجيل', 'Nombre de canaux NVR/DVR', 'number'),
    field('max_resolution', 'أقصى دقة تسجيل مدعومة', 'Résolution maximale supportée'),
    field('storage_capacity_tb', 'سعة التخزين الإجمالية', 'Capacité de stockage', 'number', 'TB'),
    field('installed_disks', 'عدد الأقراص الصلبة', 'Nombre de disques installés', 'number'),
    field('poe_ports', 'منافذ PoE المدمجة', 'Ports PoE intégrés', 'number'),
  ],
  'VISIO-CONF': [
    field('codec_model', 'طراز وحدة التحكم', 'Modèle du Codec'),
    field('camera_type', 'نوع الكاميرا ودقتها', 'Type de Caméra & Résolution'),
    field('optical_zoom', 'التقريب البصري', 'Zoom optique', 'number', 'x'),
    field('mic_coverage', 'عدد ونطاق الميكروفونات', 'Nombre de microphones'),
    field('compatibility', 'البرمجيات والمنصات المتوافقة', 'Compatibilité (SIP/Teams/Zoom)'),
  ],
  'INTERACTIVE-DISP': [
    field('screen_size_inch', 'قياس الشاشة', "Taille de l’écran", 'number', '″'),
    field('resolution', 'الدقة', 'Résolution'),
    field('touch_points', 'نقاط اللمس المتزامن', 'Points de contact tactile', 'number'),
    field('embedded_os', 'النظام المدمج', 'Système intégré (Android/Windows OPS)'),
    field('connectivity', 'المنافذ والربط', 'Connectique'),
  ],

  // --- العتاد المستقل (Équipements Autonomes / Indépendants) ---
  'PC-PORT': [
    field('processor', 'المعالج', 'Processeur'),
    field('ram_gb', 'الذاكرة RAM', 'Mémoire RAM', 'number', 'GB'),
    field('storage_type', 'نوع التخزين', 'Type de stockage'),
    field('storage_capacity_gb', 'سعة التخزين', 'Capacité de stockage', 'number', 'GB'),
    field('screen_size_inch', 'قياس الشاشة', "Taille de l’écran", 'number', '″'),
    field('battery_condition', 'حالة البطارية', 'État de la batterie'),
    field('operating_system', 'نظام التشغيل', "Système d’exploitation"),
  ],
  'PC-RUGGED': [
    field('processor', 'المعالج', 'Processeur'),
    field('ram_gb', 'الذاكرة RAM', 'Mémoire RAM', 'number', 'GB'),
    field('storage_capacity_gb', 'سعة التخزين', 'Capacité de stockage', 'number', 'GB'),
    field('mil_standard', 'المعيار العسكري', 'Norme militaire MIL-STD'),
    field('ip_rating', 'معيار الحماية من الغبار والماء', 'Indice de protection IP'),
    field('battery_autonomy_hours', 'مدة استقلالية البطارية', 'Autonomie batterie', 'number', 'h'),
    field('screen_size_inch', 'قياس الشاشة المقاومة للوهج', "Taille de l’écran plein soleil", 'number', '″'),
  ],
  TABLETS: [
    field('operating_system', 'نظام التشغيل', "Système d’exploitation"),
    field('screen_size_inch', 'قياس الشاشة', "Taille de l’écran", 'number', '″'),
    field('storage_capacity_gb', 'سعة التخزين الداخلي', 'Capacité de stockage', 'number', 'GB'),
    field('ram_gb', 'الذاكرة RAM', 'Mémoire RAM', 'number', 'GB'),
    field('cellular_connectivity', 'الاتصال الخلوي', 'Connectivité (4G/5G/Wi-Fi)'),
  ],
  DISPLAYS: [
    field('display_type', 'نوع العرض', "Type d’affichage"),
    field('screen_size_inch', 'قياس الشاشة', "Taille de l’écran", 'number', '″'),
    field('resolution', 'الدقة', 'Résolution'),
    field('panel_type', 'نوع اللوحة', 'Type de dalle'),
    field('connectivity', 'المنافذ', 'Connectique'),
    field('brightness_nits', 'شدة الإضاءة', 'Luminosité', 'number', 'nits'),
  ],
  PROJECTORS: [
    field('technology', 'تقنية العرض', 'Technologie (DLP / 3LCD / Laser)'),
    field('brightness_lumens', 'شدة الإضاءة باللومن', 'Luminosité', 'number', 'ANSI Lumens'),
    field('native_resolution', 'الدقة الأصلية', 'Résolution native'),
    field('lamp_hours', 'عمر المصباح المقدر', 'Durée de vie de la lampe', 'number', 'h'),
    field('connectivity', 'المنافذ', 'Connectique (HDMI/VGA/Réseau)'),
  ],
  PRINTERS: [
    field('printing_technology', 'تقنية الطباعة', "Technologie d’impression"),
    field('color_mode', 'نمط الألوان', 'Mode couleur'),
    field('paper_size', 'مقاس الورق', 'Format papier'),
    field('print_speed_ppm', 'سرعة الطباعة', "Vitesse d’impression", 'number', 'ppm'),
    field('duplex', 'الطباعة على الوجهين', 'Recto verso'),
    field('network_enabled', 'الاتصال بالشبكة', 'Connexion réseau'),
  ],
  'PRINTERS-LASER': [
    field('print_speed_ppm', 'سرعة الطباعة بالأبيض والأسود', "Vitesse d’impression", 'number', 'ppm'),
    field('resolution_dpi', 'دقة الطباعة', 'Résolution', 'number', 'dpi'),
    field('paper_size', 'مقاس الورق الأقصى', 'Format papier'),
    field('duplex', 'الطباعة على الوجهين تلقائياً', 'Recto verso automatique'),
    field('duty_cycle_pages', 'دورة العمل الشهرية القصوى', 'Cycle mensuel recommandé', 'number', 'pages'),
    field('network_enabled', 'الاتصال بالشبكة', 'Connexion réseau'),
  ],
  'PRINTERS-COLOR': [
    field('printing_technology', 'التقنية (ليزر أو حبر)', 'Technologie (Laser ou Jet d’encre)'),
    field('color_speed_ppm', 'سرعة الطباعة بالألوان', 'Vitesse couleur', 'number', 'ppm'),
    field('mono_speed_ppm', 'سرعة الطباعة بالأبيض والأسود', 'Vitesse noir', 'number', 'ppm'),
    field('paper_size', 'مقاس الورق الأقصى', 'Format papier'),
    field('duplex', 'الطباعة على الوجهين', 'Recto verso'),
  ],
  'MFD-COPIERS': [
    field('functions', 'الوظائف المدمجة', 'Fonctions (Impression/Copie/Scan/Fax)'),
    field('speed_cpm', 'سرعة النسخ والطباعة', 'Vitesse de copie', 'number', 'ppm'),
    field('paper_trays', 'عدد أدراج الورق', 'Bacs d’alimentation papier', 'number'),
    field('dadf_support', 'سحب تلقائي مزدوج للوثائق', 'Chargeur automatique DADF'),
    field('max_paper_format', 'أقصى مقاس للورق', 'Format maximal (A3 / A4)'),
  ],
  SCANNERS: [
    field('scan_speed_ipm', 'سرعة المسح الضوئي', 'Vitesse de numérisation', 'number', 'ipm'),
    field('optical_resolution_dpi', 'الدقة البصرية', 'Résolution optique', 'number', 'dpi'),
    field('feeder_capacity_sheets', 'سعة ملقم الأوراق ADF', 'Capacité du chargeur ADF', 'number', 'feuilles'),
    field('single_pass_duplex', 'مسح الوجهين بمرور واحد', 'Numérisation recto-verso un passage'),
  ],
  'BARCODE-BADGE': [
    field('print_technology', 'تقنية الطباعة (حراري / تسامي)', 'Technologie d’impression'),
    field('resolution_dpi', 'الدقة', 'Résolution', 'number', 'dpi'),
    field('card_encoding', 'ترميز البطاقات (ممغنط / شريحة / RFID)', 'Options d’encodage'),
    field('speed_cards_hour', 'سرعة طباعة الشارات في الساعة', 'Vitesse d’impression', 'number', 'cartes/h'),
  ],
  SERVERS: [
    field('processor', 'المعالج', 'Processeur'),
    field('cpu_count', 'عدد المعالجات', 'Nombre de processeurs', 'number'),
    field('ram_gb', 'الذاكرة RAM', 'Mémoire RAM', 'number', 'GB'),
    field('storage_configuration', 'تشكيلة التخزين', 'Configuration du stockage'),
    field('raid_level', 'مستوى RAID', 'Niveau RAID'),
    field('operating_system', 'نظام التشغيل', "Système d’exploitation"),
  ],
  'STORAGE-SAN-NAS': [
    field('storage_type', 'نوع التخزين الشبكي (SAN / NAS / DAS)', 'Architecture de stockage'),
    field('drive_bays', 'عدد فتحات الأقراص', 'Nombre de baies pour disques', 'number'),
    field('raw_capacity_tb', 'السعة الإجمالية الخام', 'Capacité brute totale', 'number', 'TB'),
    field('controller_count', 'عدد وحدات التحكم المكررة', 'Nombre de contrôleurs', 'number'),
    field('network_interfaces', 'واجهات الاتصال بالشبكة', 'Interfaces hôtes (10GbE / FC)'),
    field('supported_raid', 'مستويات RAID المدعومة', 'Niveaux RAID supportés'),
  ],
  NETWORK: [
    field('device_type', 'نوع الجهاز', "Type d’équipement"),
    field('port_count', 'عدد المنافذ', 'Nombre de ports', 'number'),
    field('port_speed', 'سرعة المنافذ', 'Vitesse des ports'),
    field('poe_support', 'دعم PoE', 'Support PoE'),
    field('management_type', 'نمط الإدارة', 'Type de gestion'),
  ],
  SWITCHES: [
    field('port_count', 'عدد المنافذ الإجمالي', 'Nombre de ports', 'number'),
    field('port_speed', 'سرعة المنافذ الأساسية', 'Vitesse des ports (1G/10G)'),
    field('uplink_ports', 'منافذ التوصيل العلوي Uplink', 'Ports Uplink (SFP / SFP+)'),
    field('poe_budget_w', 'ميزانية الطاقة PoE', 'Budget total PoE', 'number', 'W'),
    field('switching_layer', 'مستوى التوجيه', 'Niveau (Layer 2 / Layer 3)'),
    field('stackable', 'قابلية التكديس Stacking', 'Fonctionnalité Stacking'),
  ],
  ROUTERS: [
    field('wan_ports', 'منافذ WAN', 'Ports WAN (Fibre / Cuivre)'),
    field('lan_ports', 'منافذ LAN', 'Ports LAN', 'number'),
    field('routing_throughput_mbps', 'إنتاجية التوجيه', 'Débit de routage', 'number', 'Mbps'),
    field('supported_protocols', 'بروتوكولات التوجيه المدعومة', 'Protocoles (BGP / OSPF / Static)'),
    field('vpn_tunnels', 'سعة أنفاق VPN', 'Tunnels VPN max', 'number'),
  ],
  FIREWALL: [
    field('firewall_throughput_gbps', 'إنتاجية الجدار الناري', 'Débit Pare-feu', 'number', 'Gbps'),
    field('threat_prevention_gbps', 'إنتاجية الحماية المتقدمة IPS/UTM', 'Débit Détection Intrusions', 'number', 'Gbps'),
    field('concurrent_sessions', 'الجلسات المتزامنة القصوى', 'Sessions simultanées', 'number'),
    field('interfaces_count', 'عدد الواجهات والشبكات', 'Nombre d’interfaces'),
    field('high_availability', 'التوافر العالي HA', 'Haute disponibilité HA'),
  ],
  'WIFI-AP': [
    field('wifi_standard', 'معيار Wi-Fi المدعوم', 'Norme Wi-Fi (Wi-Fi 6 / 6E / 7)'),
    field('bands', 'نطاقات التردد', 'Bandes supportées (2.4 / 5 / 6 GHz)'),
    field('max_speed_mbps', 'أقصى سرعة نقل مجمعة', 'Débit cumulé maximal', 'number', 'Mbps'),
    field('poe_standard', 'معيار التغذية PoE', 'Alimentation PoE (802.3at/af)'),
  ],
  UPS: [
    field('power_va', 'القدرة الظاهرية', 'Puissance apparente', 'number', 'VA'),
    field('power_w', 'القدرة الفعلية', 'Puissance active', 'number', 'W'),
    field('battery_count', 'عدد البطاريات', 'Nombre de batteries', 'number'),
    field('autonomy_minutes', 'مدة الاستقلالية', 'Autonomie', 'number', 'min'),
    field('input_voltage', 'جهد الإدخال', "Tension d’entrée", 'number', 'V'),
    field('output_voltage', 'جهد الخرج', 'Tension de sortie', 'number', 'V'),
  ],
  PDU: [
    field('form_factor', 'شكل التركيب (1U أفقي / 0U رأسي)', 'Format (1U Horizontal / 0U Vertical)'),
    field('outlets_count', 'إجمالي عدد المقابس', 'Nombre total de prises', 'number'),
    field('outlet_types', 'أنواع المقابس', 'Types de prises (C13 / C19 / Schuko)'),
    field('max_amperage', 'أقصى تيار مقنن', 'Intensité maximale', 'number', 'A'),
    field('management_type', 'نمط الإدارة والقياس', 'Gestion (Basique / Mesuré / Switché IP)'),
  ],
  KVM: [
    field('port_count', 'عدد الخوادم المدعومة', 'Nombre de ports / serveurs', 'number'),
    field('integrated_screen', 'شاشة عرض مدمجة قابلة للسحب', 'Écran intégré rackable (17"/19")'),
    field('server_interface', 'واجهة الربط بالخادم', 'Interfaces serveurs (VGA/HDMI/USB/Cat5)'),
    field('over_ip_access', 'الوصول عن بعد عبر الشبكة IP', 'Accès distant Over-IP'),
  ],
  'ACCESS-CONTROL': [
    field('authentication_methods', 'طرق المصادقة', 'Méthodes (Empreinte / Facial / Carte RFID)'),
    field('user_capacity', 'سعة المستخدمين المسجلين', 'Capacité d’utilisateurs', 'number'),
    field('log_capacity', 'سعة سجل الحركات', 'Capacité du journal d’événements', 'number'),
    field('connectivity', 'واجهة الاتصال بالشبكة', 'Connectivité (TCP/IP / Wi-Fi / RS485)'),
  ],
  TELECOM: [
    field('equipment_type', 'نوع جهاز الاتصال', 'Type d’équipement (Modem / Passerelle)'),
    field('technology', 'التقنية والشبكة', 'Technologie (4G/5G / VSAT / Fibre)'),
    field('sim_slots', 'عدد شرائح الاتصال', 'Nombre d’emplacements SIM', 'number'),
  ],
  SHREDDERS: [
    field('security_level', 'مستوى الأمان الأمني', 'Niveau de sécurité DIN 66399 (P-4 / P-5 / P-7)'),
    field('cut_type', 'نوع التمزيق', 'Type de coupe (Particules / Micro-coupe)'),
    field('sheet_capacity', 'سعة التمزيق بالدفعة', 'Capacité de feuilles par passage', 'number'),
    field('bin_capacity_liters', 'سعة سلة التجميع', 'Volume du bac collecteur', 'number', 'L'),
  ],

  // --- مكونات داخلية وطوارف (Composants Internes & Périphériques) ---
  STORAGE: [
    field('storage_type', 'نوع وسيط التخزين', 'Type de support (HDD / SSD / NVMe)'),
    field('capacity_gb', 'السعة', 'Capacité', 'number', 'GB'),
    field('form_factor', 'الحجم الفيزيائي', 'Format (2.5" / 3.5" / M.2)'),
    field('interface', 'واجهة التوصيل', 'Interface (SATA / SAS / PCIe)'),
    field('rpm', 'سرعة الدوران (للأقراص الممغنطة)', 'Vitesse de rotation', 'number', 'RPM'),
  ],
  COMPONENTS: [
    field('component_type', 'نوع المكون الداخلي', 'Type de composant'),
    field('socket_type', 'نوع المقبس أو الشريحة', 'Socket / Chipset'),
    field('form_factor', 'المعيار الهندسي', 'Format (ATX / Micro-ATX)'),
    field('compatibility', 'الأجهزة المتوافقة', 'Compatibilité'),
  ],
  RAM: [
    field('memory_type', 'نوع الذاكرة', 'Type (DDR4 / DDR5)'),
    field('capacity_gb', 'سعة الوحدة', 'Capacité par barrette', 'number', 'GB'),
    field('frequency_mhz', 'تردد التشغيل', 'Fréquence', 'number', 'MHz'),
    field('ecc_support', 'دعم تصحيح الأخطاء ECC', 'Support ECC'),
    field('form_factor', 'الشكل الهندسي', 'Format (DIMM / SODIMM / RDIMM)'),
  ],
  GPU: [
    field('gpu_chipset', 'طراز معالج الرسوميات', 'Modèle de puce graphique'),
    field('vram_gb', 'سعة ذاكرة الفيديو VRAM', 'Mémoire VRAM', 'number', 'GB'),
    field('memory_type', 'نوع ذاكرة الرسوميات', 'Type de mémoire (GDDR6 / HBM)'),
    field('connectors', 'مخارج الشاشة', 'Connecteurs (HDMI / DisplayPort)'),
    field('tdp_watts', 'استهلاك الطاقة', 'Consommation électrique', 'number', 'W'),
  ],
  NIC: [
    field('port_count', 'عدد المنافذ', 'Nombre de ports', 'number'),
    field('speed', 'سرعة النقل', 'Vitesse (1G / 10G / 25G / Fibre Channel)'),
    field('interface', 'واجهة التثبيت', 'Interface (PCIe x4 / x8 / x16)'),
    field('connector_type', 'نوع المنافذ', 'Connecteurs (RJ45 / SFP+)'),
  ],
  PSU: [
    field('wattage', 'القدرة الكهربائية القصوى', 'Puissance', 'number', 'W'),
    field('certification', 'شهادة الكفاءة الطاقوية', 'Certification 80 PLUS'),
    field('modularity', 'قابلية فصل الكوابل', 'Modularité (Modulaire / Fixe)'),
    field('form_factor', 'المعيار الهندسي', 'Format (ATX / SFX / Rack 1U/2U)'),
  ],
  'RAID-HBA': [
    field('card_type', 'نوع البطاقة (RAID أو HBA)', 'Type de carte (RAID matériel ou HBA)'),
    field('supported_raid', 'مستويات RAID المدعومة', 'Niveaux RAID supportés'),
    field('internal_ports', 'عدد المنافذ الداخلية', 'Nombre de ports internes', 'number'),
    field('cache_mb', 'ذاكرة التخزين المؤقت', 'Mémoire Cache', 'number', 'MB'),
  ],
  PERIPHERALS: [
    field('device_type', 'نوع الملحق', 'Type de périphérique'),
    field('connectivity', 'طريقة الاتصال', 'Connectivité (USB / Filaire / Sans fil)'),
    field('compatibility', 'التوافقية مع الأنظمة', 'Compatibilité'),
  ],
  'KEYBOARD-MOUSE': [
    field('bundle_type', 'نوع التشكيلة (لوحة فقط / فأرة / طقم)', 'Type d’ensemble'),
    field('connectivity', 'نوع التوصيل', 'Connectivité (Filaire USB / Sans-fil)'),
    field('layout', 'توزيع الحروف في لوحة المفاتيح', 'Disposition (AZERTY / Arabe)'),
    field('sensor_dpi', 'حساسية الفأرة', 'Résolution du capteur', 'number', 'DPI'),
  ],
  'AUDIO-VIDEO-ACC': [
    field('accessory_type', 'نوع الملحق الصوتي أو المرئي', 'Type d’accessoire (Webcam / Casque)'),
    field('resolution', 'دقة الفيديو (للكاميرات)', 'Résolution vidéo (1080p / 4K)'),
    field('noise_reduction', 'خاصية عزل الضوضاء', 'Réduction de bruit intégrée'),
    field('connection_interface', 'واجهة الربط', 'Connectique (USB / Jack 3.5mm)'),
  ],
};

export const CONSUMABLE_METADATA_TEMPLATES = {
  TONER: [
    field('manufacturer', 'العلامة التجارية', 'Marque'),
    field('compatible_models', 'الأجهزة المتوافقة', 'Modèles compatibles'),
    field('color', 'اللون', 'Couleur'),
    field('yield_pages', 'مردود الصفحات', 'Rendement', 'number', 'pages'),
    field('cartridge_type', 'نوع الخرطوشة', 'Type de cartouche'),
  ],
  'TONER-COLOR': [
    field('manufacturer', 'العلامة التجارية', 'Marque'),
    field('compatible_models', 'الأجهزة المتوافقة', 'Modèles compatibles'),
    field('color', 'لون الخرطوشة (Cyan, Magenta, Jaune, Noir)', 'Couleur'),
    field('yield_pages', 'مردود الصفحات المقدر', 'Rendement estimé', 'number', 'pages'),
  ],
  'INK-CARTRIDGE': [
    field('manufacturer', 'العلامة التجارية', 'Marque'),
    field('compatible_printers', 'الطابعات المتوافقة', 'Imprimantes compatibles'),
    field('ink_type', 'نوع المحبرة (خرطوشة أو قارورة تعبئة)', 'Type (Cartouche ou Flacon)'),
    field('volume_ml', 'حجم الحبر السائل', 'Volume', 'number', 'ml'),
    field('color', 'اللون', 'Couleur'),
  ],
  'DRUM-IMAGE': [
    field('manufacturer', 'العلامة التجارية', 'Marque'),
    field('compatible_copiers', 'آلات النسخ والطابعات المتوافقة', 'Appareils compatibles'),
    field('yield_pages', 'مردود أسطوانة التصوير', 'Rendement drum', 'number', 'pages'),
    field('color', 'اللون المخصص', 'Couleur'),
  ],
  'MAINT-KITS': [
    field('kit_type', 'نوع المجموعة (فرن / حزام نقل / عجلات سحب)', 'Type de kit'),
    field('compatible_models', 'الأجهزة المتوافقة', 'Modèles compatibles'),
    field('estimated_life_pages', 'العمر الافتراضي المقدر', 'Durée de vie estimée', 'number', 'pages'),
  ],
  'BADGE-RIBBON': [
    field('manufacturer', 'العلامة التجارية', 'Marque'),
    field('ribbon_type', 'نوع الشريط (ملون YMCKO أو أسود)', 'Type de ruban'),
    field('yield_prints', 'عدد البطاقات الممكن طباعتها', 'Rendement d’impressions', 'number', 'cartes'),
    field('compatible_badge_printers', 'طابعات الشارات المتوافقة', 'Imprimantes compatibles'),
  ],
  PAPER: [
    field('paper_size', 'مقاس الورق', 'Format papier'),
    field('weight_gsm', 'الوزن بالجرام', 'Grammage', 'number', 'g/m²'),
    field('color', 'اللون', 'Couleur'),
    field('sheets_per_pack', 'عدد الأوراق في الرزمة', 'Feuilles par rame', 'number'),
    field('finish', 'التشطيب', 'Finition'),
  ],
  'PAPER-SPECIAL': [
    field('paper_type', 'نوع الورق (فوتوغرافي / مخططات / كرتون)', 'Type de papier spécial'),
    field('dimensions_or_roll_width', 'الأبعاد أو عرض الرول', 'Format ou Largeur de rouleau'),
    field('weight_gsm', 'الوزن بالجرام', 'Grammage', 'number', 'g/m²'),
    field('finish', 'الملمس واللمعان', 'Finition (Brillant / Mat / Satiné)'),
  ],
  CABLES: [
    field('cable_standard', 'المعيار والفئة (Cat6 / Cat6A / Cat7)', 'Catégorie / Norme'),
    field('length_m', 'الطول بالمتر', 'Longueur', 'number', 'm'),
    field('connector_type', 'نوع الموصلات في الطرفين', 'Type de connecteurs'),
    field('shielding', 'نوع التدريع (UTP / FTP / SFTP)', 'Blindage'),
  ],
  'FIBER-OPTIC': [
    field('fiber_type', 'نوع الألياف (Monomode أو Multimode OM3/OM4)', 'Type de fibre optique'),
    field('connector_a', 'الموصل الأول (LC / SC / ST)', 'Connecteur A'),
    field('connector_b', 'الموصل الثاني (LC / SC / ST)', 'Connecteur B'),
    field('length_m', 'طول الكابل', 'Longueur', 'number', 'm'),
  ],
  'CABLES-AV': [
    field('cable_type', 'نوع الكابل (HDMI / DisplayPort / VGA)', 'Type de câble'),
    field('length_m', 'الطول بالمتر', 'Longueur', 'number', 'm'),
    field('standard_version', 'إصدار المعيار (HDMI 2.1 / DP 1.4)', 'Version de la norme'),
    field('max_resolution', 'أقصى دقة مدعومة', 'Résolution maximale supportée'),
  ],
  'CABLES-POWER': [
    field('connector_type', 'نوع المأخذ (C13, C14, Schuko)', 'Type de connecteur'),
    field('length_m', 'طول الكابل بالمتر', 'Longueur', 'number', 'm'),
    field('wire_cross_section_mm2', 'مقطع السلك النحاسي', 'Section des conducteurs', 'number', 'mm²'),
    field('max_amperage', 'أقصى تيار مقنن', 'Intensité maximale', 'number', 'A'),
  ],
  CONNECTORS: [
    field('connector_type', 'نوع الموصل (RJ45 / Keystone / Plastron)', 'Type de connecteur'),
    field('category', 'فئة الأداء (Cat6 / Cat6A)', 'Catégorie'),
    field('shielding', 'التدريع (مدرع أو غير مدرع)', 'Blindage'),
    field('pack_size', 'عدد القطع في العلبة', 'Pièces par boîte', 'number'),
  ],
  'PATCH-PANELS': [
    field('port_count', 'عدد المنافذ', 'Nombre de ports', 'number'),
    field('category', 'فئة الأداء (Cat6 / Cat6A)', 'Catégorie'),
    field('rack_units', 'الارتفاع بالوحدات', 'Format', 'number', 'U'),
    field('shielded', 'لوحة مدرعة بالكامل', 'Panneau blindé FTP/STP'),
  ],
  STORAGE: [
    field('storage_type', 'نوع وسيط التخزين (فلاش ديسك / بطاقة ذاكرة)', 'Type de support'),
    field('capacity_gb', 'السعة الإجمالية', 'Capacité', 'number', 'GB'),
    field('interface', 'الواجهة (USB 3.2 / UHS-I)', 'Interface'),
    field('read_speed', 'سرعة القراءة القصوى', 'Vitesse de lecture'),
  ],
  'STORAGE-EXT': [
    field('disk_type', 'نوع القرص الخارجي (SSD أو HDD متنقل)', 'Type de disque externe'),
    field('capacity_gb', 'السعة الإجمالية', 'Capacité', 'number', 'GB'),
    field('interface', 'واجهة التوصيل (USB-C / USB 3.0)', 'Interface hôte'),
    field('shock_resistant', 'مقاومة الصدمات والسقوط', 'Boîtier renforcé anti-choc'),
  ],
  BATTERIES: [
    field('battery_type', 'نوع البطارية (Lead-Acid AGM / Lithium / CMOS)', 'Type de batterie'),
    field('voltage_v', 'الجهد الكهربائي', 'Tension', 'number', 'V'),
    field('capacity_ah', 'السعة الكهربائية', 'Capacité', 'number', 'Ah'),
    field('compatible_devices', 'الأجهزة المتوافقة وموديل البطارية', 'Modèles / Appareils compatibles'),
  ],
  CLEANING: [
    field('product_type', 'نوع مادة التنظيف (هواء مضغوط / كحول إيزوبروبيل / رغوة)', 'Type de produit'),
    field('volume_ml', 'حجم العبوة بالميليلتر', 'Volume', 'number', 'ml'),
    field('usage_domain', 'مجال الاستعمال الموصى به', 'Domaine d’utilisation'),
    field('flammable', 'مادة سريعة الاشتعال', 'Produit inflammable'),
  ],
  'THERMAL-PASTE': [
    field('thermal_conductivity_wmk', 'التوصيل الحراري', 'Conductivité thermique', 'number', 'W/mK'),
    field('weight_grams', 'وزن الحقنة بالجرام', 'Poids net', 'number', 'g'),
    field('electrically_conductive', 'توصيل الكهرباء (خالية من السيليكون المعدني)', 'Conductibilité électrique'),
  ],
  'CABLE-TIES': [
    field('material', 'المادة (نايلون بلاستيكي أو شريط فيلكرو)', 'Matériau (Nylon ou Velcro)'),
    field('length_mm', 'الطول بالميليمتر', 'Longueur', 'number', 'mm'),
    field('width_mm', 'العرض بالميليمتر', 'Largeur', 'number', 'mm'),
    field('pack_quantity', 'العدد في الحزمة', 'Pièces par paquet', 'number'),
  ],
  'COVERS-LOCKS': [
    field('lock_type', 'نوع القفل (مفتاح أو قفل رقمي بأرقام سرية)', 'Type de cadenas'),
    field('cable_length_m', 'طول الكابل الفولاذي', 'Longueur du câble acier', 'number', 'm'),
    field('slot_compatibility', 'التوافق مع فتحات الأمان Kensington', 'Compatibilité d’encoche'),
  ],
  'OPTICAL-MEDIA': [
    field('media_type', 'نوع القرص (CD-R / DVD-R / Blu-ray)', 'Type de support'),
    field('capacity_gb', 'سعة التخزين للقرص الواحد', 'Capacité de stockage', 'number', 'GB'),
    field('pack_size', 'عدد الأقراص في العلبة', 'Nombre de pièces par cloche', 'number'),
  ],
  NETWORK: [
    field('connector_type', 'نوع الموصل', 'Type de connecteur'),
    field('category_standard', 'فئة الكابل', 'Catégorie / norme'),
    field('length_m', 'الطول', 'Longueur', 'number', 'm'),
    field('shielding', 'التدريع', 'Blindage'),
    field('pack_size', 'عدد القطع في العبوة', 'Pièces par paquet', 'number'),
  ],
  MAINTENANCE: [
    field('product_type', 'نوع المادة', 'Type de produit'),
    field('volume_ml', 'الحجم', 'Volume', 'number', 'ml'),
    field('usage', 'مجال الاستعمال', 'Usage'),
    field('safety_notes', 'احتياطات السلامة', 'Précautions'),
    field('expiration_date', 'تاريخ انتهاء الصلاحية', "Date d’expiration", 'date'),
  ],
  ACCESSORIES: [
    field('accessory_type', 'نوع الملحق', "Type d’accessoire"),
    field('connectivity', 'طريقة الاتصال', 'Connectivité'),
    field('compatibility', 'التوافق', 'Compatibilité'),
    field('color', 'اللون', 'Couleur'),
  ],
};

export const FR_CATEGORY_NAMES = {
  // Composite / Lots
  'PC-DESK': 'Ordinateurs de Bureau (Lots Complets)',
  'WORKSTATION': 'Stations de Travail Graphiques & CAO',
  'SERVERS-RACK': 'Serveurs Rack & Châssis Multi-nœuds',
  'BLADE-SYSTEM': 'Systèmes Serveurs Lames (Châssis Blade)',
  'BAY-RACK': 'Baies 19" & Racks Équipés (PDU, KVM)',
  'CCTV-SYSTEM': 'Systèmes Vidéosurveillance & Enregistreurs NVR/DVR',
  'VISIO-CONF': 'Systèmes Visioconférence & Téléprésence',
  'INTERACTIVE-DISP': 'Écrans Interactifs Tactiles & Tableaux Blancs Numériques',

  // Autonomes / Indépendants
  'PC-PORT': 'Ordinateurs Portables (Laptops)',
  'PC-RUGGED': 'Ordinateurs Portables Durcis (Rugged)',
  'TABLETS': 'Tablettes Tactiles & Terminaux Mobiles',
  'DISPLAYS': 'Écrans & Moniteurs (LED, IPS, Courbes)',
  'PROJECTORS': 'Vidéoprojecteurs & Systèmes de Rétroprojection',
  'PRINTERS': 'Imprimantes & Scanners (Général)',
  'PRINTERS-LASER': 'Imprimantes Laser Monochrome',
  'PRINTERS-COLOR': 'Imprimantes Laser / Jet d’encre Couleur',
  'MFD-COPIERS': 'Multifonctions Réseau MFD & Photocopieurs',
  'SCANNERS': 'Scanners Documentaires & Haute Vitesse',
  'BARCODE-BADGE': 'Imprimantes Badges & Code-barres / Étiquettes',
  'SERVERS': 'Serveurs Tours & Stockage Centralisé',
  'STORAGE-SAN-NAS': 'Baies de Stockage Réseau SAN / NAS / DAS',
  'NETWORK': 'Équipements Réseau (Général)',
  'SWITCHES': 'Commutateurs (Switches) Réseau Manageables',
  'ROUTERS': 'Routeurs & Passerelles d’Accès WAN',
  'FIREWALL': 'Pare-feu (Firewalls) & Équipements de Sécurité UTM',
  'WIFI-AP': 'Points d’Accès Wi-Fi & Contrôleurs Réseau',
  'UPS': 'Onduleurs (UPS) & Alimentation Secourue',
  'PDU': 'Unités de Distribution d’Énergie (PDU) & Régulateurs',
  'KVM': 'Consoles Rack & Commutateurs KVM',
  'ACCESS-CONTROL': 'Pointeuses & Contrôle d’Accès Biométrique',
  'TELECOM': 'Modems & Équipements Télécom / Transmission',
  'SHREDDERS': 'Destructeurs Sécurisés de Documents & Médias',

  // Composants & Périphériques
  'STORAGE': 'Disques & Supports de Stockage (HDD, SSD, NVMe)',
  'COMPONENTS': 'Composants Internes (Cartes Mères, Boîtiers, Processeurs)',
  'RAM': 'Barrettes Mémoire RAM (DDR4, DDR5, ECC)',
  'GPU': 'Cartes Graphiques Dédiées & GPU Professionnels',
  'NIC': 'Cartes Interface Réseau (NIC, Fibre Channel, Wi-Fi)',
  'PSU': 'Blocs d’Alimentation Interne (PSU)',
  'RAID-HBA': 'Contrôleurs RAID & Adaptateurs de Bus HBA',
  'PERIPHERALS': 'Périphériques & Accessoires Externes (Général)',
  'KEYBOARD-MOUSE': 'Ensembles Claviers & Souris (Filaire / Sans fil)',
  'AUDIO-VIDEO-ACC': 'Webcams, Microphones & Périphériques Audio',
};

export const AR_CATEGORY_NAMES = {
  // Composite / Lots
  'PC-DESK': 'أجهزة كمبيوتر مكتبية (Desktops Complets / Lots)',
  'WORKSTATION': 'محطات عمل احترافية للغرافيك والمحاكاة (Workstations)',
  'SERVERS-RACK': 'خوادم رفية وحاويات متقدمة (Serveurs Rack 1U/2U/4U)',
  'BLADE-SYSTEM': 'منظومات خوادم نصلية (Châssis & Lames Blade)',
  'BAY-RACK': 'خزائن ورفوف شبكية وخوادم 19 بوصة مجهزة (Baies Informatiques)',
  'CCTV-SYSTEM': 'منظومات مراقبة رقمية بالفيديو مجمعة (Systèmes NVR/DVR)',
  'VISIO-CONF': 'منظومات المحادثة المرئية وقاعات الاجتماعات (Visioconférence)',
  'INTERACTIVE-DISP': 'شاشات تفاعلية وسبورات ذكية (Écrans Interactifs & TBI)',

  // Autonomes / Indépendants
  'PC-PORT': 'أجهزة كمبيوتر محمولة (Ordinateurs Portables / Laptops)',
  'PC-RUGGED': 'أجهزة كمبيوتر محمولة متصلبة ميدانية (Laptops Durcis)',
  'TABLETS': 'لوحات رقمية وحواسيب كفية (Tablettes Tactiles & Terminaux)',
  'DISPLAYS': 'شاشات عرض ومراقبة (Écrans & Moniteurs LED/IPS)',
  'PROJECTORS': 'أجهزة عرض الفيديو (Vidéoprojecteurs)',
  'PRINTERS': 'طابعات وماسحات ضوئية عامة (Imprimantes & Scanners)',
  'PRINTERS-LASER': 'طابعات ليزر أحادية اللون (Imprimantes Laser Monochrome)',
  'PRINTERS-COLOR': 'طابعات ليزر وملونة نافثة للحبر (Imprimantes Laser / Jet d’encre Couleur)',
  'MFD-COPIERS': 'آلات نسخ وطباعة متعددة الوظائف مركزية (Photocopieurs & MFD Réseau)',
  'SCANNERS': 'ماسحات ضوئية وثائقية عالية السرعة (Scanners Documentaires)',
  'BARCODE-BADGE': 'طابعات الشارات والبطاقات الممغنطة والباركود (Imprimantes Badges)',
  'SERVERS': 'خوادم ومحطات عمل مستقلة (Serveurs Tours / Standalone)',
  'STORAGE-SAN-NAS': 'مصفوفات ووحدات التخزين الشبكي المباشر (Baies SAN / NAS / DAS)',
  'NETWORK': 'عتاد شبكات وموزعات عام (Équipements Réseau)',
  'SWITCHES': 'موزعات ومحولات شبكات سلكية مدارة (Switches Manageables L2/L3)',
  'ROUTERS': 'موجهات وبوابات شبكات موسعة (Routeurs & Passerelles WAN)',
  'FIREWALL': 'جدران حماية وأجهزة أمن سيبراني (Pare-feu / Passerelles Sécurité UTM)',
  'WIFI-AP': 'نقاط وصول لاسلكية ومتحكمات Wi-Fi (Points d’Accès & Contrôleurs)',
  'UPS': 'مغذيات طاقة غير منقطعة (Onduleurs UPS Tour & Rack)',
  'PDU': 'وحدات توزيع الطاقة والمنظمات الكهربائية (PDU & Régulateurs)',
  'KVM': 'محولات ووحدات تحكم KVM للخزائن (Consoles & Switches KVM)',
  'ACCESS-CONTROL': 'أجهزة مراقبة الحضور والتحكم بالدخول البيومتري (Pointeuses & Contrôle)',
  'TELECOM': 'أجهزة مودم واتصالات رقمية (Modems & Équipements Télécom)',
  'SHREDDERS': 'أجهزة إتلاف الوثائق والوسائط الممغنطة (Destructeurs Sécurisés)',

  // Composants & Périphériques
  'STORAGE': 'أقراص ووسائط التخزين الداخلية والخارجية (Disques HDD / SSD / NVMe)',
  'COMPONENTS': 'مكوّنات داخلية وقطع غيار (Composants Internes & Cartes Mères)',
  'RAM': 'بطاقات الذاكرة الحية (Mémoires RAM PC & Serveurs)',
  'GPU': 'بطاقات رسوميات وعرض احترافية (Cartes Graphiques Dédiées & GPU)',
  'NIC': 'بطاقات شبكة سلكية ولاسلكية وألياف (Cartes Réseau Ethernet/Fibre/Wi-Fi)',
  'PSU': 'وحدات تغذية كهربائية داخلية (Blocs d’Alimentation Interne PSU)',
  'RAID-HBA': 'بطاقات التحكم في التخزين وتوسيع المصفوفات (Contrôleurs RAID & HBA)',
  'PERIPHERALS': 'طوارف وملحقات عامة (Périphériques & Accessoires)',
  'KEYBOARD-MOUSE': 'لوحات مفاتيح وفأرات (Claviers & Souris)',
  'AUDIO-VIDEO-ACC': 'كاميرات ويب وتجهيزات صوتية ومكبرات (Webcams & Équipements Audio)',
};

export function parseJsonObject(value, fallback = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function metadataFieldsForCategory(category, templates = {}) {
  if (!category) return [];
  try {
    const saved = Array.isArray(category.metadata_schema)
      ? category.metadata_schema
      : JSON.parse(category.metadata_schema || '[]');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {}
  return templates[String(category.code || '').toUpperCase()] || [];
}

export function cleanMetadata(value, fields = []) {
  const source = parseJsonObject(value);
  return Object.fromEntries(fields
    .map((item) => [item.key, source[item.key]])
    .filter(([, itemValue]) => itemValue !== undefined && itemValue !== null && String(itemValue).trim() !== '')
    .map(([key, itemValue]) => [key, typeof itemValue === 'string' ? itemValue.trim() : itemValue]));
}

export function getCategoryDisplayName(category, lang = 'ar') {
  if (!category) return '—';
  const isFr = lang === 'fr';

  if (typeof category === 'string') {
    const code = category.toUpperCase();
    if (isFr && FR_CATEGORY_NAMES[code]) return FR_CATEGORY_NAMES[code];
    if (!isFr && AR_CATEGORY_NAMES[code]) return AR_CATEGORY_NAMES[code];
    for (const [c, fr] of Object.entries(FR_CATEGORY_NAMES)) {
      if (category.toLowerCase() === c.toLowerCase() || category.toLowerCase() === fr.toLowerCase()) {
        return isFr ? fr : (AR_CATEGORY_NAMES[c] || category);
      }
    }
    return category;
  }

  const code = String(category.code || '').toUpperCase();
  if (isFr) {
    return category.name_fr || FR_CATEGORY_NAMES[code] || category.name || '—';
  }
  return category.name_ar || AR_CATEGORY_NAMES[code] || category.name || '—';
}

export function getWarehouseDisplayName(warehouse, lang = 'ar') {
  if (!warehouse) return '—';
  const isFr = lang === 'fr';

  const FR_WAREHOUSE_NAMES = {
    'MAG-MAIN': 'Magasin Principal',
    'MAG-02': 'Magasin 2',
    'WH-MAIN-01': 'Magasin Principal',
    'WH-CONS-02': 'Magasin 2',
    'LOC-MAIN': 'Magasin Principal',
    'LOC-02': 'Magasin 2',
    'المخزن الرئيسي': 'Magasin Principal',
    'المخزن 2': 'Magasin 2',
    'المخزن 02': 'Magasin 2',
    'موزع': 'Déployé',
  };

  const AR_WAREHOUSE_NAMES = {
    'MAG-MAIN': 'المخزن الرئيسي',
    'MAG-02': 'المخزن 2',
    'WH-MAIN-01': 'المخزن الرئيسي',
    'WH-CONS-02': 'المخزن 2',
    'LOC-MAIN': 'المخزن الرئيسي',
    'LOC-02': 'المخزن 2',
    'MAGASIN PRINCIPAL': 'المخزن الرئيسي',
    'MAGASIN 2': 'المخزن 2',
    'DISTRIBUÉ': 'موزع',
    'DÉPLOYÉ': 'موزع',
    'DEPLOYE': 'موزع',
  };

  if (typeof warehouse === 'string') {
    const raw = warehouse.trim();
    const upper = raw.toUpperCase();
    if (isFr) {
      if (FR_WAREHOUSE_NAMES[raw]) return FR_WAREHOUSE_NAMES[raw];
      if (FR_WAREHOUSE_NAMES[upper]) return FR_WAREHOUSE_NAMES[upper];
      return raw;
    } else {
      if (AR_WAREHOUSE_NAMES[upper]) return AR_WAREHOUSE_NAMES[upper];
      if (AR_WAREHOUSE_NAMES[raw]) return AR_WAREHOUSE_NAMES[raw];
      return raw;
    }
  }

  // Object case
  const code = String(warehouse.code || warehouse.warehouse_code || '').toUpperCase();
  const id = String(warehouse.id || warehouse.warehouse_id || '').toUpperCase();
  const name = warehouse.name || warehouse.warehouse_name || warehouse.location_name || warehouse.storage_location_name || '';

  if (isFr) {
    if (warehouse.name_fr) return warehouse.name_fr;
    if (warehouse.warehouse_name_fr) return warehouse.warehouse_name_fr;
    if (warehouse.storage_location_name_fr) return warehouse.storage_location_name_fr;
    if (warehouse.location_name_fr) return warehouse.location_name_fr;
    if (FR_WAREHOUSE_NAMES[code]) return FR_WAREHOUSE_NAMES[code];
    if (FR_WAREHOUSE_NAMES[id]) return FR_WAREHOUSE_NAMES[id];
    if (FR_WAREHOUSE_NAMES[name]) return FR_WAREHOUSE_NAMES[name];
    return name || '—';
  } else {
    if (warehouse.name_ar) return warehouse.name_ar;
    if (warehouse.warehouse_name_ar) return warehouse.warehouse_name_ar;
    if (warehouse.storage_location_name_ar) return warehouse.storage_location_name_ar;
    if (warehouse.location_name_ar) return warehouse.location_name_ar;
    if (AR_WAREHOUSE_NAMES[code]) return AR_WAREHOUSE_NAMES[code];
    if (AR_WAREHOUSE_NAMES[id]) return AR_WAREHOUSE_NAMES[id];
    return name || '—';
  }
}

export function getCategoryKeyword(category) {
  if (!category) return '';
  if (typeof category === 'string') {
    const s = category.toLowerCase();
    if (s.includes('workstation') || s.includes('محطة عمل')) return 'Workstation';
    if (s.includes('port') || s.includes('laptop') || s.includes('محمول')) return 'Laptop';
    if (s.includes('desk') || s.includes('desktop') || s.includes('مكتبي')) return 'Desktop';
    if (s.includes('tablet') || s.includes('لوحي') || s.includes('كفي')) return 'Tablette';
    if (s.includes('blade') || s.includes('نصل')) return 'Lame Blade';
    if (s.includes('baie') || s.includes('خزان')) return 'Baie 19"';
    if (s.includes('cctv') || s.includes('nvr') || s.includes('مراقب')) return 'NVR';
    if (s.includes('visio') || s.includes('محادث')) return 'Visioconférence';
    if (s.includes('interact') || s.includes('تفاعل')) return 'Écran Interactif';
    if (s.includes('project') || s.includes('عرض فيديو') || s.includes('بروجكتور')) return 'Vidéoprojecteur';
    if (s.includes('server') || s.includes('خوادم') || s.includes('خادم')) return 'Serveur';
    if (s.includes('san') || s.includes('nas') || s.includes('مصفوف')) return 'Stockage SAN/NAS';
    if (s.includes('copier') || s.includes('نسخ') || s.includes('multifunction')) return 'Photocopieur MFD';
    if (s.includes('scanner') || s.includes('ماسح')) return 'Scanner';
    if (s.includes('badge') || s.includes('بارلود') || s.includes('شارة')) return 'Imprimante Badges';
    if (s.includes('print') || s.includes('طابع')) return 'Imprimante';
    if (s.includes('switch') || s.includes('موزع')) return 'Switch';
    if (s.includes('router') || s.includes('موجه')) return 'Routeur';
    if (s.includes('firewall') || s.includes('جدار')) return 'Pare-feu';
    if (s.includes('wifi') || s.includes('لاسلك')) return 'Point d’accès Wi-Fi';
    if (s.includes('ups') || s.includes('onduleur') || s.includes('مغذي')) return 'Onduleur';
    if (s.includes('pdu') || s.includes('منظم')) return 'PDU';
    if (s.includes('kvm')) return 'KVM';
    if (s.includes('access') || s.includes('بصمة') || s.includes('حضور')) return 'Pointeuse';
    if (s.includes('shred') || s.includes('إتلاف') || s.includes('فرم')) return 'Destructeur';
    if (s.includes('display') || s.includes('monitor') || s.includes('screen') || s.includes('شاش')) return 'Écran';
    if (s.includes('ram') || s.includes('ذاكر')) return 'Mémoire RAM';
    if (s.includes('gpu') || s.includes('رسومي')) return 'Carte Graphique';
    if (s.includes('nic') || s.includes('بطاقة شبك')) return 'Carte Réseau';
    if (s.includes('psu') || s.includes('تغذي')) return 'Alimentation PSU';
    return category.trim();
  }
  const code = (category.code || '').toUpperCase();
  const name = `${category.name || ''} ${category.name_fr || ''} ${category.name_ar || ''}`.toLowerCase();

  if (code === 'WORKSTATION' || name.includes('workstation')) return 'Workstation';
  if (code === 'PC-PORT' || code === 'PC-RUGGED' || name.includes('laptop') || name.includes('محمول')) return 'Laptop';
  if (code === 'PC-DESK' || name.includes('desktop') || name.includes('مكتبي')) return 'Desktop';
  if (code === 'TABLETS' || name.includes('tablet')) return 'Tablette';
  if (code === 'BLADE-SYSTEM' || name.includes('blade')) return 'Lame Blade';
  if (code === 'BAY-RACK' || name.includes('baie')) return 'Baie 19"';
  if (code === 'CCTV-SYSTEM' || name.includes('cctv')) return 'NVR';
  if (code === 'VISIO-CONF' || name.includes('visio')) return 'Visioconférence';
  if (code === 'INTERACTIVE-DISP' || name.includes('interact')) return 'Écran Interactif';
  if (code === 'PROJECTORS' || name.includes('projector')) return 'Vidéoprojecteur';
  if (code === 'SERVERS' || code === 'SERVERS-RACK' || name.includes('server') || name.includes('خادم')) return 'Serveur';
  if (code === 'STORAGE-SAN-NAS' || name.includes('san') || name.includes('nas')) return 'Stockage SAN/NAS';
  if (code === 'MFD-COPIERS' || name.includes('copier') || name.includes('photocopieur')) return 'Photocopieur MFD';
  if (code === 'SCANNERS' || name.includes('scanner')) return 'Scanner';
  if (code === 'BARCODE-BADGE' || name.includes('badge')) return 'Imprimante Badges';
  if (code.startsWith('PRINTERS') || name.includes('print') || name.includes('طابع')) return 'Imprimante';
  if (code === 'SWITCHES' || name.includes('switch')) return 'Switch';
  if (code === 'ROUTERS' || name.includes('router')) return 'Routeur';
  if (code === 'FIREWALL' || name.includes('firewall')) return 'Pare-feu';
  if (code === 'WIFI-AP' || name.includes('wifi')) return 'Point d’accès Wi-Fi';
  if (code === 'NETWORK' || name.includes('شبك')) return 'Équipement Réseau';
  if (code === 'UPS' || name.includes('onduleur') || name.includes('مغذي')) return 'Onduleur';
  if (code === 'PDU' || name.includes('pdu')) return 'PDU';
  if (code === 'KVM' || name.includes('kvm')) return 'KVM';
  if (code === 'ACCESS-CONTROL' || name.includes('access') || name.includes('بصم')) return 'Pointeuse';
  if (code === 'SHREDDERS' || name.includes('shred')) return 'Destructeur';
  if (code === 'DISPLAYS' || name.includes('monitor') || name.includes('screen') || name.includes('شاش')) return 'Écran';
  if (code === 'RAM' || name.includes('ram') || name.includes('ذاكر')) return 'Mémoire RAM';
  if (code === 'GPU' || name.includes('gpu') || name.includes('رسومي')) return 'Carte Graphique';
  if (code === 'NIC' || name.includes('nic')) return 'Carte Réseau';
  if (code === 'PSU' || name.includes('psu')) return 'Alimentation PSU';

  const rawText = category.name_ar || category.name || category.name_fr || '';
  const match = rawText.match(/\(([^)]+)\)/);
  if (match && match[1]) {
    let latin = match[1].trim();
    if (latin.endsWith('s') && !latin.endsWith('ss') && latin.length > 3) {
      latin = latin.slice(0, -1);
    }
    return latin;
  }
  return category.name_fr || category.name || category.name_ar ? (category.name_fr || category.name || category.name_ar).trim() : '';
}

const COMMON_UPPERCASE_TERMS = new Set([
  'dell', 'hp', 'ibm', 'asus', 'acer', 'msi', 'lg', 'apc', 'nec', 'dlink', 'sony', 'cisco',
  'pc', 'ups', 'ram', 'cpu', 'ssd', 'hdd', 'usb', 'lan', 'wifi'
]);

function formatSingleWord(word) {
  const lower = word.toLowerCase();
  if (COMMON_UPPERCASE_TERMS.has(lower)) {
    return word.toUpperCase();
  }
  if (/^[a-z]+$/i.test(word)) {
    if (word.length <= 3) return word.toUpperCase();
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  if (/([0-9]+[a-z]+|[a-z]+[0-9]+)/i.test(word)) {
    return word.toUpperCase();
  }
  return word;
}

export function autoCapitalizeTerm(str) {
  if (!str) return '';
  return str
    .split(/\s+/)
    .map(token => {
      if (token.includes('-')) {
        return token.split('-').map(formatSingleWord).join('-');
      }
      return formatSingleWord(token);
    })
    .join(' ');
}

export function composeEquipmentDesignation(category, brand, model) {
  const parts = [];
  const catWord = getCategoryKeyword(category);
  if (catWord) parts.push(catWord);

  if (brand && String(brand).trim()) {
    parts.push(autoCapitalizeTerm(String(brand).trim()));
  }

  if (model && String(model).trim()) {
    parts.push(autoCapitalizeTerm(String(model).trim()));
  }

  return parts.join(' ').trim();
}

export function suggestNextInventoryNumber(currentNumber, existingNumbers = []) {
  if (!currentNumber) return '';
  const clean = String(currentNumber).trim();
  const match = clean.match(/^(.*?)(\d+)$/);
  const set = new Set((existingNumbers || []).map(n => String(n).trim().toUpperCase()));

  if (!match) {
    const candidate = `${clean}-2`;
    if (!set.has(candidate.toUpperCase())) return candidate;
    let i = 3;
    while (set.has(`${clean}-${i}`.toUpperCase())) i++;
    return `${clean}-${i}`;
  }

  const prefix = match[1];
  const digits = match[2];
  const len = digits.length;
  let nextVal = parseInt(digits, 10) + 1;
  let candidate = `${prefix}${String(nextVal).padStart(len, '0')}`;

  while (set.has(candidate.toUpperCase())) {
    nextVal += 1;
    candidate = `${prefix}${String(nextVal).padStart(len, '0')}`;
  }
  return candidate;
}

/**
 * Format a person's display name according to the interface language.
 * In French: NOM Prénom (e.g. "KOUDA Mohamed Amine" or "BOUCHAREB Nabil").
 * In Arabic: الاسم واللقب بالعربية (e.g. "قودة محمد أمين").
 */
export function formatPersonName(person, lang = 'ar') {
  if (!person) return '—';
  const isFr = lang === 'fr';

  if (typeof person === 'string') {
    const raw = person.trim();
    if (!raw) return '—';
    if (/^[A-Za-z\s'-]+$/.test(raw)) {
      return raw.split(/\s+/).map((word, i) => i === 0 ? word.toUpperCase() : (word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())).join(' ');
    }
    return raw;
  }

  const lastName = (person.last_name || person.personnel_last_name || '').trim();
  const firstName = (person.first_name || person.personnel_first_name || '').trim();
  const rawFr = (person.beneficiary_full_name_fr || person.holder_name_fr || [lastName, firstName].filter(Boolean).join(' ')).trim();
  const rawAr = (person.full_name_ar || person.beneficiary_full_name_ar || person.holder_name_ar || person.personnel_full_name_ar || '').trim();

  let formattedFr = '';
  if (rawFr) {
    if (lastName && firstName) {
      formattedFr = `${lastName.toUpperCase()} ${firstName.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')}`.trim();
    } else {
      formattedFr = rawFr.split(/\s+/).map((word, i) => i === 0 ? word.toUpperCase() : (word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())).join(' ');
    }
  }

  if (isFr) {
    return formattedFr || rawFr || rawAr || '—';
  }
  return rawAr || formattedFr || rawFr || '—';
}

/**
 * Translate and normalize units of measure between Arabic and French.
 */
export function getUnitDisplayName(unit, lang = 'ar') {
  if (!unit) return '';
  const isFr = lang === 'fr';
  const clean = String(unit).trim();
  const lower = clean.toLowerCase();

  const AR_TO_FR = {
    'وحدة': 'Unité',
    'قطعة': 'Pièce',
    'طقم': 'Kit',
    'رزمة': 'Rame',
    'لفة': 'Rouleau',
    'علبة': 'Boîte',
    'عبوة': 'Pack',
    'قارورة': 'Flacon',
    'متر': 'Mètre',
    'لتر': 'Litre',
    'كغ': 'Kg',
    'أنبوب': 'Tube',
    'خرطوشة': 'Cartouche',
    'حزمة': 'Paquet',
  };

  const FR_TO_AR = {
    'unité': 'وحدة',
    'unite': 'وحدة',
    'unités': 'وحدة',
    'unites': 'وحدة',
    'u': 'وحدة',
    'pièce': 'قطعة',
    'piece': 'قطعة',
    'pièces': 'قطعة',
    'pieces': 'قطعة',
    'kit': 'طقم',
    'kits': 'طقم',
    'jeu': 'طقم',
    'ensemble': 'طقم',
    'rame': 'رزمة',
    'rames': 'رزمة',
    'rouleau': 'لفة',
    'rouleaux': 'لفة',
    'bobine': 'لفة',
    'boîte': 'علبة',
    'boite': 'علبة',
    'boîtes': 'علبة',
    'boites': 'علبة',
    'pack': 'عبوة',
    'packs': 'عبوة',
    'flacon': 'قارورة',
    'flacons': 'قارورة',
    'bouteille': 'قارورة',
    'bouteilles': 'قارورة',
    'mètre': 'متر',
    'metre': 'متر',
    'mètres': 'متر',
    'metres': 'متر',
    'm': 'متر',
    'litre': 'لتر',
    'litres': 'لتر',
    'l': 'لتر',
    'kg': 'كغ',
    'tube': 'أنبوب',
    'tubes': 'أنبوب',
    'cartouche': 'خرطوشة',
    'cartouches': 'خرطوشة',
    'paquet': 'حزمة',
    'paquets': 'حزمة',
  };

  if (isFr) {
    if (AR_TO_FR[clean]) return AR_TO_FR[clean];
    if (/^[A-Za-z\u00C0-\u00FF]/.test(clean)) {
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    }
    return clean;
  } else {
    if (FR_TO_AR[lower]) return FR_TO_AR[lower];
    return clean;
  }
}

/**
 * Formats a quantity with its unit of measure in the selected language.
 */
export function formatQuantityWithUnit(quantity, unit, lang = 'ar') {
  const num = Number(quantity);
  const formattedNum = Number.isFinite(num) ? Math.abs(num) : (quantity ?? '');
  if (formattedNum === '' || formattedNum === null || formattedNum === undefined) return '—';
  if (!unit) return String(formattedNum);

  const isFr = lang === 'fr';
  const unitLabel = getUnitDisplayName(unit, lang);
  if (!unitLabel) return String(formattedNum);

  if (isFr) {
    if (typeof formattedNum === 'number' && formattedNum > 1) {
      const lower = unitLabel.toLowerCase();
      if (lower.endsWith('s') || lower.endsWith('x')) {
        return `${formattedNum} ${unitLabel}`;
      }
      if (lower === 'boîte' || lower === 'boite') {
        return `${formattedNum} Boîtes`;
      }
      if (lower === 'rouleau') {
        return `${formattedNum} Rouleaux`;
      }
      return `${formattedNum} ${unitLabel}s`;
    }
    return `${formattedNum} ${unitLabel}`;
  }

  return `${formattedNum} ${unitLabel}`;
}

export { EQUIPMENT_FAMILIES, CONSUMABLE_FAMILIES };

// Map codes to family definitions
const EQ_CODE_MAP = new Map(COMPREHENSIVE_EQUIPMENT_CATEGORIES.map(c => [c.code, c]));
const CS_CODE_MAP = new Map(COMPREHENSIVE_CONSUMABLE_CATEGORIES.map(c => [c.code, c]));

/**
 * Returns the family metadata for a category (code or category object).
 */
export function getCategoryFamily(category, lang = 'ar', isConsumable = null) {
  if (!category) return null;
  const isFr = lang === 'fr';
  const code = typeof category === 'string' ? category.toUpperCase() : String(category.code || '').toUpperCase();

  // If category object already has family details
  if (typeof category === 'object') {
    if (category.family_key) {
      return {
        key: category.family_key,
        label: isFr ? (category.family_fr || category.family_ar) : (category.family_ar || category.family_fr),
        icon: category.family_icon || '📁',
      };
    }
  }

  // Lookup in pre-defined catalogs
  let master = null;
  if (isConsumable === true) {
    master = CS_CODE_MAP.get(code);
  } else if (isConsumable === false) {
    master = EQ_CODE_MAP.get(code);
  } else {
    master = EQ_CODE_MAP.get(code) || CS_CODE_MAP.get(code);
  }

  if (master) {
    return {
      key: master.family_key,
      label: isFr ? master.family_fr : master.family_ar,
      icon: master.family_icon || '📁',
    };
  }

  return {
    key: 'other',
    label: isFr ? 'Autres catégories' : 'أصناف وتجهيزات أخرى',
    icon: '📦',
  };
}

/**
 * Groups a flat array of categories into structured families with bilingual labels and icons.
 * Returns an array of:
 * {
 *   family_key: string,
 *   family_label: string,
 *   icon: string,
 *   order: number,
 *   categories: Array<category>
 * }
 */
export function groupCategoriesByFamily(categories = [], lang = 'ar', isConsumable = null) {
  if (!Array.isArray(categories) || categories.length === 0) return [];
  const isFr = lang === 'fr';

  const groupMap = new Map();
  // Determine if categories are mainly consumables
  const looksLikeConsumable = isConsumable !== null 
    ? isConsumable 
    : categories.some(c => CS_CODE_MAP.has(String(c.code || '').toUpperCase()) && !EQ_CODE_MAP.has(String(c.code || '').toUpperCase()));

  const familyDefs = looksLikeConsumable ? CONSUMABLE_FAMILIES : EQUIPMENT_FAMILIES;
  familyDefs.forEach((f, idx) => {
    groupMap.set(f.key, {
      family_key: f.key,
      family_label: isFr ? f.label_fr : f.label_ar,
      icon: f.icon || '📁',
      order: idx + 1,
      categories: [],
    });
  });

  for (const cat of categories) {
    const family = getCategoryFamily(cat, lang, looksLikeConsumable);
    const key = family?.key || 'other';
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        family_key: key,
        family_label: family?.label || (isFr ? 'Autres' : 'أخرى'),
        icon: family?.icon || '📁',
        order: 900,
        categories: [],
      });
    }
    groupMap.get(key).categories.push(cat);
  }

  // Filter out empty groups and sort by order
  return Array.from(groupMap.values())
    .filter(g => g.categories.length > 0)
    .sort((a, b) => a.order - b.order);
}

