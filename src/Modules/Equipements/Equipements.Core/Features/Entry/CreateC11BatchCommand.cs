using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Equipements.Core.Features.Entry;

/// <summary>Données communes du bordereau C11 (section 1 de la fenêtre d'entrée groupée).</summary>
public sealed class C11SharedForm
{
    public string DocumentNumber { get; set; } = "";
    public string MovementOrderNumber { get; set; } = "";
    public string MovementOrderDate { get; set; } = "";
    public string EquipmentPlanYear { get; set; } = "";
    public string DocumentDate { get; set; } = DateTime.Today.ToString("yyyy-MM-dd");
    public string ExitVoucherNumber { get; set; } = "";
    public string ExitVoucherDate { get; set; } = "";
    public bool IsOutOfPlan { get; set; }
    public string AccountingUnitId { get; set; } = "";
    public string CustodianUnitId { get; set; } = "";
    public string LocationId { get; set; } = "";
    public string Notes { get; set; } = "";
}

/// <summary>Un équipement du bordereau (ligne « flattened » de submitBatch).</summary>
public sealed class C11ItemForm
{
    public string InventoryNumber { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string CategoryId { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string Designation { get; set; } = "";
    public Dictionary<string, string> Metadata { get; set; } = [];
    public string Notes { get; set; } = "";
    public List<ComponentForm> Components { get; set; } = [];
}

public sealed record C11BatchResult(string Message, string DocumentId, string DocumentNumber, IReadOnlyList<string> EquipmentIds);

/// <summary>POST /api/equipment : un bordereau C11 unique pour plusieurs équipements (au plus 250).</summary>
public sealed record CreateC11BatchCommand(C11SharedForm Shared, IReadOnlyList<C11ItemForm> Items) : ICommand<C11BatchResult>;

internal sealed partial class CreateC11BatchHandler(
    IDbSession db, ICurrentUser user, IAuditLog audit, IOrganisationApi organisation, IDocumentsApi documents)
    : ICommandHandler<CreateC11BatchCommand, C11BatchResult>
{
    private sealed record CategoryRow(string Id, string Code, string? Name, string? NameFr, string? NameAr, string? MetadataSchema);

    private sealed record SerialRow(string? SerialNumber, string? Designation, string? ComponentType);

    private sealed record Prepared(string Id, string InventoryNumber, string SerialNumber, string Designation, CategoryRow Category,
        string Brand, string Model, string Notes, JsonObject Metadata, List<CleanComponent> Components);

    public async Task<C11BatchResult> HandleAsync(CreateC11BatchCommand command, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Equipment)) throw new BusinessRuleException("ليس لديك صلاحية إضافة العتاد", 403);

        var s = command.Shared;
        var items = command.Items;
        var accountingUnitId = (s.AccountingUnitId ?? "").Trim();
        var custodianUnitId = (s.CustodianUnitId ?? "").Trim();
        var documentDate = string.IsNullOrEmpty(s.DocumentDate) ? DateTime.Today.ToString("yyyy-MM-dd") : s.DocumentDate;

        if (items.Count == 0) throw new BusinessRuleException("أضف جهازاً واحداً على الأقل إلى سند C11", 400);
        if (items.Count > 250) throw new BusinessRuleException("لا يمكن أن يتجاوز سند C11 الواحد 250 جهازاً", 400);
        if (accountingUnitId.Length == 0 || custodianUnitId.Length == 0) throw new BusinessRuleException("الوحدة الممونة والوحدة المستفيدة حقول إجبارية", 400);

        var locationId = (s.LocationId ?? "").Trim();
        if (locationId.Length == 0) locationId = await organisation.DefaultStorageLocationIdAsync(accountingUnitId) ?? "";
        // La source du C11 (fournisseur externe, ex. DCNSI) ne détient jamais le matériel : le détenteur est l'unité du magasin.
        var holderUnitId = await organisation.ResolveHolderUnitIdAsync(locationId, custodianUnitId);
        if (locationId.Length == 0) throw new BusinessRuleException("لا يوجد موقع افتراضي مرتبط بالمخازن", 400);

        var providedNumber = (s.DocumentNumber ?? "").Trim().ToUpperInvariant();
        if (providedNumber.Length > 0 && await documents.FindByNumberAsync(providedNumber) is not null)
        {
            throw new BusinessRuleException($"رقم السند {providedNumber} مستعمل مسبقاً", 409);
        }

        var usedInventory = (await db.QueryAsync<string>("SELECT inventory_number FROM equipment"))
            .Select(v => v.Trim().ToUpperInvariant()).ToHashSet();
        var usedSerials = (await db.QueryAsync<SerialRow>("""
            SELECT serial_number, designation, NULL AS component_type FROM equipment
            WHERE serial_number IS NOT NULL AND LTRIM(RTRIM(serial_number)) <> ''
            UNION ALL
            SELECT serial_number, designation, component_type FROM equipment_components
            WHERE is_active = 1 AND serial_number IS NOT NULL AND LTRIM(RTRIM(serial_number)) <> ''
            """))
            .Where(r => !EquipmentCatalog.AllowsRepeatedAccessoryNumber(r.ComponentType, r.Designation))
            .Select(r => r.SerialNumber!.Trim().ToUpperInvariant())
            .ToHashSet();

        var year = DocumentYear(documentDate);
        var categoryCache = new Dictionary<string, CategoryRow?>();
        var prepared = new List<Prepared>();
        for (var index = 0; index < items.Count; index++)
        {
            var item = items[index];
            var categoryId = (item.CategoryId ?? "").Trim();
            if (!categoryCache.TryGetValue(categoryId, out var category))
            {
                category = await db.QueryFirstOrDefaultAsync<CategoryRow>(
                    "SELECT id, code, name, name_fr, name_ar, metadata_schema FROM equipment_categories WHERE id = @categoryId", new { categoryId });
                categoryCache[categoryId] = category;
            }
            if (category is null) throw new BusinessRuleException($"صنف العتاد غير صالح في السطر {index + 1}", 400);

            var brand = (item.Brand ?? "").Trim();
            var model = (item.Model ?? "").Trim();
            var categoryRef = new CategoryRef(category.Id, category.Code, category.Name, category.NameFr, category.NameAr);
            var designation = (item.Designation ?? "").Trim();
            if (designation.Length == 0) designation = EquipmentCatalog.ComposeDesignation(categoryRef, brand, model);
            if (designation.Length == 0) throw new BusinessRuleException($"تسمية العتاد مطلوبة في السطر {index + 1}", 400);

            var inventory = (item.InventoryNumber ?? "").Trim().ToUpperInvariant();
            if (inventory.Length == 0) inventory = EquipmentCatalog.SuggestNextInventoryNumber($"INV-{year}-0000", usedInventory);
            if (usedInventory.Contains(inventory)) throw new BusinessRuleException($"رقم الجرد {inventory} مكرر أو مسجل مسبقاً", 409);
            usedInventory.Add(inventory);

            var serial = (item.SerialNumber ?? "").Trim();
            var serialKey = serial.ToUpperInvariant();
            var repeatable = EquipmentCatalog.AllowsRepeatedAccessoryNumber(null, designation);
            if (serialKey.Length > 0 && !repeatable && usedSerials.Contains(serialKey))
            {
                throw new BusinessRuleException($"الرقم التسلسلي {serial} مكرر أو موجود مسبقاً", 409);
            }
            if (serialKey.Length > 0 && !repeatable) usedSerials.Add(serialKey);

            if (item.Components.Count > 50) throw new BusinessRuleException($"لا يمكن أن يتجاوز عدد مكوّنات الجهاز 50 في السطر {index + 1}", 400);
            var components = ComponentRules.Clean(item.Components).Select(c => c with { Id = $"cmp-{Guid.NewGuid()}" }).ToList();
            foreach (var component in components)
            {
                var key = component.SerialNumber.ToUpperInvariant();
                var componentRepeatable = EquipmentCatalog.AllowsRepeatedAccessoryNumber(component.ComponentType, component.Designation);
                if (key.Length > 0 && !componentRepeatable && usedSerials.Contains(key))
                {
                    throw new BusinessRuleException($"الرقم التسلسلي {component.SerialNumber} للمكوّن «{component.Designation}» مكرر أو موجود مسبقاً", 409);
                }
                if (key.Length > 0 && !componentRepeatable) usedSerials.Add(key);
            }

            var fields = EquipmentCatalog.MetadataFieldsFor(category.Code, category.MetadataSchema);
            var metadataSource = new JsonObject();
            foreach (var (key, value) in item.Metadata) metadataSource[key] = value;
            prepared.Add(new Prepared($"eq-{Guid.NewGuid()}", inventory, serial, designation, category, brand, model,
                (item.Notes ?? "").Trim(), EquipmentCatalog.CleanMetadata(metadataSource, fields), components));
        }

        var units = await organisation.GetUnitsAsync(activeOnly: false);
        var sourceUnit = units.FirstOrDefault(u => u.Id == accountingUnitId);
        var targetUnit = units.FirstOrDefault(u => u.Id == custodianUnitId);
        var storageLocation = (await organisation.GetStorageLocationsAsync(activeOnly: false)).FirstOrDefault(l => l.Id == locationId);
        var profile = await organisation.GetProfileAsync();

        var documentNumber = providedNumber.Length > 0 ? providedNumber : await documents.NextAnnualNumberAsync("C11", year);
        var documentId = $"doc-{Guid.NewGuid()}";
        string Opt(string? v) => v ?? "";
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
            ["source_unit"] = sourceUnit is null ? null : new JsonObject { ["id"] = sourceUnit.Id, ["code"] = sourceUnit.Code, ["name"] = sourceUnit.Name },
            ["target_unit"] = targetUnit is null ? null : new JsonObject { ["id"] = targetUnit.Id, ["code"] = targetUnit.Code, ["name"] = targetUnit.Name },
            ["c11_operation"] = "receipt",
            ["c11_operation_label"] = "تحميل - استلام",
            ["c11_movement_order_number"] = Opt(s.MovementOrderNumber),
            ["c11_movement_order_date"] = Opt(s.MovementOrderDate),
            ["c11_plan_year"] = Opt(s.EquipmentPlanYear),
            ["c11_document_date"] = documentDate,
            ["c11_exit_voucher_number"] = Opt(s.ExitVoucherNumber),
            ["c11_exit_voucher_date"] = Opt(s.ExitVoucherDate),
            ["c11_is_out_of_plan"] = s.IsOutOfPlan,
            ["c11_supporting_document"] = string.Join(" — ", new[] { s.ExitVoucherNumber, s.ExitVoucherDate }.Where(v => !string.IsNullOrEmpty(v))),
            ["c11_dispatch_reference"] = string.Join(" — ", new[] { s.MovementOrderNumber, s.MovementOrderDate }.Where(v => !string.IsNullOrEmpty(v))),
            ["c11_transfer_reference"] = string.IsNullOrWhiteSpace(s.Notes) ? "إدخال خارجي جماعي للعتاد غير المستهلك" : s.Notes.Trim(),
            ["c11_item_count"] = prepared.Count,
            ["c11_expected_lines"] = new JsonArray(prepared.Select(p => (JsonNode)new JsonObject { ["designation"] = p.Designation, ["quantity"] = 1 }).ToArray()),
        };

        await documents.CreateC11Async(new C11DocumentHeader(
            documentId, documentNumber, $"سند إدخال خارجي جماعي ({prepared.Count} جهاز)", ParseDate(documentDate),
            accountingUnitId, custodianUnitId, Null(s.MovementOrderNumber), Null(s.MovementOrderDate), Null(s.EquipmentPlanYear),
            Null(s.ExitVoucherNumber), Null(s.ExitVoucherDate), s.IsOutOfPlan, string.IsNullOrWhiteSpace(s.Notes) ? null : s.Notes.Trim(),
            "C11-75300-WEB-2.0", JsonText.Write(snapshot)));

        var defaults = await ComponentRules.LoadDefaultCategoriesAsync(db);
        for (var index = 0; index < prepared.Count; index++)
        {
            var item = prepared[index];
            await db.ExecuteAsync("""
                INSERT INTO equipment (
                  id, inventory_number, designation, category_id, brand, model, serial_number,
                  accounting_unit_id, custodian_unit_id, location_id, technical_state, accounting_state, logistic_state,
                  notes, metadata_json, created_at, updated_at)
                VALUES (@Id, @InventoryNumber, @Designation, @categoryId, @brand, @model, @serial,
                  @holder, @holder, @locationId, 'Functional', 'Registered', 'InStock', @notes, @metadata, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new
            {
                item.Id, item.InventoryNumber, item.Designation, categoryId = item.Category.Id, brand = Null(item.Brand), model = Null(item.Model),
                serial = Null(item.SerialNumber), holder = holderUnitId, locationId, notes = Null(item.Notes), metadata = JsonText.Write(item.Metadata),
            });

            for (var c = 0; c < item.Components.Count; c++)
            {
                var component = item.Components[c];
                await db.ExecuteAsync("""
                    INSERT INTO equipment_components (
                      id, equipment_id, component_type, designation, brand, model, serial_number, inventory_number,
                      category_id, notes, sort_order, original_equipment_id, parent_lot_number, status)
                    VALUES (@Id, @equipmentId, @ComponentType, @Designation, @brand, @model, @serial, @inventoryNumber,
                      @categoryId, @notes, @SortOrder, @equipmentId, @lot, 'InLot')
                    """, new
                {
                    component.Id, equipmentId = item.Id, component.ComponentType, component.Designation,
                    brand = Null(component.Brand), model = Null(component.Model), serial = Null(component.SerialNumber),
                    inventoryNumber = component.InventoryNumber.Length > 0 ? component.InventoryNumber : $"{item.InventoryNumber}/{c + 1:00}",
                    categoryId = ComponentRules.CategoryFor(component, defaults, item.Category.Id),
                    notes = Null(component.Notes), component.SortOrder, lot = item.InventoryNumber,
                });
            }

            var componentDetails = item.Components.Where(c => c.SerialNumber.Length > 0).Select(c => $"{c.Designation}: {c.SerialNumber}");
            await documents.RecordC11EntryAsync(new C11EquipmentEntry(
                documentId, documentNumber, item.Id, index + 1, item.Category.Code ?? "", item.Designation,
                string.Join(" - ", new[] { item.Brand, item.Model, item.SerialNumber }.Concat(componentDetails).Where(v => !string.IsNullOrEmpty(v))),
                item.InventoryNumber, Null(item.SerialNumber), null, item.Category.Code ?? "",
                EquipmentView(storageLocation?.Name, storageLocation?.Code), targetUnit?.Name ?? "",
                user.UserId, $"entry-{item.InventoryNumber}", "C1", "C11-WEB-2.0",
                JsonText.Serialize(new { inventory_number = item.InventoryNumber, designation = item.Designation, state = "InStock" })));

            await audit.WriteAsync(user.UserId, "EQUIPMENT_ENTRY_C11", "Equipment", item.Id,
                $"تسجيل عتاد جديد برقم الجرد {item.InventoryNumber} عبر السند {documentNumber}", user.IpAddress);
        }

        return new C11BatchResult($"تم حفظ سند C11 رقم {documentNumber} وتسجيل {prepared.Count} جهازاً بنجاح",
            documentId, documentNumber, prepared.Select(p => p.Id).ToList());
    }

    private static string EquipmentView(string? name, string? code) => !string.IsNullOrEmpty(name) ? name : code ?? "";

    private static string? Null(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;

    /// <summary>documentYear : année d'une date « AAAA-… », sinon l'année en cours.</summary>
    internal static int DocumentYear(string? date)
    {
        var match = YearPrefix().Match((date ?? "").Trim());
        return match.Success ? int.Parse(match.Groups[1].Value) : DateTime.Today.Year;
    }

    internal static DateTime ParseDate(string? date) =>
        DateTime.TryParse(date, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var d) ? d : DateTime.Today;

    [GeneratedRegex(@"^(\d{4})-")]
    private static partial Regex YearPrefix();
}
