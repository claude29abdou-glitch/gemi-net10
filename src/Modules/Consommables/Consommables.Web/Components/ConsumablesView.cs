using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedUI.Formatting;

namespace GEMI.Modules.Consommables.Web.Components;

/// <summary>Libellés et mises en forme de la page Consommables (objet « labels » de app/consumables/page.jsx).</summary>
public static class ConsumablesView
{
    private static readonly Dictionary<string, string> Fr = new()
    {
        ["title"] = "Stock des consommables", ["subtitle"] = "Acquisitions, quantités, distribution C12 et rapports de consommation",
        ["newArticle"] = "Nouvel article", ["receipt"] = "Enregistrer une acquisition", ["articles"] = "Articles", ["totalStock"] = "Quantité en stock",
        ["lowStock"] = "Seuil atteint", ["search"] = "Rechercher par code ou désignation...", ["code"] = "Code", ["designation"] = "Désignation",
        ["category"] = "Catégorie", ["unit"] = "Unité de mesure", ["location"] = "Emplacement", ["allLocations"] = "Tous les emplacements",
        ["warehouse"] = "Magasin / Emplacement", ["stock"] = "Stock", ["minimum"] = "Stock minimum", ["acquired"] = "Acquis",
        ["distributed"] = "Distribué", ["actions"] = "Actions", ["receive"] = "Réceptionner", ["edit"] = "Modifier", ["noItems"] = "Aucun consommable enregistré.",
        ["reports"] = "Mouvements et rapports", ["year"] = "Année", ["allYears"] = "Toutes les années", ["position"] = "Position",
        ["jobPost"] = "Poste occupé", ["allJobPosts"] = "Tous les postes",
        ["allPositions"] = "Toutes les positions", ["person"] = "Bénéficiaire", ["allPeople"] = "Tous les bénéficiaires", ["c12"] = "N° C12 / référence",
        ["article"] = "Article", ["allArticles"] = "Tous les articles", ["export"] = "Exporter le rapport", ["date"] = "Date", ["movement"] = "Mouvement",
        ["quantity"] = "Quantité", ["reference"] = "Référence", ["beneficiary"] = "Bénéficiaire / poste", ["acquisition"] = "Acquisition",
        ["distribution"] = "Distribution C12", ["reconciliation"] = "Ajustement d’inventaire", ["noMovements"] = "Aucun mouvement selon les filtres.",
        ["save"] = "Enregistrer", ["cancel"] = "Annuler",
        ["createTitle"] = "Créer une fiche de consommable", ["editArticleTitle"] = "Modifier la fiche du consommable",
        ["receiveTitle"] = "Réception sur bon de commande", ["notes"] = "Observations",
        ["purchaseOrder"] = "N° bon de commande", ["supplier"] = "Fournisseur", ["invoice"] = "N° facture", ["receiptDate"] = "Date de réception",
        ["unitPrice"] = "Prix unitaire HT", ["vat"] = "TVA (%)", ["discount"] = "Remise (%)", ["totalHt"] = "Total HT après remise",
        ["totalTtc"] = "Total TTC", ["selectArticle"] = "Sélectionner un article", ["saving"] = "Enregistrement...",
        ["manageCategories"] = "Catégories", ["allCategories"] = "Toutes les catégories", ["selectCategory"] = "Sélectionner une catégorie",
        ["categoriesTitle"] = "Gestion des catégories de consommables", ["newCategory"] = "Nouvelle catégorie", ["editCategory"] = "Modifier la catégorie",
        ["categoryCode"] = "Code de la catégorie", ["categoryNameAr"] = "Désignation (Arabe)", ["categoryNameFr"] = "Désignation (Français)",
        ["categoryDescription"] = "Description & Détails", ["articlesCount"] = "Articles liés",
        ["automaticCode"] = "Généré automatiquement selon la catégorie",
        ["confirmDeleteCategory"] = "Êtes-vous sûr de vouloir supprimer cette catégorie ?",
        ["assignReceipts"] = "Compléter les bons de commande", ["assignReceiptTitle"] = "Affecter une réception existante",
        ["unassignedQuantity"] = "Quantité sans bon", ["noUnassigned"] = "Aucune réception à compléter",
        ["receiptRegister"] = "Registre des réceptions",
    };

    private static readonly Dictionary<string, string> Ar = new()
    {
        ["title"] = "مخزون المواد المستهلكة", ["subtitle"] = "تسيير الاقتناء والكميات والتوزيع عبر C12 وتقارير الاستهلاك",
        ["newArticle"] = "مادة جديدة", ["receipt"] = "تسجيل اقتناء", ["articles"] = "المواد", ["totalStock"] = "إجمالي الرصيد",
        ["lowStock"] = "بلغ الحد الأدنى", ["search"] = "البحث بالرمز أو التسمية...", ["code"] = "الرمز", ["designation"] = "التسمية",
        ["category"] = "الصنف", ["unit"] = "وحدة القياس", ["location"] = "مكان التواجد", ["allLocations"] = "جميع الأماكن",
        ["warehouse"] = "المخزن / مكان التواجد", ["stock"] = "الرصيد", ["minimum"] = "الحد الأدنى", ["acquired"] = "المقتنى",
        ["distributed"] = "الموزع", ["actions"] = "إجراءات", ["receive"] = "إدخال كمية", ["edit"] = "تعديل", ["noItems"] = "لا توجد مواد مستهلكة مسجلة.",
        ["reports"] = "الحركات والتقارير", ["year"] = "السنة", ["allYears"] = "كل السنوات", ["position"] = "الوضعية",
        ["jobPost"] = "المنصب المشغول", ["allJobPosts"] = "كل المناصب",
        ["allPositions"] = "كل الوضعيات", ["person"] = "المستفيد", ["allPeople"] = "كل المستفيدين", ["c12"] = "رقم C12 / المرجع",
        ["article"] = "المادة", ["allArticles"] = "كل المواد", ["export"] = "تصدير التقرير", ["date"] = "التاريخ", ["movement"] = "الحركة",
        ["quantity"] = "الكمية", ["reference"] = "المرجع", ["beneficiary"] = "المستفيد / المنصب", ["acquisition"] = "اقتناء",
        ["distribution"] = "توزيع C12", ["reconciliation"] = "تسوية جرد", ["noMovements"] = "لا توجد حركات وفق المرشحات.",
        ["save"] = "حفظ", ["cancel"] = "إلغاء",
        ["createTitle"] = "إنشاء بطاقة مادة مستهلكة", ["editArticleTitle"] = "تعديل بطاقة مادة مستهلكة",
        ["receiveTitle"] = "استلام بموجب طلب شراء", ["notes"] = "ملاحظات",
        ["purchaseOrder"] = "رقم طلب الشراء", ["supplier"] = "المورد", ["invoice"] = "رقم الفاتورة", ["receiptDate"] = "تاريخ الاستلام",
        ["unitPrice"] = "سعر الوحدة دون ضريبة", ["vat"] = "الضريبة TVA (%)", ["discount"] = "التخفيض (%)", ["totalHt"] = "المجموع دون ضريبة بعد التخفيض",
        ["totalTtc"] = "المجموع بكل الرسوم", ["selectArticle"] = "اختيار المادة", ["saving"] = "جاري الحفظ...",
        ["manageCategories"] = "أصناف المستهلكات", ["allCategories"] = "جميع الأصناف", ["selectCategory"] = "اختر الصنف",
        ["categoriesTitle"] = "إدارة وتخصيص أصناف المواد المستهلكة", ["newCategory"] = "إضافة صنف جديد", ["editCategory"] = "تعديل صنف المستهلكات",
        ["categoryCode"] = "رمز الصنف", ["categoryNameAr"] = "تسمية الصنف بالعربية", ["categoryNameFr"] = "تسمية الصنف بالفرنسية",
        ["categoryDescription"] = "الوصف وتفاصيل المحتوى", ["articlesCount"] = "المواد المرتبطة",
        ["automaticCode"] = "يُنشأ آليًا حسب الصنف",
        ["confirmDeleteCategory"] = "هل أنت متأكد من رغبتك في حذف هذا الصنف؟",
        ["assignReceipts"] = "تحيين وصولات المخزون", ["assignReceiptTitle"] = "ربط وصل مخزون بسند طلب",
        ["unassignedQuantity"] = "الكمية دون سند", ["noUnassigned"] = "لا توجد وصولات تحتاج إلى تحيين",
        ["receiptRegister"] = "سجل وصولات المستهلكات",
    };

    public static string Label(string language, string key) =>
        (language == "ar" ? Ar : Fr).TryGetValue(key, out var value) ? value : key;

    public static string MovementLabel(string movementType, string language) => movementType switch
    {
        "ADJUSTMENT" => Label(language, "reconciliation"),
        "DISTRIBUTION" => Label(language, "distribution"),
        _ => Label(language, "acquisition"),
    };

    public static string MovementBadgeClass(string movementType) => movementType switch
    {
        "ADJUSTMENT" => "bg-violet-100 text-violet-800",
        "DISTRIBUTION" => "bg-blue-100 text-blue-800",
        _ => "bg-emerald-100 text-emerald-800",
    };

    /// <summary>Bénéficiaire d'un mouvement : formatPersonName({ last_name: personnel_name, full_name_ar }).</summary>
    public static string Beneficiary(ConsumableMovementRow movement, string language) =>
        PeopleAndUnits.PersonName(movement.PersonnelName, null, movement.PersonnelNameAr, language);

    /// <summary>Trois premières caractéristiques renseignées, « libellé: valeur unité · … ».</summary>
    public static string MetadataSummary(ConsumableArticle item, string language)
    {
        var metadata = EquipmentCatalog.ParseJsonObject(item.MetadataJson);
        var fields = EquipmentCatalog.MetadataFieldsFor(item.CategoryCode, item.CategoryMetadataSchema, consumable: true);
        return string.Join(" · ", fields
            .Where(field => metadata.TryGetPropertyValue(field.Key, out var node) && node is not null && EquipmentCatalog.MetadataText(node) != "")
            .Take(3)
            .Select(field =>
            {
                var label = language == "ar" ? field.LabelAr : field.LabelFr;
                var value = EquipmentCatalog.MetadataText(metadata[field.Key]);
                return $"{label}: {value}{(string.IsNullOrEmpty(field.Unit) ? "" : $" {field.Unit}")}";
            }));
    }

    public static (string[] Headers, List<IReadOnlyList<object?>> Rows) ReportRows(IReadOnlyList<ConsumableMovementRow> movements, string language)
    {
        string L(string key) => Label(language, key);
        var headers = new[]
        {
            L("date"), L("code"), L("designation"), L("movement"), L("location"), L("quantity"), L("unit"), L("reference"), L("beneficiary"), L("position"),
        };
        var rows = movements.Select(m => (IReadOnlyList<object?>)new object?[]
        {
            DateFormat.DateTimeText(m.OccurredAt),
            m.Code,
            m.Designation,
            MovementLabel(m.MovementType, language),
            EquipmentCatalog.WarehouseDisplayName(
                string.IsNullOrEmpty(m.LocationName) ? (m.MovementType == "DISTRIBUTION" ? "موزع" : "المخزن 2") : m.LocationName, language),
            Math.Abs(m.Quantity),
            PeopleAndUnits.UnitName(m.UnitOfMeasure, language),
            DocumentDisplay.FormatNumber(First(m.DocumentNumber, m.ReferenceNumber) ?? ""),
            Beneficiary(m, language),
            language == "ar" ? First(m.PositionLabelAr, m.PositionLabelFr) ?? "" : First(m.PositionLabelFr, m.PositionLabelAr) ?? "",
        }).ToList();
        return (headers, rows);
    }

    /// <summary>templateRows de ConsumablesImportModal.jsx.</summary>
    public static (string[] Headers, List<object[]> Rows) ImportTemplate()
    {
        string[] headers = ["رمز المادة", "التسمية", "رمز الصنف", "وحدة القياس", "الكمية الأولية", "الحد الأدنى للتنبيه", "ملاحظات"];
        List<object[]> rows =
        [
            ["TON-HP-85A", "خرطوشة حبر أسود HP LaserJet CE285A", "TONER", "Unité", 15, 3, "متوافق مع طابعات HP P1102 / M1212"],
            ["PAP-A4-80G", "حزمة ورق طباعة A4 80g أبيض (500 ورقة)", "PAPER", "Rame", 50, 10, "ماركة Double A"],
            ["CAB-RJ45-3M", "كابل شبكة إيثرنت RJ45 Cat6 بطول 3 أمتار", "CABLES", "Unité", 30, 5, "كوابل توصيل مكاتب"],
        ];
        return (headers, rows);
    }

    public static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
