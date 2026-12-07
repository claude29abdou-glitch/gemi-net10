using System.Text.RegularExpressions;
using GEMI.Modules.Equipements.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;

namespace GEMI.Modules.Equipements.Core.Api;

/// <summary>
/// Bon de sortie d'un ordre de mouvement (app/api/acquisitions/route.js) : entrée détaillée du matériel au registre
/// (receiveEquipment) et modification du matériel reçu et de sa composition (updateExitVoucher).
/// </summary>
internal sealed partial class EquipementsApi
{
    private sealed class AcqCategoryRow
    {
        public string Id { get; set; } = "";
        public string Code { get; set; } = "";
        public string? Name { get; set; }
        public string? NameFr { get; set; }
        public string? NameAr { get; set; }
    }

    private sealed class AcqSerialRow
    {
        public string? SerialNumber { get; set; }
        public string? Designation { get; set; }
        public string? ComponentType { get; set; }
    }

    private sealed class AcqEquipmentRow
    {
        public string Id { get; set; } = "";
        public string InventoryNumber { get; set; } = "";
        public string? Designation { get; set; }
        public string? Brand { get; set; }
        public string? Model { get; set; }
        public string? SerialNumber { get; set; }
        public string? LogisticState { get; set; }
        public string CategoryId { get; set; } = "";
    }

    private sealed class AcqExistingComponent
    {
        public string Id { get; set; } = "";
        public string? ComponentType { get; set; }
        public string? CategoryId { get; set; }
        public string? Designation { get; set; }
        public string? Brand { get; set; }
        public string? Model { get; set; }
        public string? SerialNumber { get; set; }
        public string? InventoryNumber { get; set; }
        public int? Quantity { get; set; }
        public string? Notes { get; set; }
        public int IsActive { get; set; } = 1;
        public string? Status { get; set; }
        public string? C12DocumentId { get; set; }
        public string? DetachedAt { get; set; }

        public bool Protected => IsActive == 0 || Status is "Detached" or "ConvertedToAsset"
            || !string.IsNullOrEmpty(C12DocumentId) || !string.IsNullOrEmpty(DetachedAt);
    }

    private sealed record AcqComponent(
        string Id, string ComponentType, string? CategoryId, string Designation, string Brand, string Model,
        string SerialNumber, string InventoryNumber, int Quantity, string Notes);

    private sealed class AcqFinalComponent
    {
        public string? Designation { get; set; }
        public string? SerialNumber { get; set; }
        public int? Quantity { get; set; }
    }

    // ------------------------------------------------------------------ entrée du bon de sortie

    public async Task<IReadOnlyList<AcquiredEquipmentResult>> RegisterAcquiredEquipmentAsync(AcquiredEquipmentBatch batch)
    {
        if (batch.Items.Count == 0) return [];
        var categoryList = await LoadAcquisitionCategoriesAsync();
        var categories = categoryList.ToDictionary(c => c.Id);
        var usedInventory = (await db.QueryAsync<string>("SELECT inventory_number FROM equipment"))
            .Select(v => (v ?? "").Trim().ToUpperInvariant()).ToHashSet();
        var usedSerials = (await db.QueryAsync<AcqSerialRow>("""
            SELECT e.serial_number, e.designation, NULL AS component_type FROM equipment e
            WHERE e.serial_number IS NOT NULL AND LTRIM(RTRIM(e.serial_number)) <> ''
            UNION ALL
            SELECT ec.serial_number, ec.designation, ec.component_type FROM equipment_components ec
            WHERE ec.is_active = 1 AND ec.serial_number IS NOT NULL AND LTRIM(RTRIM(ec.serial_number)) <> ''
            """))
            .Where(r => !EquipmentCatalog.AllowsRepeatedAccessoryNumber(r.ComponentType, r.Designation))
            .Select(r => r.SerialNumber!.Trim().ToUpperInvariant())
            .ToHashSet();
        var inventoryYear = AcquisitionYear(batch.VoucherDate).ToString();

        var prepared = new List<(AcquiredEquipmentInput Row, CategoryRef Category, string Designation, string Inventory, string Serial, List<AcqComponent> Components)>();
        for (var index = 0; index < batch.Items.Count; index++)
        {
            var row = batch.Items[index];
            var label = $"السطر {index + 1}";
            if (!categories.TryGetValue(row.CategoryId ?? "", out var category))
            {
                throw new BusinessRuleException($"اختر صنف العتاد في {label}", 400);
            }
            var designation = (row.Designation ?? "").Trim();
            if (designation.Length == 0) throw new BusinessRuleException($"تسمية العتاد مطلوبة في {label}", 400);
            // Un lot bureautique n'a pas de N° de série propre (c'est son unité centrale qui le porte) ;
            // un portable ou un tout-en-un garde le sien (ses composants ne sont que des accessoires).
            var serial = ItemCarriesOwnSerial(row.Components) ? (row.SerialNumber ?? "").Trim() : "";
            var inventory = (row.InventoryNumber ?? "").Trim().ToUpperInvariant();
            if (inventory.Length == 0) inventory = EquipmentCatalog.SuggestNextInventoryNumber($"INV-{inventoryYear}-0000", usedInventory);
            if (usedInventory.Contains(inventory)) throw new BusinessRuleException($"رقم الجرد {inventory} مكرر أو مسجل مسبقاً", 409);
            usedInventory.Add(inventory);

            var serialKey = serial.ToUpperInvariant();
            if (serialKey.Length > 0 && !EquipmentCatalog.AllowsRepeatedAccessoryNumber(null, designation))
            {
                if (usedSerials.Contains(serialKey)) throw new BusinessRuleException($"الرقم التسلسلي {serial} مكرر أو موجود مسبقاً", 409);
                usedSerials.Add(serialKey);
            }

            if (row.Components.Count > 50) throw new BusinessRuleException($"لا يمكن أن يتجاوز عدد مكوّنات الجهاز 50 في {label}", 400);
            var components = CleanAcquiredComponents(row.Components, categoryList).Select((c, cIdx) => c with
            {
                Id = $"cmp-{Guid.NewGuid()}",
                CategoryId = c.CategoryId is { } id && categories.ContainsKey(id)
                    ? id
                    : EquipmentCatalog.DefaultCategoryForComponentType(c.ComponentType, categoryList)?.Id ?? category.Id,
                InventoryNumber = c.InventoryNumber.Length > 0 ? c.InventoryNumber : $"{inventory}/{cIdx + 1:00}",
            }).ToList();
            foreach (var component in components)
            {
                var key = component.SerialNumber.ToUpperInvariant();
                if (key.Length == 0 || EquipmentCatalog.AllowsRepeatedAccessoryNumber(component.ComponentType, component.Designation)) continue;
                if (usedSerials.Contains(key))
                {
                    throw new BusinessRuleException(
                        $"الرقم التسلسلي {component.SerialNumber} للمكوّن «{component.Designation}» مكرر أو موجود مسبقاً ({label})", 409);
                }
                usedSerials.Add(key);
            }
            prepared.Add((row, category, designation, inventory, serial, components));
        }

        var results = new List<AcquiredEquipmentResult>();
        foreach (var (row, category, designation, inventory, serial, components) in prepared)
        {
            var equipmentId = $"eq-{Guid.NewGuid()}";
            var brand = (row.Brand ?? "").Trim();
            var model = (row.Model ?? "").Trim();
            await db.ExecuteAsync("""
                INSERT INTO equipment (
                  id, inventory_number, designation, category_id, brand, model, serial_number,
                  accounting_unit_id, custodian_unit_id, location_id,
                  technical_state, accounting_state, logistic_state, notes, metadata_json, created_at, updated_at)
                VALUES (@equipmentId, @inventory, @designation, @categoryId, @brand, @model, @serial,
                  @holder, @holder, @location, 'Functional', 'Registered', 'InStock', @notes, '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new
            {
                equipmentId, inventory, designation, categoryId = category.Id, brand = AcqNull(brand), model = AcqNull(model),
                serial = AcqNull(serial), holder = batch.HolderUnitId, location = batch.LocationId, notes = batch.Notes,
            });
            for (var cIdx = 0; cIdx < components.Count; cIdx++)
            {
                var component = components[cIdx];
                await db.ExecuteAsync("""
                    INSERT INTO equipment_components (
                      id, equipment_id, component_type, designation, brand, model, serial_number, inventory_number,
                      category_id, notes, sort_order, original_equipment_id, parent_lot_number, status, quantity, is_active,
                      created_at, updated_at)
                    VALUES (@Id, @equipmentId, @ComponentType, @Designation, @brand, @model, @serial, @InventoryNumber,
                      @CategoryId, @notes, @sortOrder, @equipmentId, @inventory, 'InLot', @Quantity, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """, new
                {
                    component.Id, equipmentId, component.ComponentType, component.Designation, brand = AcqNull(component.Brand),
                    model = AcqNull(component.Model), serial = AcqNull(component.SerialNumber), component.InventoryNumber,
                    component.CategoryId, notes = AcqNull(component.Notes), sortOrder = cIdx + 1, inventory, component.Quantity,
                });
            }
            var details = ComponentDetails(components.Select(c => (c.Designation, c.SerialNumber, c.Quantity)));
            results.Add(new AcquiredEquipmentResult(equipmentId, row.LineId, inventory, designation, category.Code ?? "",
                AcqNull(serial), JoinDetails(brand, model, serial, details)));
        }
        return results;
    }

    // ------------------------------------------------------------------ modification du bon de sortie

    public async Task<AcquiredEquipmentUpdate?> UpdateAcquiredEquipmentAsync(AcquiredEquipmentEdit edit)
    {
        var equipment = await db.QueryFirstOrDefaultAsync<AcqEquipmentRow>("""
            SELECT id, inventory_number, designation, brand, model, serial_number, logistic_state, category_id
            FROM equipment WHERE id = @id
            """, new { id = edit.EquipmentId })
            ?? throw new BusinessRuleException("La liste des articles a changé. Rechargez le bon de sortie.", 409);

        // Composition complète envoyée par la fenêtre (clavier, souris, chargeur… compris) : préparée avant toute écriture.
        List<AcqComponent>? cleaned = null;
        var removed = new List<AcqExistingComponent>();
        var planChanged = false;
        if (edit.Components is not null)
        {
            var categoryList = await LoadAcquisitionCategoriesAsync();
            var categoryIds = categoryList.Select(c => c.Id).ToHashSet();
            var existing = (await db.QueryAsync<AcqExistingComponent>("""
                SELECT id, component_type, category_id, designation, brand, model, serial_number, inventory_number, quantity, notes,
                       is_active, status, c12_document_id, detached_at
                FROM equipment_components WHERE equipment_id = @id ORDER BY sort_order, created_at
                """, new { id = equipment.Id })).ToList();
            var existingById = existing.ToDictionary(c => c.Id);
            var rawIds = edit.Components.Select(c => (c.Id ?? "").Trim()).Where(id => id.Length > 0).ToList();
            if (rawIds.Distinct().Count() != rawIds.Count || rawIds.Any(id => !existingById.ContainsKey(id)))
            {
                throw new BusinessRuleException($"La liste des composants de {equipment.InventoryNumber} a changé. Rechargez le bon de sortie.", 409);
            }
            if (edit.Components.Count > 50)
            {
                throw new BusinessRuleException($"Le matériel {equipment.InventoryNumber} ne peut pas dépasser 50 composants.", 400);
            }

            var nextInventory = (edit.InventoryNumber ?? "").Trim().ToUpperInvariant() is { Length: > 0 } n ? n : equipment.InventoryNumber;
            cleaned = CleanAcquiredComponents(edit.Components, categoryList).Select((component, index) =>
            {
                var previous = component.Id.Length > 0 ? existingById.GetValueOrDefault(component.Id) : null;
                var componentInventory = component.InventoryNumber.Length > 0 ? component.InventoryNumber : $"{nextInventory}/{index + 1:00}";
                if (previous is not null && nextInventory != equipment.InventoryNumber
                    && componentInventory.StartsWith($"{equipment.InventoryNumber}/", StringComparison.Ordinal))
                {
                    componentInventory = nextInventory + componentInventory[equipment.InventoryNumber.Length..];
                }
                return component with
                {
                    Id = previous?.Id ?? "",
                    CategoryId = previous is not null
                        ? previous.CategoryId
                        : component.CategoryId is { } id && categoryIds.Contains(id)
                            ? id
                            : EquipmentCatalog.DefaultCategoryForComponentType(component.ComponentType, categoryList)?.Id ?? equipment.CategoryId,
                    InventoryNumber = componentInventory,
                };
            }).ToList();

            var keptIds = cleaned.Where(c => c.Id.Length > 0).Select(c => c.Id).ToHashSet();
            removed = existing.Where(c => !keptIds.Contains(c.Id)).ToList();
            var protectedRemoved = removed.FirstOrDefault(c => c.Protected);
            if (protectedRemoved is not null)
            {
                throw new BusinessRuleException(
                    $"Le composant « {protectedRemoved.Designation} » est déjà détaché ou utilisé et ne peut être retiré du bon.", 409);
            }
            foreach (var component in cleaned)
            {
                var previous = component.Id.Length > 0 ? existingById.GetValueOrDefault(component.Id) : null;
                if (previous is not null && previous.Protected && Comparable(component) != Comparable(previous))
                {
                    throw new BusinessRuleException($"Le composant « {previous.Designation} » est protégé par un mouvement ultérieur.", 409);
                }
            }

            var serials = new HashSet<string>();
            foreach (var component in cleaned)
            {
                var serial = component.SerialNumber.ToUpperInvariant();
                if (serial.Length == 0 || EquipmentCatalog.AllowsRepeatedAccessoryNumber(component.ComponentType, component.Designation)) continue;
                if (!serials.Add(serial))
                {
                    throw new BusinessRuleException($"Le numéro S/N {component.SerialNumber} est répété dans {equipment.InventoryNumber}.", 409);
                }
                if (await SerialUsedElsewhereAsync(serial, equipment.Id))
                {
                    throw new BusinessRuleException(
                        $"Le numéro S/N {component.SerialNumber} du composant « {component.Designation} » existe déjà.", 409);
                }
            }

            planChanged = removed.Count > 0 || cleaned.Count != existing.Count || cleaned.Any(component =>
            {
                var previous = component.Id.Length > 0 ? existingById.GetValueOrDefault(component.Id) : null;
                return previous is null || Comparable(component) != Comparable(previous);
            });
        }

        var inventory = (edit.InventoryNumber ?? "").Trim().ToUpperInvariant();
        var designation = (edit.Designation ?? "").Trim();
        var serialNumber = (edit.SerialNumber ?? "").Trim();
        var brand = (edit.Brand ?? "").Trim();
        var model = (edit.Model ?? "").Trim();
        if (inventory.Length == 0 || designation.Length == 0)
        {
            throw new BusinessRuleException("Désignation et numéro d’inventaire requis pour chaque article", 400);
        }
        var equipmentChanged = inventory != equipment.InventoryNumber || designation != (equipment.Designation ?? "")
            || serialNumber != (equipment.SerialNumber ?? "").Trim() || brand != (equipment.Brand ?? "").Trim()
            || model != (equipment.Model ?? "").Trim();
        if (!equipmentChanged && !planChanged) return null;

        var later = await db.ExecuteScalarAsync<int?>("""
            SELECT 1 FROM accounting_document_lines WHERE equipment_id = @id AND document_id <> @documentId
            UNION SELECT 1 FROM accounting_movements WHERE equipment_id = @id AND document_id <> @documentId LIMIT 1
            """, new { id = equipment.Id, documentId = edit.C11DocumentId });
        if (equipment.LogisticState != "InStock" || later is not null)
        {
            throw new BusinessRuleException(
                $"L’article {equipment.InventoryNumber} a déjà été distribué : ses références historiques sont protégées", 409);
        }
        if (equipmentChanged && serialNumber.Length > 0 && !EquipmentCatalog.AllowsRepeatedAccessoryNumber(null, designation)
            && await SerialUsedElsewhereAsync(serialNumber.ToUpperInvariant(), equipment.Id))
        {
            throw new BusinessRuleException($"Le numéro S/N {serialNumber} existe déjà", 409);
        }
        if (inventory != equipment.InventoryNumber && await db.ExecuteScalarAsync<string>(
                "SELECT id FROM equipment WHERE UPPER(LTRIM(RTRIM(inventory_number))) = @inventory AND id <> @id LIMIT 1",
                new { inventory, id = equipment.Id }) is not null)
        {
            throw new BusinessRuleException($"رقم الجرد {inventory} مكرر أو مسجل مسبقاً", 409);
        }

        if (equipmentChanged)
        {
            await db.ExecuteAsync("""
                UPDATE equipment SET inventory_number = @inventory, designation = @designation, brand = @brand, model = @model,
                  serial_number = @serial, updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { inventory, designation, brand = AcqNull(brand), model = AcqNull(model), serial = AcqNull(serialNumber), id = equipment.Id });
            await db.ExecuteAsync(
                "UPDATE equipment_components SET parent_lot_number = @inventory WHERE equipment_id = @id AND parent_lot_number = @previous",
                new { inventory, id = equipment.Id, previous = equipment.InventoryNumber });
        }

        if (planChanged && cleaned is not null)
        {
            foreach (var component in removed)
            {
                var used = await db.ExecuteScalarAsync<int?>(
                    "SELECT 1 FROM accounting_document_lines WHERE component_id = @id AND document_id <> @documentId LIMIT 1",
                    new { id = component.Id, documentId = edit.C11DocumentId });
                if (used is not null)
                {
                    throw new BusinessRuleException($"Le composant « {component.Designation} » est référencé par un document ultérieur.", 409);
                }
                await db.ExecuteAsync("DELETE FROM equipment_components WHERE id = @id AND equipment_id = @equipmentId",
                    new { id = component.Id, equipmentId = equipment.Id });
            }
            for (var index = 0; index < cleaned.Count; index++)
            {
                var component = cleaned[index];
                var values = new
                {
                    id = component.Id.Length > 0 ? component.Id : $"cmp-{Guid.NewGuid()}",
                    equipmentId = equipment.Id, type = component.ComponentType, categoryId = AcqNull(component.CategoryId),
                    designation = component.Designation, brand = AcqNull(component.Brand), model = AcqNull(component.Model),
                    serial = AcqNull(component.SerialNumber), inventoryNumber = AcqNull(component.InventoryNumber),
                    quantity = component.Quantity, notes = AcqNull(component.Notes), sortOrder = index + 1, lot = inventory,
                };
                if (component.Id.Length > 0)
                {
                    await db.ExecuteAsync("""
                        UPDATE equipment_components SET component_type = @type, category_id = @categoryId, designation = @designation,
                          brand = @brand, model = @model, serial_number = @serial, inventory_number = @inventoryNumber, quantity = @quantity,
                          notes = @notes, sort_order = @sortOrder, parent_lot_number = @lot, updated_at = CURRENT_TIMESTAMP
                        WHERE id = @id AND equipment_id = @equipmentId
                        """, values);
                }
                else
                {
                    await db.ExecuteAsync("""
                        INSERT INTO equipment_components (
                          id, equipment_id, component_type, category_id, designation, brand, model, serial_number,
                          inventory_number, quantity, notes, sort_order, original_equipment_id, parent_lot_number, status, is_active,
                          created_at, updated_at)
                        VALUES (@id, @equipmentId, @type, @categoryId, @designation, @brand, @model, @serial,
                          @inventoryNumber, @quantity, @notes, @sortOrder, @equipmentId, @lot, 'InLot', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                        """, values);
                }
            }
        }

        var finalComponents = await db.QueryAsync<AcqFinalComponent>("""
            SELECT designation, serial_number, quantity FROM equipment_components
            WHERE equipment_id = @id AND is_active = 1 AND status NOT IN ('Detached', 'ConvertedToAsset')
            ORDER BY sort_order, created_at
            """, new { id = equipment.Id });
        var details = ComponentDetails(finalComponents.Select(c => (c.Designation ?? "", (c.SerialNumber ?? "").Trim(), c.Quantity ?? 1)));
        return new AcquiredEquipmentUpdate(equipmentChanged, inventory, designation, AcqNull(serialNumber),
            JoinDetails(brand, model, serialNumber, details));
    }

    // ------------------------------------------------------------------ règles communes

    private async Task<List<CategoryRef>> LoadAcquisitionCategoriesAsync() =>
        (await db.QueryAsync<AcqCategoryRow>("SELECT id, code, name, name_fr, name_ar FROM equipment_categories"))
            .Select(c => new CategoryRef(c.Id, c.Code, c.Name, c.NameFr, c.NameAr)).ToList();

    private async Task<bool> SerialUsedElsewhereAsync(string serialUpper, string equipmentId) =>
        await db.ExecuteScalarAsync<string>("""
            SELECT id FROM (
              SELECT id FROM equipment WHERE UPPER(LTRIM(RTRIM(serial_number))) = @serial AND id <> @equipmentId
              UNION ALL
              SELECT id FROM equipment_components
              WHERE UPPER(LTRIM(RTRIM(serial_number))) = @serial AND equipment_id <> @equipmentId AND is_active = 1
            ) used LIMIT 1
            """, new { serial = serialUpper, equipmentId }) is not null;

    /// <summary>cleanEquipmentComponents : 50 lignes au plus, type connu, désignation par défaut, quantité 1 si N° de série.</summary>
    private static List<AcqComponent> CleanAcquiredComponents(IEnumerable<AcquiredComponentInput> components, IReadOnlyList<CategoryRef> categories) =>
        components.Take(50).Select(c =>
        {
            var raw = string.IsNullOrWhiteSpace(c.ComponentType) ? "OTHER" : c.ComponentType.Trim().ToUpperInvariant();
            var type = EquipmentCatalog.ComponentTypes.Any(t => t.Value == raw) ? raw : "OTHER";
            var label = EquipmentCatalog.ComponentTypes.FirstOrDefault(t => t.Value == type)?.Label ?? "مكوّن آخر";
            var designation = string.IsNullOrWhiteSpace(c.Designation) ? label : c.Designation.Trim();
            var categoryId = !string.IsNullOrEmpty(c.CategoryId) ? c.CategoryId : EquipmentCatalog.DefaultCategoryForComponentType(type, categories)?.Id;
            var serial = (c.SerialNumber ?? "").Trim();
            var quantity = serial.Length > 0 ? 1 : Math.Clamp(c.Quantity == 0 ? 1 : c.Quantity, 1, 999);
            return new AcqComponent((c.Id ?? "").Trim(), type, categoryId, designation, (c.Brand ?? "").Trim(), (c.Model ?? "").Trim(),
                serial, (c.InventoryNumber ?? "").Trim(), quantity, (c.Notes ?? "").Trim());
        }).ToList();

    /// <summary>itemCarriesOwnSerial : un lot avec unité centrale n'a pas de N° de série propre.</summary>
    private static bool ItemCarriesOwnSerial(IEnumerable<AcquiredComponentInput> components) =>
        !components.Any(c => EquipmentCatalog.IsSystemUnitComponent(c.ComponentType));

    private static string Comparable(AcqComponent c) => string.Join("\u001f",
        c.ComponentType, c.CategoryId ?? "", c.Designation, c.Brand, c.Model, c.SerialNumber, c.InventoryNumber, c.Quantity, c.Notes);

    private static string Comparable(AcqExistingComponent c) => string.Join("\u001f",
        string.IsNullOrWhiteSpace(c.ComponentType) ? "OTHER" : c.ComponentType.Trim().ToUpperInvariant(), c.CategoryId ?? "",
        c.Designation ?? "", c.Brand ?? "", c.Model ?? "", c.SerialNumber ?? "",
        c.InventoryNumber ?? "", c.Quantity is > 0 ? c.Quantity.Value : 1, c.Notes ?? "");

    /// <summary>Composants identifiés sur la ligne du C11 : « désignation: S/N » ou « désignation ×quantité ».</summary>
    private static List<string> ComponentDetails(IEnumerable<(string Designation, string Serial, int Quantity)> components) =>
        components.Where(c => c.Serial.Length > 0 || c.Quantity > 1)
            .Select(c => c.Serial.Length > 0 ? $"{c.Designation}: {c.Serial}" : $"{c.Designation} ×{c.Quantity}")
            .ToList();

    private static string JoinDetails(string brand, string model, string serial, IEnumerable<string> details) =>
        string.Join(" - ", new[] { brand, model, serial }.Concat(details).Where(v => !string.IsNullOrEmpty(v)));

    private static int AcquisitionYear(string? date)
    {
        var match = Regex.Match((date ?? "").Trim(), @"^(\d{4})-");
        return match.Success ? int.Parse(match.Groups[1].Value) : DateTime.Today.Year;
    }

    private static string? AcqNull(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
