using System.Text.Json;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Reports;

/// <summary>Équipement tel que l'utilisent les états de sortie (colonnes de GET /api/inventory).</summary>
public sealed class ReportEquipment
{
    public string Id { get; set; } = "";
    public string? InventoryNumber { get; set; }
    public string? Designation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string? Notes { get; set; }
    public string? TechnicalState { get; set; }
    public string? LogisticState { get; set; }
    public string? AcquisitionDate { get; set; }
    public string? CategoryName { get; set; }
    public string? CategoryNameFr { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? CustodianUnitName { get; set; }
    public string? CustodianUnitNameFr { get; set; }
    public string? WarehouseName { get; set; }
    public string? WarehouseNameAr { get; set; }
    public string? WarehouseNameFr { get; set; }
    public string? LocationName { get; set; }
    public string? LocationNameAr { get; set; }
    public string? LocationNameFr { get; set; }
    public string? LastName { get; set; }
    public string? FirstName { get; set; }
    public string? HolderNameAr { get; set; }
    public string? HolderNameFr { get; set; }
    public string? HolderRankAr { get; set; }
    public string? HolderRankFr { get; set; }
    public string? HolderPositionAr { get; set; }
    public string? HolderPositionFr { get; set; }
    public string? AssignedAt { get; set; }
    public string? MaintenanceAt { get; set; }
    public string? MaintenanceFault { get; set; }
    public string? ExternalService { get; set; }
    public string? MaintenanceUnitName { get; set; }
    public string? MaintenanceUnitNameFr { get; set; }
    public string? C12Number { get; set; }
    public string? C12Date { get; set; }
    public string? C11Number { get; set; }
    public string? C11Date { get; set; }
    public string? EntryDate { get; set; }
    public string? EntryReference { get; set; }
    /// <summary>Composants actifs du lot (designation ou type, S/N ou quantité), joints par « | ».</summary>
    public string ComponentsSummary { get; set; } = "";
}

/// <summary>Matériel réformé : C11 de réforme, déclaré irréparable ou simple état « Réformé ».</summary>
public sealed class ReportReform
{
    public string? Id { get; set; }
    public string? EquipmentId { get; set; }
    public string? InventoryNumber { get; set; }
    public string? Designation { get; set; }
    public string? SerialNumber { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? TechnicalState { get; set; }
    public string? CategoryName { get; set; }
    public string? CategoryNameFr { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? ReformDate { get; set; }
    public string? ReformReference { get; set; }
    public string? ReformSource { get; set; }
    public string? Notes { get; set; }
    public string? PayloadJson { get; set; }
}

/// <summary>Article consommable du magasin (y compris à stock nul).</summary>
public sealed class ReportConsumable
{
    public string Id { get; set; } = "";
    public string? Code { get; set; }
    public string? Designation { get; set; }
    public string? UnitOfMeasure { get; set; }
    public decimal StockQuantity { get; set; }
    public decimal MinimumStock { get; set; }
    public string? Notes { get; set; }
    public string? CategoryName { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? WarehouseName { get; set; }
}

/// <summary>Mouvement de consommable : sortie (DISTRIBUTION) ou entrée (ACQUISITION / RECEIPT).</summary>
public sealed class ReportConsumableMovement
{
    public string Id { get; set; } = "";
    public string? ConsumableId { get; set; }
    public decimal Quantity { get; set; }
    public string? OccurredAt { get; set; }
    public string? ReferenceNumber { get; set; }
    public string? Notes { get; set; }
    public string? Code { get; set; }
    public string? Designation { get; set; }
    public string? UnitOfMeasure { get; set; }
    public string? CategoryName { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? C12Number { get; set; }
    public string? DocumentDate { get; set; }
    public string? EntryDate { get; set; }
    public string? EntryReference { get; set; }
    public string? LastName { get; set; }
    public string? FirstName { get; set; }
    public string? BeneficiaryFullNameAr { get; set; }
    public string? BeneficiaryFullNameFr { get; set; }
    public string? BeneficiaryRankAr { get; set; }
    public string? BeneficiaryRankFr { get; set; }
    public string? BeneficiaryPositionAr { get; set; }
    public string? BeneficiaryPositionFr { get; set; }
    public string? UnitName { get; set; }
    public string? UnitNameFr { get; set; }
    public string? WarehouseName { get; set; }
    public string? WarehouseNameAr { get; set; }
    public string? WarehouseNameFr { get; set; }
}

public sealed record OutputReportData(
    IReadOnlyList<string> TechnicalStates,
    IReadOnlyList<ReportEquipment> MagasinEquipment,
    IReadOnlyList<ReportConsumable> MagasinConsumables,
    IReadOnlyList<ReportEquipment> DistributedEquipment,
    IReadOnlyList<ReportConsumableMovement> DistributedConsumables,
    IReadOnlyList<ReportEquipment> InternalMaintenance,
    IReadOnlyList<ReportEquipment> ExternalMaintenance,
    IReadOnlyList<ReportEquipment> AcquiredEquipment,
    IReadOnlyList<ReportConsumableMovement> AcquiredConsumables,
    IReadOnlyList<ReportReform> Reforms)
{
    public static readonly OutputReportData Empty = new([], [], [], [], [], [], [], [], [], []);
}

/// <summary>
/// Données des « États de sortie » (GET /api/inventory complet) : magasin, distribué, maintenance,
/// entrées historiques (équipements et consommables) et matériel réformé. Lecture seule transversale.
/// </summary>
public sealed record GetOutputReportDataQuery : IQuery<OutputReportData>;

internal sealed class GetOutputReportDataHandler(IDbSession db, ICurrentUser user) : IQueryHandler<GetOutputReportDataQuery, OutputReportData>
{
    // C11 d'entrée de chaque équipement : son premier C11 non annulé (par date du document).
    private const string EntryC11Columns = """
        (SELECT d.number FROM accounting_document_lines dl JOIN accounting_documents d ON d.id = dl.document_id
          WHERE dl.equipment_id = e.id AND d.type = 'C11' AND d.status <> 'Cancelled'
          ORDER BY d.issued_at, d.created_at LIMIT 1) AS c11_number,
        (SELECT d.issued_at FROM accounting_document_lines dl JOIN accounting_documents d ON d.id = dl.document_id
          WHERE dl.equipment_id = e.id AND d.type = 'C11' AND d.status <> 'Cancelled'
          ORDER BY d.issued_at, d.created_at LIMIT 1) AS c11_date
        """;

    private const string EquipmentColumns = """
        e.id, e.inventory_number, e.designation, e.brand, e.model, e.serial_number, e.notes,
        e.technical_state, e.logistic_state, e.acquisition_date,
        c.name AS category_name,
        COALESCE(c.name_fr, c.name) AS category_name_fr,
        COALESCE(c.name_ar, c.name) AS category_name_ar
        """;

    private sealed class ComponentRow
    {
        public string? EquipmentId { get; set; }
        public string? OriginalEquipmentId { get; set; }
        public string? ComponentType { get; set; }
        public string? Designation { get; set; }
        public string? SerialNumber { get; set; }
        public decimal? Quantity { get; set; }
    }

    public async Task<OutputReportData> HandleAsync(GetOutputReportDataQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);

        var magasin = (await db.QueryAsync<ReportEquipment>($"""
            SELECT {EquipmentColumns},
              {EntryC11Columns},
              l.name AS location_name,
              COALESCE(l.name_ar, l.name, w.name_ar, w.name) AS location_name_ar,
              COALESCE(l.name_fr, w.name_fr) AS location_name_fr,
              w.name AS warehouse_name,
              COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
              COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) AS warehouse_name_fr,
              cu.name AS custodian_unit_name,
              cu.name_fr AS custodian_unit_name_fr
            FROM equipment e
            JOIN equipment_categories c ON e.category_id = c.id
            LEFT JOIN storage_locations l ON e.location_id = l.id
            LEFT JOIN warehouses w ON l.warehouse_id = w.id
            LEFT JOIN organizational_units cu ON e.custodian_unit_id = cu.id
            WHERE e.logistic_state = 'InStock'
            ORDER BY e.created_at DESC
            """)).ToList();

        // Matériel en service et en maintenance, avec le dossier de maintenance ouvert le plus récent.
        var deployed = (await db.QueryAsync<ReportEquipment>($"""
            SELECT {EquipmentColumns},
              {EntryC11Columns},
              cu.name AS custodian_unit_name,
              cu.name_fr AS custodian_unit_name_fr,
              p.last_name,
              p.first_name,
              p.full_name_ar AS holder_name_ar,
              TRIM(CONCAT(COALESCE(p.last_name, ''), ' ', COALESCE(p.first_name, ''))) AS holder_name_fr,
              pr.label_ar AS holder_rank_ar,
              pr.label_fr AS holder_rank_fr,
              ppos.label_ar AS holder_position_ar,
              ppos.label_fr AS holder_position_fr,
              ea.effective_from AS assigned_at,
              mc.deposited_at AS maintenance_at,
              mc.fault_description AS maintenance_fault,
              mc.external_service AS external_service,
              mu.name AS maintenance_unit_name,
              mu.name_fr AS maintenance_unit_name_fr,
              (SELECT d.number FROM accounting_documents d
                JOIN accounting_document_lines dl ON dl.document_id = d.id
                WHERE dl.equipment_id = e.id AND d.type = 'C12'
                ORDER BY d.created_at DESC LIMIT 1) AS c12_number,
              (SELECT d.issued_at FROM accounting_documents d
                JOIN accounting_document_lines dl ON dl.document_id = d.id
                WHERE dl.equipment_id = e.id AND d.type = 'C12'
                ORDER BY d.created_at DESC LIMIT 1) AS c12_date
            FROM equipment e
            JOIN equipment_categories c ON e.category_id = c.id
            LEFT JOIN organizational_units cu ON e.custodian_unit_id = cu.id
            LEFT JOIN equipment_assignments ea ON ea.equipment_id = e.id AND ea.effective_to IS NULL
            LEFT JOIN maintenance_cases mc ON mc.id = (
              SELECT recent.id FROM maintenance_cases recent
              WHERE recent.equipment_id = e.id AND recent.status IN ('Internal', 'External')
              ORDER BY recent.created_at DESC LIMIT 1)
            LEFT JOIN organizational_units mu ON mu.id = mc.maintenance_unit_id
            LEFT JOIN personnel p ON ea.personnel_id = p.id
            LEFT JOIN ranks pr ON p.rank_id = pr.id
            LEFT JOIN positions ppos ON p.position_id = ppos.id
            WHERE e.logistic_state IN ('Deployed', 'InService', 'InInternalRepair', 'InExternalRepair')
            ORDER BY ea.effective_from DESC, e.updated_at DESC
            """)).ToList();

        // Entrées historiques : y compris le matériel sorti ou réformé depuis, pour un état annuel stable.
        var acquired = (await db.QueryAsync<ReportEquipment>($"""
            SELECT {EquipmentColumns},
              {EntryC11Columns},
              l.name AS location_name,
              COALESCE(l.name_ar, l.name, w.name_ar, w.name) AS location_name_ar,
              COALESCE(l.name_fr, l.name, w.name_fr, w.name) AS location_name_fr,
              w.name AS warehouse_name,
              COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
              COALESCE(w.name_fr, w.name) AS warehouse_name_fr,
              COALESCE(NULLIF(aoe.received_at, ''), NULLIF(e.acquisition_date, ''),
                (SELECT am.occurred_at FROM accounting_movements am
                 WHERE am.equipment_id = e.id AND am.movement_type IN ('ExternalAssetEntry', 'ACQUISITION')
                 ORDER BY am.occurred_at, am.created_at LIMIT 1), e.created_at) AS entry_date,
              COALESCE(NULLIF(ao.exit_voucher_number, ''), NULLIF(ao.reference_number, ''),
                (SELECT am.document_number FROM accounting_movements am
                 WHERE am.equipment_id = e.id AND am.movement_type IN ('ExternalAssetEntry', 'ACQUISITION')
                 ORDER BY am.occurred_at, am.created_at LIMIT 1), '') AS entry_reference
            FROM equipment e
            LEFT JOIN equipment_categories c ON c.id = e.category_id
            LEFT JOIN storage_locations l ON l.id = e.location_id
            LEFT JOIN warehouses w ON w.id = l.warehouse_id
            LEFT JOIN acquisition_order_equipment aoe ON aoe.equipment_id = e.id
            LEFT JOIN acquisition_orders ao ON ao.id = aoe.order_id
            ORDER BY entry_date DESC, e.inventory_number
            """)).ToList();

        // Composants actifs (rattachés au lot ou issus du lot), pour la colonne « Composants (lot) ».
        var components = await db.QueryAsync<ComponentRow>("""
            SELECT ec.equipment_id, ec.original_equipment_id, ec.component_type, ec.designation,
              COALESCE(ec.serial_number, '') AS serial_number, COALESCE(ec.quantity, 1) AS quantity
            FROM equipment_components ec
            WHERE ec.is_active = 1
            ORDER BY ec.sort_order, ec.created_at
            """);
        var byEquipment = new Dictionary<string, List<string>>();
        foreach (var component in components)
        {
            var name = string.IsNullOrEmpty(component.Designation) ? component.ComponentType ?? "" : component.Designation;
            var quantity = component.Quantity is > 0 ? component.Quantity.Value : 1;
            var label = !string.IsNullOrEmpty(component.SerialNumber) ? $"{name}: {component.SerialNumber}"
                : quantity > 1 ? $"{name} ×{quantity:0.####}" : name;
            foreach (var key in new[] { component.EquipmentId, component.OriginalEquipmentId }.Where(k => !string.IsNullOrEmpty(k)).Distinct())
            {
                if (!byEquipment.TryGetValue(key!, out var list)) byEquipment[key!] = list = [];
                list.Add(label);
            }
        }
        foreach (var eq in magasin.Concat(deployed).Concat(acquired))
        {
            eq.ComponentsSummary = byEquipment.TryGetValue(eq.Id, out var list) ? string.Join(" | ", list) : "";
        }

        var consumables = await db.QueryAsync<ReportConsumable>("""
            SELECT c.id, c.code, c.designation, c.unit_of_measure, c.stock_quantity, c.minimum_stock, c.notes,
              COALESCE(cat.name_fr, cat.name_ar) AS category_name,
              cat.name_ar AS category_name_ar,
              w.name AS warehouse_name
            FROM consumables c
            LEFT JOIN consumable_categories cat ON c.category_id = cat.id
            LEFT JOIN warehouses w ON c.warehouse_id = w.id
            WHERE c.is_active = 1
            ORDER BY c.designation ASC
            """);

        var distributedConsumables = await db.QueryAsync<ReportConsumableMovement>("""
            SELECT m.id, m.consumable_id, m.quantity, m.occurred_at, m.reference_number, m.notes,
              c.code, c.designation, c.unit_of_measure,
              COALESCE(cat.name_fr, cat.name_ar) AS category_name,
              cat.name_ar AS category_name_ar,
              d.number AS c12_number,
              d.issued_at AS document_date,
              p.last_name,
              p.first_name,
              p.full_name_ar AS beneficiary_full_name_ar,
              TRIM(CONCAT(COALESCE(p.last_name, ''), ' ', COALESCE(p.first_name, ''))) AS beneficiary_full_name_fr,
              pr.label_ar AS beneficiary_rank_ar,
              pr.label_fr AS beneficiary_rank_fr,
              ppos.label_ar AS beneficiary_position_ar,
              ppos.label_fr AS beneficiary_position_fr,
              u.name AS unit_name,
              u.name_fr AS unit_name_fr,
              w.name AS warehouse_name,
              COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
              COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) AS warehouse_name_fr
            FROM consumable_movements m
            JOIN consumables c ON m.consumable_id = c.id
            LEFT JOIN warehouses w ON c.warehouse_id = w.id
            LEFT JOIN consumable_categories cat ON c.category_id = cat.id
            LEFT JOIN accounting_documents d ON m.document_id = d.id
            LEFT JOIN personnel p ON p.id = COALESCE(m.personnel_id, d.personnel_id)
            LEFT JOIN ranks pr ON p.rank_id = pr.id
            LEFT JOIN positions ppos ON p.position_id = ppos.id
            LEFT JOIN organizational_units u ON u.id = COALESCE(m.organizational_unit_id, d.target_unit_id)
            WHERE m.movement_type = 'DISTRIBUTION'
            ORDER BY m.occurred_at DESC
            """);

        var acquiredConsumables = await db.QueryAsync<ReportConsumableMovement>("""
            SELECT m.id, m.consumable_id, m.quantity, m.occurred_at AS entry_date,
              COALESCE(NULLIF(m.reference_number, ''), d.number, '') AS entry_reference,
              m.notes, c.code, c.designation, c.unit_of_measure,
              COALESCE(cat.name_fr, cat.name_ar) AS category_name,
              cat.name_ar AS category_name_ar,
              w.name AS warehouse_name,
              COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
              COALESCE(w.name_fr, w.name) AS warehouse_name_fr
            FROM consumable_movements m
            JOIN consumables c ON c.id = m.consumable_id
            LEFT JOIN consumable_categories cat ON cat.id = c.category_id
            LEFT JOIN warehouses w ON w.id = c.warehouse_id
            LEFT JOIN accounting_documents d ON d.id = m.document_id
            WHERE m.movement_type IN ('ACQUISITION', 'RECEIPT') AND m.quantity > 0
            ORDER BY m.occurred_at DESC, m.created_at DESC
            """);

        var reforms = await LoadReformsAsync();

        var technicalStates = await db.QueryAsync<string>("""
            SELECT DISTINCT TRIM(technical_state) AS state
            FROM equipment
            WHERE technical_state IS NOT NULL AND TRIM(technical_state) <> ''
            ORDER BY state
            """);

        return new OutputReportData(
            technicalStates.ToList(),
            magasin,
            consumables.ToList(),
            deployed.Where(e => e.LogisticState is "Deployed" or "InService").ToList(),
            distributedConsumables.ToList(),
            deployed.Where(e => e.LogisticState == "InInternalRepair").ToList(),
            deployed.Where(e => e.LogisticState == "InExternalRepair").ToList(),
            acquired,
            acquiredConsumables.ToList(),
            reforms);
    }

    private async Task<List<ReportReform>> LoadReformsAsync()
    {
        // C11 de réforme (opération lue dans l'instantané du document).
        var formal = (await db.QueryAsync<ReportReform>("""
            SELECT l.id, l.equipment_id,
              COALESCE(e.inventory_number, l.registration_number, '') AS inventory_number,
              COALESCE(e.designation, l.nomenclature, '') AS designation,
              COALESCE(e.serial_number, l.serial_number, '') AS serial_number,
              e.brand, e.model, COALESCE(e.technical_state, 'Reformed') AS technical_state,
              cat.name AS category_name,
              COALESCE(cat.name_fr, cat.name) AS category_name_fr,
              COALESCE(cat.name_ar, cat.name) AS category_name_ar,
              COALESCE(d.executed_at, d.issued_at, d.created_at) AS reform_date,
              d.number AS reform_reference, 'C11' AS reform_source,
              COALESCE(d.notes, l.audit_note, '') AS notes,
              s.payload_json
            FROM accounting_document_lines l
            JOIN accounting_documents d ON d.id = l.document_id
            JOIN accounting_document_snapshots s ON s.document_id = d.id
            LEFT JOIN equipment e ON e.id = l.equipment_id
            LEFT JOIN equipment_categories cat ON cat.id = e.category_id
            WHERE d.type = 'C11' AND d.status <> 'Cancelled'
            ORDER BY reform_date DESC
            """)).Where(r => IsReformOperation(r.PayloadJson)).ToList();
        var formalIds = formal.Select(r => r.EquipmentId).Where(id => !string.IsNullOrEmpty(id)).ToHashSet();

        var irreparable = (await db.QueryAsync<ReportReform>("""
            SELECT mc.id, e.id AS equipment_id, e.inventory_number, e.designation, e.serial_number,
              e.brand, e.model, e.technical_state,
              cat.name AS category_name,
              COALESCE(cat.name_fr, cat.name) AS category_name_fr,
              COALESCE(cat.name_ar, cat.name) AS category_name_ar,
              COALESCE(mc.closed_at, mc.external_return_at, mc.updated_at) AS reform_date,
              COALESCE(d.number, mc.deposit_number) AS reform_reference,
              'IRREPARABLE' AS reform_source,
              COALESCE(mc.irreparable_report, '') AS notes
            FROM maintenance_cases mc
            JOIN equipment e ON e.id = mc.equipment_id
            LEFT JOIN equipment_categories cat ON cat.id = e.category_id
            LEFT JOIN accounting_documents d ON d.id = mc.reintegration_document_id
            WHERE mc.status = 'Irreparable'
            ORDER BY reform_date DESC
            """)).Where(r => !formalIds.Contains(r.EquipmentId)).ToList();
        var recorded = formalIds.Concat(irreparable.Select(r => r.EquipmentId).Where(id => !string.IsNullOrEmpty(id))).ToHashSet();

        var stateOnly = (await db.QueryAsync<ReportReform>("""
            SELECT e.id, e.id AS equipment_id, e.inventory_number, e.designation, e.serial_number,
              e.brand, e.model, e.technical_state,
              cat.name AS category_name,
              COALESCE(cat.name_fr, cat.name) AS category_name_fr,
              COALESCE(cat.name_ar, cat.name) AS category_name_ar,
              e.updated_at AS reform_date, '' AS reform_reference,
              'STATE' AS reform_source, COALESCE(e.notes, '') AS notes
            FROM equipment e
            LEFT JOIN equipment_categories cat ON cat.id = e.category_id
            WHERE e.technical_state = 'Reformed' OR e.accounting_state = 'Decommissioned'
            ORDER BY e.updated_at DESC
            """)).Where(r => !recorded.Contains(r.EquipmentId)).ToList();

        return formal.Concat(irreparable).Concat(stateOnly)
            .OrderByDescending(r => r.ReformDate ?? "", StringComparer.Ordinal)
            .ToList();
    }

    /// <summary>json_extract(payload_json, '$.c11_operation') = 'reform'.</summary>
    private static bool IsReformOperation(string? payload)
    {
        if (string.IsNullOrWhiteSpace(payload)) return false;
        try
        {
            using var doc = JsonDocument.Parse(payload);
            return doc.RootElement.ValueKind == JsonValueKind.Object
                && doc.RootElement.TryGetProperty("c11_operation", out var op)
                && op.ValueKind == JsonValueKind.String
                && op.GetString() == "reform";
        }
        catch (JsonException)
        {
            return false;
        }
    }
}
