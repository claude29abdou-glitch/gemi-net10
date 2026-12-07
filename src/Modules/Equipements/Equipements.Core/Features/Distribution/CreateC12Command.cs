using System.Text.Json.Nodes;
using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Equipements.Core.Features.Distribution;

/// <summary>Données d'un composant modifiées ou remplacées dans la fenêtre C12 (c12CompCustomizations).</summary>
public sealed class C12ComponentCustomization
{
    public string Designation { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Brand { get; set; } = "";
    public string Model { get; set; } = "";
    public string Notes { get; set; } = "";

    public C12ComponentCustomization Copy() => (C12ComponentCustomization)MemberwiseClone();
}

public sealed record C12ConsumableLine(string Id, decimal Quantity);

/// <summary>
/// PUT /api/equipment action « internal_transfer_multi » : bordereau de distribution interne C12 du matériel
/// (complet ou partiel pour un lot) et des consommables vers une structure, avec détenteur nominatif facultatif.
/// </summary>
public sealed record CreateC12Command(
    string? AccountingUnitId,
    string? TargetCustodianUnitId,
    string? TargetLocationId,
    string? PersonnelId,
    string? Notes,
    IReadOnlyList<string> EquipmentIds,
    IReadOnlyList<C12ConsumableLine> Consumables,
    IReadOnlyDictionary<string, List<string>> ComponentSelection,
    IReadOnlyDictionary<string, C12ComponentCustomization> Customizations) : ICommand<string>;

internal sealed class CreateC12Handler(
    IDbSession db, ICurrentUser user, IOrganisationApi organisation, IDocumentsApi documents, IConsommablesApi consumables)
    : ICommandHandler<CreateC12Command, string>
{
    private sealed record AccountingUnitRow(string Id, string Code, string Name, string? ParentId, bool IsAccountingEntity, string? ParentName);

    private sealed record UnitRow(string Id, string Code, string Name);

    private sealed record PersonRow(string Id, string? Matricule, string LastName, string FirstName, string? FullNameAr,
        string? RankTitle, string? RankLabelAr);

    private sealed record EquipmentRow(string Id, string InventoryNumber, string Designation, string CategoryId,
        string? Brand, string? Model, string? SerialNumber, string? ParentLotNumber);

    private sealed record ComponentRow(string Id, string? ComponentType, string Designation, string? Brand, string? Model,
        string? SerialNumber, string? Notes, int? SortOrder, string? ParentLotNumber, string? InventoryNumber, int? Quantity);

    public async Task<string> HandleAsync(CreateC12Command c, CancellationToken cancellationToken = default)
    {
        user.Demand(Operation.Equipment);

        var equipmentIds = c.EquipmentIds.Where(id => !string.IsNullOrEmpty(id)).Distinct().ToList();
        var requested = new Dictionary<string, decimal>();
        foreach (var item in c.Consumables)
        {
            if (string.IsNullOrEmpty(item.Id) || item.Quantity <= 0) throw new BusinessRuleException("يرجى إدخال كمية صحيحة لكل مستهلك", 400);
            requested[item.Id] = requested.GetValueOrDefault(item.Id) + item.Quantity;
        }
        if (equipmentIds.Count == 0 && requested.Count == 0) throw new BusinessRuleException("يرجى تحديد عتاد أو مستهلكات للتوزيع", 400);
        if (string.IsNullOrEmpty(c.TargetCustodianUnitId)) throw new BusinessRuleException("يرجى تحديد الوحدة الحائزة", 400);
        var targetUnitId = c.TargetCustodianUnitId;

        var locationId = !string.IsNullOrEmpty(c.TargetLocationId)
            ? c.TargetLocationId
            : await db.QueryFirstOrDefaultAsync<string>("SELECT id FROM storage_locations ORDER BY id ASC LIMIT 1") ?? "loc-main";

        var accountingUnit = await db.QueryFirstOrDefaultAsync<AccountingUnitRow>("""
            SELECT u.id, u.code, u.name, u.parent_id, u.is_accounting_entity, p.name AS parent_name
            FROM organizational_units u
            LEFT JOIN organizational_units p ON p.id = u.parent_id
            WHERE u.id = COALESCE(@id, (
              SELECT id FROM organizational_units WHERE is_accounting_entity = 1
              ORDER BY CASE WHEN parent_id IS NOT NULL THEN 0 ELSE 1 END, created_at LIMIT 1))
            """, new { id = string.IsNullOrEmpty(c.AccountingUnitId) ? null : c.AccountingUnitId });
        if (accountingUnit is null || !accountingUnit.IsAccountingEntity || string.IsNullOrEmpty(accountingUnit.ParentId))
        {
            throw new BusinessRuleException("يرجى اختيار وحدة محاسبة معتمدة لسند C12", 400);
        }

        var selectedEquipment = new List<EquipmentRow>();
        foreach (var id in equipmentIds)
        {
            selectedEquipment.Add(await db.QueryFirstOrDefaultAsync<EquipmentRow>("""
                SELECT id, inventory_number, designation, category_id, brand, model, serial_number, parent_lot_number
                FROM equipment WHERE id = @id
                """, new { id }) ?? throw new BusinessRuleException("أحد أجهزة العتاد المحددة غير موجود", 404));
        }
        var selectedConsumables = new List<(ConsumableStockDto Item, decimal Quantity)>();
        foreach (var (id, quantity) in requested)
        {
            var item = await consumables.GetAsync(id) ?? throw new BusinessRuleException("إحدى المواد المستهلكة المحددة غير موجودة", 404);
            selectedConsumables.Add((item, quantity));
        }
        var insufficient = selectedConsumables.FirstOrDefault(x => x.Item.StockQuantity < x.Quantity);
        if (insufficient.Item is not null) throw new BusinessRuleException($"الرصيد غير كاف للمادة {insufficient.Item.Designation}", 409);

        var targetUnit = await db.QueryFirstOrDefaultAsync<UnitRow>(
            "SELECT id, code, name FROM organizational_units WHERE id = @id", new { id = targetUnitId })
            ?? throw new BusinessRuleException("الوحدة الحائزة المحددة غير موجودة", 404);
        var profile = await organisation.GetProfileAsync();
        var personnelId = string.IsNullOrEmpty(c.PersonnelId) ? null : c.PersonnelId;
        PersonRow? person = null;
        if (personnelId is not null)
        {
            person = await db.QueryFirstOrDefaultAsync<PersonRow>("""
                SELECT p.id, p.matricule, p.last_name, p.first_name, p.full_name_ar, p.rank_title, r.label_ar AS rank_label_ar
                FROM personnel p
                LEFT JOIN ranks r ON r.id = p.rank_id
                WHERE p.id = @id
                """, new { id = personnelId }) ?? throw new BusinessRuleException("المستفيد المحدد غير موجود", 404);
        }
        var personRank = person is null ? "" : First(person.RankLabelAr, person.RankTitle) ?? "";

        var docNumber = await documents.NextAnnualNumberAsync("C12", DateTime.Now.Year);
        var docId = $"doc-{Guid.NewGuid()}";
        var notes = (c.Notes ?? "").Trim();

        // Instantané d'impression : lots (complets ou partiels), établissement, unités et bénéficiaire.
        var lots = new JsonArray();
        foreach (var eq in selectedEquipment)
        {
            var activeCount = await db.ExecuteScalarAsync<int>(
                "SELECT COUNT(*) FROM equipment_components WHERE equipment_id = @id AND is_active = 1", new { id = eq.Id });
            if (activeCount == 0) continue;
            var isPartial = c.ComponentSelection.TryGetValue(eq.Id, out var sel) && sel.Count < activeCount;
            var brandModel = Join(" ", eq.Brand, eq.Model);
            lots.Add(new JsonObject
            {
                ["id"] = eq.Id,
                ["inventory_number"] = eq.InventoryNumber,
                ["designation"] = eq.Designation,
                ["title"] = $"{eq.Designation}{(brandModel.Length > 0 ? $" ({brandModel})" : "")} [{eq.InventoryNumber}]{(isPartial ? " (توزيع جزئي)" : "")}",
                ["is_partial"] = isPartial,
            });
        }
        var snapshot = new JsonObject();
        if (lots.Count > 0) snapshot["lots"] = lots;
        snapshot["organization"] = new JsonObject
        {
            ["institution_name"] = profile?.InstitutionName ?? "",
            ["institution_name_fr"] = profile?.InstitutionNameFr ?? "",
            ["institution_acronym_fr"] = First(profile?.InstitutionAcronymFr) ?? "E.S.G",
            ["unit_name"] = profile?.UnitName ?? "",
            ["managing_service"] = profile?.ManagingService ?? "",
        };
        snapshot["source_unit"] = new JsonObject
        {
            ["id"] = accountingUnit.Id,
            ["code"] = accountingUnit.Code,
            ["name"] = accountingUnit.Name,
            ["parent_id"] = accountingUnit.ParentId,
            ["is_accounting_entity"] = 1,
            ["parent_name"] = accountingUnit.ParentName,
        };
        snapshot["target_unit"] = new JsonObject { ["id"] = targetUnit.Id, ["code"] = targetUnit.Code, ["name"] = targetUnit.Name };
        snapshot["movement_kind"] = "distribution";
        snapshot["movement_reason"] = notes.Length > 0 ? notes : "توزيع داخلي للعتاد والمستهلكات";
        snapshot["receiver_name"] = person is null ? "" : $"{person.LastName} {person.FirstName}";
        snapshot["receiver_name_ar"] = person?.FullNameAr ?? "";
        snapshot["receiver_rank"] = personRank;

        await documents.CreateC12Async(new C12DocumentHeader(
            docId, docNumber, "سند توزيع / تحويل داخلي للعتاد والمستهلكات", accountingUnit.Id, targetUnitId, personnelId,
            "C12-75300-WEB-1.0", JsonText.Write(snapshot)));

        var lineOrder = await documents.MaxLineOrderAsync(docId);

        foreach (var eq in selectedEquipment)
        {
            var beforeState = await EquipmentStateAsync(eq.Id);

            // Le détenteur nominatif précédent est clôturé ; le nouveau (facultatif) est ouvert sur ce C12.
            await db.ExecuteAsync("""
                UPDATE equipment_assignments SET effective_to = CURRENT_TIMESTAMP
                WHERE equipment_id = @id AND effective_to IS NULL
                """, new { id = eq.Id });
            if (person is not null)
            {
                var assignmentSnapshot = new JsonObject
                {
                    ["document_number"] = docNumber,
                    ["document_id"] = docId,
                    ["movement_kind"] = "distribution",
                    ["equipment"] = new JsonObject
                    {
                        ["id"] = eq.Id,
                        ["inventory_number"] = eq.InventoryNumber,
                        ["designation"] = eq.Designation,
                        ["brand"] = eq.Brand ?? "",
                        ["model"] = eq.Model ?? "",
                        ["serial_number"] = eq.SerialNumber ?? "",
                    },
                    ["personnel"] = new JsonObject
                    {
                        ["id"] = person.Id,
                        ["matricule"] = person.Matricule,
                        ["first_name"] = person.FirstName,
                        ["last_name"] = person.LastName,
                        ["full_name_ar"] = person.FullNameAr ?? "",
                        ["rank"] = personRank,
                    },
                    ["target_unit"] = new JsonObject { ["id"] = targetUnit.Id, ["code"] = targetUnit.Code, ["name"] = targetUnit.Name },
                };
                await db.ExecuteAsync("""
                    INSERT INTO equipment_assignments (
                      id, equipment_id, personnel_id, organizational_unit_id, document_id, assignment_type, effective_from, snapshot_json)
                    VALUES (@id, @equipmentId, @personnelId, @unitId, @docId, 'ASSIGNMENT', CURRENT_TIMESTAMP, @snapshot)
                    """, new
                {
                    id = $"assign-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}-{Guid.NewGuid().ToString("N")[..5]}",
                    equipmentId = eq.Id, personnelId, unitId = targetUnitId, docId, snapshot = JsonText.Write(assignmentSnapshot),
                });
            }

            await db.ExecuteAsync("""
                UPDATE equipment
                SET custodian_unit_id = @unitId, location_id = @locationId, logistic_state = 'InService', updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { id = eq.Id, unitId = targetUnitId, locationId });
            var afterState = await EquipmentStateAsync(eq.Id);

            var categoryCode = await db.QueryFirstOrDefaultAsync<string>(
                "SELECT code FROM equipment_categories WHERE id = @id", new { id = eq.CategoryId }) ?? "";
            var activeComponents = await db.QueryAsync<ComponentRow>("""
                SELECT id, component_type, designation, brand, model, serial_number, notes, sort_order, parent_lot_number,
                       inventory_number, quantity
                FROM equipment_components
                WHERE equipment_id = @id AND is_active = 1
                ORDER BY sort_order, created_at
                """, new { id = eq.Id });

            var hasSelection = c.ComponentSelection.TryGetValue(eq.Id, out var selection);
            var included = hasSelection ? activeComponents.Where(x => selection!.Contains(x.Id)).ToList() : activeComponents.ToList();

            if (hasSelection)
            {
                foreach (var excluded in activeComponents.Where(x => !selection!.Contains(x.Id)))
                {
                    await db.ExecuteAsync("""
                        UPDATE equipment_components
                        SET is_active = 0, status = 'Detached', detached_at = CURRENT_TIMESTAMP,
                            parent_lot_number = COALESCE(parent_lot_number, @lot),
                            source_notes = CONCAT(COALESCE(notes, ''), ' | مقتطع من الحزمة عند التوزيع بسند C12 رقم ', @docNumber),
                            updated_at = CURRENT_TIMESTAMP
                        WHERE id = @id
                        """, new { id = excluded.Id, lot = eq.InventoryNumber, docNumber });
                }
            }

            if (included.Count > 0)
            {
                // Un portable / tout-en-un a sa propre ligne (désignation + son S/N) avant ses accessoires ;
                // pour un poste fixe, c'est la ligne de l'unité centrale qui porte le numéro de série.
                if (!activeComponents.Any(x => EquipmentCatalog.IsSystemUnitComponent(x.ComponentType)))
                {
                    lineOrder++;
                    await documents.AddLineAsync(new DocumentLineEntry(
                        docId, lineOrder, eq.Id, null, null, categoryCode, eq.Designation,
                        Join(" - ", eq.Brand, eq.Model, eq.SerialNumber), eq.InventoryNumber, First(eq.SerialNumber),
                        1, 1, 0, null, 1, First(eq.ParentLotNumber) ?? eq.InventoryNumber));
                }
                foreach (var comp in included)
                {
                    lineOrder++;
                    var custom = c.Customizations.GetValueOrDefault(comp.Id);
                    var isSystemUnit = comp.ComponentType == "SYSTEM_UNIT";
                    var designation = First(custom?.Designation?.Trim()) ?? comp.Designation;
                    var serial = custom is not null
                        ? First(custom.SerialNumber?.Trim())
                        : First(comp.SerialNumber) ?? (isSystemUnit ? First(eq.SerialNumber) : null);
                    var (brand, model) = ComponentBrandModel(comp, eq, custom);
                    var inventoryNumber = First(custom?.InventoryNumber?.Trim()) ?? First(comp.InventoryNumber)
                        ?? $"{eq.InventoryNumber}/{Pad2(comp.SortOrder is > 0 ? comp.SortOrder.Value : lineOrder)}";

                    if (custom is not null)
                    {
                        await db.ExecuteAsync("""
                            UPDATE equipment_components
                            SET designation = @designation, serial_number = @serial, brand = @brand, model = @model,
                                inventory_number = @inventoryNumber, updated_at = CURRENT_TIMESTAMP
                            WHERE id = @id
                            """, new { id = comp.Id, designation, serial, brand, model, inventoryNumber });
                    }

                    var parentLot = First(comp.ParentLotNumber) ?? First(eq.ParentLotNumber) ?? eq.InventoryNumber;
                    var isPartial = hasSelection && included.Count < activeComponents.Count;
                    var showOriginTag = parentLot != eq.InventoryNumber || isPartial;
                    var nomenclature = showOriginTag
                        ? $"{eq.Designation} ({designation}) [أصل: {parentLot}]"
                        : $"{eq.Designation} ({designation})";
                    var details = Join(" - ", brand, model, showOriginTag ? $"أصل الحزمة: {parentLot}" : null,
                        First(custom?.Notes?.Trim()) ?? comp.Notes);
                    // Les accessoires comptés (câbles...) portent leur quantité ; un élément suivi par S/N vaut 1.
                    decimal quantity = serial is not null ? 1 : Math.Max(1, comp.Quantity ?? 1);

                    await documents.AddLineAsync(new DocumentLineEntry(
                        docId, lineOrder, eq.Id, comp.Id, null, categoryCode, nomenclature, details, inventoryNumber, serial,
                        quantity, quantity, 0, null, 1, parentLot));

                    await db.ExecuteAsync("""
                        UPDATE equipment_components
                        SET status = 'Distributed', c12_document_id = @docId, updated_at = CURRENT_TIMESTAMP
                        WHERE id = @id
                        """, new { id = comp.Id, docId });
                }
            }
            else
            {
                lineOrder++;
                var parentLot = First(eq.ParentLotNumber);
                await documents.AddLineAsync(new DocumentLineEntry(
                    docId, lineOrder, eq.Id, null, null, categoryCode,
                    parentLot is null ? eq.Designation : $"{eq.Designation} [أصل: {parentLot}]",
                    Join(" - ", eq.Brand, eq.Model, eq.SerialNumber, parentLot is null ? null : $"مقتطع من الحزمة: {parentLot}"),
                    eq.InventoryNumber, First(eq.SerialNumber), 1, 1, 0, null, 1, parentLot ?? eq.InventoryNumber));
            }

            await documents.RecordMovementAsync(new AssetMovementEntry(
                docId, docNumber, "C12", eq.Id, "InternalAssetDistribution", "Internal", "C1,U1", user.UserId,
                $"c12-{eq.Id}-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}", "C12-WEB-1.0", beforeState, afterState));
        }

        foreach (var (item, quantity) in selectedConsumables)
        {
            var distributed = await consumables.TryDistributeAsync(new ConsumableDistribution(
                item.Id, docId, quantity, personnelId, targetUnitId, docNumber, notes.Length > 0 ? notes : null, user.UserId));
            if (!distributed) throw new BusinessRuleException($"الرصيد غير كاف للمادة {item.Designation}", 409);

            lineOrder++;
            await documents.AddLineAsync(new DocumentLineEntry(
                docId, lineOrder, null, null, item.Id, item.Code ?? "", item.Designation, "", null, null,
                quantity, quantity, 0, null, item.StockQuantity - quantity, null));
        }

        return "تم تنفيذ التوزيع الداخلي (C12) بنجاح وتحديث بطاقات C1/U1";
    }

    /// <summary>Ligne complète du matériel en JSON (before_state / after_state, comme JSON.stringify(row)).</summary>
    private async Task<string> EquipmentStateAsync(string id)
    {
        var row = await db.QueryFirstOrDefaultAsync<dynamic>("SELECT * FROM equipment WHERE id = @id", new { id });
        return row is null ? "{}" : JsonText.Serialize(new Dictionary<string, object?>((IDictionary<string, object?>)row));
    }

    /// <summary>componentBrandModel : seule l'unité centrale reprend la marque / le modèle de l'appareil.</summary>
    private static (string Brand, string Model) ComponentBrandModel(ComponentRow component, EquipmentRow equipment, C12ComponentCustomization? custom)
    {
        static string Own(string? customValue, string? value) =>
            !string.IsNullOrWhiteSpace(customValue) ? customValue.Trim() : (value ?? "").Trim();
        var brand = Own(custom?.Brand, component.Brand);
        var model = Own(custom?.Model, component.Model);
        if (!EquipmentCatalog.IsSystemUnitComponent(component.ComponentType)) return (brand, model);
        return (brand.Length > 0 ? brand : (equipment.Brand ?? "").Trim(), model.Length > 0 ? model : (equipment.Model ?? "").Trim());
    }

    private static string Pad2(int value) => value.ToString().PadLeft(2, '0');

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));

    private static string Join(string separator, params string?[] values) =>
        string.Join(separator, values.Where(v => !string.IsNullOrEmpty(v)));
}
