# GEMI — منظومة تسيير العتاد والتجهيزات الإعلامية
**Gestion des Équipements et Matériels Informatiques — تطبيق واب عصري (Next.js)**

منظومة واب حديثة ومحلية بالكامل، مخصصة لإدارة العتاد والأصول غير المستهلكة، ومطابقة لقواعد المحاسبة المادية العسكرية وفق **التعليمة 75300** (سندات C11، C12، C7 ودفتر اليومية C13).

---

## 🌟 أبرز مميزات المنظومة العصرية

1. **تقنيات الويب الحديثة (Next.js App Router):**
   - واجهة مستخدم متجاورة وعصرية مبنية بـ Next.js 16، React 19، Tailwind CSS، وأيقونات Lucide.
   - دعم كامل للغة العربية واتجاه اليمين إلى اليسار (RTL) مع خطوط **Cairo** مدمجة ومحفوظة محلياً 100% دون الحاجة للإنترنت.
   - قاعدة بيانات محلية فائقة السرعة بـ **Better-SQLite3** تعمل بنمط WAL لحماية البيانات والعمليات المتزامنة.

2. **إدارة الإعدادات والمرجعيات من صفحة مركزية (`/settings`):**
   - **المؤسسة والمصلحة:** تعديل اسم المؤسسة، الوحدة الرئيسية، المصلحة المسيرة للعتاد، ومسار النسخ الاحتياطي.
   - **الهيكل الإداري:** إضافة وتعديل وحذف الوحدات والمصالح الإدارية وتحديد الصلاحية المحاسبية.
   - **المخازن والمستودعات:** تسيير المخازن المركزية والفرعية وربطها بالوحدات.
   - **أماكن التخزين والرفوف:** تحديد مواقع التخزين والمكاتب الدقيقة للعتاد.
   - **أصناف العتاد:** تصنيف التجهيزات (حواسيب، خوادم، طابعات، شبكات، مغذيات طاقة...) مع إلزامية رقم الجرد والرقم التسلسلي.
   - **النسخ الاحتياطي:** إنشاء نسخ احتياطية فورية لقاعدة البيانات بضغطة زر واحدة.

3. **الأمان وحساب المسؤول الأولي:**
- الحساب الأولي للمسؤول: `admin` بكلمة مرور فارغة عند أول تشغيل محلي فقط. يجب تعيين كلمة مرور جديدة قبل فتح الوصول عبر الشبكة.
   - **إلزامية تغيير كلمة السر عند أول ولوج:** لا تسمح واجهات العمل للحساب الأولي بالوصول قبل تعيين كلمة مرور جديدة.
   - تشفير كلمات المرور بأحدث معايير التشفير الآمنة **Scrypt**، مع جلسات موثقة ومحمية بـ HMAC-SHA256.

4. **قواعد المحاسبة المادية (التعليمة 75300):**
   - **سند C11 (دخول خارجي):** تسجيل دخول العتاد من خارج المؤسسة، وقيده تلقائياً في بطاقة C1 مع **إدراج إلزامي في دفتر اليومية C13**.
   - **سند C12 (توزيع داخلي):** نقل العتاد بين المصالح والوحدات، وتحديث بطاقات الحيازة U1 وسجل C1 **دون قيد في C13** لأن موجودات الوحدة لا تتغير.
   - **سند C7 (إيداع في التصليح):** توثيق خروج العتاد للصيانة وتبرير الغياب المؤقت، وتوثيق بطاقات التدخل الفني وقطع الغيار ثم استرجاعه إلى الجاهزية.
   - **سند C8 (محضر وصرف نهائي):** شطب العتاد التالف أو المتقادم نهائياً من بطاقة C1 وقيده في خانة الخروج بدفتر اليومية C13 بموجب محضر لجنة المعاينة.
   - **دفتر اليومية C13:** سجل رقمي رسمي للحركات الخارجية (C11 دخول / C8 خروج) قابل للبحث والطباعة والتصدير.
   - **بطاقة الحيازة والعهدة U1 (Fiche de Détenteur):** توليد وطباعة بطاقات العهدة الرسمية المصلحية والفردية مع التعهد القانوني وخانات التوقيع.

5. **أدوات الاستغلال والرقابة الميدانية:**
   - **طباعة ملصقات الباركود والـ QR بالجملة:** تصدير وطباعة بطاقات الجرد المقننة على ورق A4 مقسم (3×8 أو 2×5) أو على طابعات الملصقات الحرارية Zebra.
   - **سجل الرقابة والتتبع (Audit Trail):** توثيق فوري لكافة العمليات، الحركات، وتعديل الإعدادات في تبويب مخصص للمسؤول بصفحة الإعدادات.
   - **سجل الصيانة وبطاقات التدخل:** أرشفة تاريخ الأعطال والإصلاحات لكل تجهيز ببطاقة C1.
   - **تصدير واستيراد Excel:** تصدير فوري لبيانات الجرد وسجل C13 واستيراد جماعي مرن.

---

## 🚀 التشغيل والتطوير

### Installation sur 2 ou 3 PC (réseau local)

L’installateur Windows demande le rôle du poste. Choisissez **PC administrateur** sur le seul PC qui héberge GEMI, puis **Poste utilisateur** sur les autres PC. Sur ces derniers, indiquez l’adresse IP ou le nom du PC administrateur et le même port. Le port proposé est `37653`.

1. Installez GEMI sur le PC administrateur. À la première ouverture, la page de connexion indique de saisir `admin` et de laisser le mot de passe vide. Définissez ensuite un mot de passe administrateur.
2. Dans **Administration > Utilisateurs**, créez les comptes des utilisateurs et attribuez à chacun un rôle, qui détermine ses autorisations. Relancez le raccourci GEMI pour ouvrir l’accès réseau. Gardez ce PC allumé avec une adresse IP stable et un réseau Windows **Privé** ou **Domaine** ; l’installateur crée la règle de pare-feu correspondante.
3. Installez les postes utilisateurs en mode client, avec l’adresse et le port du PC administrateur. L’installation cliente vérifie que ce PC est accessible, que le mot de passe administrateur est défini et qu’au moins un compte utilisateur actif existe. Le raccourci ouvre `http://<adresse-du-PC-admin>:37653`. Aucun fichier de base de données n’est installé ou créé sur un poste client.

Le mode **SQL Server** se configure sur le PC administrateur dans *Paramètres > SQL Server & synchronisation*. GEMI garde sa base de travail sur ce PC et la synchronise avec SQL Server ; les postes utilisateurs accèdent à GEMI sur le PC administrateur et voient immédiatement la même base. Cette fonction est une synchronisation, pas une connexion SQL Server directe depuis chaque poste.

Lors d’une réinstallation sur le PC administrateur, l’installateur propose de **conserver la base et les sauvegardes existantes** (option recommandée et sélectionnée par défaut) ou de **tout supprimer et repartir avec une base neuve**. La suppression efface, pour chaque profil Windows, la base, les pièces jointes, les sauvegardes, les comptes et la configuration, y compris les réglages SQL Server locaux. Elle nécessite une confirmation supplémentaire dans l’installateur. Exportez les données avant de choisir cette option.

### المتطلبات
- **Node.js**: v20+ أو v24+
- النظام لا يتطلب أي اتصال بالإنترنت أثناء التشغيل (أوفلاين بالكامل).

### الأوامر الأساسية

```powershell
# إنشاء أو تحديث أيقونة سطح المكتب الذكية
npm run desktop-icon

# تشغيل خادم التطوير (المنفذ الافتراضي 3005)
npm run dev

# بناء النسخة الإنتاجية
npm run build

# تشغيل النسخة الإنتاجية (http://localhost:3005)
npm run start

# نسخة احتياطية متسقة مع SQLite WAL
npm run backup:daily

# جدولة نسخة يومية الساعة 18:00 بتوقيت الجهاز
npm run backup:schedule

# استرجاع نسخة بعد إيقاف التطبيق
npm run db:restore -- "C:\path\to\backup.db"

# تغذية قاعدة البيانات ببيانات تجريبية واقعية
npm run db:seed
```

يتحقق الاسترجاع من سلامة ملف النسخة، ويُنشئ نسخة سلامة وملف تراجع من القاعدة الحالية قبل الاستبدال. أعد تشغيل التطبيق بعد اكتماله. لا تستخدمه أثناء تشغيل الخادم.

> 💡 **أيقونة سطح المكتب (Desktop Shortcut):**
> تم تجهيز اختصار **`GEMI.lnk`** على سطح المكتب ليعمل كمشغّل ذكي (Smart Launcher):
> - يتحقق تلقائياً إذا كان التطبيق يعمل مسبقاً ويفتحه في المتصفح فوراً.
> - يكتشف أي تعديلات برمجية جديدة في كود المصدر (`src/`) ويقوم بإعادة بنائه (`build`) تلقائياً لضمان تشغيل **أحدث نسخة دائماً** دون الحاجة لكتابة أي أمر.
> - يعمل في الخلفية بهدوء ويفتح المتصفح الافتراضي مباشرة على `http://localhost:3005`.

التطبيق يفتح مباشرة عبر المتصفح على العنوان:
👉 **`http://localhost:3005`**

---

## 🗄️ هيكل المشروع

```text
├── src/
│   ├── app/                    # مسارات وصفحات Next.js (App Router)
│   │   ├── api/                # واجهات البرمجة الخلفية (Auth, Settings, Equipment, Documents, C13)
│   │   ├── equipment/          # صفحة جرد العتاد والتجهيزات
│   │   ├── documents/          # صفحة السندات المحاسبية (C11, C12, C7)
│   │   ├── journal-c13/        # صفحة دفتر اليومية C13
│   │   ├── settings/           # صفحة الإعدادات الشاملة (المؤسسة، المصلحة، الهيكل، الأمان)
│   │   ├── login/              # صفحة تسجيل الدخول الآمن
│   │   ├── layout.jsx          # القالب العام والشريط العلوي
│   │   └── page.jsx            # لوحة التحكم الرئيسية (Dashboard)
│   ├── components/             # المكونات المشتركة وشريط التنقل
│   └── lib/                    # وحدة قاعدة البيانات (db.js) ونظام التوثيق والأمان (auth.js)
├── public/
│   └── fonts/                  # الخطوط المحلية (Cairo) غير المعتمدة على الإنترنت
├── scripts/                    # سكربتات التغذية التجريبية واختبار سير العمل
├── docs/                       # وثائق القواعد المحاسبية والتحليل الفني
├── dotnet/                     # الكود التاريخي المرجعي لنسخة .NET / WPF السابقة
├── gemi.db                     # قاعدة بيانات SQLite المحلية
└── package.json
```
