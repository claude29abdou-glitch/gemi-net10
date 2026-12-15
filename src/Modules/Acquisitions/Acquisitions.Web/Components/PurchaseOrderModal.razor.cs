using GEMI.Modules.Acquisitions.Core.Features.Orders;
using GEMI.Modules.Consommables.Contracts;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Import;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Forms;

namespace GEMI.Modules.Acquisitions.Web.Components;

/// <summary>Bon de commande de consommables : saisie par catégorie, marque et caractéristiques (PurchaseOrderModal).</summary>
public partial class PurchaseOrderModal
{
    [Parameter] public AcquisitionOrderRow? Order { get; set; }
    [Parameter] public IReadOnlyList<ConsumableCatalogItem> Consumables { get; set; } = [];
    [Parameter] public IReadOnlyList<CategoryRef> ConsumableCategories { get; set; } = [];
    [Parameter] public IReadOnlyList<UnlinkedReceiptRow> UnlinkedReceipts { get; set; } = [];
    [Parameter] public bool Saving { get; set; }
    [Parameter] public EventCallback OnClose { get; set; }
    [Parameter] public EventCallback<PurchaseOrderForm> OnSubmit { get; set; }

    private static readonly string[] Units = ["Unité", "Pièce", "Rame", "Boîte", "Pack", "Kit", "Rouleau", "Mètre", "Flacon", "Tube"];

    private sealed class LineRow
    {
        public string Key { get; } = AcqUi.NewKey();
        public string? Id { get; set; }
        public string? SourceReceiptId { get; set; }
        public string CategoryId { get; set; } = "";
        public string ConsumableId { get; set; } = "";
        public string Brand { get; set; } = "";
        public string Designation { get; set; } = "";
        public string UnitOfMeasure { get; set; } = "Unité";
        public decimal Quantity { get; set; } = 1;
        public decimal UnitPrice { get; set; }
        public Dictionary<string, string> Metadata { get; set; } = [];
        /// <summary>Détails et spécifications facultatifs : grisés tant que l'utilisateur ne choisit pas de les renseigner.</summary>
        public bool DetailsEnabled { get; set; }
    }

    private sealed class SelectedReceipt
    {
        public string Id { get; set; } = "";
        public decimal UnitPrice { get; set; }
    }

    private PurchaseOrderForm form = new();
    private List<LineRow> lines = [];
    private bool existingStockMode;
    private List<SelectedReceipt> selectedReceipts = [];
    private string receiptSearch = "";
    private string error = "";
    private string importMessage = "";
    private bool initialized;

    protected override void OnParametersSet()
    {
        if (initialized) return;
        initialized = true;
        form = new PurchaseOrderForm
        {
            Id = Order?.Id,
            ReferenceNumber = Order?.ReferenceNumber ?? "",
            ReferenceDate = AcqUi.DateInput(Order?.ReferenceDate) is { Length: > 0 } date ? date : AcqUi.Today(),
            SupplierName = Order?.SupplierName ?? "",
            InvoiceNumber = Order?.InvoiceNumber ?? "",
            VatRate = Order?.VatRate ?? 19,
            DiscountRate = Order?.DiscountRate ?? 0,
            Notes = Order?.Notes ?? "",
        };
        lines = Order is { Lines.Count: > 0 }
            ? Order.Lines.Select(line =>
            {
                var metadata = ToDictionary(EquipmentCatalog.ParseJsonObject(line.EffectiveMetadataJson));
                return new LineRow
                {
                    Id = line.Id,
                    SourceReceiptId = line.SourceReceiptId,
                    CategoryId = First(line.EffectiveCategoryId, line.CategoryId, ConsumableCategories.FirstOrDefault()?.Id),
                    ConsumableId = line.ConsumableId ?? "",
                    Brand = First(line.Brand, line.EffectiveBrand, metadata.GetValueOrDefault("manufacturer")),
                    Designation = First(line.ConsumableDesignation, line.Designation),
                    UnitOfMeasure = First(line.UnitOfMeasure, "Unité"),
                    Quantity = line.Quantity == 0 ? 1 : line.Quantity,
                    UnitPrice = line.UnitPrice,
                    Metadata = metadata,
                    DetailsEnabled = HasDetails(metadata),
                };
            }).ToList()
            : new List<LineRow> { NewLine() };
    }

    private LineRow NewLine() => new() { CategoryId = ConsumableCategories.FirstOrDefault()?.Id ?? "" };

    private static bool HasDetails(Dictionary<string, string> metadata) =>
        metadata.Any(kv => kv.Key != "manufacturer" && kv.Key != ConsumableReference.Key && !string.IsNullOrWhiteSpace(kv.Value));

    private IReadOnlyList<ChoiceOption> ArticleOptions(string categoryId) => Consumables
        .Where(a => string.IsNullOrEmpty(categoryId) || a.CategoryId == categoryId)
        .Select(a => new ChoiceOption(a.Id, ConsumableReference.WithDesignation(a.Designation, a.MetadataJson), a.Code))
        .ToList();

    private static Dictionary<string, string> ToDictionary(System.Text.Json.Nodes.JsonObject metadata) =>
        metadata.ToDictionary(kv => kv.Key, kv => EquipmentCatalog.MetadataText(kv.Value));

    private static string First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";

    private CategoryRef? CategoryOf(LineRow line) => ConsumableCategories.FirstOrDefault(c => c.Id == line.CategoryId);

    private static IReadOnlyList<MetadataField> FieldsFor(CategoryRef? category) =>
        category is null ? Array.Empty<MetadataField>() : EquipmentCatalog.MetadataFieldsFor(category.Code, category.MetadataSchema, consumable: true);

    private string CategoryLabel(CategoryRef? category) => category is null ? ""
        : L.IsAr ? First(category.NameAr, category.NameFr) : First(category.NameFr, category.NameAr);

    // ------------------------------------------------------------------ saisie d'une ligne

    private void ChangeCategory(LineRow line, string? categoryId)
    {
        line.CategoryId = categoryId ?? "";
        line.ConsumableId = "";
        line.Metadata = [];
    }

    private void SelectArticle(LineRow line, string? articleId)
    {
        if (string.IsNullOrEmpty(articleId))
        {
            line.ConsumableId = "";
            return;
        }
        var article = Consumables.FirstOrDefault(a => a.Id == articleId);
        if (article is null) return;
        var metadata = ToDictionary(EquipmentCatalog.ParseJsonObject(article.MetadataJson));
        line.ConsumableId = article.Id;
        if (!string.IsNullOrEmpty(article.CategoryId)) line.CategoryId = article.CategoryId;
        line.Designation = article.Designation;
        line.UnitOfMeasure = First(article.UnitOfMeasure, "Unité");
        if (metadata.GetValueOrDefault("manufacturer") is { Length: > 0 } brand) line.Brand = brand;
        line.Metadata = metadata;
        line.DetailsEnabled = HasDetails(metadata);
    }

    private void ChangeBrand(LineRow line, string? brand)
    {
        line.Brand = brand ?? "";
        if (FieldsFor(CategoryOf(line)).Any(f => f.Key == "manufacturer")) line.Metadata["manufacturer"] = line.Brand;
    }

    private void ChangeMetadata(LineRow line, string key, string? value)
    {
        line.Metadata[key] = value ?? "";
        if (key == "manufacturer") line.Brand = value ?? "";
    }

    private (decimal Gross, decimal Ht, decimal Vat, decimal Ttc) Totals
    {
        get
        {
            var gross = lines.Sum(l => l.Quantity * l.UnitPrice);
            var ht = gross * (1 - form.DiscountRate / 100);
            var ttc = ht * (1 + form.VatRate / 100);
            return (gross, ht, ttc - ht, ttc);
        }
    }

    private void ToggleReceipt(string id, bool selected)
    {
        if (selected)
        {
            if (selectedReceipts.All(r => r.Id != id)) selectedReceipts.Add(new SelectedReceipt { Id = id });
        }
        else
        {
            selectedReceipts.RemoveAll(r => r.Id == id);
        }
    }

    private async Task ImportFileAsync(InputFileChangeEventArgs e)
    {
        importMessage = "";
        error = "";
        try
        {
            var rows = await AcqImport.ReadRowsAsync(e.File);
            if (rows.Count == 0) throw new InvalidOperationException(L.Tr("Fichier vide ou sans données", "الملف فارغ أو لا يحتوي على بيانات"));
            var first = rows[0];
            var parsed = rows.Select(r =>
            {
                var category = ImportFiles.Match(AcqImport.F(r, "category_code"), ConsumableCategories) ?? ConsumableCategories.FirstOrDefault();
                var code = AcqImport.F(r, "consumable_code");
                var designation = AcqImport.F(r, "designation") is { Length: > 0 } d ? d : AcqImport.F(r, "article");
                var article = Consumables.FirstOrDefault(a =>
                    (code.Length > 0 && string.Equals(a.Code, code, StringComparison.OrdinalIgnoreCase))
                    || string.Equals(a.Designation, designation, StringComparison.OrdinalIgnoreCase));
                var brand = AcqImport.F(r, "brand");
                var quantity = ImportValues.Number(AcqImport.F(r, "quantity"));
                var metadata = new Dictionary<string, string>();
                if (brand.Length > 0) metadata["manufacturer"] = brand;
                return new LineRow
                {
                    CategoryId = category?.Id ?? ConsumableCategories.FirstOrDefault()?.Id ?? "",
                    ConsumableId = article?.Id ?? "",
                    Brand = brand,
                    Designation = designation.Trim(),
                    UnitOfMeasure = First(AcqImport.F(r, "unit_of_measure"), "Unité"),
                    Quantity = Math.Max(1, quantity == 0 ? 1 : quantity),
                    UnitPrice = Math.Max(0, ImportValues.Number(AcqImport.F(r, "unit_price"))),
                    Metadata = metadata,
                };
            }).Where(l => l.Designation.Length > 0).ToList();

            form.ReferenceNumber = First(AcqImport.F(first, "order_number"), form.ReferenceNumber);
            form.ReferenceDate = First(AcqImport.F(first, "order_date"), form.ReferenceDate);
            form.SupplierName = First(AcqImport.F(first, "supplier_name"), form.SupplierName);
            form.InvoiceNumber = First(AcqImport.F(first, "invoice_number"), form.InvoiceNumber);
            if (first.ContainsKey("vat_rate")) form.VatRate = ImportValues.Number(AcqImport.F(first, "vat_rate"));
            if (first.ContainsKey("discount_rate")) form.DiscountRate = ImportValues.Number(AcqImport.F(first, "discount_rate"));
            if (parsed.Count > 0)
            {
                lines = parsed;
                importMessage = L.Tr($"{parsed.Count} article(s) importé(s) avec succès !", $"تم استيراد {parsed.Count} مادة بنجاح!");
            }
        }
        catch (Exception ex)
        {
            error = string.IsNullOrEmpty(ex.Message) ? L.Tr("Erreur lors de la lecture du fichier", "خطأ أثناء قراءة الملف") : ex.Message;
        }
    }

    private Task Submit()
    {
        if (existingStockMode && Order is null)
        {
            if (selectedReceipts.Count == 0)
            {
                error = L.Tr("Sélectionnez au moins une ligne de stock existant.", "اختر رصيد مستهلك واحدا على الأقل.");
                return Task.CompletedTask;
            }
            error = "";
            form.ExistingStockMode = true;
            form.ExistingReceipts = selectedReceipts.Select(r => (r.Id, r.UnitPrice)).ToList();
            form.Lines = [];
            return OnSubmit.InvokeAsync(form);
        }
        for (var i = 0; i < lines.Count; i++)
        {
            var line = lines[i];
            if (line.Designation.Trim().Length == 0 && line.Brand.Trim().Length == 0)
            {
                error = L.Tr($"Veuillez renseigner la marque ou la désignation pour l'article N° {i + 1}.", $"يرجى تحديد العلامة أو التسمية للمادة رقم {i + 1}.");
                return Task.CompletedTask;
            }
            if (string.IsNullOrEmpty(line.CategoryId))
            {
                error = L.Tr($"Veuillez choisir une catégorie pour l'article N° {i + 1}.", $"يرجى اختيار صنف للمادة رقم {i + 1}.");
                return Task.CompletedTask;
            }
        }
        error = "";
        form.ExistingStockMode = false;
        form.ExistingReceipts = [];
        form.Lines = lines.Select(line =>
        {
            var designation = line.Designation.Trim();
            if (designation.Length == 0)
            {
                var category = CategoryOf(line);
                var label = category is null ? "Consommable" : L.IsAr ? category.NameAr ?? "" : category.NameFr ?? "";
                designation = string.Join(" ", new[] { label, line.Brand }.Where(v => !string.IsNullOrEmpty(v)));
            }
            return new PurchaseLineForm
            {
                Id = line.Id,
                SourceReceiptId = line.SourceReceiptId,
                ConsumableId = string.IsNullOrEmpty(line.ConsumableId) ? null : line.ConsumableId,
                CategoryId = string.IsNullOrEmpty(line.CategoryId) ? null : line.CategoryId,
                Brand = First(line.Brand, line.Metadata.GetValueOrDefault("manufacturer")),
                Designation = designation,
                UnitOfMeasure = First(line.UnitOfMeasure, "Unité"),
                Quantity = line.Quantity == 0 ? 1 : line.Quantity,
                UnitPrice = line.UnitPrice,
                // Détails non activés : seules la marque (manufacturer) et la référence fabricant sont conservées.
                Metadata = line.DetailsEnabled
                    ? new Dictionary<string, string>(line.Metadata)
                    : line.Metadata.Where(kv => kv.Key is "manufacturer" or ConsumableReference.Key).ToDictionary(kv => kv.Key, kv => kv.Value),
            };
        }).ToList();
        return OnSubmit.InvokeAsync(form);
    }
}
