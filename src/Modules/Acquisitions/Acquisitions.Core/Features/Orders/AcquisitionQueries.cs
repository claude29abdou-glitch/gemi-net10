using System.Text.Json.Nodes;
using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Acquisitions.Core.Features.Orders;

/// <summary>GET /api/acquisitions?kind=equipment|consumable : ordres, matériel libre et reçus sans bon de commande.</summary>
public sealed record GetAcquisitionsQuery(string Kind) : IQuery<AcquisitionsData>;

/// <summary>Structures, catégories, emplacements, organisme et catalogue des consommables (fenêtres de saisie).</summary>
public sealed record GetAcquisitionReferencesQuery : IQuery<AcquisitionReferences>;

internal sealed class AcquisitionQueryHandlers(IDbSession db, ICurrentUser user, IOrganisationApi organisation, IConsommablesApi consumables)
    : IQueryHandler<GetAcquisitionsQuery, AcquisitionsData>,
      IQueryHandler<GetAcquisitionReferencesQuery, AcquisitionReferences>
{
    private sealed class LineQueryRow
    {
        public string Id { get; set; } = "";
        public string OrderId { get; set; } = "";
        public int LineOrder { get; set; }
        public string? Designation { get; set; }
        public decimal Quantity { get; set; }
        public decimal QuantityReceived { get; set; }
        public decimal UnitPrice { get; set; }
        public string? ConsumableId { get; set; }
        public string? CategoryId { get; set; }
        public string? Brand { get; set; }
        public string? MetadataJson { get; set; }
        public string? SourceReceiptId { get; set; }
        public string? ConsumableCode { get; set; }
        public string? ConsumableDesignation { get; set; }
        public string? UnitOfMeasure { get; set; }
        public string? ConsumableCategoryId { get; set; }
        public string? ConsumableMetadataJson { get; set; }
        public string? CategoryCode { get; set; }
        public string? CategoryNameAr { get; set; }
        public string? CategoryNameFr { get; set; }
    }

    private sealed class LinkedQueryRow
    {
        public string OrderId { get; set; } = "";
        public string Id { get; set; } = "";
        public string InventoryNumber { get; set; } = "";
        public string? Designation { get; set; }
        public string? Brand { get; set; }
        public string? Model { get; set; }
        public string? SerialNumber { get; set; }
        public string? ReceivedAt { get; set; }
    }

    private sealed class ReceivedQueryRow
    {
        public string DocumentId { get; set; } = "";
        public string LineId { get; set; } = "";
        public string Id { get; set; } = "";
        public string InventoryNumber { get; set; } = "";
        public string? Designation { get; set; }
        public string? Brand { get; set; }
        public string? Model { get; set; }
        public string? SerialNumber { get; set; }
        public string? LogisticState { get; set; }
        public string? CategoryId { get; set; }
    }

    private sealed class ComponentQueryRow
    {
        public string EquipmentId { get; set; } = "";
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
        public string? DetachedAt { get; set; }
        public string? C12DocumentId { get; set; }
    }

    private sealed class ConsumableQueryRow
    {
        public string DocumentId { get; set; } = "";
        public string Id { get; set; } = "";
        public string ConsumableId { get; set; } = "";
        public decimal Quantity { get; set; }
        public string? Code { get; set; }
        public string? Designation { get; set; }
    }

    private sealed class ConsumableCategoryQueryRow
    {
        public string Id { get; set; } = "";
        public string Code { get; set; } = "";
        public string? NameAr { get; set; }
        public string? NameFr { get; set; }
        public string? MetadataSchema { get; set; }
        public string? FamilyKey { get; set; }
        public string? FamilyAr { get; set; }
        public string? FamilyFr { get; set; }
        public string? FamilyIcon { get; set; }
    }

    public async Task<AcquisitionsData> HandleAsync(GetAcquisitionsQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        var kind = query.Kind == "consumable" ? "consumable" : "equipment";

        var orders = (await db.QueryAsync<AcquisitionOrderRow>("""
            SELECT o.id, o.kind, o.reference_number, o.reference_date, o.plan_year, o.is_out_of_plan, o.supplier_unit_id,
              o.receiving_unit_id, o.supplier_name, o.invoice_number, o.vat_rate, o.discount_rate, o.status, o.c11_document_id,
              o.exit_voucher_number, o.exit_voucher_date, o.received_at, o.notes, o.created_at, o.unit_snapshot_json, o.linked_existing_stock,
              su.name AS supplier_unit_name, su.name_ar AS supplier_unit_name_ar, su.name_fr AS supplier_unit_name_fr,
              ru.name AS receiving_unit_name, ru.name_ar AS receiving_unit_name_ar, ru.name_fr AS receiving_unit_name_fr,
              d.number AS c11_number, d.issued_at AS c11_date, d.status AS c11_status
            FROM acquisition_orders o
            LEFT JOIN organizational_units su ON su.id = o.supplier_unit_id
            LEFT JOIN organizational_units ru ON ru.id = o.receiving_unit_id
            LEFT JOIN accounting_documents d ON d.id = o.c11_document_id
            WHERE o.kind = @kind
            ORDER BY o.created_at DESC
            """, new { kind })).ToList();

        var lines = await db.QueryAsync<LineQueryRow>("""
            SELECT l.id, l.order_id, l.line_order, l.designation, l.quantity, l.quantity_received, l.unit_price, l.consumable_id,
                   l.category_id, l.brand, l.metadata_json, l.source_receipt_id,
                   c.code AS consumable_code, c.designation AS consumable_designation, c.unit_of_measure,
                   c.category_id AS consumable_category_id, c.metadata_json AS consumable_metadata_json,
                   cc.code AS category_code, cc.name_ar AS category_name_ar, cc.name_fr AS category_name_fr
            FROM acquisition_order_lines l
            JOIN acquisition_orders o ON o.id = l.order_id
            LEFT JOIN consumables c ON c.id = l.consumable_id
            LEFT JOIN consumable_categories cc ON cc.id = COALESCE(l.category_id, c.category_id)
            WHERE o.kind = @kind
            ORDER BY l.order_id, l.line_order
            """, new { kind });
        var attachments = await db.QueryAsync<AcquisitionAttachmentRow>("""
            SELECT a.id, a.order_id, a.step, a.file_name, a.file_path, a.file_size, a.file_type, a.notes, a.created_at
            FROM acquisition_attachments a JOIN acquisition_orders o ON o.id = a.order_id
            WHERE o.kind = @kind
            ORDER BY a.created_at DESC
            """, new { kind });
        var linked = kind == "equipment" ? await db.QueryAsync<LinkedQueryRow>("""
            SELECT l.order_id, e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number, l.received_at
            FROM acquisition_order_equipment l JOIN equipment e ON e.id = l.equipment_id
            ORDER BY e.inventory_number
            """) : Array.Empty<LinkedQueryRow>();
        var received = await db.QueryAsync<ReceivedQueryRow>("""
            SELECT l.document_id, l.id AS line_id, e.id, e.inventory_number, e.designation, e.brand, e.model,
              e.serial_number, e.logistic_state, e.category_id
            FROM accounting_document_lines l JOIN equipment e ON e.id = l.equipment_id
            WHERE l.document_id IN (SELECT c11_document_id FROM acquisition_orders WHERE kind = @kind AND c11_document_id IS NOT NULL)
            ORDER BY l.document_id, l.line_order
            """, new { kind });
        var components = received.Count == 0 ? Array.Empty<ComponentQueryRow>() : await db.QueryAsync<ComponentQueryRow>("""
            SELECT ec.equipment_id, ec.id, ec.component_type, ec.category_id, ec.designation, ec.brand, ec.model, ec.serial_number,
              ec.inventory_number, ec.quantity, ec.notes, ec.is_active, ec.status, ec.detached_at, ec.c12_document_id
            FROM equipment_components ec
            WHERE ec.equipment_id IN (
              SELECT l.equipment_id FROM accounting_document_lines l
              WHERE l.document_id IN (SELECT c11_document_id FROM acquisition_orders WHERE kind = @kind AND c11_document_id IS NOT NULL))
            ORDER BY ec.equipment_id, ec.sort_order, ec.created_at
            """, new { kind });
        var receivedConsumables = await db.QueryAsync<ConsumableQueryRow>("""
            SELECT m.document_id, m.id, m.consumable_id, m.quantity, c.code, c.designation
            FROM consumable_movements m JOIN consumables c ON c.id = m.consumable_id
            WHERE m.movement_type = 'ACQUISITION'
              AND m.document_id IN (SELECT c11_document_id FROM acquisition_orders WHERE kind = @kind AND c11_document_id IS NOT NULL)
            ORDER BY m.occurred_at, m.id
            """, new { kind });

        var linesByOrder = lines.ToLookup(l => l.OrderId);
        var attachmentsByOrder = attachments.ToLookup(a => a.OrderId);
        var linkedByOrder = linked.ToLookup(l => l.OrderId);
        var receivedByDocument = received.ToLookup(r => r.DocumentId);
        var componentsByEquipment = components.ToLookup(c => c.EquipmentId);
        var consumablesByDocument = receivedConsumables.ToLookup(c => c.DocumentId);

        foreach (var order in orders)
        {
            // Les noms figés à l'enregistrement de l'O.M l'emportent sur les noms actuels des structures.
            var saved = ParseObject(order.UnitSnapshotJson);
            order.SupplierUnitName = Text(saved["supplier_unit"]?["name"]) ?? order.SupplierUnitName;
            order.SupplierUnitNameAr = Text(saved["supplier_unit"]?["name_ar"]) ?? order.SupplierUnitNameAr;
            order.SupplierUnitNameFr = Text(saved["supplier_unit"]?["name_fr"]) ?? order.SupplierUnitNameFr;
            order.ReceivingUnitName = Text(saved["receiving_unit"]?["name"]) ?? order.ReceivingUnitName;
            order.ReceivingUnitNameAr = Text(saved["receiving_unit"]?["name_ar"]) ?? order.ReceivingUnitNameAr;
            order.ReceivingUnitNameFr = Text(saved["receiving_unit"]?["name_fr"]) ?? order.ReceivingUnitNameFr;

            order.Lines = linesByOrder[order.Id].Select(MapLine).ToList();
            order.Attachments = attachmentsByOrder[order.Id].ToList();
            order.LinkedEquipment = linkedByOrder[order.Id].Select(l => new LinkedEquipmentRow
            {
                Id = l.Id, InventoryNumber = l.InventoryNumber, Designation = l.Designation, Brand = l.Brand, Model = l.Model,
                SerialNumber = l.SerialNumber, ReceivedAt = l.ReceivedAt,
            }).ToList();
            if (string.IsNullOrEmpty(order.C11DocumentId)) continue;
            order.ReceivedEquipment = receivedByDocument[order.C11DocumentId].Select(r => new ReceivedEquipmentRow
            {
                LineId = r.LineId, Id = r.Id, InventoryNumber = r.InventoryNumber, Designation = r.Designation, Brand = r.Brand,
                Model = r.Model, SerialNumber = r.SerialNumber, LogisticState = r.LogisticState, CategoryId = r.CategoryId,
                Components = componentsByEquipment[r.Id].Select(c => new ReceivedComponentRow
                {
                    Id = c.Id, ComponentType = c.ComponentType, CategoryId = c.CategoryId, Designation = c.Designation,
                    Brand = c.Brand ?? "", Model = c.Model ?? "", SerialNumber = c.SerialNumber ?? "", InventoryNumber = c.InventoryNumber ?? "",
                    Quantity = c.Quantity ?? 1, Notes = c.Notes ?? "", IsActive = c.IsActive, Status = c.Status ?? "InLot",
                    DetachedAt = c.DetachedAt, C12DocumentId = c.C12DocumentId,
                }).ToList(),
            }).ToList();
            order.ReceivedConsumables = consumablesByDocument[order.C11DocumentId].Select(c => new ReceivedConsumableRow
            {
                Id = c.Id, ConsumableId = c.ConsumableId, Quantity = c.Quantity, Code = c.Code, Designation = c.Designation,
            }).ToList();
        }

        var available = kind == "equipment" ? await db.QueryAsync<AvailableEquipmentRow>("""
            SELECT e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number
            FROM equipment e
            WHERE NOT EXISTS (SELECT 1 FROM acquisition_order_equipment a WHERE a.equipment_id = e.id)
              AND NOT EXISTS (
                SELECT 1 FROM accounting_document_lines l
                JOIN accounting_documents d ON d.id = l.document_id
                WHERE l.equipment_id = e.id AND d.type = 'C11' AND d.status <> 'Cancelled'
              )
            ORDER BY e.inventory_number LIMIT 10000
            """) : Array.Empty<AvailableEquipmentRow>();
        var unlinked = kind == "consumable" ? await db.QueryAsync<UnlinkedReceiptRow>("""
            SELECT r.id, r.consumable_id, r.quantity, r.receipt_date, c.code, c.designation, c.category_id, c.unit_of_measure
            FROM consumable_receipts r JOIN consumables c ON c.id = r.consumable_id
            WHERE r.acquisition_order_id IS NULL AND r.purchase_order_number = '' AND r.quantity > 0 AND c.is_active = 1
            ORDER BY c.code, r.receipt_date, r.id
            """) : Array.Empty<UnlinkedReceiptRow>();
        return new AcquisitionsData(orders, available, unlinked);
    }

    public async Task<AcquisitionReferences> HandleAsync(GetAcquisitionReferencesQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        var units = await organisation.GetUnitsAsync(activeOnly: false);
        var categories = (await organisation.GetEquipmentCategoriesAsync(activeOnly: true))
            .Select(c => new CategoryRef(c.Id, c.Code, c.Name, c.NameFr, c.NameAr, c.MetadataSchema, c.FamilyKey, c.FamilyFr, c.FamilyAr, c.FamilyIcon))
            .ToList();
        var locations = await organisation.GetStorageLocationsAsync(activeOnly: true);
        var profile = await organisation.GetProfileAsync();
        var catalog = await consumables.GetCatalogAsync();
        var consumableCategories = (await db.QueryAsync<ConsumableCategoryQueryRow>("""
            SELECT * FROM consumable_categories WHERE is_active = 1 ORDER BY code
            """))
            .Select(c => new CategoryRef(c.Id, c.Code, c.NameAr, c.NameFr, c.NameAr, c.MetadataSchema, c.FamilyKey, c.FamilyFr, c.FamilyAr, c.FamilyIcon))
            .ToList();
        var brandModels = await BrandModelStore.LoadAsync(db);
        return new AcquisitionReferences(units, categories, locations, profile, catalog, consumableCategories, brandModels);
    }

    private static AcquisitionLineRow MapLine(LineQueryRow l)
    {
        var lineMetadata = string.IsNullOrWhiteSpace(l.MetadataJson) || l.MetadataJson.Trim() == "{}" ? null : l.MetadataJson;
        var effectiveMetadata = lineMetadata ?? (string.IsNullOrWhiteSpace(l.ConsumableMetadataJson) ? "{}" : l.ConsumableMetadataJson);
        var manufacturer = Text(ParseObject(l.ConsumableMetadataJson)["manufacturer"]);
        return new AcquisitionLineRow
        {
            Id = l.Id, OrderId = l.OrderId, LineOrder = l.LineOrder, Designation = l.Designation ?? "", Quantity = l.Quantity,
            QuantityReceived = l.QuantityReceived, UnitPrice = l.UnitPrice, ConsumableId = l.ConsumableId, CategoryId = l.CategoryId,
            Brand = l.Brand, MetadataJson = l.MetadataJson, SourceReceiptId = l.SourceReceiptId, ConsumableCode = l.ConsumableCode,
            ConsumableDesignation = l.ConsumableDesignation, UnitOfMeasure = l.UnitOfMeasure,
            EffectiveCategoryId = l.CategoryId ?? l.ConsumableCategoryId,
            EffectiveBrand = string.IsNullOrEmpty(l.Brand) ? manufacturer : l.Brand,
            EffectiveMetadataJson = effectiveMetadata, CategoryCode = l.CategoryCode, CategoryNameAr = l.CategoryNameAr,
            CategoryNameFr = l.CategoryNameFr,
        };
    }

    private static JsonObject ParseObject(string? json) => EquipmentCatalog.ParseJsonObject(json);

    private static string? Text(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<string>(out var text) && text.Length > 0 ? text : null;
}
