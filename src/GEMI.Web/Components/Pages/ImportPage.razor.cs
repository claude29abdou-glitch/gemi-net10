using System.Globalization;
using GEMI.Modules.Acquisitions.Core.Features.Import;
using GEMI.Modules.Consommables.Core.Features.Import;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Equipements.Core.Features.Import;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Import;
using GEMI.SharedKernel.Security;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Forms;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.JSInterop;

namespace GEMI.Web.Components.Pages;

/// <summary>
/// Centre d'importation (ex-app/import/page.jsx) : modèles Word / Excel, lecture du fichier avec correspondance
/// des colonnes, aperçu, options du document, import simple ou groupé (un fichier = un C11 / O.M).
/// </summary>
public partial class ImportPage
{
    private static readonly string[] BatchTemplates = ["equipment_om", "c11", "bon_de_sortie", "consumables_stock"];

    private sealed record RefItem(string Id, string? Code, string? Name, string? NameFr, string? NameAr, string? WarehouseId = null)
        : IImportMatchable;

    /// <summary>docOptions : en-tête du document, laissé vide pour reprendre les valeurs du fichier.</summary>
    private sealed class DocOptions
    {
        public string DocumentDate { get; set; } = DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        public string OmNumber { get; set; } = "";
        public string OmDate { get; set; } = "";
        public string PlanYear { get; set; } = "";
        public string ExitVoucherNumber { get; set; } = "";
        public string ExitVoucherDate { get; set; } = "";
        public string SupplierUnitId { get; set; } = "";
        public string RecipientUnitId { get; set; } = "";
        public string LocationId { get; set; } = "";
        public string WarehouseId { get; set; } = "wh-cons-02";
        public string OrderNumber { get; set; } = "";
        public string OrderDate { get; set; } = "";
        public string SupplierName { get; set; } = "";
        public string InvoiceNumber { get; set; } = "";
        public string VatRate { get; set; } = "19";
        public string DiscountRate { get; set; } = "0";
        public string Notes { get; set; } = "";
    }

    private sealed class BatchFile
    {
        public string Name { get; init; } = "";
        public List<Dictionary<string, string>> Rows { get; init; } = [];
        public List<string> Errors { get; set; } = [];
        public string Status { get; set; } = "ready";
        public ImportCenterResult? Result { get; set; }
        public string? Error { get; set; }
    }

    private string activeTemplateKey = "equipment_om";
    private List<RefItem> units = [];
    private List<RefItem> locations = [];
    private List<RefItem> warehouses = [];
    private bool loadingRefs = true;

    private string? fileName;
    private List<Dictionary<string, string>> parsedRows = [];
    private List<string> validationErrors = [];
    private string parsingError = "";
    private bool importing;
    private ImportCenterResult? result;
    private List<BatchFile> batchFiles = [];
    private DocOptions docOptions = new();
    private int fileInputKey;

    private bool isAr => L.IsAr;
    private string Tr(string fr, string ar) => isAr ? ar : fr;
    private bool BatchEnabled => BatchTemplates.Contains(activeTemplateKey);
    private ImportTemplate ActiveTemplate => Template(activeTemplateKey);
    private static ImportTemplate Template(string key) => ImportFiles.Templates.First(t => t.Id == key);

    protected override Task OnInitializedAsync() => LoadReferencesAsync();

    private async Task LoadReferencesAsync()
    {
        loadingRefs = true;
        try
        {
            var (unitList, locationList, warehouseList) = await Dispatcher.RunAsync(async sp =>
            {
                var organisation = sp.GetRequiredService<IOrganisationApi>();
                return (await organisation.GetUnitsAsync(activeOnly: true), await organisation.GetStorageLocationsAsync(activeOnly: true),
                    await organisation.GetWarehousesAsync(activeOnly: true));
            });
            units = unitList.Select(u => new RefItem(u.Id, u.Code, u.Name, u.NameFr, u.NameAr)).OrderBy(u => u.Code, StringComparer.Ordinal).ToList();
            locations = locationList.Select(l => new RefItem(l.Id, l.Code, l.Name, l.NameFr, l.NameAr, l.WarehouseId)).OrderBy(l => l.Code, StringComparer.Ordinal).ToList();
            warehouses = warehouseList.Select(w => new RefItem(w.Id, w.Code, w.Name, w.NameFr, w.NameAr)).OrderBy(w => w.Code, StringComparer.Ordinal).ToList();
            if (units.Count > 0)
            {
                if (docOptions.SupplierUnitId.Length == 0) docOptions.SupplierUnitId = units[0].Id;
                if (docOptions.RecipientUnitId.Length == 0) docOptions.RecipientUnitId = (units.ElementAtOrDefault(1) ?? units[0]).Id;
            }
            if (locations.Count > 0 && docOptions.LocationId.Length == 0)
            {
                docOptions.LocationId = (locations.FirstOrDefault(l => l.WarehouseId == "wh-main-01") ?? locations[0]).Id;
            }
            if (warehouses.Count > 0 && docOptions.WarehouseId.Length == 0)
            {
                docOptions.WarehouseId = (warehouses.FirstOrDefault(w => w.Id == "wh-cons-02") ?? warehouses[0]).Id;
            }
        }
        catch (Exception)
        {
            // Comme console.error('Failed to load references') : la page reste utilisable.
        }
        finally
        {
            loadingRefs = false;
        }
    }

    /// <summary>Changement de modèle : le fichier et les données lues sont oubliés.</summary>
    private void HandleTemplateChange(string key)
    {
        activeTemplateKey = key;
        ResetFile();
        batchFiles = [];
    }

    private void ResetFile()
    {
        fileName = null;
        parsedRows = [];
        validationErrors = [];
        parsingError = "";
        result = null;
    }

    private static string F(IReadOnlyDictionary<string, string> row, string key) => row.TryGetValue(key, out var v) ? v ?? "" : "";

    private List<string> MissingRequired(ImportTemplate template, IReadOnlyDictionary<string, string> row) =>
        template.Fields.Where(f => f.Required && F(row, f.Key).Length == 0).Select(f => isAr ? f.Ar : f.Fr).ToList();

    private static async Task<List<Dictionary<string, string>>> ReadAsync(IBrowserFile file)
    {
        using var buffer = new MemoryStream();
        await using (var stream = file.OpenReadStream(maxAllowedSize: 20 * 1024 * 1024))
        {
            await stream.CopyToAsync(buffer);
        }
        buffer.Position = 0;
        return ImportFiles.ReadRows(buffer, file.Name).Select(ImportFiles.MapRowFields).ToList();
    }

    // ------------------------------------------------------------------ lecture des fichiers

    private async Task HandleFileUpload(InputFileChangeEventArgs e)
    {
        var list = e.FileCount > 1 ? e.GetMultipleFiles(200).ToList() : new List<IBrowserFile> { e.File };
        fileInputKey++; // permet de choisir à nouveau les mêmes fichiers
        if (list.Count > 1 && BatchEnabled)
        {
            await HandleBatchUpload(list);
            return;
        }
        batchFiles = [];
        var selected = list.FirstOrDefault();
        if (selected is null) return;
        fileName = selected.Name;
        parsingError = "";
        result = null;
        parsedRows = [];
        validationErrors = [];

        try
        {
            var rows = await ReadAsync(selected);
            if (rows.Count == 0)
            {
                parsingError = Tr("Le fichier sélectionné est vide ou ne contient aucune ligne de données", "الملف المحدد فارغ أو لا يحتوي على صفوف بيانات");
                return;
            }

            var first = rows[0];
            var purchaseOrderFile = F(first, "order_number").Length > 0 && F(first, "designation").Length > 0 && first.ContainsKey("quantity");
            var consumablesFile = !purchaseOrderFile && activeTemplateKey == "equipment_om"
                && rows.Any(row => F(row, "consumable_code").Length > 0 && row.ContainsKey("quantity"));
            var detectedKey = purchaseOrderFile ? "bon_de_commande" : consumablesFile ? "consumables_stock" : activeTemplateKey;
            var template = Template(detectedKey);
            if (detectedKey != activeTemplateKey) activeTemplateKey = detectedKey;

            var errors = new List<string>();
            for (var index = 0; index < rows.Count; index++)
            {
                var missing = MissingRequired(template, rows[index]);
                if (missing.Count > 0)
                {
                    errors.Add(isAr
                        ? $"السطر {index + 1}: حقول إجبارية ناقصة ({string.Join(", ", missing)})"
                        : $"Ligne {index + 1} : champs obligatoires manquants ({string.Join(", ", missing)})");
                }
            }

            // En-tête repris du fichier lui-même (première ligne) : les options de l'écran ne le remplacent pas.
            var supplier = ImportFiles.Match(F(first, "supplier_unit"), units);
            var recipient = ImportFiles.Match(F(first, "recipient_unit"), units);
            var location = ImportFiles.Match(F(first, "location_code"), locations, allowSubstring: false);
            var fileOrderNumber = F(first, "order_number") is { Length: > 0 } o ? o
                : rows.Select(r => F(r, "order_number")).LastOrDefault(v => v.Length > 0) ?? "";
            docOptions.OmNumber = F(first, "om_number");
            docOptions.OmDate = F(first, "om_date");
            docOptions.PlanYear = F(first, "plan_year");
            docOptions.ExitVoucherNumber = F(first, "exit_voucher_number");
            docOptions.ExitVoucherDate = F(first, "exit_voucher_date");
            if (fileOrderNumber.Length > 0) docOptions.OrderNumber = fileOrderNumber;
            docOptions.OrderDate = F(first, "order_date");
            if (F(first, "supplier_name").Length > 0 || (detectedKey == "bon_de_commande" && F(first, "supplier_unit").Length > 0))
            {
                docOptions.SupplierName = F(first, "supplier_name") is { Length: > 0 } s ? s : F(first, "supplier_unit");
            }
            docOptions.InvoiceNumber = F(first, "invoice_number");
            if (F(first, "vat_rate").Length > 0) docOptions.VatRate = F(first, "vat_rate");
            if (F(first, "discount_rate").Length > 0) docOptions.DiscountRate = F(first, "discount_rate");
            if (supplier is not null) docOptions.SupplierUnitId = supplier.Id;
            if (recipient is not null) docOptions.RecipientUnitId = recipient.Id;
            if (location is not null) docOptions.LocationId = location.Id;

            validationErrors = errors;
            parsedRows = rows;
        }
        catch (BusinessRuleException ex)
        {
            parsingError = ex.Message;
            parsedRows = [];
        }
        catch (Exception)
        {
            parsingError = Tr("Erreur lors de la lecture du fichier Word ou Excel. Vérifiez le format.",
                "حدث خطأ أثناء قراءة ملف Word أو Excel. تأكد من سلامة التنسيق.");
            parsedRows = [];
        }
    }

    /// <summary>Plusieurs fichiers, triés par nom pour importer « 01_… », « 02_… » dans l'ordre.</summary>
    private async Task HandleBatchUpload(List<IBrowserFile> selectedFiles)
    {
        ResetFile();
        var comparer = StringComparer.Create(CultureInfo.InvariantCulture, CompareOptions.NumericOrdering);
        var parsed = new List<BatchFile>();
        foreach (var file in selectedFiles.OrderBy(f => f.Name, comparer))
        {
            try
            {
                var rows = await ReadAsync(file);
                var errors = rows.Select((row, index) => (index, missing: MissingRequired(ActiveTemplate, row)))
                    .Where(x => x.missing.Count > 0)
                    .Select(x => $"{(isAr ? "السطر" : "Ligne")} {x.index + 1} : {string.Join(", ", x.missing)}")
                    .ToList();
                parsed.Add(new BatchFile { Name = file.Name, Rows = rows, Errors = errors, Status = rows.Count > 0 ? "ready" : "empty" });
            }
            catch (Exception ex)
            {
                parsed.Add(new BatchFile { Name = file.Name, Status = "error", Error = ex is BusinessRuleException ? ex.Message : "Lecture impossible" });
            }
        }

        var readable = parsed.Where(f => f.Status == "ready").ToList();
        var consumableFiles = readable.Where(f => f.Rows.Any(r => F(r, "consumable_code").Length > 0 && r.ContainsKey("quantity"))).ToList();
        if (activeTemplateKey == "equipment_om" && consumableFiles.Count > 0)
        {
            if (consumableFiles.Count != readable.Count)
            {
                parsingError = Tr("Importez les fichiers d’équipement et de consommables séparément.", "اختر ملفات العتاد والمستهلكات في عمليتين منفصلتين.");
                return;
            }
            activeTemplateKey = "consumables_stock";
            var stock = Template("consumables_stock");
            foreach (var entry in readable)
            {
                entry.Errors = entry.Rows.SelectMany((row, index) => stock.Fields
                    .Where(field => field.Required && F(row, field.Key).Length == 0)
                    .Select(field => $"{(isAr ? "السطر" : "Ligne")} {index + 1} : {(isAr ? field.Ar : field.Fr)}")).ToList();
            }
        }
        batchFiles = parsed;
    }

    // ------------------------------------------------------------------ import

    /// <summary>Confirmation du responsable : le magasin récepteur et le nombre de lignes (useConfirmImportDestination).</summary>
    private Task<bool> ConfirmDestinationAsync(ImportCenterResult data) => Confirm.AskAsync(new ConfirmRequest(
        Title: Tr("Confirmation du responsable avant import", "تأكيد المسؤول قبل الاستيراد"),
        Message: isAr ? $"سيتم استيراد {data.AffectedCount} سطر إلى:" : $"{data.AffectedCount} ligne(s) vont être importé(s) vers :",
        Details: data.DestinationNames ?? [],
        Tone: "info",
        ConfirmLabel: Tr("Importer", "استيراد")));

    /// <summary>
    /// Une action d'import (ACTION_MAP). <paramref name="options"/> est nul en import groupé : seules les lignes du
    /// fichier sont envoyées, chaque fichier garde ses propres O.M, dates, unités et emplacement.
    /// </summary>
    private async Task<ImportCenterResult> RunAsync(string templateKey, List<Dictionary<string, string>> rows, DocOptions? options,
        string? confirmedKey)
    {
        var items = rows.Cast<IReadOnlyDictionary<string, string>>().ToList();
        var first = rows.FirstOrDefault() ?? new Dictionary<string, string>();
        string Opt(Func<DocOptions, string> pick, string fileKey) =>
            options is not null && pick(options).Trim() is { Length: > 0 } value ? value : F(first, fileKey);

        switch (templateKey)
        {
            case "equipment_om" or "bon_de_sortie" or "c11":
            {
                if (templateKey == "bon_de_sortie" && !CurrentUser.CanPerform(Operation.Equipment))
                {
                    throw new BusinessRuleException("ليس لديك صلاحية إدخال وثائق الخروج", 403);
                }
                if (items.Count == 0) throw new BusinessRuleException("لم يتم العثور على أجهزة صالحة للاستيراد في الملف", 400);
                if (rows.Any(r => F(r, "consumable_code").Length > 0))
                {
                    throw new BusinessRuleException("هذا الملف يخص المستهلكات. اختر «جرد المواد المستهلكة» لاستيراده.", 400);
                }
                var equipmentRows = rows.Select(r => new ImportEquipmentRow(
                    F(r, "inventory_number"), F(r, "designation"), F(r, "brand"), F(r, "model"), F(r, "serial_number"),
                    F(r, "category_code"), "", "", F(r, "location_code"), F(r, "unit_price"), F(r, "notes"),
                    F(r, "technical_state"), F(r, "om_number"))).ToList();
                var command = new ImportEquipmentCommand("with_c11", equipmentRows, F(first, "document_number"),
                    Opt(o => o.RecipientUnitId, "recipient_unit"), Opt(o => o.LocationId, "location_code"),
                    Opt(o => o.OmNumber, "om_number"), Opt(o => o.OmDate, "om_date"), Opt(o => o.PlanYear, "plan_year"),
                    Opt(o => o.ExitVoucherNumber, "exit_voucher_number"), Opt(o => o.ExitVoucherDate, "exit_voucher_date"),
                    confirmedKey, Opt(o => o.SupplierUnitId, "supplier_unit"), F(first, "holder_unit"),
                    ImportValues.Flag(F(first, "is_out_of_plan")));
                var outcome = await Dispatcher.SendAsync(command);
                return new ImportCenterResult(outcome.Message, outcome.DocumentId, outcome.DocumentNumber, null, outcome.ImportedCount,
                    Errors: outcome.Errors, RequiresDestinationConfirmation: outcome.RequiresDestinationConfirmation,
                    DestinationKey: outcome.DestinationKey, DestinationNames: outcome.DestinationNames, AffectedCount: outcome.AffectedCount);
            }
            case "acquisition_om":
                return await Dispatcher.SendAsync(new ImportMovementOrderCommand(items, options?.OmNumber, options?.OmDate, options?.PlanYear,
                    options?.SupplierUnitId, options?.RecipientUnitId, options?.Notes));
            case "bon_de_commande":
                return await Dispatcher.SendAsync(new ImportPurchaseOrderCommand(items, options?.OrderNumber, options?.OrderDate,
                    options?.SupplierName, options?.InvoiceNumber, options?.VatRate, options?.DiscountRate, options?.WarehouseId ?? docOptions.WarehouseId,
                    options?.Notes, confirmedKey));
            case "c12":
                return await Dispatcher.SendAsync(new ImportC12Command(items, options?.DocumentDate, options?.RecipientUnitId, options?.Notes));
            case "consumables_stock":
                return await Dispatcher.SendAsync(new ImportConsumablesStockCommand(items, docOptions.WarehouseId, confirmedKey));
            default:
                throw new BusinessRuleException($"إجراء غير مدعوم: {templateKey}", 400);
        }
    }

    private async Task HandleExecuteImport()
    {
        if (parsedRows.Count == 0) return;
        importing = true;
        parsingError = "";
        result = null;
        try
        {
            string? preconfirmed = activeTemplateKey is "consumables_stock" or "bon_de_commande" ? $"consumables:{docOptions.WarehouseId}" : null;
            var data = await RunAsync(activeTemplateKey, parsedRows, docOptions, preconfirmed);
            if (data.RequiresDestinationConfirmation)
            {
                if (!await ConfirmDestinationAsync(data)) return;
                data = await RunAsync(activeTemplateKey, parsedRows, docOptions, data.DestinationKey);
            }
            result = data;
            await LoadReferencesAsync();
        }
        catch (BusinessRuleException ex)
        {
            parsingError = ex.Message;
        }
        catch (Exception)
        {
            parsingError = "Erreur lors de l'importation";
        }
        finally
        {
            importing = false;
        }
    }

    private async Task HandleExecuteBatch()
    {
        importing = true;
        var confirmed = new HashSet<string>();
        foreach (var file in batchFiles)
        {
            if (file.Status != "ready") continue;
            file.Status = "importing";
            StateHasChanged();
            try
            {
                var preconfirmed = activeTemplateKey == "consumables_stock" ? $"consumables:{docOptions.WarehouseId}" : null;
                var data = await RunAsync(activeTemplateKey, file.Rows, null, preconfirmed);
                if (data.RequiresDestinationConfirmation)
                {
                    var ok = confirmed.Contains(data.DestinationKey ?? "") || await ConfirmDestinationAsync(data);
                    if (!ok)
                    {
                        file.Status = "ready";
                        break;
                    }
                    confirmed.Add(data.DestinationKey ?? "");
                    data = await RunAsync(activeTemplateKey, file.Rows, null, data.DestinationKey);
                }
                file.Status = "done";
                file.Result = data;
            }
            catch (Exception ex)
            {
                file.Status = "failed";
                file.Error = ex is BusinessRuleException ? ex.Message : "Erreur lors de l'importation";
            }
        }
        importing = false;
        await LoadReferencesAsync();
    }

    // ------------------------------------------------------------------ modèles

    private async Task DownloadTemplate(string extension)
    {
        try
        {
            await JS.InvokeVoidAsync("gemi.download", $"/import/template.{extension}?key={activeTemplateKey}&lang={L.Language}");
        }
        catch (Exception ex)
        {
            parsingError = ex.Message;
        }
    }

    private string UnitLabel(RefItem unit) => $"{(isAr ? First(unit.NameAr, unit.Name) : First(unit.NameFr, unit.Name))} ({unit.Code})";

    private static string First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";
}
