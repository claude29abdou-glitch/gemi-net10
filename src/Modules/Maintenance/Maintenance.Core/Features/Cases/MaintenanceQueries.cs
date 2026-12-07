using GEMI.Modules.Identite.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Maintenance.Core.Features.Cases;

/// <summary>Événement de l'historique d'un dossier (maintenance_case_events).</summary>
public sealed class MaintenanceCaseEvent
{
    public string Id { get; set; } = "";
    public string CaseId { get; set; } = "";
    public string EventType { get; set; } = "";
    public string? FromStatus { get; set; }
    public string? ToStatus { get; set; }
    public string? Details { get; set; }
    public string? DocumentId { get; set; }
    public string? ActorUserId { get; set; }
    public string? OccurredAt { get; set; }
    public string? ActorName { get; set; }
}

/// <summary>Dossier de maintenance avec le matériel, le détenteur, les unités et les documents liés (CASE_SELECT).</summary>
public sealed class MaintenanceCaseRow
{
    public string Id { get; set; } = "";
    public string EquipmentId { get; set; } = "";
    public string Status { get; set; } = "";
    public string? DepositNumber { get; set; }
    public string? DepositedAt { get; set; }
    public string? DepositorName { get; set; }
    public string? HolderPersonnelId { get; set; }
    public string? HolderUnitId { get; set; }
    public string? HolderPosition { get; set; }
    public string? MaintenanceUnitId { get; set; }
    public string? FaultDescription { get; set; }
    public string? Accessories { get; set; }
    public string? PreviousLogisticState { get; set; }
    public string? PreviousTechnicalState { get; set; }
    public string? PreviousLocationId { get; set; }
    public string? InternalDiagnosis { get; set; }
    public string? InternalWork { get; set; }
    public string? InternalTechnician { get; set; }
    public string? ExternalReason { get; set; }
    public string? ExternalService { get; set; }
    public string? ExternalSentAt { get; set; }
    public string? C7DocumentId { get; set; }
    public string? ExternalReturnAt { get; set; }
    public string? ExternalWork { get; set; }
    public decimal? ExternalCost { get; set; }
    public string? IrreparableReport { get; set; }
    public string? ReintegrationDocumentId { get; set; }
    public string? PickupNumber { get; set; }
    public string? PickupAt { get; set; }
    public string? InterventionSummary { get; set; }
    public string? ClosedAt { get; set; }
    public string? CreatedBy { get; set; }
    public string? CreatedAt { get; set; }
    public string? UpdatedAt { get; set; }
    public string? EquipmentDesignationOverride { get; set; }
    public string? EquipmentSerialOverride { get; set; }
    public string? InventoryNumber { get; set; }
    public string? Designation { get; set; }
    public string? SerialNumber { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? TechnicalState { get; set; }
    public string? LogisticState { get; set; }
    public string? HolderFullNameAr { get; set; }
    public string? HolderLastName { get; set; }
    public string? HolderFirstName { get; set; }
    public string? HolderRankFr { get; set; }
    public string? HolderRankAr { get; set; }
    public string? HolderUnitName { get; set; }
    public string? HolderUnitNameFr { get; set; }
    public string? HolderUnitNameAr { get; set; }
    public string? MaintenanceUnitName { get; set; }
    public string? MaintenanceUnitNameFr { get; set; }
    public string? MaintenanceUnitNameAr { get; set; }
    public string? C7Number { get; set; }
    public string? ReintegrationNumber { get; set; }
    public string? ReintegrationStatus { get; set; }
    public List<MaintenanceCaseEvent> Events { get; set; } = [];
}

/// <summary>Matériel pouvant être déposé (view=candidates).</summary>
public sealed class MaintenanceCandidate
{
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string? Designation { get; set; }
    public string? SerialNumber { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string? TechnicalState { get; set; }
    public string? LogisticState { get; set; }
    public string? CustodianUnitId { get; set; }
    public bool HasHolder { get; set; }
    public string HolderLabel { get; set; } = "";
    public string HolderPosition { get; set; } = "";
    public string? LastReturnNumber { get; set; }
    public string? LastReturnAt { get; set; }
}

/// <summary>Structure proposée comme service de maintenance (units de GET /api/settings).</summary>
public sealed class MaintenanceUnitOption
{
    public string Id { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? NameFr { get; set; }
    public string? NameAr { get; set; }
    public string? ParentId { get; set; }
    public bool IsAccountingEntity { get; set; }
    public bool IsActive { get; set; } = true;
    public string? ArchivedAt { get; set; }
}

public sealed record MaintenanceCasesData(IReadOnlyList<MaintenanceCaseRow> Cases, IReadOnlyDictionary<string, int> Counts);

public sealed record MaintenanceReferences(IReadOnlyList<MaintenanceUnitOption> Units, OrganizationProfileDto? Organization);

/// <summary>GET /api/maintenance?view=cases&amp;status=open|closed|all.</summary>
public sealed record GetMaintenanceCasesQuery(string Status = "open", string? EquipmentId = null, string? CaseId = null)
    : IQuery<MaintenanceCasesData>;

/// <summary>GET /api/maintenance?view=candidates&amp;search=.</summary>
public sealed record GetMaintenanceCandidatesQuery(string? Search) : IQuery<IReadOnlyList<MaintenanceCandidate>>;

/// <summary>Structures (service de maintenance) et profil de l'établissement (GET /api/settings).</summary>
public sealed record GetMaintenanceReferencesQuery : IQuery<MaintenanceReferences>;

internal sealed class MaintenanceQueryHandlers(IDbSession db, ICurrentUser user, IIdentiteApi identite, IOrganisationApi organisation,
    GEMI.Modules.Equipements.Contracts.IEquipementsApi equipment)
    : IQueryHandler<GetMaintenanceCasesQuery, MaintenanceCasesData>,
      IQueryHandler<GetMaintenanceCandidatesQuery, IReadOnlyList<MaintenanceCandidate>>,
      IQueryHandler<GetMaintenanceReferencesQuery, MaintenanceReferences>
{
    internal const string CaseSelect = """
        SELECT mc.*,
          e.inventory_number,
          COALESCE(mc.equipment_designation_override, e.designation) AS designation,
          COALESCE(mc.equipment_serial_override, e.serial_number) AS serial_number,
          e.brand, e.model,
          e.technical_state, e.logistic_state,
          p.full_name_ar AS holder_full_name_ar, p.last_name AS holder_last_name, p.first_name AS holder_first_name,
          r.label_fr AS holder_rank_fr, r.label_ar AS holder_rank_ar,
          hu.name AS holder_unit_name, hu.name_fr AS holder_unit_name_fr, hu.name_ar AS holder_unit_name_ar,
          mu.name AS maintenance_unit_name, mu.name_fr AS maintenance_unit_name_fr, mu.name_ar AS maintenance_unit_name_ar,
          c7.number AS c7_number, c12.number AS reintegration_number, c12.status AS reintegration_status
        FROM maintenance_cases mc
        JOIN equipment e ON e.id = mc.equipment_id
        LEFT JOIN personnel p ON p.id = mc.holder_personnel_id
        LEFT JOIN ranks r ON r.id = p.rank_id
        LEFT JOIN organizational_units hu ON hu.id = mc.holder_unit_id
        LEFT JOIN organizational_units mu ON mu.id = mc.maintenance_unit_id
        LEFT JOIN accounting_documents c7 ON c7.id = mc.c7_document_id
        LEFT JOIN accounting_documents c12 ON c12.id = mc.reintegration_document_id
        """;

    private void DemandSession()
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
    }

    public async Task<MaintenanceCasesData> HandleAsync(GetMaintenanceCasesQuery query, CancellationToken cancellationToken = default)
    {
        DemandSession();
        var where = new List<string>();
        if (query.Status == "open") where.Add("mc.status IN ('Internal', 'External')");
        if (query.Status == "closed") where.Add("mc.status IN ('Repaired', 'Irreparable')");
        if (!string.IsNullOrWhiteSpace(query.EquipmentId)) where.Add("mc.equipment_id = @equipmentId");
        if (!string.IsNullOrWhiteSpace(query.CaseId)) where.Add("mc.id = @caseId");
        var cases = (await db.QueryAsync<MaintenanceCaseRow>($"""
            {CaseSelect} {(where.Count > 0 ? "WHERE " + string.Join(" AND ", where) : "")}
            ORDER BY mc.created_at DESC LIMIT 300
            """, new { equipmentId = query.EquipmentId?.Trim(), caseId = query.CaseId })).ToList();

        if (cases.Count > 0)
        {
            var ids = cases.Select(c => c.Id).ToArray();
            var events = await db.QueryAsync<MaintenanceCaseEvent>("""
                SELECT ev.id, ev.case_id, ev.event_type, ev.from_status, ev.to_status, ev.details, ev.document_id, ev.actor_user_id, ev.occurred_at
                FROM maintenance_case_events ev
                WHERE ev.case_id IN @ids ORDER BY ev.occurred_at, ev.rowid
                """, new { ids });
            var names = await identite.GetDisplayNamesAsync(events.Select(e => e.ActorUserId).OfType<string>().Distinct());
            foreach (var ev in events)
            {
                if (ev.ActorUserId is not null && names.TryGetValue(ev.ActorUserId, out var name)) ev.ActorName = name;
            }
            var byCase = events.GroupBy(e => e.CaseId).ToDictionary(g => g.Key, g => g.ToList());
            foreach (var c in cases) c.Events = byCase.GetValueOrDefault(c.Id) ?? [];
        }

        var counts = (await db.QueryAsync<(string Status, int N)>("SELECT status, COUNT(*) FROM maintenance_cases GROUP BY status"))
            .ToDictionary(x => x.Status, x => x.N);
        return new MaintenanceCasesData(cases, counts);
    }

    private sealed class ReturnRow
    {
        public string? Number { get; set; }
        public string? ReturnedAt { get; set; }
    }

    private sealed class LocationRow
    {
        public string? LocationName { get; set; }
        public string? WarehouseName { get; set; }
    }

    public async Task<IReadOnlyList<MaintenanceCandidate>> HandleAsync(GetMaintenanceCandidatesQuery query, CancellationToken cancellationToken = default)
    {
        DemandSession();
        var search = $"%{(query.Search ?? "").Trim()}%";
        var rows = await db.QueryAsync<MaintenanceCandidate>("""
            SELECT e.id, e.inventory_number, e.designation, e.serial_number, e.brand, e.model,
              e.technical_state, e.logistic_state, e.custodian_unit_id
            FROM equipment e
            WHERE e.technical_state <> 'NotRepairable'
              AND NOT EXISTS (SELECT 1 FROM maintenance_cases mc WHERE mc.equipment_id = e.id AND mc.status IN ('Internal', 'External'))
              AND (
                e.inventory_number LIKE @search OR e.serial_number LIKE @search OR e.designation LIKE @search
                OR e.brand LIKE @search OR e.model LIKE @search
                OR EXISTS (
                  SELECT 1 FROM equipment_assignments ea
                  JOIN personnel p ON p.id = ea.personnel_id
                  WHERE ea.equipment_id = e.id AND ea.effective_to IS NULL
                    AND (p.full_name_ar LIKE @search OR p.last_name LIKE @search OR p.first_name LIKE @search
                      OR CONCAT(COALESCE(p.last_name, ''), ' ', COALESCE(p.first_name, '')) LIKE @search)
                )
              )
            ORDER BY e.inventory_number LIMIT 30
            """, new { search });

        foreach (var row in rows)
        {
            var holder = await equipment.GetActiveHolderAsync(row.Id);
            if (holder is not null)
            {
                row.HasHolder = true;
                row.HolderLabel = holder.Label();
                row.HolderPosition = holder.Position();
                continue;
            }
            // Matériel sans détenteur (au magasin) : le magasin sert de position, et le dernier C12 de réintégration est rappelé.
            var location = await db.QueryFirstOrDefaultAsync<LocationRow>("""
                SELECT COALESCE(l.name_fr, l.name) AS location_name, COALESCE(w.name_fr, w.name) AS warehouse_name
                FROM equipment e
                LEFT JOIN storage_locations l ON l.id = e.location_id
                LEFT JOIN warehouses w ON w.id = l.warehouse_id
                WHERE e.id = @id
                """, new { id = row.Id }) ?? new LocationRow();
            var lastReturn = await db.QueryFirstOrDefaultAsync<ReturnRow>("""
                SELECT d.number, ea.effective_from AS returned_at
                FROM equipment_assignments ea
                JOIN accounting_documents d ON d.id = ea.document_id
                WHERE ea.equipment_id = @id AND ea.assignment_type = 'RESTITUTION' AND d.status <> 'Cancelled'
                ORDER BY ea.effective_from DESC LIMIT 1
                """, new { id = row.Id });
            row.HasHolder = false;
            row.HolderLabel = "";
            row.HolderPosition = string.Join(" — ", new[] { "Magasin", First(location.WarehouseName, location.LocationName) }.Where(s => !string.IsNullOrEmpty(s)));
            row.LastReturnNumber = string.IsNullOrEmpty(lastReturn?.Number) ? null : lastReturn.Number;
            row.LastReturnAt = string.IsNullOrEmpty(lastReturn?.ReturnedAt) ? null : lastReturn.ReturnedAt[..Math.Min(10, lastReturn.ReturnedAt.Length)];
        }
        return rows;
    }

    public async Task<MaintenanceReferences> HandleAsync(GetMaintenanceReferencesQuery query, CancellationToken cancellationToken = default)
    {
        DemandSession();
        var units = await db.QueryAsync<MaintenanceUnitOption>("""
            SELECT id, code, name, name_fr, name_ar, parent_id, is_accounting_entity, is_active, archived_at
            FROM organizational_units ORDER BY created_at ASC
            """);
        return new MaintenanceReferences(units, await organisation.GetProfileAsync());
    }

    private static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
