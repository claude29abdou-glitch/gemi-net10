using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Consommables.Core.Features.Stock;

/// <summary>Filtres de la page Consommables (paramètres de GET /api/consumables).</summary>
public sealed record ConsumablesFilter(
    string? Search = null, string? CategoryId = null, string? Location = null, string? Year = null, string? PersonnelId = null,
    string? PositionId = null, string? JobPostId = null, string? DocumentNumber = null, string? ArticleId = null);

/// <summary>Article du stock avec ses cumuls (ligne « items » de GET /api/consumables).</summary>
public sealed class ConsumableArticle
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Designation { get; set; } = "";
    public string? Category { get; set; }
    public string? CategoryId { get; set; }
    public string? WarehouseId { get; set; }
    public string? UnitOfMeasure { get; set; }
    public decimal StockQuantity { get; set; }
    public decimal MinimumStock { get; set; }
    public string? Notes { get; set; }
    public string? MetadataJson { get; set; }
    /// <summary>Texte brut de updated_at, renvoyé tel quel pour détecter une modification concurrente.</summary>
    public string? UpdatedAt { get; set; }
    public string? CategoryCode { get; set; }
    public string? CategoryNameAr { get; set; }
    public string? CategoryNameFr { get; set; }
    public string? CategoryMetadataSchema { get; set; }
    public string? WarehouseName { get; set; }
    public string? WarehouseNameAr { get; set; }
    public string? WarehouseNameFr { get; set; }
    /// <summary>« موزع », « المخزن الرئيسي » ou « المخزن 2 ».</summary>
    public string LocationName { get; set; } = "";
    public decimal TotalReceived { get; set; }
    public decimal TotalDistributed { get; set; }
    public string? LastReceiptDate { get; set; }
    public decimal AcquisitionValue { get; set; }
    public decimal OutstandingQuantity { get; set; }
}

/// <summary>Catégorie de consommables avec le nombre d'articles liés.</summary>
public sealed class ConsumableCategoryRow
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string NameAr { get; set; } = "";
    public string? NameFr { get; set; }
    public string? Description { get; set; }
    public string? MetadataSchema { get; set; }
    public string? FamilyKey { get; set; }
    public string? FamilyAr { get; set; }
    public string? FamilyFr { get; set; }
    public string? FamilyIcon { get; set; }
    public int ArticlesCount { get; set; }

    public CategoryRef ToRef() => new(Id, Code, NameAr, NameFr, NameAr, MetadataSchema, FamilyKey, FamilyFr, FamilyAr, FamilyIcon);
}

/// <summary>Mouvement de stock (acquisition, distribution C12, réintégration, ajustement).</summary>
public sealed class ConsumableMovementRow
{
    public string Id { get; set; } = "";
    public string ConsumableId { get; set; } = "";
    public string? DocumentId { get; set; }
    public string MovementType { get; set; } = "";
    public decimal Quantity { get; set; }
    public string? PersonnelId { get; set; }
    public string? OrganizationalUnitId { get; set; }
    public string? ReferenceNumber { get; set; }
    public string? OccurredAt { get; set; }
    public string? Notes { get; set; }
    public string? CreatedAt { get; set; }
    public string? Code { get; set; }
    public string? Designation { get; set; }
    public string? UnitOfMeasure { get; set; }
    public string? DocumentNumber { get; set; }
    public string? Matricule { get; set; }
    public string? LastName { get; set; }
    public string? FirstName { get; set; }
    public string? PersonnelNameAr { get; set; }
    public string? PositionLabelFr { get; set; }
    public string? PositionLabelAr { get; set; }
    public string? JobPostLabelFr { get; set; }
    public string? JobPostLabelAr { get; set; }
    public string? OrganizationalUnitName { get; set; }
    public string? OrganizationalUnitNameFr { get; set; }
    public string LocationName { get; set; } = "";

    /// <summary>TRIM(last_name || ' ' || first_name), comme la colonne personnel_name de l'ancienne API.</summary>
    public string PersonnelName => $"{LastName} {FirstName}".Trim();
}

/// <summary>Réception de stock (registre des réceptions et réceptions sans bon de commande).</summary>
public sealed class ConsumableReceiptRow
{
    public string Id { get; set; } = "";
    public string ConsumableId { get; set; } = "";
    public string? PurchaseOrderNumber { get; set; }
    public string? SupplierName { get; set; }
    public string? InvoiceNumber { get; set; }
    public string? ReceiptDate { get; set; }
    public decimal Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal VatRate { get; set; }
    public decimal DiscountRate { get; set; }
    public decimal TotalExcludingTax { get; set; }
    public decimal TotalIncludingTax { get; set; }
    public string? Notes { get; set; }
    public string? CreatedAt { get; set; }
    public string? Code { get; set; }
    public string? Designation { get; set; }
    public string? UnitOfMeasure { get; set; }
}

public sealed class WarehouseOption
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }

    public string DisplayName(string lang) => EquipmentCatalog.WarehouseDisplayName(Id, Code, Name, NameFr, NameAr, lang);
}

/// <summary>Personne proposée dans le filtre « bénéficiaire » (ex-personnel de GET /api/administration).</summary>
public sealed class PersonOption
{
    public string Id { get; set; } = "";
    public string? LastName { get; set; }
    public string? FirstName { get; set; }
    public string? FullNameAr { get; set; }
    public string? Status { get; set; }
}

public sealed record ConsumablesSummary(int Articles, decimal StockQuantity, int LowStock);

public sealed record ConsumablesPageData(
    IReadOnlyList<ConsumableArticle> Items,
    IReadOnlyList<ConsumableCategoryRow> Categories,
    IReadOnlyList<ConsumableMovementRow> Movements,
    IReadOnlyList<ConsumableReceiptRow> Receipts,
    IReadOnlyList<ConsumableReceiptRow> UnassignedReceipts,
    IReadOnlyList<WarehouseOption> Warehouses,
    IReadOnlyDictionary<string, string> CodeSuggestions,
    ConsumablesSummary Summary,
    IReadOnlyList<PersonOption> Personnel);

/// <summary>GET /api/consumables (+ personnel de GET /api/administration pour les filtres).</summary>
public sealed record GetConsumablesPageQuery(ConsumablesFilter Filter) : IQuery<ConsumablesPageData>;

internal sealed class GetConsumablesPageHandler(IDbSession db, ICurrentUser user) : IQueryHandler<GetConsumablesPageQuery, ConsumablesPageData>
{
    // Total distribué d'un article (somme des valeurs absolues des mouvements DISTRIBUTION).
    private const string DistributedSql =
        "COALESCE((SELECT SUM(ABS(m.quantity)) FROM consumable_movements m WHERE m.consumable_id = c.id AND m.movement_type = 'DISTRIBUTION'), 0)";

    private const string MainWarehouse = "(w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي')";

    private static string Clean(string? value) => (value ?? "").Trim();

    public async Task<ConsumablesPageData> HandleAsync(GetConsumablesPageQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        var f = query.Filter;
        var search = Clean(f.Search);
        var categoryId = Clean(f.CategoryId);
        var year = Clean(f.Year);
        var personnelId = Clean(f.PersonnelId);
        var positionId = Clean(f.PositionId);
        var jobPostId = Clean(f.JobPostId);
        var documentNumber = Clean(f.DocumentNumber);
        var articleId = Clean(f.ArticleId);
        var location = Clean(f.Location);
        var term = $"%{search}%";

        var outstanding = personnelId.Length > 0
            ? """
              (SELECT CASE WHEN -COALESCE(SUM(m.quantity), 0) > 0 THEN -COALESCE(SUM(m.quantity), 0) ELSE 0 END
               FROM consumable_movements m WHERE m.consumable_id = c.id AND m.personnel_id = @personnelId)
              """
            : "0";
        var articleSql = $"""
            SELECT c.*,
              cat.code AS category_code,
              cat.name_ar AS category_name_ar,
              cat.name_fr AS category_name_fr,
              cat.metadata_schema AS category_metadata_schema,
              COALESCE(w.name, 'المخزن 2') AS warehouse_name,
              COALESCE(w.name_ar, w.name, 'المخزن 2') AS warehouse_name_ar,
              COALESCE(w.name_fr, CASE WHEN {MainWarehouse} THEN 'Magasin Principal' ELSE 'Magasin 2' END) AS warehouse_name_fr,
              CASE
                WHEN c.stock_quantity <= 0 AND {DistributedSql} > 0 THEN 'موزع'
                WHEN {MainWarehouse} THEN 'المخزن الرئيسي'
                ELSE 'المخزن 2'
              END AS location_name,
              COALESCE((SELECT SUM(r.quantity) FROM consumable_receipts r WHERE r.consumable_id = c.id), 0) AS total_received,
              {DistributedSql} AS total_distributed,
              (SELECT MAX(r.receipt_date) FROM consumable_receipts r WHERE r.consumable_id = c.id) AS last_receipt_date,
              COALESCE((SELECT SUM(r.total_including_tax) FROM consumable_receipts r WHERE r.consumable_id = c.id), 0) AS acquisition_value,
              {outstanding} AS outstanding_quantity
            FROM consumables c
            LEFT JOIN consumable_categories cat ON cat.id = c.category_id
            LEFT JOIN warehouses w ON w.id = c.warehouse_id
            WHERE c.is_active = 1
            """;
        if (search.Length > 0)
        {
            articleSql += " AND (c.code LIKE @term OR c.designation LIKE @term OR c.category LIKE @term OR cat.name_ar LIKE @term OR cat.name_fr LIKE @term)";
        }
        if (categoryId.Length > 0)
        {
            articleSql += " AND (c.category_id = @categoryId OR c.category = @categoryId OR cat.code = @categoryId)";
        }
        if (location == "موزع")
        {
            articleSql += $" AND c.stock_quantity <= 0 AND {DistributedSql} > 0";
        }
        else if (location == "المخزن الرئيسي")
        {
            articleSql += $" AND (c.stock_quantity > 0 OR {DistributedSql} = 0) AND {MainWarehouse}";
        }
        else if (location == "المخزن 2")
        {
            articleSql += $" AND (c.stock_quantity > 0 OR {DistributedSql} = 0) AND (w.id = 'wh-cons-02' OR w.name = 'المخزن 2' OR w.id IS NULL)";
        }
        articleSql += " ORDER BY c.designation, c.code";
        var parameters = new { term, categoryId, personnelId, positionId, jobPostId, articleId, docTerm = $"%{documentNumber}%", yearPrefix = $"{year}%" };
        var items = await db.QueryAsync<ConsumableArticle>(articleSql, parameters);

        var categories = await db.QueryAsync<ConsumableCategoryRow>("""
            SELECT cat.*,
              (SELECT COUNT(*) FROM consumables c
               WHERE c.is_active = 1 AND (c.category_id = cat.id OR c.category = cat.code OR c.category = cat.name_ar)) AS articles_count
            FROM consumable_categories cat
            WHERE cat.is_active = 1
            ORDER BY cat.code ASC
            """);
        var codes = await db.QueryAsync<string?>("SELECT code FROM consumables");
        var codeSuggestions = new Dictionary<string, string> { ["default"] = ConsumableCode.SuggestNext("", codes) };
        foreach (var category in categories)
        {
            codeSuggestions[category.Id] = ConsumableCode.SuggestNext(category.Code, codes);
        }

        var movementSql = """
            SELECT m.*, c.code, c.designation, c.unit_of_measure,
              d.number AS document_number,
              p.matricule,
              p.last_name,
              p.first_name,
              p.full_name_ar AS personnel_name_ar,
              po.label_fr AS position_label_fr,
              po.label_ar AS position_label_ar,
              jp.label_fr AS job_post_label_fr,
              jp.label_ar AS job_post_label_ar,
              u.name AS organizational_unit_name,
              u.name_fr AS organizational_unit_name_fr,
              CASE
                WHEN m.movement_type IN ('DISTRIBUTION', 'REASSIGNMENT_IN', 'REASSIGNMENT_OUT') THEN 'موزع'
                WHEN w.id = 'wh-main-01' OR w.name = 'المخزن الرئيسي' THEN 'المخزن الرئيسي'
                ELSE 'المخزن 2'
              END AS location_name
            FROM consumable_movements m
            JOIN consumables c ON c.id = m.consumable_id
            LEFT JOIN warehouses w ON w.id = c.warehouse_id
            LEFT JOIN accounting_documents d ON d.id = m.document_id
            LEFT JOIN personnel p ON p.id = COALESCE(m.personnel_id, d.personnel_id)
            LEFT JOIN positions po ON po.id = p.position_id
            LEFT JOIN job_posts jp ON jp.id = p.job_post_id
            LEFT JOIN organizational_units u ON u.id = COALESCE(m.organizational_unit_id, d.target_unit_id)
            WHERE 1=1
            """;
        // substr(m.occurred_at, 1, 4) = année : équivalent portable avec LIKE 'AAAA%'.
        if (year.Length > 0) movementSql += " AND m.occurred_at LIKE @yearPrefix";
        if (personnelId.Length > 0) movementSql += " AND m.personnel_id = @personnelId";
        if (positionId.Length > 0) movementSql += " AND p.position_id = @positionId";
        if (jobPostId.Length > 0) movementSql += " AND p.job_post_id = @jobPostId";
        if (documentNumber.Length > 0) movementSql += " AND (d.number LIKE @docTerm OR m.reference_number LIKE @docTerm)";
        if (articleId.Length > 0) movementSql += " AND m.consumable_id = @articleId";
        if (search.Length > 0)
        {
            movementSql += """
                 AND (c.code LIKE @term OR c.designation LIKE @term OR d.number LIKE @term OR p.matricule LIKE @term
                      OR p.full_name_ar LIKE @term OR CONCAT(p.last_name, ' ', p.first_name) LIKE @term)
                """;
        }
        movementSql += " ORDER BY m.occurred_at DESC, m.created_at DESC LIMIT 1000";
        var movements = await db.QueryAsync<ConsumableMovementRow>(movementSql, parameters);

        var receipts = await db.QueryAsync<ConsumableReceiptRow>("""
            SELECT r.*, c.code, c.designation, c.unit_of_measure
            FROM consumable_receipts r
            JOIN consumables c ON c.id = r.consumable_id
            ORDER BY r.receipt_date DESC, r.created_at DESC
            LIMIT 500
            """);

        var unassigned = await db.QueryAsync<ConsumableReceiptRow>("""
            SELECT r.id, r.consumable_id, r.quantity, r.receipt_date, r.notes,
              c.code, c.designation, c.unit_of_measure
            FROM consumable_receipts r
            JOIN consumables c ON c.id = r.consumable_id
            WHERE TRIM(r.purchase_order_number) = '' AND r.quantity > 0
            ORDER BY c.code, r.created_at, r.id
            """);

        var warehouses = await db.QueryAsync<WarehouseOption>(
            "SELECT id, code, name, name_ar, name_fr FROM warehouses WHERE is_active = 1 ORDER BY code ASC");

        var personnel = await db.QueryAsync<PersonOption>("""
            SELECT id, last_name, first_name, full_name_ar, status FROM personnel
            ORDER BY CASE status WHEN 'ACTIVE' THEN 0 WHEN 'INACTIVE' THEN 1 ELSE 2 END, last_name, first_name
            """);

        var summary = new ConsumablesSummary(
            items.Count,
            items.Sum(i => i.StockQuantity),
            items.Count(i => i.StockQuantity <= i.MinimumStock));

        return new ConsumablesPageData(items, categories, movements, receipts, unassigned, warehouses, codeSuggestions, summary, personnel);
    }
}
