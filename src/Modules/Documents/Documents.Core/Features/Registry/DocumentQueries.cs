using System.Text;
using System.Text.Json.Nodes;
using Dapper;
using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Equipements.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Documents.Core.Features.Registry;

/// <summary>Filtres de la liste des documents (paramètres de GET /api/documents).</summary>
public sealed record DocumentFilter(
    string? Type = null,
    string? Status = null,
    string? ServiceId = null,
    string? Search = null,
    string? Id = null,
    string SortBy = "issued_at",
    string SortDirection = "desc",
    int Page = 1,
    int PageSize = 20);

public sealed record DocumentListResult(IReadOnlyList<DocumentRow> Documents, int Total, int Page, int PageSize);

public sealed record GetDocumentsQuery(DocumentFilter Filter) : IQuery<DocumentListResult>;

/// <summary>Un document avec ses lignes et son instantané (GET /api/documents?id=).</summary>
public sealed record GetDocumentQuery(string Id) : IQuery<DocumentRow?>;

/// <summary>Journal des mouvements de matières C13 (GET /api/documents?type=journal_c13).</summary>
public sealed record GetJournalC13Query(string? Search) : IQuery<IReadOnlyList<JournalEntryRow>>;

public sealed record C12NumberPreview(string Suggested, string? Normalized, bool Available, string? Error);

/// <summary>Numéro proposé et vérification d'un numéro saisi (GET /api/documents?numberPreview=C12).</summary>
public sealed record PreviewC12NumberQuery(string MovementKind, bool ConsumablesOnly, string? Candidate, string? DocumentId) : IQuery<C12NumberPreview>;

/// <summary>Données des formulaires (loadReferences de app/documents/page.jsx).</summary>
public sealed record DocumentFormReferences(
    IReadOnlyList<UnitDto> Units,
    IReadOnlyList<FormPerson> Personnel,
    IReadOnlyList<C12CandidateEquipment> Equipment,
    IReadOnlyList<ConsumableCatalogItem> Consumables);

public sealed record GetDocumentFormReferencesQuery : IQuery<DocumentFormReferences>;

/// <summary>Dotations de consommables encore détenues par une personne (GET /api/consumables?personnelId=).</summary>
public sealed record GetPersonConsumablesQuery(string PersonnelId) : IQuery<IReadOnlyList<ConsumableCatalogItem>>;

public sealed record GetOrganizationProfileForDocumentsQuery : IQuery<OrganizationProfileDto?>;

internal sealed class DocumentQueryHandlers(
    IDbSession db, DocumentEngine engine, IOrganisationApi organisation, IEquipementsApi equipment, IConsommablesApi consumables)
    : IQueryHandler<GetDocumentsQuery, DocumentListResult>,
      IQueryHandler<GetDocumentQuery, DocumentRow?>,
      IQueryHandler<GetJournalC13Query, IReadOnlyList<JournalEntryRow>>,
      IQueryHandler<PreviewC12NumberQuery, C12NumberPreview>,
      IQueryHandler<GetDocumentFormReferencesQuery, DocumentFormReferences>,
      IQueryHandler<GetPersonConsumablesQuery, IReadOnlyList<ConsumableCatalogItem>>,
      IQueryHandler<GetOrganizationProfileForDocumentsQuery, OrganizationProfileDto?>
{
    // Lecture seule transversale pour l'écran : structures, personnel, acquisitions, matériel et consommables.
    private const string From = """
        FROM accounting_documents d
        LEFT JOIN organizational_units u1 ON d.source_unit_id = u1.id
        LEFT JOIN organizational_units up1 ON u1.parent_id = up1.id
        LEFT JOIN organizational_units u2 ON d.target_unit_id = u2.id
        LEFT JOIN organizational_units up2 ON u2.parent_id = up2.id
        LEFT JOIN personnel pe ON pe.id = d.personnel_id
        LEFT JOIN ranks pr ON pr.id = pe.rank_id
        LEFT JOIN positions ppos ON ppos.id = pe.position_id
        LEFT JOIN job_posts pjob ON pjob.id = pe.job_post_id
        LEFT JOIN accounting_document_snapshots s ON s.document_id = d.id
        """;

    private const string Columns = """
        SELECT d.*,
          u1.name AS source_unit_name, u1.code AS source_unit_code, u1.name_fr AS source_unit_name_fr, u1.name_ar AS source_unit_name_ar,
          up1.name AS source_unit_parent_name, up1.name_ar AS source_unit_parent_name_ar, up1.name_fr AS source_unit_parent_name_fr,
          u2.name AS target_unit_name, u2.code AS target_unit_code, u2.name_fr AS target_unit_name_fr, u2.name_ar AS target_unit_name_ar,
          up2.name AS target_unit_parent_name, up2.name_ar AS target_unit_parent_name_ar, up2.name_fr AS target_unit_parent_name_fr,
          pe.full_name_ar AS personnel_full_name_ar, pe.first_name AS personnel_first_name, pe.last_name AS personnel_last_name,
          pe.matricule AS personnel_matricule, pr.label_ar AS personnel_rank_label_ar, pr.label_fr AS personnel_rank_label_fr,
          ppos.label_ar AS personnel_position_label_ar, pjob.label_ar AS personnel_job_post_label_ar,
          (SELECT ao.id FROM acquisition_orders ao WHERE ao.c11_document_id = d.id LIMIT 1) AS acquisition_order_id,
          (SELECT COUNT(*) FROM accounting_movements m WHERE m.document_id = d.id) AS movements_count,
          s.payload_json AS snapshot_json
        """;

    private static readonly Dictionary<string, string> SortColumns = new()
    {
        ["type"] = "d.type",
        ["number"] = "d.number",
        ["issued_at"] = "d.issued_at",
        ["units"] = "CONCAT(COALESCE(u1.name, ''), ' ', COALESCE(u2.name, ''))",
        ["status"] = "d.status",
    };

    public async Task<DocumentListResult> HandleAsync(GetDocumentsQuery query, CancellationToken cancellationToken = default)
    {
        var f = query.Filter;
        var page = Math.Max(1, f.Page);
        var pageSize = Math.Clamp(f.PageSize, 1, 50);
        var where = new StringBuilder(" WHERE 1=1");
        var p = new DynamicParameters();

        if (!string.IsNullOrWhiteSpace(f.ServiceId))
        {
            where.Append(" AND (d.target_unit_id = @serviceId OR d.source_unit_id = @serviceId)");
            p.Add("serviceId", f.ServiceId.Trim());
        }
        if (!string.IsNullOrEmpty(f.Type) && f.Type is not ("C13" or "all"))
        {
            where.Append(" AND d.type = @type");
            p.Add("type", f.Type);
        }
        if (!string.IsNullOrWhiteSpace(f.Id))
        {
            where.Append(" AND d.id = @id");
            p.Add("id", f.Id.Trim());
        }
        if (!string.IsNullOrEmpty(f.Status))
        {
            where.Append(" AND d.status = @status");
            p.Add("status", f.Status);
        }
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            where.Append("""
                 AND (
                  d.number LIKE @term OR d.title LIKE @term OR d.notes LIKE @term
                  OR d.movement_order_number LIKE @term OR d.exit_voucher_number LIKE @term
                  OR u2.code LIKE @term OR u2.name LIKE @term OR u2.name_fr LIKE @term OR u2.name_ar LIKE @term
                  OR u1.code LIKE @term OR u1.name LIKE @term OR u1.name_fr LIKE @term OR u1.name_ar LIKE @term
                  OR EXISTS (
                    SELECT 1 FROM accounting_document_lines l
                    LEFT JOIN equipment e ON e.id = l.equipment_id
                    LEFT JOIN consumables c ON c.id = l.consumable_id
                    WHERE l.document_id = d.id AND (
                      l.registration_number LIKE @term OR l.nomenclature LIKE @term OR
                      l.material_details LIKE @term OR e.serial_number LIKE @term OR c.code LIKE @term
                    )
                  )
                  OR EXISTS (
                    SELECT 1 FROM personnel p WHERE p.id = d.personnel_id AND (
                      p.matricule LIKE @term OR CONCAT(p.last_name, ' ', p.first_name) LIKE @term OR p.full_name_ar LIKE @term
                    )
                  )
                )
                """);
            p.Add("term", $"%{f.Search.Trim()}%");
        }

        var total = await db.QuerySingleAsync<int>($"SELECT COUNT(*) {From}{where}", p);
        var direction = f.SortDirection == "asc" ? "ASC" : "DESC";
        var orderColumn = SortColumns.GetValueOrDefault(f.SortBy, SortColumns["issued_at"]);
        p.Add("offset", (page - 1) * pageSize);
        p.Add("pageSize", pageSize);
        var rows = await db.QueryAsync<DocumentRow>(
            $"{Columns} {From}{where} ORDER BY {orderColumn} {direction}, d.created_at {direction} LIMIT @pageSize OFFSET @offset", p);
        foreach (var row in rows) await CompleteAsync(row);
        return new DocumentListResult(rows, total, page, pageSize);
    }

    public async Task<DocumentRow?> HandleAsync(GetDocumentQuery query, CancellationToken cancellationToken = default)
    {
        var result = await HandleAsync(new GetDocumentsQuery(new DocumentFilter(Id: query.Id, PageSize: 1)), cancellationToken);
        return result.Documents.FirstOrDefault();
    }

    /// <summary>Instantané, noms historiques, lignes et suivi des réintégrations (map de GET /api/documents).</summary>
    private async Task CompleteAsync(DocumentRow row)
    {
        var snapshot = DocumentSnapshot.Parse(row.SnapshotJson);
        var saved = snapshot.Node("personnel").Exists ? snapshot.Node("personnel") : snapshot.Node("beneficiary_personnel");
        if (row.Type == "C12")
        {
            var beneficiary = saved.Obj?.DeepClone() as JsonObject ?? new JsonObject();
            beneficiary["full_name_ar"] = First(saved["full_name_ar"], snapshot["receiver_name_ar"], row.PersonnelFullNameAr) ?? "";
            beneficiary["rank_label_ar"] = First(saved["rank_label_ar"], snapshot["receiver_rank_ar"], row.PersonnelRankLabelAr) ?? "";
            beneficiary["position_label_ar"] = First(saved["position_label_ar"], row.PersonnelPositionLabelAr) ?? "";
            beneficiary["job_post_label_ar"] = First(saved["job_post_label_ar"], row.PersonnelJobPostLabelAr) ?? "";
            snapshot.Root["beneficiary_personnel"] = beneficiary;
        }
        row.Snapshot = snapshot;

        // historicalDocumentFields : les noms imprimés sur un document émis restent ceux de l'instantané.
        var source = snapshot.Node("source_unit");
        var target = snapshot.Node("target_unit");
        var person = snapshot.Node("beneficiary_personnel").Exists ? snapshot.Node("beneficiary_personnel") : snapshot.Node("personnel");
        row.SourceUnitName = First(source["name"], row.SourceUnitName);
        row.SourceUnitNameAr = First(source["name_ar"], row.SourceUnitNameAr);
        row.SourceUnitNameFr = First(source["name_fr"], row.SourceUnitNameFr);
        row.SourceUnitParentName = First(source["parent_name"], row.SourceUnitParentName);
        row.SourceUnitParentNameAr = First(source["parent_name_ar"], row.SourceUnitParentNameAr);
        row.SourceUnitParentNameFr = First(source["parent_name_fr"], row.SourceUnitParentNameFr);
        row.TargetUnitName = First(target["name"], row.TargetUnitName);
        row.TargetUnitNameAr = First(target["name_ar"], row.TargetUnitNameAr);
        row.TargetUnitNameFr = First(target["name_fr"], row.TargetUnitNameFr);
        row.TargetUnitParentName = First(target["parent_name"], row.TargetUnitParentName);
        row.TargetUnitParentNameAr = First(target["parent_name_ar"], row.TargetUnitParentNameAr);
        row.TargetUnitParentNameFr = First(target["parent_name_fr"], row.TargetUnitParentNameFr);
        row.PersonnelFullNameAr = First(person["full_name_ar"], row.PersonnelFullNameAr);
        row.PersonnelFirstName = First(person["first_name"], row.PersonnelFirstName);
        row.PersonnelLastName = First(person["last_name"], row.PersonnelLastName);
        row.PersonnelRankLabelAr = First(person["rank_label_ar"], row.PersonnelRankLabelAr);
        row.PersonnelRankLabelFr = First(person["rank_label_fr"], row.PersonnelRankLabelFr);

        row.MovementKind = DocumentSnapshot.MovementKindOf(row.Type, row.Title, snapshot);
        row.Items = await DocumentReads.GetItemsAsync(db, row.Id);
        row.ReintegrationInfo = row.Type == "C12"
            ? await DocumentReads.GetReintegrationInfoAsync(db, row.Id, row.Number, row.Title, row.MovementKind, row.Status, row.Items)
            : null;
    }

    public async Task<IReadOnlyList<JournalEntryRow>> HandleAsync(GetJournalC13Query query, CancellationToken cancellationToken = default)
    {
        var search = query.Search?.Trim();
        var filter = string.IsNullOrEmpty(search) ? "" : JournalSearch;
        return await db.QueryAsync<JournalEntryRow>($"""
            SELECT j.*, e.inventory_number, e.designation AS equipment_designation, e.brand, e.model, e.serial_number,
                   d.id AS doc_id, d.number AS doc_number, d.type AS doc_type, d.status AS doc_status
            FROM journal_c13 j
            LEFT JOIN equipment e ON e.id = j.equipment_id
            LEFT JOIN accounting_documents d ON d.number = j.document_number
            WHERE 1=1 {filter}
            ORDER BY j.recorded_at DESC
            """, new { term = $"%{search}%" });
    }

    private const string JournalSearch = """
        AND (j.document_number LIKE @term OR j.details LIKE @term OR e.inventory_number LIKE @term
             OR e.designation LIKE @term OR j.direction LIKE @term)
        """;

    public async Task<C12NumberPreview> HandleAsync(PreviewC12NumberQuery query, CancellationToken cancellationToken = default)
    {
        var movementKind = query.MovementKind == "restitution" ? "restitution" : "distribution";
        var consumablesOnly = movementKind == "distribution" && query.ConsumablesOnly;
        var suggested = await engine.NextAnnualNumberAsync("C12", DateTime.Now.Year, movementKind, consumablesOnly);
        var candidate = query.Candidate?.Trim() ?? "";
        var currentId = query.DocumentId?.Trim() ?? "";
        string? current = null;
        if (currentId.Length > 0)
        {
            current = await db.QueryFirstOrDefaultAsync<string>(
                "SELECT number FROM accounting_documents WHERE id = @currentId AND type = 'C12'", new { currentId })
                ?? throw new BusinessRuleException("C12 introuvable", 404);
        }
        try
        {
            var normalized = candidate.Length > 0
                ? await engine.NormalizeManualC12NumberAsync(candidate, current ?? suggested, currentId)
                : suggested;
            return new C12NumberPreview(suggested, normalized, true, null);
        }
        catch (BusinessRuleException ex)
        {
            return new C12NumberPreview(suggested, null, false, ex.Message);
        }
    }

    public async Task<DocumentFormReferences> HandleAsync(GetDocumentFormReferencesQuery query, CancellationToken cancellationToken = default)
    {
        var units = await organisation.GetUnitsAsync(activeOnly: false);
        // Lecture seule du personnel pour les listes du formulaire (même règle que la fenêtre C12 du registre).
        var personnel = await db.QueryAsync<FormPerson>("""
            SELECT pe.id, pe.last_name, pe.first_name, pe.full_name_ar, pe.status, pe.organizational_unit_id, pe.position_id,
                   pe.matricule, r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr
            FROM personnel pe
            LEFT JOIN ranks r ON r.id = pe.rank_id
            ORDER BY pe.last_name, pe.first_name
            """);
        var candidates = await equipment.GetC12CandidatesAsync();
        var catalog = await consumables.GetCatalogAsync();
        return new DocumentFormReferences(units, personnel, candidates, catalog);
    }

    public async Task<IReadOnlyList<ConsumableCatalogItem>> HandleAsync(GetPersonConsumablesQuery query, CancellationToken cancellationToken = default) =>
        await consumables.GetCatalogAsync(query.PersonnelId);

    public Task<OrganizationProfileDto?> HandleAsync(GetOrganizationProfileForDocumentsQuery query, CancellationToken cancellationToken = default) =>
        organisation.GetProfileAsync();

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
