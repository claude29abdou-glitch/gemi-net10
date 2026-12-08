using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

// Données de la page Paramètres : ex-GET /api/settings + GET /api/administration (les deux appels de loadAllSettings).

public sealed class OrganizationProfileForm
{
    public string InstitutionName { get; set; } = "";
    public string? InstitutionNameFr { get; set; }
    public string? InstitutionNameAr { get; set; }
    public string? InstitutionAcronymFr { get; set; } = "E.S.G";
    public string? UnitName { get; set; }
    public string? UnitNameFr { get; set; }
    public string? UnitNameAr { get; set; }
    public string? ManagingService { get; set; }
    public string? ManagingServiceFr { get; set; }
    public string? ManagingServiceAr { get; set; }
    public string LanguageCode { get; set; } = "fr";
    public string? BackupDirectory { get; set; }
}

public sealed class StructureRow
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? NameFr { get; set; }
    public string? NameAr { get; set; }
    public string? ParentId { get; set; }
    public string? ParentName { get; set; }
    public string? ResponsiblePersonId { get; set; }
    public string? Observations { get; set; }
    public bool IsAccountingEntity { get; set; }
    public bool IsActive { get; set; }
    public string? ResponsiblePersonName { get; set; }
    public string? ResponsiblePersonNameAr { get; set; }
    public string? ResponsibleRankAr { get; set; }
    public int PersonnelCount { get; set; }
    public int EquipmentCount { get; set; }
}

public sealed class PersonRow
{
    public string Id { get; set; } = "";
    public string Matricule { get; set; } = "";
    public string LastName { get; set; } = "";
    public string FirstName { get; set; } = "";
    public string? FullNameAr { get; set; }
    public string? RankId { get; set; }
    public string? RankTitle { get; set; }
    public bool IsUnitHead { get; set; }
    public string? OrganizationalUnitId { get; set; }
    public string Status { get; set; } = "ACTIVE";
    public string? AssignmentDate { get; set; }
    public string? Observations { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? StructureCode { get; set; }
    public string? StructureNameFr { get; set; }
    public string? StructureNameAr { get; set; }
    public string? PositionLabelFr { get; set; }
    public string? PositionLabelAr { get; set; }
    public string? JobPostLabelFr { get; set; }
    public string? JobPostLabelAr { get; set; }
    public string? RankLabelAr { get; set; }
    public string? RankLabelFr { get; set; }
    public string? RankCode { get; set; }
    public int EquipmentCount { get; set; }
    public int C12Count { get; set; }
}

public sealed class RankRow
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string LabelAr { get; set; } = "";
    public string? LabelFr { get; set; }
    public string? Category { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; }
}

public sealed class WarehouseRow
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
    public string OrganizationalUnitId { get; set; } = "";
    public string? UnitName { get; set; }
    public string? UnitNameFr { get; set; }
    public int LocationCount { get; set; }
}

public sealed class CategoryRow
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? NameAr { get; set; }
    public string? NameFr { get; set; }
    public bool RequiresInventoryNumber { get; set; }
    public bool RequiresSerialNumber { get; set; }
    public int EquipmentCount { get; set; }
}

public sealed class ConsumableCategoryRow
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string NameAr { get; set; } = "";
    public string? NameFr { get; set; }
    public string? Description { get; set; }
    public int ArticlesCount { get; set; }
}

public sealed record SettingsPageData(
    OrganizationProfileForm Organization,
    IReadOnlyList<StructureRow> Structures,
    IReadOnlyList<PersonRow> Personnel,
    IReadOnlyList<RankRow> ActiveRanks,
    IReadOnlyList<RankRow> Ranks,
    IReadOnlyList<WarehouseRow> Warehouses,
    IReadOnlyList<CategoryRow> Categories,
    IReadOnlyList<ConsumableCategoryRow> ConsumableCategories);

public sealed record GetSettingsPageQuery(bool IsAdmin) : IQuery<SettingsPageData>;

internal sealed class GetSettingsPageHandler(IDbSession db, IEnumerable<IOrganisationReferenceProvider> providers)
    : IQueryHandler<GetSettingsPageQuery, SettingsPageData>
{
    public async Task<SettingsPageData> HandleAsync(GetSettingsPageQuery query, CancellationToken cancellationToken = default)
    {
        var organization = await db.QueryFirstOrDefaultAsync<OrganizationProfileForm>(
            "SELECT * FROM organization_profile WHERE singleton_key = 1") ?? new OrganizationProfileForm
            {
                InstitutionName = "المدرسة العليا الحربية",
                InstitutionNameFr = "École supérieure de guerre",
                InstitutionNameAr = "المدرسة العليا الحربية",
                UnitName = "المديرية العامة",
                UnitNameFr = "Direction générale",
                UnitNameAr = "المديرية العامة",
                ManagingService = "مصلحة منظومات الإعلام الآلي",
                ManagingServiceFr = "Service des systèmes d’information",
                ManagingServiceAr = "مصلحة منظومات الإعلام الآلي",
            };
        if (!query.IsAdmin) organization.BackupDirectory = "";

        var structures = await db.QueryAsync<StructureRow>("""
            SELECT u.*, p.name AS parent_name,
              resp.last_name || ' ' || resp.first_name AS responsible_person_name,
              resp.full_name_ar AS responsible_person_name_ar,
              rr.label_ar AS responsible_rank_ar,
              (SELECT COUNT(*) FROM personnel pe WHERE pe.organizational_unit_id = u.id AND pe.status <> 'ARCHIVED') AS personnel_count
            FROM organizational_units u
            LEFT JOIN organizational_units p ON p.id = u.parent_id
            LEFT JOIN personnel resp ON resp.id = u.responsible_person_id
            LEFT JOIN ranks rr ON rr.id = resp.rank_id
            ORDER BY u.is_active DESC, u.code
            """);

        var personnel = await db.QueryAsync<PersonRow>("""
            SELECT pe.*,
              u.code AS structure_code,
              COALESCE(NULLIF(u.name_fr, ''), u.name) AS structure_name_fr,
              COALESCE(NULLIF(u.name_ar, ''), u.name) AS structure_name_ar,
              po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
              jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
              r.label_ar AS rank_label_ar, r.label_fr AS rank_label_fr, r.code AS rank_code
            FROM personnel pe
            LEFT JOIN organizational_units u ON u.id = pe.organizational_unit_id
            LEFT JOIN positions po ON po.id = pe.position_id
            LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
            LEFT JOIN ranks r ON r.id = pe.rank_id
            ORDER BY CASE pe.status WHEN 'ACTIVE' THEN 0 WHEN 'INACTIVE' THEN 1 ELSE 2 END, pe.last_name, pe.first_name
            """);

        var ranks = await db.QueryAsync<RankRow>("SELECT * FROM ranks ORDER BY sort_order, code");

        var warehouses = await db.QueryAsync<WarehouseRow>("""
            SELECT w.*, u.name AS unit_name, u.name_fr AS unit_name_fr,
              (SELECT COUNT(*) FROM storage_locations WHERE warehouse_id = w.id) AS location_count
            FROM warehouses w
            LEFT JOIN organizational_units u ON w.organizational_unit_id = u.id
            ORDER BY w.created_at
            """);

        var categories = await db.QueryAsync<CategoryRow>("SELECT * FROM equipment_categories ORDER BY created_at");
        var consumableCategories = await db.QueryAsync<ConsumableCategoryRow>("SELECT * FROM consumable_categories ORDER BY code");

        // Compteurs fournis par les autres modules.
        var equipmentByUnit = await SumAsync(p => p.CountEquipmentByCustodianUnitAsync());
        var equipmentByCategory = await SumAsync(p => p.CountEquipmentByCategoryAsync());
        var assignmentsByPerson = await SumAsync(p => p.CountActiveAssignmentsByPersonAsync());
        var c12ByPerson = await SumAsync(p => p.CountC12ByPersonAsync());
        var keys = consumableCategories.Select(c => new ConsumableCategoryKey(c.Id, c.Code, c.NameAr)).ToList();
        var articles = await SumAsync(p => p.CountConsumablesByCategoryAsync(keys, activeOnly: false));

        foreach (var s in structures) s.EquipmentCount = equipmentByUnit.GetValueOrDefault(s.Id);
        foreach (var p in personnel)
        {
            p.EquipmentCount = assignmentsByPerson.GetValueOrDefault(p.Id);
            p.C12Count = c12ByPerson.GetValueOrDefault(p.Id);
        }
        foreach (var c in categories) c.EquipmentCount = equipmentByCategory.GetValueOrDefault(c.Id);
        foreach (var c in consumableCategories) c.ArticlesCount = articles.GetValueOrDefault(c.Id);

        return new SettingsPageData(organization, structures, personnel, ranks.Where(r => r.IsActive).ToList(), ranks,
            warehouses, categories, consumableCategories);
    }

    private async Task<Dictionary<string, int>> SumAsync(Func<IOrganisationReferenceProvider, Task<IReadOnlyDictionary<string, int>>> read)
    {
        var total = new Dictionary<string, int>();
        foreach (var provider in providers)
        {
            foreach (var (key, count) in await read(provider))
            {
                total[key] = total.GetValueOrDefault(key) + count;
            }
        }
        return total;
    }
}

/// <summary>Dossier d'une personne : matériel en dotation, bons C12, historique (ex-GET /api/administration?personnel_id=).</summary>
public sealed record PersonDossier(
    IReadOnlyList<PersonEquipmentDto> AssignedEquipment,
    IReadOnlyList<PersonEquipmentHistoryDto> EquipmentHistory,
    IReadOnlyList<PersonDocumentDto> PersonnelDocuments);

public sealed record GetPersonDossierQuery(string PersonId) : IQuery<PersonDossier>;

internal sealed class GetPersonDossierHandler(IEnumerable<IOrganisationReferenceProvider> providers)
    : IQueryHandler<GetPersonDossierQuery, PersonDossier>
{
    public async Task<PersonDossier> HandleAsync(GetPersonDossierQuery query, CancellationToken cancellationToken = default)
    {
        var assigned = new List<PersonEquipmentDto>();
        var history = new List<PersonEquipmentHistoryDto>();
        var documents = new List<PersonDocumentDto>();
        foreach (var provider in providers)
        {
            assigned.AddRange(await provider.GetAssignedEquipmentAsync(query.PersonId));
            history.AddRange(await provider.GetEquipmentHistoryAsync(query.PersonId));
            documents.AddRange(await provider.GetPersonDocumentsAsync(query.PersonId));
        }
        var documentIds = assigned.Select(a => a.DocumentId).Concat(history.Select(h => h.DocumentId))
            .OfType<string>().Distinct().ToList();
        var numbers = new Dictionary<string, string>();
        if (documentIds.Count > 0)
        {
            foreach (var provider in providers)
            {
                foreach (var (id, number) in await provider.GetDocumentNumbersAsync(documentIds)) numbers[id] = number;
            }
        }
        return new PersonDossier(
            assigned.Select(a => a with { DocumentNumber = a.DocumentId is null ? null : numbers.GetValueOrDefault(a.DocumentId) }).ToList(),
            history.Select(h => h with { DocumentNumber = h.DocumentId is null ? null : numbers.GetValueOrDefault(h.DocumentId) }).ToList(),
            documents);
    }
}
