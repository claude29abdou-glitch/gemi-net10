using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.Modules.Acquisitions.Contracts;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Import;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Equipements.Core.Features.Import;

/// <summary>Ligne d'aperçu de l'import (objet « mapped » de ExcelImportModal.jsx).</summary>
public sealed record ImportEquipmentRow(
    string InventoryNumber, string Designation, string Brand, string Model, string SerialNumber,
    string CategoryId, string CategoryCode, string CategoryName, string LocationId,
    string UnitPrice, string Notes, string TechnicalState, string OmNumber);

/// <summary>Aperçu d'un fichier : lignes reconnues et références O.M / bon de sortie / C11 détectées.</summary>
public sealed record ImportEquipmentPreview(
    IReadOnlyList<ImportEquipmentRow> Rows, string DetectedOm, string DetectedOmDate, string DetectedPlanYear,
    string DetectedExitVoucher, string DetectedExitVoucherDate, string DetectedC11);

public static class EquipmentImportPreview
{
    /// <summary>handleFileChange : correspondance des colonnes, de la catégorie (sinon la première) et de l'emplacement.</summary>
    public static ImportEquipmentPreview Build(IEnumerable<Dictionary<string, string>> rawRows, IReadOnlyList<CategoryRef> categories,
        IReadOnlyList<LocationOption> locations, string lang)
    {
        string om = "", omDate = "", planYear = "", bs = "", bsDate = "", c11 = "";
        var rows = new List<ImportEquipmentRow>();
        foreach (var raw in rawRows)
        {
            var row = ImportFiles.MapRowFields(raw);
            string F(string key) => row.TryGetValue(key, out var v) ? v ?? "" : "";
            if (c11.Length == 0) c11 = F("document_number");
            if (om.Length == 0) om = F("om_number");
            if (omDate.Length == 0) omDate = F("om_date");
            if (planYear.Length == 0) planYear = F("plan_year");
            if (bs.Length == 0) bs = F("exit_voucher_number");
            if (bsDate.Length == 0) bsDate = F("exit_voucher_date");

            var category = ImportFiles.Match(F("category_code"), categories) ?? categories.FirstOrDefault();
            var designation = F("designation").Trim();
            if (designation.Length == 0) designation = EquipmentCatalog.ComposeDesignation(category, F("brand"), F("model"));
            var location = ImportFiles.Match(F("location_code"), locations, allowSubstring: false);
            var categoryName = category is null
                ? "—"
                : lang == "ar" ? Or(category.NameAr, category.Name) : Or(category.NameFr, category.Name);
            var mapped = new ImportEquipmentRow(
                F("inventory_number").Trim(), designation, F("brand").Trim(), F("model").Trim(), F("serial_number").Trim(),
                category?.Id ?? "", category?.Code ?? "", categoryName, location?.Id ?? "",
                F("unit_price"), F("notes"), F("technical_state"), F("om_number"));
            if (mapped.InventoryNumber.Length > 0 || mapped.Designation.Length > 0) rows.Add(mapped);
        }
        return new ImportEquipmentPreview(rows, om, omDate, planYear, bs, bsDate, c11);
    }

    private static string Or(string? value, string? fallback) => string.IsNullOrEmpty(value) ? fallback ?? "" : value;
}

/// <summary>Données de la fenêtre d'import envoyées à POST /api/equipment/import.</summary>
public sealed record ImportEquipmentCommand(
    string Mode, IReadOnlyList<ImportEquipmentRow> Items, string? DocumentNumber, string? CustodianUnitId, string? LocationId,
    string? OmNumber, string? OmDate, string? PlanYear, string? ExitVoucherNumber, string? ExitVoucherDate,
    string? ConfirmedDestinationKey = null, string? SupplierUnitId = null, string? HolderUnitId = null, bool IsOutOfPlan = false)
    : ICommand<ImportEquipmentResult>;

/// <summary>
/// Résultat de l'import. RequiresDestinationConfirmation : le responsable doit confirmer le magasin récepteur
/// (DestinationNames, AffectedCount) puis relancer l'import avec ConfirmedDestinationKey = DestinationKey.
/// </summary>
public sealed record ImportEquipmentResult(
    string Message, int ImportedCount = 0, IReadOnlyList<string>? Errors = null, string? DocumentId = null, string? DocumentNumber = null,
    bool RequiresDestinationConfirmation = false, string? DestinationKey = null, IReadOnlyList<string>? DestinationNames = null,
    int AffectedCount = 0);

internal sealed partial class ImportEquipmentHandler(
    IDbSession db, ICurrentUser user, IAuditLog audit, IOrganisationApi organisation, IDocumentsApi documents, IAcquisitionsApi acquisitions)
    : ICommandHandler<ImportEquipmentCommand, ImportEquipmentResult>
{
    private sealed record Ref(string Id, string? Code, string? Name, string? NameFr, string? NameAr) : IImportMatchable;

    private sealed record CategoryRow(string Id, string Code);

    private sealed record SerialRow(string? SerialNumber, string? Designation);

    private static readonly string[] TechnicalStates = ["Functional", "BrokenDown", "UnderRepair", "OutOfService", "NotRepairable", "ProposedForReform"];

    public async Task<ImportEquipmentResult> HandleAsync(ImportEquipmentCommand command, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Equipment)) throw new BusinessRuleException("ليس لديك صلاحية استيراد العتاد", 403);

        var units = (await organisation.GetUnitsAsync(activeOnly: true, creationOrder: true))
            .Select(u => new Ref(u.Id, u.Code, u.Name, u.NameFr, u.NameAr)).ToList();
        var categories = (await organisation.GetEquipmentCategoriesAsync(activeOnly: true, creationOrder: true))
            .Select(c => new Ref(c.Id, c.Code, c.Name, c.NameFr, c.NameAr)).ToList();
        var locations = (await organisation.GetStorageLocationsAsync(activeOnly: true, creationOrder: true))
            .Select(l => new Ref(l.Id, l.Code, l.Name, l.NameFr, l.NameAr)).ToList();

        return command.Mode == "equipment_only"
            ? await ImportEquipmentOnlyAsync(command, units, categories, locations)
            : await ImportWithC11Async(command, units, categories, locations);
    }

    // ------------------------------------------------------------------ importEquipmentWithC11

    private async Task<ImportEquipmentResult> ImportWithC11Async(ImportEquipmentCommand body, List<Ref> allUnits, List<Ref> allCategories, List<Ref> allLocations)
    {
        var items = body.Items;
        if (items.Count == 0) throw new BusinessRuleException("لم يتم العثور على أجهزة صالحة للاستيراد في الملف", 400);
        if (allCategories.Count == 0) throw new BusinessRuleException("Aucune catégorie d’équipement active : créez-en une dans Paramètres avant l’import.", 400);

        var defUnit = allUnits.FirstOrDefault()?.Id;
        var defLoc = (await organisation.DefaultEquipmentLocationAsync())?.LocationId ?? allLocations.FirstOrDefault()?.Id;
        var defCat = allCategories[0];

        var firstRow = items[0];
        var omNumber = Clean(Or(body.OmNumber, firstRow.OmNumber));
        var omDate = Clean(body.OmDate);
        var planYear = Clean(body.PlanYear);
        var exitVoucherNumber = Clean(body.ExitVoucherNumber);
        var exitVoucherDate = Clean(body.ExitVoucherDate);
        var isOutOfPlan = body.IsOutOfPlan;
        var fileDocNumber = NormalizeC11Number(body.DocumentNumber);

        var globalRecipient = ImportFiles.Resolve(body.CustodianUnitId, allUnits);
        var globalLocation = ImportFiles.Resolve(body.LocationId, allLocations);
        var accUnitId = ImportFiles.Resolve(body.SupplierUnitId, allUnits)?.Id ?? defUnit; // fournisseur O.M / C11
        var custUnitId = globalRecipient?.Id ?? defUnit;  // destinataire O.M / C11
        var locationId = globalLocation?.Id ?? defLoc;

        // Magasins de destination, à confirmer par le responsable avant l'import.
        var warehouses = new Dictionary<string, LocationWarehouseDto>();
        var rowLocations = new List<Ref?>();
        foreach (var row in items)
        {
            var rowLocation = ImportFiles.Resolve(row.LocationId, allLocations) ?? allLocations.FirstOrDefault(l => l.Id == locationId);
            rowLocations.Add(rowLocation);
            if (rowLocation is null) continue;
            var warehouse = await organisation.GetLocationWarehouseAsync(rowLocation.Id);
            if (warehouse is not null) warehouses.TryAdd(warehouse.WarehouseId, warehouse);
        }
        if (warehouses.Count == 0) throw new BusinessRuleException("تعذر تحديد مخزن الاستيراد", 400);
        var confirmation = ConfirmDestination(body, warehouses.Values, items.Count);
        if (confirmation is not null) return confirmation;

        // Unité qui détient et gère le matériel (ses magasins, la distribution C12, la maintenance).
        var holderUnitId = ImportFiles.Resolve(body.HolderUnitId, allUnits)?.Id
            ?? await organisation.ResolveHolderUnitIdAsync(locationId, custUnitId);

        var usedInventory = (await db.QueryAsync<string>("SELECT inventory_number FROM equipment"))
            .Select(v => v.Trim().ToUpperInvariant()).ToHashSet();
        var usedSerials = (await db.QueryAsync<SerialRow>("""
            SELECT serial_number, designation FROM equipment
            WHERE serial_number IS NOT NULL AND LTRIM(RTRIM(serial_number)) <> ''
            """))
            .Where(r => !EquipmentCatalog.AllowsRepeatedAccessoryNumber(null, r.Designation))
            .Select(r => r.SerialNumber!.Trim().ToUpperInvariant()).ToHashSet();

        // Un N° de C11 donné est conservé ; s'il existe déjà, le matériel y est ajouté.
        DocumentRef? existingDoc = null;
        if (fileDocNumber.Length > 0)
        {
            var found = await documents.FindByNumberAsync(fileDocNumber);
            if (found is not null && found.Type != "C11")
            {
                throw new BusinessRuleException($"Le numéro {fileDocNumber} est déjà utilisé par un document d'un autre type", 400);
            }
            existingDoc = found;
        }
        var docId = existingDoc?.Id ?? $"doc-{Guid.NewGuid()}";
        var docYear = DocumentYear(Or(omDate, exitVoucherDate));
        var docNum = existingDoc?.Number ?? (fileDocNumber.Length > 0 ? fileDocNumber : await documents.NextAnnualNumberAsync("C11", docYear));

        var sourceUnitDto = (await organisation.GetUnitsAsync(activeOnly: true)).ToList();
        var sourceUnit = sourceUnitDto.FirstOrDefault(u => u.Id == accUnitId);
        var targetUnit = sourceUnitDto.FirstOrDefault(u => u.Id == custUnitId);

        if (existingDoc is null)
        {
            var profile = await organisation.GetProfileAsync();
            JsonObject? UnitJson(UnitDto? u) => u is null ? null : new JsonObject
            {
                ["id"] = u.Id, ["code"] = u.Code, ["name"] = Or(u.NameAr, u.Name), ["name_fr"] = Or(u.NameFr, u.Name),
            };
            var snapshot = new JsonObject
            {
                ["organization"] = new JsonObject
                {
                    ["institution_name"] = profile?.InstitutionName ?? "",
                    ["institution_name_fr"] = profile?.InstitutionNameFr ?? "",
                    ["institution_acronym_fr"] = string.IsNullOrEmpty(profile?.InstitutionAcronymFr) ? "E.S.G" : profile.InstitutionAcronymFr,
                    ["unit_name"] = profile?.UnitName ?? "",
                    ["managing_service"] = profile?.ManagingService ?? "",
                },
                ["source_unit"] = UnitJson(sourceUnit),
                ["target_unit"] = UnitJson(targetUnit),
                ["c11_operation"] = "receipt",
                ["c11_operation_label"] = "تحصيل - إستلام",
                ["c11_movement_order_number"] = omNumber,
                ["c11_movement_order_date"] = omDate,
                ["c11_plan_year"] = planYear,
                ["c11_exit_voucher_number"] = exitVoucherNumber,
                ["c11_exit_voucher_date"] = exitVoucherDate,
                ["c11_is_out_of_plan"] = isOutOfPlan,
                ["c11_dispatch_reference"] = string.Join(" — ", new[] { omNumber, omDate }.Where(v => v.Length > 0)),
                ["c11_transfer_reference"] = planYear.Length > 0 ? $"مخطط التجهيز {planYear}" : "استيراد جماعي للعتاد",
            };
            await documents.CreateC11Async(new C11DocumentHeader(
                docId, docNum, omNumber.Length > 0 ? $"سند إدخال C11 - أمر التحرك رقم {omNumber}" : "استيراد جماعي للعتاد والتجهيزات",
                // issued_at obligatoire : date de l'O.M si connue, sinon la date de l'import (modifiable ensuite).
                ParseDate(Or(omDate, Or(exitVoucherDate, DateTime.Today.ToString("yyyy-MM-dd")))),
                accUnitId ?? "", custUnitId ?? "", Null(omNumber), Null(omDate), Null(planYear), Null(exitVoucherNumber), Null(exitVoucherDate),
                isOutOfPlan, null, "C11-IMPORT-OM-1.0", JsonText.Write(snapshot)));
        }

        // Ordre d'acquisition : toujours créé (même sans O.M) pour compléter plus tard depuis les acquisitions.
        var orderId = await acquisitions.EnsureEquipmentOrderForC11Async(new EquipmentOrderForC11(
            docId, omNumber, Null(omDate), Null(planYear), isOutOfPlan, accUnitId, custUnitId,
            Null(exitVoucherNumber), Null(exitVoucherDate), user.UserId));

        var lineOffset = existingDoc is not null ? await documents.MaxLineOrderAsync(docId) : 0;
        var errors = new List<string>();
        var importedCount = 0;
        for (var i = 0; i < items.Count; i++)
        {
            var row = items[i];
            var inv = Clean(row.InventoryNumber).ToUpperInvariant();
            var des = Clean(row.Designation);
            if (des.Length == 0) des = "تجهيز إعلام آلي";
            var brand = Null(Clean(row.Brand));
            var model = Null(Clean(row.Model));
            var sn = Clean(row.SerialNumber);
            var rowCat = ImportFiles.Resolve(row.CategoryId, allCategories) ?? defCat;
            var rowLoc = rowLocations[i];
            decimal? rowPrice = decimal.TryParse(Clean(row.UnitPrice), NumberStyles.Float, CultureInfo.InvariantCulture, out var price) && price != 0 ? price : null;
            var rowNotes = Clean(row.Notes);
            if (rowNotes.Length == 0)
            {
                rowNotes = string.Join(" - ", new[]
                {
                    omNumber.Length > 0 ? $"أمر التحرك {omNumber}" : null,
                    exitVoucherNumber.Length > 0 ? $"وثيقة الخروج {exitVoucherNumber}" : null,
                }.Where(v => v is not null));
            }

            if (inv.Length == 0) inv = EquipmentCatalog.SuggestNextInventoryNumber($"INV-{docYear}-0000", usedInventory);
            if (usedInventory.Contains(inv))
            {
                errors.Add($"رقم الجرد {inv} مكرر في السجل (تم تخطي السطر {i + 1})");
                continue;
            }
            usedInventory.Add(inv);

            if (sn.Length > 0 && !EquipmentCatalog.AllowsRepeatedAccessoryNumber(null, des))
            {
                var key = sn.ToUpperInvariant();
                if (usedSerials.Contains(key))
                {
                    errors.Add($"الرقم التسلسلي {sn} مسجل مسبقاً (تم تخطي السطر {i + 1})");
                    continue;
                }
                usedSerials.Add(key);
            }

            var eqId = $"eq-{Guid.NewGuid()}";
            await db.ExecuteAsync("""
                INSERT INTO equipment (
                  id, inventory_number, designation, category_id, brand, model, serial_number,
                  accounting_unit_id, custodian_unit_id, location_id, technical_state, accounting_state, logistic_state,
                  notes, metadata_json, created_at, updated_at)
                VALUES (@eqId, @inv, @des, @categoryId, @brand, @model, @sn, @holder, @holder, @locationId,
                  'Functional', 'Registered', 'InStock', @notes, '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new { eqId, inv, des, categoryId = rowCat.Id, brand, model, sn = Null(sn), holder = holderUnitId, locationId = rowLoc?.Id ?? locationId, notes = Null(rowNotes) });

            await documents.RecordC11EntryAsync(new C11EquipmentEntry(
                docId, docNum, eqId, lineOffset + i + 1, rowCat.Code ?? "", des,
                string.Join(" - ", new[] { brand, model, sn }.Where(v => !string.IsNullOrEmpty(v))),
                inv, Null(sn), rowPrice, rowCat.Code ?? "",
                !string.IsNullOrEmpty(rowLoc?.Name) ? rowLoc.Name : rowLoc?.Code ?? "", targetUnit?.Name ?? "",
                user.UserId, $"imp-om-{inv}", "C1,C13", "C11-IMPORT-OM-1.0",
                JsonText.Serialize(new { inventory_number = inv, designation = des, state = "InStock" }),
                $"استيراد عتاد + C11 ({inv}) {(omNumber.Length > 0 ? $"[O.M: {omNumber}]" : "")}"));

            await acquisitions.AddReceivedOrderLineAsync(orderId, i + 1, des);
            importedCount++;
        }

        await audit.WriteAsync(user.UserId, "IMPORT_EQUIPMENT_OM", "Equipment", docId,
            new { c11_number = docNum, count = importedCount, om_number = omNumber }, user.IpAddress);

        return new ImportEquipmentResult(
            $"تم بنجاح استيراد {importedCount} جهاز وإنشاء سند C11 رقم {docNum} {(omNumber.Length > 0 ? $"المرتبط بأمر التحرك {omNumber}" : "")}",
            importedCount, errors, docId, docNum);
    }

    // ------------------------------------------------------------------ importEquipmentOnly

    private async Task<ImportEquipmentResult> ImportEquipmentOnlyAsync(ImportEquipmentCommand body, List<Ref> units, List<Ref> categories, List<Ref> locations)
    {
        var items = body.Items;
        if (items.Count == 0 || items.Count > 5000) throw new BusinessRuleException("يجب أن يحتوي الملف على 1 إلى 5000 جهاز", 400);
        var requested = !string.IsNullOrEmpty(body.LocationId) ? ImportFiles.Resolve(body.LocationId, locations) : null;
        if (!string.IsNullOrEmpty(body.LocationId) && requested is null) throw new BusinessRuleException("موقع التخزين المحدد غير متاح", 400);
        var warehouse = requested is not null
            ? await organisation.GetLocationWarehouseAsync(requested.Id)
            : await organisation.DefaultEquipmentLocationAsync();
        var holder = ImportFiles.Resolve(warehouse?.OrganizationalUnitId, units);
        if (holder is null || warehouse is null) throw new BusinessRuleException("يرجى تحديد الوحدة الحائزة وموقع التخزين قبل الاستيراد", 400);
        var confirmation = ConfirmDestination(body, [warehouse], items.Count);
        if (confirmation is not null) return confirmation;

        var existingInventory = (await db.QueryAsync<string>("SELECT inventory_number FROM equipment"))
            .Select(v => Clean(v).ToUpperInvariant()).ToHashSet();
        var existingSerials = (await db.QueryAsync<string>(
            "SELECT serial_number FROM equipment WHERE serial_number IS NOT NULL AND LTRIM(RTRIM(serial_number)) <> ''"))
            .Select(v => Clean(v).ToUpperInvariant()).ToHashSet();
        var batchInventory = new HashSet<string>();
        var batchSerials = new HashSet<string>();
        var errors = new List<string>();
        var rows = new List<(string Inventory, string Designation, string Serial, Ref? Category, ImportEquipmentRow Item)>();
        for (var index = 0; index < items.Count; index++)
        {
            var item = items[index];
            var line = index + 2;
            var inventory = Clean(item.InventoryNumber).ToUpperInvariant();
            var designation = Clean(item.Designation);
            var serial = Clean(item.SerialNumber);
            var serialKey = serial.ToUpperInvariant();
            var category = ImportFiles.Resolve(Or(item.CategoryId, item.CategoryCode), categories);
            if (inventory.Length == 0 || designation.Length == 0 || category is null) errors.Add($"السطر {line}: رقم الجرد والتسمية والصنف الصحيح حقول إجبارية");
            if (inventory.Length > 0 && (existingInventory.Contains(inventory) || batchInventory.Contains(inventory))) errors.Add($"السطر {line}: رقم الجرد {inventory} مكرر");
            if (serial.Length > 0 && (existingSerials.Contains(serialKey) || batchSerials.Contains(serialKey))) errors.Add($"السطر {line}: الرقم التسلسلي {serial} مكرر");
            if (inventory.Length > 0) batchInventory.Add(inventory);
            if (serial.Length > 0) batchSerials.Add(serialKey);
            rows.Add((inventory, designation, serial, category, item));
        }
        if (errors.Count > 0)
        {
            throw new BusinessRuleException(
                $"الاستيراد لم يبدأ: {string.Join("؛ ", errors.Take(5))}{(errors.Count > 5 ? $"؛ و{errors.Count - 5} أخطاء أخرى" : "")}", 409);
        }

        foreach (var (inventory, designation, serial, category, item) in rows)
        {
            var state = TechnicalStates.Contains(item.TechnicalState) ? item.TechnicalState : "Functional";
            await db.ExecuteAsync("""
                INSERT INTO equipment (
                  id, inventory_number, designation, category_id, brand, model, serial_number,
                  accounting_unit_id, custodian_unit_id, location_id, technical_state, accounting_state, logistic_state,
                  notes, metadata_json, created_at, updated_at)
                VALUES (@id, @inventory, @designation, @categoryId, @brand, @model, @serial, @holder, @holder, @locationId,
                  @state, 'Registered', 'InStock', @notes, @metadata, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new
            {
                id = $"eq-{Guid.NewGuid()}", inventory, designation, categoryId = category!.Id,
                brand = Null(Clean(item.Brand)), model = Null(Clean(item.Model)), serial = Null(serial),
                holder = holder.Id, locationId = warehouse.LocationId, state, notes = Null(Clean(item.Notes)),
                metadata = """{"imported_without_documents":true}""",
            });
        }
        await audit.WriteAsync(user.UserId, "IMPORT_EQUIPMENT_ONLY", "Equipment", null, new { count = rows.Count }, user.IpAddress);
        return new ImportEquipmentResult($"تم استيراد {rows.Count} جهاز دون إنشاء أمر تحرك أو سند C11", rows.Count, []);
    }

    /// <summary>confirmImportDestination : null si le responsable a déjà confirmé ces magasins.</summary>
    private static ImportEquipmentResult? ConfirmDestination(ImportEquipmentCommand body, IEnumerable<LocationWarehouseDto> destinations, int itemCount)
    {
        var list = destinations.ToList();
        var key = $"equipment:{string.Join(',', list.Select(d => d.WarehouseId).Distinct().Order(StringComparer.Ordinal))}";
        if (body.ConfirmedDestinationKey == key) return null;
        var names = list.Select(d => Or(d.WarehouseNameAr, d.WarehouseName)).Distinct().ToList();
        return new ImportEquipmentResult("يجب أن يؤكد المسؤول المخزن المستلم قبل استيراد الملف",
            RequiresDestinationConfirmation: true, DestinationKey: key, DestinationNames: names, AffectedCount: itemCount);
    }

    /// <summary>normalizeC11Number : « 2025/1 » ou « 15/2026 » → « C11 01/2025 » ; tout autre texte est conservé.</summary>
    internal static string NormalizeC11Number(string? value)
    {
        var raw = Clean(value);
        if (raw.Length == 0) return "";
        var body = C11Prefix().Replace(raw, "");
        var m = YearFirst().Match(body);
        if (m.Success) return $"C11 {m.Groups[2].Value.PadLeft(2, '0')}/{m.Groups[1].Value}";
        m = YearLast().Match(body);
        if (m.Success) return $"C11 {m.Groups[1].Value.PadLeft(2, '0')}/{m.Groups[2].Value}";
        return raw;
    }

    private static int DocumentYear(string? date)
    {
        var m = YearPrefix().Match((date ?? "").Trim());
        return m.Success ? int.Parse(m.Groups[1].Value) : DateTime.Today.Year;
    }

    private static DateTime ParseDate(string date) =>
        DateTime.TryParse(date, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : DateTime.Today;

    private static string Clean(string? value) => (value ?? "").Trim();

    private static string Or(string? value, string? fallback) => string.IsNullOrEmpty(value) ? fallback ?? "" : value;

    private static string? Null(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;

    [GeneratedRegex(@"^C\s*11[\s-]*", RegexOptions.IgnoreCase)]
    private static partial Regex C11Prefix();

    [GeneratedRegex(@"^(\d{4})\s*/\s*(\d{1,4})$")]
    private static partial Regex YearFirst();

    [GeneratedRegex(@"^(\d{1,4})\s*/\s*(\d{4})$")]
    private static partial Regex YearLast();

    [GeneratedRegex(@"^(\d{4})-")]
    private static partial Regex YearPrefix();
}
