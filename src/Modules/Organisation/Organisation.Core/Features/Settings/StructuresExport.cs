using System.IO.Compression;
using System.Security;
using System.Text;
using ClosedXML.Excel;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

/// <summary>
/// Exports de l'onglet Structures (ex-lib/structures-export.js, généré côté navigateur avec exceljs/jszip) :
/// liste des structures et du personnel (Excel, 3 feuilles), document Word, modèle vierge d'importation.
/// </summary>
public static class StructuresExport
{
    public const string XlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    public const string DocxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    private static string Date(string? value) =>
        DateTime.TryParse(value, out var d) ? d.ToString("dd-MM-yyyy") : value ?? "";

    private static void StyleSheet(IXLWorksheet sheet, int columnCount, bool isAr)
    {
        var header = sheet.Row(1);
        header.Style.Font.Bold = true;
        header.Style.Font.FontColor = XLColor.White;
        header.Style.Font.FontSize = 11;
        header.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
        header.Style.Alignment.Horizontal = isAr ? XLAlignmentHorizontalValues.Right : XLAlignmentHorizontalValues.Left;
        header.Style.Alignment.WrapText = true;
        sheet.Range(1, 1, 1, columnCount).Style.Fill.BackgroundColor = XLColor.FromHtml("#0F766E");
        sheet.SheetView.FreezeRows(1);
        sheet.RightToLeft = isAr;
        if (columnCount > 0) sheet.Range(1, 1, Math.Max(1, sheet.LastRowUsed()?.RowNumber() ?? 1), columnCount).SetAutoFilter();
        for (var c = 1; c <= columnCount; c++)
        {
            var max = sheet.Column(c).CellsUsed().Select(cell => cell.GetFormattedString().Length).DefaultIfEmpty(0).Max();
            sheet.Column(c).Width = Math.Min(50, Math.Max(12, max + 3));
        }
    }

    private static void AddRow(IXLWorksheet sheet, int row, IReadOnlyList<object?> values)
    {
        for (var i = 0; i < values.Count; i++)
        {
            sheet.Cell(row, i + 1).Value = values[i] switch
            {
                int n => n,
                null => "",
                var v => v.ToString(),
            };
        }
    }

    private static byte[] Save(XLWorkbook workbook)
    {
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }

    public static byte[] StructuresAndPersonnelExcel(IReadOnlyList<StructureRow> structures, IReadOnlyList<PersonRow> personnel, bool isAr)
    {
        using var workbook = new XLWorkbook();

        // 1. Structures et services
        var ws1 = workbook.AddWorksheet(isAr ? "الهياكل والمصالح" : "Structures_Services");
        string[] structHeaders = isAr
            ? ["رمز الهيكل / المصلحة", "التسمية بالعربية", "التسمية بالفرنسية", "الهيكل الأعلى المباشر", "المسؤول / رئيس المصلحة", "رتبة المسؤول", "عدد الأفراد", "العتاد المسجل", "جهة محاسبية", "الحالة"]
            : ["Code Structure", "Désignation (Arabe)", "Désignation (Français)", "Structure Parente", "Responsable / Chef de service", "Grade du Responsable", "Effectif (Personnel)", "Matériels rattachés", "Entité Comptable", "Statut"];
        AddRow(ws1, 1, structHeaders);
        var byId = structures.ToDictionary(s => s.Id);
        var r = 2;
        foreach (var s in structures)
        {
            var parent = s.ParentId is not null ? byId.GetValueOrDefault(s.ParentId) : null;
            var parentLabel = parent is not null
                ? (isAr ? Or(parent.NameAr, parent.Name) : Or(parent.NameFr, parent.Name))
                : (isAr ? "— (مستوى أول)" : "— (Niveau 1)");
            var responsible = isAr
                ? Or(s.ResponsiblePersonNameAr, s.ResponsiblePersonName, "—")
                : Or(s.ResponsiblePersonName, s.ResponsiblePersonNameAr, "—");
            AddRow(ws1, r++, [
                s.Code, Or(s.NameAr, s.Name), s.NameFr ?? "", parentLabel, responsible, Or(s.ResponsibleRankAr, "—"),
                s.PersonnelCount, s.EquipmentCount,
                s.IsAccountingEntity ? (isAr ? "نعم" : "Oui") : (isAr ? "لا" : "Non"),
                s.IsActive ? (isAr ? "نشط" : "Actif") : (isAr ? "مؤرشف" : "Archivé"),
            ]);
        }
        StyleSheet(ws1, structHeaders.Length, isAr);

        // 2. Personnel
        var ws2 = workbook.AddWorksheet(isAr ? "قائمة الأفراد" : "Personnel_Effectifs");
        string[] persHeaders = isAr
            ? ["رقم القيد / المعرف", "الاسم واللقب بالعربية", "اللقب بالفرنسية", "الاسم بالفرنسية", "الرتبة العسكرية", "رمز المصلحة", "المصلحة التابع لها", "المنصب / الوظيفة", "الوضعية الإدارية", "رئيس المصلحة", "تاريخ التعيين", "العتاد بالعهدة", "الحالة"]
            : ["Matricule", "Nom & Prénom (Arabe)", "Nom (Français)", "Prénom (Français)", "Grade", "Code Structure", "Structure d’affectation", "Poste / Fonction", "Position Administrative", "Chef de service", "Date d’affectation", "Matériels en dotation", "Statut"];
        AddRow(ws2, 1, persHeaders);
        r = 2;
        foreach (var p in personnel)
        {
            AddRow(ws2, r++, [
                p.Matricule, p.FullNameAr ?? "", p.LastName, p.FirstName,
                isAr ? Or(p.RankLabelAr, p.RankTitle, "—") : Or(p.RankLabelFr, p.RankTitle, "—"),
                p.StructureCode ?? "",
                isAr ? Or(p.StructureNameAr, "—") : Or(p.StructureNameFr, "—"),
                isAr ? Or(p.JobPostLabelAr, "—") : Or(p.JobPostLabelFr, "—"),
                isAr ? Or(p.PositionLabelAr, "—") : Or(p.PositionLabelFr, "—"),
                p.IsUnitHead ? (isAr ? "نعم (رئيس المصلحة)" : "Oui (Chef de service)") : (isAr ? "لا" : "Non"),
                Date(p.AssignmentDate), p.EquipmentCount,
                p.Status == "ACTIVE" ? (isAr ? "في الخدمة" : "Actif") : (isAr ? "مؤرشف" : "Inactif"),
            ]);
        }
        StyleSheet(ws2, persHeaders.Length, isAr);

        // 3. Synthèse : chaque structure avec son personnel
        var ws3 = workbook.AddWorksheet(isAr ? "كشف تركيبي للمصالح والأفراد" : "Synthese_Structures_Personnel");
        string[] synthHeaders = isAr
            ? ["رمز الهيكل", "المصلحة / الهيكل التنظيمي", "رقم القيد", "الرتبة العسكرية", "الاسم واللقب", "الوظيفة / المنصب", "الصفة في المصلحة", "تاريخ التعيين"]
            : ["Code Structure", "Structure / Service", "Matricule", "Grade", "Nom & Prénom", "Fonction / Poste", "Rôle dans la structure", "Date d’affectation"];
        AddRow(ws3, 1, synthHeaders);
        var byStructure = personnel.GroupBy(p => p.OrganizationalUnitId ?? "none").ToDictionary(g => g.Key, g => g.ToList());
        r = 2;
        foreach (var s in structures)
        {
            var name = isAr ? Or(s.NameAr, s.Name) : Or(s.NameFr, s.Name);
            var assigned = byStructure.GetValueOrDefault(s.Id) ?? [];
            if (assigned.Count == 0)
            {
                AddRow(ws3, r++, [s.Code, name, "—", "—", isAr ? "(لا يوجد أفراد معينون حالياً)" : "(Aucun personnel affecté)", "—", "—", "—"]);
                continue;
            }
            foreach (var p in assigned)
            {
                AddRow(ws3, r++, [
                    s.Code, name, p.Matricule,
                    isAr ? Or(p.RankLabelAr, p.RankTitle, "—") : Or(p.RankLabelFr, p.RankTitle, "—"),
                    isAr ? Or(p.FullNameAr, $"{p.LastName} {p.FirstName}") : $"{p.LastName.ToUpperInvariant()} {p.FirstName}",
                    isAr ? Or(p.JobPostLabelAr, "—") : Or(p.JobPostLabelFr, "—"),
                    p.IsUnitHead ? (isAr ? "⭐ رئيس المصلحة" : "⭐ Chef de service") : (isAr ? "عنصر / فرد" : "Agent"),
                    Date(p.AssignmentDate),
                ]);
            }
        }
        StyleSheet(ws3, synthHeaders.Length, isAr);
        return Save(workbook);
    }

    public static byte[] TemplateExcel(bool isAr)
    {
        using var workbook = new XLWorkbook();
        var wsStruct = workbook.AddWorksheet(isAr ? "نموذج_إدخال_المصالح" : "Modele_Structures");
        string[] structHeaders = isAr
            ? ["رمز_المصلحة*", "التسمية_بالعربية*", "التسمية_بالفرنسية*", "رمز_المصلحة_الأعلى", "جهة_محاسبية_نعم_لا", "ملاحظات_ووصف"]
            : ["Code_Structure*", "Nom_Arabe*", "Nom_Francais*", "Code_Structure_Parente", "Entite_Comptable_Oui_Non", "Observations"];
        AddRow(wsStruct, 1, structHeaders);
        string[][] structSamples = isAr
            ?
            [
                ["DIR-INFRA", "مديرية البنية التحتية والأنظمة", "Direction des Infrastructures & Systèmes", "", "نعم", "مديرية مركزية (مستوى 1)"],
                ["SRV-RESEAUX", "مصلحة الشبكات والاتصالات السلكية", "Service Réseaux & Télécommunications", "DIR-INFRA", "لا", "مصلحة تابعة لمديرية البنية التحتية"],
                ["SRV-DEV", "مصلحة تطوير البرمجيات والأنظمة", "Service Développement Logiciel", "DIR-INFRA", "لا", "مصلحة البرمجة والتطوير"],
                ["BUR-MAINT", "مكتب الصيانة والدعم التقني", "Bureau Maintenance & Support", "SRV-RESEAUX", "لا", "مكتب صيانة العتاد"],
            ]
            :
            [
                ["DIR-INFRA", "مديرية البنية التحتية والأنظمة", "Direction des Infrastructures & Systèmes", "", "Oui", "Direction principale"],
                ["SRV-RESEAUX", "مصلحة الشبكات والاتصالات السلكية", "Service Réseaux & Télécommunications", "DIR-INFRA", "Non", "Rattaché à DIR-INFRA"],
                ["SRV-DEV", "مصلحة تطوير البرمجيات والأنظمة", "Service Développement Logiciel", "DIR-INFRA", "Non", "Rattaché à DIR-INFRA"],
                ["BUR-MAINT", "مكتب الصيانة والدعم التقني", "Bureau Maintenance & Support", "SRV-RESEAUX", "Non", "Rattaché à SRV-RESEAUX"],
            ];
        for (var i = 0; i < structSamples.Length; i++) AddRow(wsStruct, i + 2, structSamples[i]);
        StyleSheet(wsStruct, structHeaders.Length, isAr);

        var wsPers = workbook.AddWorksheet(isAr ? "نموذج_إدخال_الأفراد" : "Modele_Personnel");
        string[] persHeaders = isAr
            ? ["رقم_القيد*", "الاسم_واللقب_بالعربية*", "اللقب_بالفرنسية*", "الاسم_بالفرنسية*", "الرتبة_العسكرية*", "رمز_المصلحة_التابعة*", "الوظيفة_المنصب", "رئيس_مصلحة_نعم_لا", "تاريخ_التعيين_YYYY-MM-DD"]
            : ["Matricule*", "Nom_Prenom_Arabe*", "Nom_Francais*", "Prenom_Francais*", "Grade_Militaire*", "Code_Structure*", "Poste_Fonction", "Chef_Service_Oui_Non", "Date_Affectation_YYYY-MM-DD"];
        AddRow(wsPers, 1, persHeaders);
        string[][] persSamples = isAr
            ?
            [
                ["102948", "قودة محمد أمين", "KOUDA", "Mohamed Amine", "مقدم", "DIR-INFRA", "مدير البنية التحتية", "نعم", "2024-01-15"],
                ["103552", "بوشارب نبيل", "BOUCHAREB", "Nabil", "رائد", "SRV-RESEAUX", "رئيس مصلحة الشبكات", "نعم", "2024-03-01"],
                ["104889", "سعيدي كريم", "SAIDI", "Karim", "نقيب", "SRV-DEV", "مهندس برمجيات أول", "لا", "2024-05-10"],
                ["105120", "منصوري عبد النور", "MANSOURI", "Abdennour", "مساعد أول", "BUR-MAINT", "تقني صيانة وتصليح عتاد", "لا", "2024-06-01"],
            ]
            :
            [
                ["102948", "قودة محمد أمين", "KOUDA", "Mohamed Amine", "Lieutenant-colonel", "DIR-INFRA", "Directeur Infrastructures", "Oui", "2024-01-15"],
                ["103552", "بوشارب نبيل", "BOUCHAREB", "Nabil", "Commandant", "SRV-RESEAUX", "Chef Service Réseaux", "Oui", "2024-03-01"],
                ["104889", "سعيدي كريم", "SAIDI", "Karim", "Capitaine", "SRV-DEV", "Ingénieur Développeur", "Non", "2024-05-10"],
                ["105120", "منصوري عبد النور", "MANSOURI", "Abdennour", "Adjudant-chef", "BUR-MAINT", "Technicien Maintenance", "Non", "2024-06-01"],
            ];
        for (var i = 0; i < persSamples.Length; i++) AddRow(wsPers, i + 2, persSamples[i]);
        StyleSheet(wsPers, persHeaders.Length, isAr);

        var wsGuide = workbook.AddWorksheet(isAr ? "دليل_التعليمات" : "Instructions_Guide");
        string[] guide = isAr
            ?
            [
                "دليل تعبئة واستخدام نموذج الهياكل والمصالح والأفراد", "",
                "1. رمز المصلحة يجب أن يكون فريداً بالأحرف اللاتينية الكبيرة مثل DIR-INFRA أو SRV-LOG.",
                "2. لربط مصلحة فرعية بمصلحة رئيسية، ضع رمز المصلحة الرئيسية في عمود (رمز_المصلحة_الأعلى).",
                "3. في عمود (جهة_محاسبية)، حدد \"نعم\" إذا كانت المصلحة تحتفظ بسجلات عتاد ووثائق C11/C12 مستقلة.",
                "4. في صفحة الأفراد، رقم القيد (Matricule) يجب أن يكون فريداً لكل فرد.",
                "5. عمود (رمز_المصلحة_التابعة) يجب أن يطابق تماماً رمز إحدى المصالح المعرفة في الورقة الأولى.",
                "6. عمود (رئيس_مصلحة)، حدد \"نعم\" إذا كان الفرد هو المسؤول المعين رسمياً على رأس المصلحة.",
                "7. التاريخ يكون بالصيغة القياسية YYYY-MM-DD (مثال: 2024-05-15).",
            ]
            :
            [
                "Guide de remplissage du modèle Structures et Personnel", "",
                "1. Le code de chaque structure doit être unique en majuscules (ex: DIR-INFRA, SRV-LOG).",
                "2. Pour rattacher un sous-service à un service parent, renseignez le code parent dans la colonne dédiée.",
                "3. Dans la colonne Entité Comptable, indiquez Oui si la structure gère des inventaires et pièces C11/C12.",
                "4. Dans la feuille Personnel, le Matricule doit être unique pour chaque agent.",
                "5. Le Code Structure doit correspondre exactement à un code défini dans la feuille des structures.",
                "6. Indiquez Oui dans Chef de service si l’agent est le responsable officiel de la structure.",
                "7. La date d’affectation doit respecter le format standard AAAA-MM-JJ (ex: 2024-05-15).",
            ];
        for (var i = 0; i < guide.Length; i++) wsGuide.Cell(i + 1, 1).Value = guide[i];
        wsGuide.Cell(1, 1).Style.Font.Bold = true;
        wsGuide.Cell(1, 1).Style.Font.FontColor = XLColor.FromHtml("#0F766E");
        wsGuide.Cell(1, 1).Style.Font.FontSize = 14;
        wsGuide.Column(1).Width = 90;
        return Save(workbook);
    }

    /// <summary>Document Word minimal (même XML que la version React, sans bibliothèque).</summary>
    public static byte[] StructuresWord(IReadOnlyList<StructureRow> structures, bool isAr)
    {
        static string X(string? s) => SecurityElement.Escape(s ?? "") ?? "";
        var title = isAr
            ? "الجمهورية الجزائرية الديمقراطية الشعبية — وزارة الدفاع الوطني\nكشف الهيكل التنظيمي، المصالح وقائمة الأفراد"
            : "RÉPUBLIQUE ALGÉRIENNE DÉMOCRATIQUE ET POPULAIRE — MINISTÈRE DE LA DÉFENSE NATIONALE\nÉtat de l’Organigramme des Structures et du Personnel";
        string[] headers = isAr
            ? ["رمز الهيكل", "التسمية بالعربية", "التسمية بالفرنسية", "المسؤول / رئيس المصلحة", "الرتبة", "الأفراد"]
            : ["Code", "Désignation (Arabe)", "Désignation (Français)", "Responsable", "Grade", "Effectif"];

        var table = new StringBuilder("<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:left w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:right w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"0F766E\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CBD5E1\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CBD5E1\"/></w:tblBorders></w:tblPr>");
        table.Append("<w:tr><w:trPr><w:tblHeader/></w:trPr>");
        foreach (var h in headers)
        {
            table.Append($"<w:tc><w:tcPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"0F766E\"/></w:tcPr><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val=\"FFFFFF\"/><w:sz w:val=\"20\"/></w:rPr><w:t>{X(h)}</w:t></w:r></w:p></w:tc>");
        }
        table.Append("</w:tr>");
        foreach (var s in structures)
        {
            string[] values = [s.Code, Or(s.NameAr, s.Name), s.NameFr ?? "", Or(s.ResponsiblePersonNameAr, s.ResponsiblePersonName, "—"), Or(s.ResponsibleRankAr, "—"), s.PersonnelCount.ToString()];
            table.Append("<w:tr>");
            foreach (var v in values)
            {
                table.Append($"<w:tc><w:tcPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"FFFFFF\"/></w:tcPr><w:p><w:r><w:rPr><w:sz w:val=\"18\"/></w:rPr><w:t>{X(v)}</w:t></w:r></w:p></w:tc>");
            }
            table.Append("</w:tr>");
        }
        table.Append("</w:tbl>");

        var document = $"""
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
              <w:body>
                <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="0F172A"/></w:rPr><w:t>{X(title)}</w:t></w:r></w:p>
                <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>LOGECI — Système de Gestion de Parc Informatique | Document Officiel</w:t></w:r></w:p>
                <w:p><w:r><w:t> </w:t></w:r></w:p>
                <w:p><w:r><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="0F766E"/></w:rPr><w:t>{(isAr ? "1. جدول الهياكل والمصالح الإدارية" : "1. Tableau des Structures et Services")}</w:t></w:r></w:p>
                {table}
              </w:body>
            </w:document>
            """;
        const string contentTypes = """
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
              <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
              <Default Extension="xml" ContentType="application/xml"/>
              <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
            </Types>
            """;
        const string rels = """
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
              <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
            </Relationships>
            """;

        using var stream = new MemoryStream();
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            void Add(string name, string content)
            {
                using var writer = new StreamWriter(zip.CreateEntry(name).Open(), new UTF8Encoding(false));
                writer.Write(content);
            }
            Add("[Content_Types].xml", contentTypes);
            Add("_rels/.rels", rels);
            Add("word/document.xml", document);
        }
        return stream.ToArray();
    }

    private static string Or(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";
}
