using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Dapper;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Equipements.Core.Features.Registry;

/// <summary>Composant d'un lot tel que renvoyé par GET /api/equipment (components_json / all_components_json).</summary>
public sealed class EquipmentComponentDto
{
    public string Id { get; set; } = "";
    public string? ComponentType { get; set; }
    public string? CategoryId { get; set; }
    public string? CategoryCode { get; set; }
    public string? CategoryName { get; set; }
    public string? CategoryNameFr { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? Designation { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public int? Quantity { get; set; }
    public string? InventoryNumber { get; set; }
    public string? Notes { get; set; }
    public int? SortOrder { get; set; }
    /// <summary>Absent (null) dans components_json : composant actif.</summary>
    public bool? IsActive { get; set; }
    public string? Status { get; set; }
    public string? OriginalEquipmentId { get; set; }
    public string? ParentLotNumber { get; set; }
    public string? SourceNotes { get; set; }
    public DateTime? DetachedAt { get; set; }
    public string? C12DocumentId { get; set; }
    public string? StandaloneEquipmentId { get; set; }
    public string? StandaloneLogisticState { get; set; }
    public string? StandaloneInventoryNumber { get; set; }

    /// <summary>Composant détaché, transféré ou converti (filtre detachedComps de getLotStatusInfo).</summary>
    public bool IsDetached => IsActive == false || Status is "Detached" or "ConvertedToAsset" || DetachedAt is not null;

    /// <summary>Composant encore dans le lot (filtre realActiveComps).</summary>
    public bool IsInLot => IsActive != false && Status is not ("Detached" or "ConvertedToAsset");
}

/// <summary>Ligne du registre (mêmes colonnes que la requête GET de app/api/equipment/route.js).</summary>
public sealed class EquipmentListItem
{
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Designation { get; set; } = "";
    public string CategoryId { get; set; } = "";
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? SerialNumber { get; set; }
    public string AccountingUnitId { get; set; } = "";
    public string CustodianUnitId { get; set; } = "";
    public string LocationId { get; set; } = "";
    public string TechnicalState { get; set; } = "";
    public string AccountingState { get; set; } = "";
    public string LogisticState { get; set; } = "";
    public string? AcquisitionDate { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? MetadataJson { get; set; }
    public string? ParentLotNumber { get; set; }

    public string? CategoryName { get; set; }
    public string? CategoryNameFr { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? CategoryCode { get; set; }
    public string? CategoryMetadataSchema { get; set; }
    public string? AccountingUnitName { get; set; }
    public string? AccountingUnitNameFr { get; set; }
    public string? CustodianUnitName { get; set; }
    public string? CustodianUnitNameFr { get; set; }
    public string? StorageLocationName { get; set; }
    public string? StorageLocationNameAr { get; set; }
    public string? StorageLocationNameFr { get; set; }
    public string? LocationName { get; set; }
    public string? LocationNameAr { get; set; }
    public string? LocationNameFr { get; set; }
    public string? WarehouseName { get; set; }
    public string? WarehouseNameAr { get; set; }
    public string? WarehouseNameFr { get; set; }

    public string? CurrentAssignmentPersonnelId { get; set; }
    public string? CurrentAssigneeName { get; set; }
    public string? CurrentAssignmentFrom { get; set; }

    public string? C11Number { get; set; }
    public string? C11MovementOrderNumber { get; set; }
    public string? C11MovementOrderDate { get; set; }
    public string? C11EquipmentPlanYear { get; set; }
    public string? C11ExitVoucherNumber { get; set; }
    public string? C11ExitVoucherDate { get; set; }
    public bool? C11IsOutOfPlan { get; set; }
    public DateTime? C11Date { get; set; }
    public string? CurrentC12DocumentId { get; set; }
    public string? CurrentC12Number { get; set; }
    public DateTime? CurrentC12Date { get; set; }

    public string? ComponentsJson { get; set; }
    public string? AllComponentsJson { get; set; }
    public int ComponentCount { get; set; }
    public int DetachedComponentsCount { get; set; }
    public int TotalComponentsCount { get; set; }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        PropertyNameCaseInsensitive = true,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
    };

    private IReadOnlyList<EquipmentComponentDto>? _components;
    private IReadOnlyList<EquipmentComponentDto>? _allComponents;

    /// <summary>parseEquipmentComponents(components_json) : composants actifs.</summary>
    public IReadOnlyList<EquipmentComponentDto> Components => _components ??= Parse(ComponentsJson);

    /// <summary>parseEquipmentComponents(all_components_json) : historique complet du lot.</summary>
    public IReadOnlyList<EquipmentComponentDto> AllComponents => _allComponents ??= Parse(AllComponentsJson);

    public static IReadOnlyList<EquipmentComponentDto> Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try
        {
            return JsonSerializer.Deserialize<List<EquipmentComponentDto>>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }
}

/// <summary>Filtres du registre (paramètres search, categoryId, logisticState... de GET /api/equipment).</summary>
public sealed record EquipmentFilter(
    string? Search = null,
    string? CategoryId = null,
    string? LogisticState = null,
    string? TechnicalState = null,
    string? UnitId = null,
    string? Location = null,
    bool ReformCandidates = false,
    string SortBy = "created_at",
    string SortDirection = "desc",
    string? Id = null);

public sealed record EquipmentListResult(IReadOnlyList<EquipmentListItem> Items, int Total);

/// <summary>Registre paginé (PageSize null = liste complète, comme un appel sans pageSize).</summary>
public sealed record GetEquipmentListQuery(EquipmentFilter Filter, int Page = 1, int? PageSize = null) : IQuery<EquipmentListResult>;

internal sealed class GetEquipmentListHandler(IDbSession db) : IQueryHandler<GetEquipmentListQuery, EquipmentListResult>
{
    // États candidats à la réforme (REFORM_CANDIDATE_STATES).
    internal const string ReformCandidates = "'OutOfService', 'NotRepairable', 'ProposedForReform'";

    // Lecture seule transversale (comme le tableau de bord) : référentiels Organisation, documents C11/C12.
    private const string From = """
        FROM equipment e
        JOIN equipment_categories c ON e.category_id = c.id
        JOIN organizational_units au ON e.accounting_unit_id = au.id
        JOIN organizational_units cu ON e.custodian_unit_id = cu.id
        JOIN storage_locations l ON e.location_id = l.id
        JOIN warehouses w ON l.warehouse_id = w.id
        """;

    private const string LocationNameAr = """
        CASE WHEN e.logistic_state = 'InService' THEN 'موزع'
             WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'المخزن 2'
             ELSE COALESCE(w.name_ar, w.name, 'المخزن الرئيسي') END
        """;

    private const string LocationNameFr = """
        CASE WHEN e.logistic_state = 'InService' THEN 'Déployé'
             WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2'
             ELSE COALESCE(w.name_fr, 'Magasin Principal') END
        """;

    private static readonly Dictionary<string, string> SortColumns = new()
    {
        ["created_at"] = "e.created_at",
        ["inventory_number"] = "e.inventory_number",
        ["designation"] = "e.designation",
        ["category"] = "c.name",
        ["brand_model"] = "CONCAT(COALESCE(e.brand, ''), ' ', COALESCE(e.model, ''))",
        ["serial_number"] = "e.serial_number",
        ["logistic_state"] = "e.logistic_state",
        ["technical_state"] = "e.technical_state",
        ["custodian_unit"] = "cu.name",
        ["location"] = LocationNameAr,
    };

    /// <summary>
    /// Composant rattaché au lot : présent dans le lot, ou issu du lot et inactif (détaché, converti, supprimé).
    /// Un composant transféré vers un autre lot (actif ailleurs) n'apparaît plus dans son lot d'origine.
    /// </summary>
    private const string InLot = "(ec.equipment_id = e.id OR (ec.original_equipment_id = e.id AND ec.is_active = 0))";

    /// <summary>Correspondance d'un composant avec le matériel autonome issu du lot (ex-OUTER APPLY).</summary>
    private const string StandaloneMatch =
        "s.parent_lot_number = e.inventory_number AND (s.serial_number = ec.serial_number OR ec.source_notes LIKE '%' || s.inventory_number || '%')";

    // Tableau JSON des composants (json_group_array de SQLite), mêmes clés que la version Next.js.
    private static string ComponentsJson(bool all) => $$"""
        COALESCE((
          SELECT json_group_array(json_object(
                   'id', x.id, 'component_type', x.component_type, 'category_id', x.category_id,
                   'category_code', x.category_code, 'category_name', x.category_name,
                   'category_name_fr', x.category_name_fr, 'category_name_ar', x.category_name_ar,
                   'designation', x.designation, 'brand', x.brand, 'model', x.model,
                   'serial_number', x.serial_number, 'quantity', x.quantity, 'inventory_number', x.inventory_number,
                   'notes', x.notes, 'sort_order', x.sort_order,
                   {{(all ? "'is_active', CASE WHEN x.is_active THEN json('true') ELSE json('false') END," : "")}}
                   'status', x.status, 'original_equipment_id', x.original_equipment_id,
                   'parent_lot_number', x.parent_lot_number, 'source_notes', x.source_notes,
                   'detached_at', replace(x.detached_at, ' ', 'T'), 'c12_document_id', x.c12_document_id,
                   'standalone_equipment_id', x.standalone_equipment_id,
                   'standalone_logistic_state', x.standalone_logistic_state,
                   'standalone_inventory_number', x.standalone_inventory_number))
          FROM (
            SELECT ec.id, ec.component_type, ec.category_id,
                   cc.code AS category_code, cc.name AS category_name,
                   COALESCE(cc.name_fr, cc.name) AS category_name_fr, COALESCE(cc.name_ar, cc.name) AS category_name_ar,
                   ec.designation, COALESCE(ec.brand, '') AS brand, COALESCE(ec.model, '') AS model,
                   COALESCE(ec.serial_number, '') AS serial_number, COALESCE(ec.quantity, 1) AS quantity,
                   COALESCE(NULLIF(ec.inventory_number, ''), e.inventory_number || '/' || substr('0' || COALESCE(NULLIF(ec.sort_order, 0), 1), -2)) AS inventory_number,
                   COALESCE(ec.notes, '') AS notes, ec.sort_order, ec.is_active,
                   COALESCE(ec.status, 'InLot') AS status, ec.original_equipment_id,
                   COALESCE(ec.parent_lot_number, e.inventory_number) AS parent_lot_number,
                   COALESCE(ec.source_notes, '') AS source_notes, ec.detached_at, ec.c12_document_id,
                   (SELECT s.id FROM equipment s WHERE {{StandaloneMatch}} ORDER BY s.created_at DESC LIMIT 1) AS standalone_equipment_id,
                   (SELECT s.logistic_state FROM equipment s WHERE {{StandaloneMatch}} ORDER BY s.created_at DESC LIMIT 1) AS standalone_logistic_state,
                   (SELECT s.inventory_number FROM equipment s WHERE {{StandaloneMatch}} ORDER BY s.created_at DESC LIMIT 1) AS standalone_inventory_number
            FROM equipment_components ec
            LEFT JOIN equipment_categories cc ON cc.id = ec.category_id
            WHERE {{InLot}}{{(all ? "" : " AND ec.is_active = 1")}}
            ORDER BY ec.sort_order, ec.created_at) x
        ), '[]')
        """;

    public async Task<EquipmentListResult> HandleAsync(GetEquipmentListQuery query, CancellationToken cancellationToken = default)
    {
        var f = query.Filter;
        var where = new StringBuilder(" WHERE 1=1");
        var p = new DynamicParameters();

        if (!string.IsNullOrWhiteSpace(f.Id))
        {
            where.Append(" AND (e.id = @id OR e.inventory_number = @id)");
            p.Add("id", f.Id.Trim());
        }
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            where.Append("""
                 AND (e.inventory_number LIKE @pattern OR e.designation LIKE @pattern OR e.serial_number LIKE @pattern
                   OR e.brand LIKE @pattern OR e.model LIKE @pattern
                   OR EXISTS (SELECT 1 FROM equipment_components ec WHERE ec.equipment_id = e.id
                     AND (ec.serial_number LIKE @pattern OR ec.designation LIKE @pattern OR ec.brand LIKE @pattern
                       OR ec.model LIKE @pattern OR ec.inventory_number LIKE @pattern)))
                """);
            p.Add("pattern", $"%{f.Search.Trim()}%");
        }
        if (!string.IsNullOrEmpty(f.CategoryId)) { where.Append(" AND e.category_id = @categoryId"); p.Add("categoryId", f.CategoryId); }
        if (!string.IsNullOrEmpty(f.LogisticState)) { where.Append(" AND e.logistic_state = @logisticState"); p.Add("logisticState", f.LogisticState); }
        if (!string.IsNullOrEmpty(f.TechnicalState)) { where.Append(" AND e.technical_state = @technicalState"); p.Add("technicalState", f.TechnicalState); }
        if (!string.IsNullOrEmpty(f.UnitId)) { where.Append(" AND e.custodian_unit_id = @unitId"); p.Add("unitId", f.UnitId); }

        var location = f.Location ?? "";
        if (location.StartsWith("loc:", StringComparison.Ordinal))
        {
            where.Append(" AND e.location_id = @locationId");
            p.Add("locationId", location[4..]);
        }
        else if (location == "موزع") where.Append(" AND e.logistic_state = 'InService'");
        else if (location == "المخزن الرئيسي") where.Append(" AND e.logistic_state <> 'InService' AND (w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي')");
        else if (location == "المخزن 2") where.Append(" AND e.logistic_state <> 'InService' AND (w.id = 'wh-cons-02' OR w.name = 'المخزن 2')");

        if (f.ReformCandidates)
        {
            where.Append($" AND e.logistic_state = 'InStock' AND e.technical_state IN ({ReformCandidates}) AND e.accounting_state <> 'Decommissioned'");
        }

        var direction = f.SortDirection == "asc" ? "ASC" : "DESC";
        var orderColumn = SortColumns.GetValueOrDefault(f.SortBy, SortColumns["created_at"]);
        var orderBy = $" ORDER BY {orderColumn} {direction}, e.id {direction}";

        var total = 0;
        var paging = "";
        if (query.PageSize is { } size)
        {
            var pageSize = Math.Clamp(size, 1, 100);
            var page = Math.Max(1, query.Page);
            total = await db.QuerySingleAsync<int>($"SELECT COUNT(*) {From}{where}", p);
            paging = " LIMIT @pageSize OFFSET @offset";
            p.Add("offset", (page - 1) * pageSize);
            p.Add("pageSize", pageSize);
        }

        // 1. Identifiants de la page (tri et filtres seulement), 2. détail complet de ces lignes.
        var ids = await db.QueryAsync<string>($"SELECT e.id {From}{where}{orderBy}{paging}", p);
        if (query.PageSize is null) total = ids.Count;
        if (ids.Count == 0) return new EquipmentListResult([], total);

        var rows = new List<EquipmentListItem>(ids.Count);
        foreach (var chunk in ids.Chunk(1000))
        {
            rows.AddRange(await db.QueryAsync<EquipmentListItem>(DetailSql, new { ids = chunk }));
        }
        var byId = rows.ToDictionary(r => r.Id);
        return new EquipmentListResult(ids.Where(byId.ContainsKey).Select(id => byId[id]).ToList(), total);
    }

    private static readonly string DetailSql = $"""
        SELECT e.*,
          c.name AS category_name, COALESCE(c.name_fr, c.name) AS category_name_fr, COALESCE(c.name_ar, c.name) AS category_name_ar,
          c.code AS category_code, c.metadata_schema AS category_metadata_schema,
          au.name AS accounting_unit_name, au.name_fr AS accounting_unit_name_fr,
          cu.name AS custodian_unit_name, cu.name_fr AS custodian_unit_name_fr,
          l.name AS storage_location_name,
          COALESCE(l.name_ar, l.name, w.name_ar, w.name) AS storage_location_name_ar,
          COALESCE(l.name_fr, w.name_fr) AS storage_location_name_fr,
          {LocationNameAr} AS location_name,
          {LocationNameAr} AS location_name_ar,
          {LocationNameFr} AS location_name_fr,
          w.name AS warehouse_name, COALESCE(w.name_ar, w.name) AS warehouse_name_ar,
          COALESCE(w.name_fr, CASE WHEN w.id = 'wh-cons-02' OR w.name = 'المخزن 2' THEN 'Magasin 2' ELSE 'Magasin Principal' END) AS warehouse_name_fr,
          asg.personnel_id AS current_assignment_personnel_id,
          asg.assignee_name AS current_assignee_name,
          asg.effective_from AS current_assignment_from,
          c11.number AS c11_number, c11.movement_order_number AS c11_movement_order_number,
          c11.movement_order_date AS c11_movement_order_date, c11.equipment_plan_year AS c11_equipment_plan_year,
          c11.exit_voucher_number AS c11_exit_voucher_number, c11.exit_voucher_date AS c11_exit_voucher_date,
          c11.is_out_of_plan AS c11_is_out_of_plan, c11.issued_at AS c11_date,
          COALESCE(a12.document_id, m12.document_id) AS current_c12_document_id,
          COALESCE(a12.number, m12.document_number) AS current_c12_number,
          COALESCE(a12.issued_at, m12.issued_at) AS current_c12_date,
          {ComponentsJson(false)} AS components_json,
          {ComponentsJson(true)} AS all_components_json,
          (SELECT COUNT(*) FROM equipment_components ec
            WHERE {InLot} AND ec.is_active = 1) AS component_count,
          (SELECT COUNT(*) FROM equipment_components ec
            WHERE {InLot}
              AND (ec.is_active = 0 OR ec.status IN ('Detached', 'ConvertedToAsset') OR ec.detached_at IS NOT NULL)) AS detached_components_count,
          (SELECT COUNT(*) FROM equipment_components ec
            WHERE {InLot}) AS total_components_count
        {From}
        LEFT JOIN (
          SELECT ea.equipment_id, ea.personnel_id, ea.effective_from,
                 COALESCE(NULLIF(pe.full_name_ar, ''), CONCAT(pe.last_name, ' ', pe.first_name)) AS assignee_name,
                 ROW_NUMBER() OVER (PARTITION BY ea.equipment_id ORDER BY ea.created_at DESC) AS rn
          FROM equipment_assignments ea
          LEFT JOIN personnel pe ON pe.id = ea.personnel_id
          WHERE ea.effective_to IS NULL) asg ON asg.equipment_id = e.id AND asg.rn = 1
        LEFT JOIN (
          SELECT am.equipment_id, ad.number, ad.movement_order_number, ad.movement_order_date, ad.equipment_plan_year,
                 ad.exit_voucher_number, ad.exit_voucher_date, ad.is_out_of_plan, ad.issued_at,
                 ROW_NUMBER() OVER (PARTITION BY am.equipment_id ORDER BY am.occurred_at, am.created_at) AS rn
          FROM accounting_movements am
          JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.document_type = 'C11') c11 ON c11.equipment_id = e.id AND c11.rn = 1
        LEFT JOIN (
          SELECT ea.equipment_id, ea.document_id, ad.number, ad.issued_at,
                 ROW_NUMBER() OVER (PARTITION BY ea.equipment_id ORDER BY ea.created_at DESC) AS rn
          FROM equipment_assignments ea
          JOIN accounting_documents ad ON ad.id = ea.document_id AND ad.type = 'C12'
          WHERE ea.effective_to IS NULL) a12 ON a12.equipment_id = e.id AND a12.rn = 1
        LEFT JOIN (
          SELECT am.equipment_id, am.document_id, am.document_number, ad.issued_at,
                 ROW_NUMBER() OVER (PARTITION BY am.equipment_id ORDER BY am.occurred_at DESC, am.created_at DESC) AS rn
          FROM accounting_movements am
          LEFT JOIN accounting_documents ad ON ad.id = am.document_id
          WHERE am.document_type = 'C12') m12 ON m12.equipment_id = e.id AND m12.rn = 1
        WHERE e.id IN @ids
        """;
}
