using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Equipements.Contracts;
using GEMI.Modules.Maintenance.Core.References;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Maintenance.Core.Features.Cases;

// Circuit de maintenance (app/api/maintenance/route.js) :
//   deposit             Bon de dépôt            → En panne : maintenance interne
//   repaired_internal   Bon d'enlèvement        → En fonction (rendu au détenteur, C12 inchangé)
//   send_external       C7                      → En panne : réparation externe
//   external_repaired   Bon d'enlèvement        → En fonction (rendu au détenteur, C12 inchangé)
//   declare_irreparable C12 de réintégration    → Irréparable (détenteur déchargé, retour magasin de réforme)

/// <summary>Résultat d'une étape : message, dossier concerné et document à imprimer (C7 ou C12).</summary>
public sealed record MaintenanceStepResult(string Message, string? CaseId = null, string? DocumentId = null, string? DocumentNumber = null);

public sealed class DepositForm
{
    public string EquipmentId { get; set; } = "";
    public string FaultDescription { get; set; } = "";
    public string Accessories { get; set; } = "";
    public string DepositorName { get; set; } = "";
    public string HolderPosition { get; set; } = "";
    public string MaintenanceUnitId { get; set; } = "";
    public string DepositedAt { get; set; } = DateTime.UtcNow.ToString("yyyy-MM-dd");
}

/// <summary>Champs de la fenêtre « Corriger les documents » (edit_case) et des fenêtres d'étape.</summary>
public sealed class CaseForm
{
    public string DepositNumber { get; set; } = "";
    public string DepositedAt { get; set; } = "";
    public string DepositorName { get; set; } = "";
    public string HolderPosition { get; set; } = "";
    public string MaintenanceUnitId { get; set; } = "";
    public string FaultDescription { get; set; } = "";
    public string Accessories { get; set; } = "";
    public string Designation { get; set; } = "";
    public string SerialNumber { get; set; } = "";
    public string InternalDiagnosis { get; set; } = "";
    public string InternalWork { get; set; } = "";
    public string InternalTechnician { get; set; } = "";
    public string ExternalReason { get; set; } = "";
    public string ExternalService { get; set; } = "";
    public string ExternalSentAt { get; set; } = "";
    public string ExternalReturnAt { get; set; } = "";
    public string ExternalWork { get; set; } = "";
    public string ExternalCost { get; set; } = "";
    public string IrreparableReport { get; set; } = "";
    public string PickupNumber { get; set; } = "";
    public string PickupAt { get; set; } = "";
    public string InterventionSummary { get; set; } = "";
    public string C7Number { get; set; } = "";
    public bool Validated { get; set; }
}

public sealed record DepositEquipmentCommand(DepositForm Form) : ICommand<MaintenanceStepResult>;

public sealed record EditMaintenanceCaseCommand(string CaseId, CaseForm Form) : ICommand<MaintenanceStepResult>;

public sealed record RepairedInternalCommand(string CaseId, CaseForm Form) : ICommand<MaintenanceStepResult>;

public sealed record SendExternalCommand(string CaseId, CaseForm Form) : ICommand<MaintenanceStepResult>;

public sealed record ExternalRepairedCommand(string CaseId, CaseForm Form) : ICommand<MaintenanceStepResult>;

public sealed record DeclareIrreparableCommand(string CaseId, CaseForm Form) : ICommand<MaintenanceStepResult>;

public sealed record DeleteMaintenanceCaseCommand(string CaseId, string? Reason = null) : ICommand<MaintenanceStepResult>;

internal sealed partial class MaintenanceCommandHandlers(
    IDbSession db, ICurrentUser user, IAuditLog audit, IEquipementsApi equipment, IDocumentsApi documents, IOrganisationApi organisation,
    MaintenanceCaseCascade cascade)
    : ICommandHandler<DepositEquipmentCommand, MaintenanceStepResult>,
      ICommandHandler<EditMaintenanceCaseCommand, MaintenanceStepResult>,
      ICommandHandler<RepairedInternalCommand, MaintenanceStepResult>,
      ICommandHandler<SendExternalCommand, MaintenanceStepResult>,
      ICommandHandler<ExternalRepairedCommand, MaintenanceStepResult>,
      ICommandHandler<DeclareIrreparableCommand, MaintenanceStepResult>,
      ICommandHandler<DeleteMaintenanceCaseCommand, MaintenanceStepResult>
{
    private static readonly Dictionary<string, string> StatusLabels = new()
    {
        ["Internal"] = "En panne : maintenance interne",
        ["External"] = "En panne : réparation externe",
        ["Repaired"] = "En fonction",
        ["Irreparable"] = "Irréparable",
    };

    private static string Clean(string? value) => (value ?? "").Trim();

    private static string? NullIfEmpty(string? value) => Clean(value) is { Length: > 0 } s ? s : null;

    private static string Today() => DateTime.UtcNow.ToString("yyyy-MM-dd");

    private static string NewId(string prefix) => $"{prefix}-{Guid.NewGuid()}";

    private static int DocumentYear(string? value)
    {
        var match = YearPrefix().Match(Clean(value));
        return match.Success ? int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture) : DateTime.Now.Year;
    }

    private static decimal Number(string? value) =>
        decimal.TryParse(Clean(value), NumberStyles.Any, CultureInfo.InvariantCulture, out var n) ? n : 0;

    private void DemandRepair()
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Repair)) throw new BusinessRuleException("ليس لديك صلاحية تسجيل الصيانة", 403);
    }

    private sealed class CaseRecord
    {
        public string Id { get; set; } = "";
        public string EquipmentId { get; set; } = "";
        public string Status { get; set; } = "";
        public string? DepositNumber { get; set; }
        public string? DepositedAt { get; set; }
        public string? FaultDescription { get; set; }
        public string? MaintenanceUnitId { get; set; }
        public string? PreviousLogisticState { get; set; }
        public string? PreviousLocationId { get; set; }
        public string? InternalDiagnosis { get; set; }
        public string? ExternalReason { get; set; }
        public string? ExternalService { get; set; }
        public string? ExternalSentAt { get; set; }
        public string? C7DocumentId { get; set; }
        public string? PickupNumber { get; set; }
        public string? PickupAt { get; set; }
    }

    private sealed class UnitRecord
    {
        public string Id { get; set; } = "";
        public string? Code { get; set; }
        public string Name { get; set; } = "";
        public string? NameAr { get; set; }
        public string? NameFr { get; set; }

        public JsonObject ToJson() => new() { ["id"] = Id, ["code"] = Code, ["name"] = Name, ["name_ar"] = NameAr, ["name_fr"] = NameFr };
    }

    private async Task<CaseRecord> LoadCaseAsync(string id) =>
        await db.QueryFirstOrDefaultAsync<CaseRecord>("SELECT * FROM maintenance_cases WHERE id = @id", new { id = Clean(id) })
        ?? throw new NotFoundException("Dossier de maintenance introuvable");

    private static void RequireStatus(CaseRecord caseRow, params string[] allowed)
    {
        if (!allowed.Contains(caseRow.Status))
        {
            throw new BusinessRuleException(
                $"Action impossible : le dossier est « {StatusLabels.GetValueOrDefault(caseRow.Status, caseRow.Status)} »", 409);
        }
    }

    /// <summary>Numérotation annuelle « NN/AAAA » des bons de dépôt et d'enlèvement (séquences séparées).</summary>
    private async Task<string> NextVoucherNumberAsync(string column, string? dateValue)
    {
        var year = DocumentYear(dateValue);
        var expression = new Regex($@"^(\d+)\/{year}$");
        var used = (await db.QueryAsync<string>($"SELECT {column} FROM maintenance_cases WHERE {column} IS NOT NULL"))
            .Select(n => expression.Match(n ?? ""))
            .Where(m => m.Success)
            .Select(m => int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture))
            .ToHashSet();
        var candidate = 1;
        while (used.Contains(candidate)) candidate++;
        return $"{candidate:00}/{year}";
    }

    private Task RecordEventAsync(string caseId, string equipmentId, string eventType, string? fromStatus, string? toStatus, string? details,
        string? documentId = null) => db.ExecuteAsync("""
        INSERT INTO maintenance_case_events (
          id, case_id, equipment_id, event_type, from_status, to_status, details, document_id, actor_user_id
        ) VALUES (@id, @caseId, @equipmentId, @eventType, @fromStatus, @toStatus, @details, @documentId, @userId)
        """, new
    {
        id = NewId("mevt"), caseId, equipmentId, eventType, fromStatus, toStatus,
        details = string.IsNullOrEmpty(details) ? null : details, documentId, userId = user.UserId,
    });

    // ------------------------------------------------------------------ Étape 1 : dépôt

    public async Task<MaintenanceStepResult> HandleAsync(DepositEquipmentCommand command, CancellationToken cancellationToken = default)
    {
        DemandRepair();
        var f = command.Form;
        var eq = await equipment.GetMaintenanceEquipmentAsync(Clean(f.EquipmentId))
            ?? throw new NotFoundException("Équipement introuvable");
        if (eq.TechnicalState == "NotRepairable") throw new BusinessRuleException("Cet équipement est déclaré irréparable", 409);
        var open = await db.ExecuteScalarAsync<string>(
            "SELECT deposit_number FROM maintenance_cases WHERE equipment_id = @id AND status IN ('Internal', 'External')", new { id = eq.Id });
        if (open is not null) throw new BusinessRuleException($"Cet équipement est déjà en maintenance (bon de dépôt N° {open})", 409);
        var fault = Clean(f.FaultDescription);
        if (fault.Length == 0) throw new BusinessRuleException("Décrivez la panne (résumé de la panne)", 400);

        var depositedAt = NullIfEmpty(f.DepositedAt) ?? Today();
        var holder = await equipment.GetActiveHolderAsync(eq.Id);
        var requestedUnitId = Clean(f.MaintenanceUnitId);
        var units = (await db.QueryAsync<MaintenanceUnitOption>("""
            SELECT id, code, name, name_fr, name_ar, parent_id, is_accounting_entity, is_active, archived_at
            FROM organizational_units WHERE is_active = 1 AND archived_at IS NULL
            """)).ToList();
        var maintenanceUnit = requestedUnitId.Length > 0
            ? units.FirstOrDefault(u => u.Id == requestedUnitId)
            : MaintenanceUnits.PreferredInternal(units);
        if (requestedUnitId.Length > 0 && maintenanceUnit is null) throw new NotFoundException("Unité interne de maintenance introuvable");

        var id = NewId("mcase");
        var depositNumber = await NextVoucherNumberAsync("deposit_number", depositedAt);
        await db.ExecuteAsync("""
            INSERT INTO maintenance_cases (
              id, equipment_id, status, deposit_number, deposited_at, depositor_name,
              holder_personnel_id, holder_unit_id, holder_position, maintenance_unit_id,
              fault_description, accessories, previous_logistic_state, previous_technical_state, previous_location_id, created_by
            ) VALUES (@id, @equipmentId, 'Internal', @depositNumber, @depositedAt, @depositor, @holderPersonnelId, @holderUnitId,
              @holderPosition, @maintenanceUnitId, @fault, @accessories, @logistic, @technical, @location, @userId)
            """, new
        {
            id, equipmentId = eq.Id, depositNumber, depositedAt,
            depositor = NullIfEmpty(f.DepositorName) ?? NullIfEmpty(holder?.Label()),
            holderPersonnelId = holder?.PersonnelId,
            holderUnitId = NullIfEmpty(holder?.OrganizationalUnitId) ?? NullIfEmpty(eq.CustodianUnitId),
            holderPosition = NullIfEmpty(f.HolderPosition) ?? NullIfEmpty(holder?.Position()),
            maintenanceUnitId = maintenanceUnit?.Id,
            fault, accessories = NullIfEmpty(f.Accessories),
            logistic = eq.LogisticState, technical = eq.TechnicalState, location = eq.LocationId, userId = user.UserId,
        });
        // Transfert logique au service de maintenance interne ; l'affectation (C12) ne change pas.
        await equipment.SetMaintenanceStateAsync(new MaintenanceStateChange(eq.Id, "UnderRepair", "InInternalRepair"));
        await RecordEventAsync(id, eq.Id, "DEPOSIT", null, "Internal", $"Bon de dépôt N° {depositNumber} — panne : {fault}");
        await audit.WriteAsync(user.UserId, "MAINTENANCE_DEPOSIT", "Equipment", eq.Id, new { case_id = id, deposit_number = depositNumber, fault });
        return new MaintenanceStepResult($"Bon de dépôt N° {depositNumber} enregistré — {eq.InventoryNumber} en maintenance interne", id);
    }

    // ------------------------------------------------------------------ Correction des documents

    public async Task<MaintenanceStepResult> HandleAsync(EditMaintenanceCaseCommand command, CancellationToken cancellationToken = default)
    {
        DemandRepair();
        var caseRow = await LoadCaseAsync(command.CaseId);
        var f = command.Form;
        var eq = await equipment.GetMaintenanceEquipmentAsync(caseRow.EquipmentId) ?? throw new NotFoundException("Équipement introuvable");
        string Required(string? value, string label) =>
            NullIfEmpty(value) ?? throw new BusinessRuleException($"{label} est obligatoire", 400);
        string Date(string? value, string label)
        {
            var text = Required(value, label);
            if (!IsoDate().IsMatch(text) || !DateTime.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
            {
                throw new BusinessRuleException($"{label} est invalide", 400);
            }
            return text;
        }

        var depositNumber = Required(f.DepositNumber, "Le numéro du bon de dépôt");
        var depositedAt = Date(f.DepositedAt, "La date de dépôt");
        var fault = Required(f.FaultDescription, "Le résumé de la panne");
        var designation = Required(f.Designation, "La désignation du matériel");
        var serial = Clean(f.SerialNumber);
        var maintenanceUnitId = NullIfEmpty(f.MaintenanceUnitId);
        var maintenanceUnit = maintenanceUnitId is null ? null
            : await db.QueryFirstOrDefaultAsync<UnitRecord>("SELECT id, code, name, name_ar, name_fr FROM organizational_units WHERE id = @maintenanceUnitId",
                new { maintenanceUnitId });
        if (maintenanceUnitId is not null && maintenanceUnit is null) throw new NotFoundException("Service de maintenance introuvable");
        if (await db.ExecuteScalarAsync<string>("SELECT id FROM maintenance_cases WHERE deposit_number = @depositNumber AND id <> @id",
                new { depositNumber, id = caseRow.Id }) is not null)
        {
            throw new BusinessRuleException($"Le bon de dépôt N° {depositNumber} existe déjà", 409);
        }

        var c7 = caseRow.C7DocumentId is null ? null : await documents.GetStatusAsync(caseRow.C7DocumentId);
        if (caseRow.C7DocumentId is not null && c7 is null) throw new BusinessRuleException("Le C7 lié est introuvable", 409);
        var c7Number = c7 is null ? null : Required(f.C7Number, "Le numéro C7");
        var c7Date = c7 is null ? null : Date(f.ExternalSentAt, "La date d'envoi externe");
        var externalService = c7 is null ? null : Required(f.ExternalService, "Le service externe");
        var externalReason = c7 is null ? null : Required(f.ExternalReason, "Le motif d'envoi externe");
        if (c7 is not null && await documents.NumberExistsAsync(c7Number!, c7.Id))
        {
            throw new BusinessRuleException($"Le numéro C7 {c7Number} est déjà utilisé", 409);
        }

        var hasPickup = !string.IsNullOrEmpty(caseRow.PickupNumber);
        var pickupNumber = hasPickup ? Required(f.PickupNumber, "Le numéro du bon d'enlèvement") : null;
        var pickupAt = hasPickup ? Date(f.PickupAt, "La date du bon d'enlèvement") : null;
        var intervention = hasPickup ? Required(f.InterventionSummary, "La nature de l'intervention") : null;
        if (hasPickup && await db.ExecuteScalarAsync<string>("SELECT id FROM maintenance_cases WHERE pickup_number = @pickupNumber AND id <> @id",
                new { pickupNumber, id = caseRow.Id }) is not null)
        {
            throw new BusinessRuleException($"Le bon d'enlèvement N° {pickupNumber} existe déjà", 409);
        }

        await db.ExecuteAsync("""
            UPDATE maintenance_cases SET deposit_number = @depositNumber, deposited_at = @depositedAt, depositor_name = @depositor,
              holder_position = @holderPosition, maintenance_unit_id = @maintenanceUnitId, fault_description = @fault, accessories = @accessories,
              equipment_designation_override = @designationOverride, equipment_serial_override = @serialOverride,
              internal_diagnosis = @internalDiagnosis, internal_work = @internalWork, internal_technician = @internalTechnician,
              external_reason = @externalReason, external_service = @externalService, external_sent_at = @externalSentAt,
              external_work = @externalWork, external_cost = @externalCost, external_return_at = @externalReturnAt,
              irreparable_report = @irreparableReport,
              pickup_number = @pickupNumber, pickup_at = @pickupAt, intervention_summary = @intervention,
              closed_at = CASE WHEN status IN ('Repaired', 'Irreparable') THEN COALESCE(@pickupAt, closed_at) ELSE closed_at END,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new
        {
            depositNumber, depositedAt, depositor = NullIfEmpty(f.DepositorName), holderPosition = NullIfEmpty(f.HolderPosition),
            maintenanceUnitId, fault, accessories = NullIfEmpty(f.Accessories),
            designationOverride = designation == eq.Designation ? null : designation,
            serialOverride = serial == (eq.SerialNumber ?? "") ? null : serial,
            internalDiagnosis = NullIfEmpty(f.InternalDiagnosis), internalWork = NullIfEmpty(f.InternalWork),
            internalTechnician = NullIfEmpty(f.InternalTechnician),
            externalReason = c7 is not null ? externalReason : caseRow.ExternalReason,
            externalService = c7 is not null ? externalService : caseRow.ExternalService,
            externalSentAt = c7 is not null ? c7Date : caseRow.ExternalSentAt,
            externalWork = NullIfEmpty(f.ExternalWork), externalCost = Number(f.ExternalCost),
            externalReturnAt = NullIfEmpty(f.ExternalReturnAt), irreparableReport = NullIfEmpty(f.IrreparableReport),
            pickupNumber, pickupAt, intervention, id = caseRow.Id,
        });

        if (c7 is not null)
        {
            await documents.UpdateC7RepairAsync(new C7RepairUpdate(
                c7.Id, c7.Number, c7Number!, c7Date!, externalReason!, maintenanceUnitId, caseRow.EquipmentId,
                NullIfEmpty(maintenanceUnit?.NameAr) ?? NullIfEmpty(maintenanceUnit?.Name),
                externalService!, externalReason!, depositNumber, fault,
                designation, string.Join(" - ", new[] { eq.Brand, eq.Model, serial }.Where(s => !string.IsNullOrEmpty(s))), serial,
                externalService!, maintenanceUnit?.Name ?? ""));
            if (c7Number != c7.Number)
            {
                await db.ExecuteAsync("""
                    UPDATE maintenance_case_events SET details = REPLACE(details, @oldNumber, @newNumber)
                    WHERE case_id = @id AND event_type = 'SEND_EXTERNAL'
                    """, new { oldNumber = c7.Number, newNumber = c7Number, id = caseRow.Id });
            }
        }
        if (hasPickup)
        {
            await db.ExecuteAsync("""
                UPDATE maintenance_interventions
                SET fault_description = @fault, diagnostic = @diagnostic, work_performed = @intervention, technician_name = @technician,
                  started_at = @depositedAt, completed_at = @pickupAt
                WHERE id = (SELECT id FROM maintenance_interventions WHERE equipment_id = @equipmentId AND started_at = @oldStart
                  AND completed_at = @oldEnd ORDER BY created_at DESC LIMIT 1)
                """, new
            {
                fault, diagnostic = NullIfEmpty(f.InternalDiagnosis), intervention,
                technician = c7 is not null ? externalService : NullIfEmpty(f.InternalTechnician),
                depositedAt, pickupAt, equipmentId = caseRow.EquipmentId, oldStart = caseRow.DepositedAt, oldEnd = caseRow.PickupAt,
            });
            if (pickupNumber != caseRow.PickupNumber)
            {
                await db.ExecuteAsync("""
                    UPDATE maintenance_case_events SET details = REPLACE(details, @oldNumber, @newNumber)
                    WHERE case_id = @id AND event_type IN ('INTERNAL_REPAIR', 'EXTERNAL_REPAIR')
                    """, new { oldNumber = caseRow.PickupNumber, newNumber = pickupNumber, id = caseRow.Id });
            }
        }
        await audit.WriteAsync(user.UserId, "MAINTENANCE_CASE_EDITED", "MaintenanceCase", caseRow.Id, new
        {
            deposit_number = new[] { caseRow.DepositNumber, depositNumber },
            c7_number = c7 is null ? null : new[] { c7.Number, c7Number },
            pickup_number = hasPickup ? new[] { caseRow.PickupNumber, pickupNumber } : null,
        });
        return new MaintenanceStepResult("Dossier de maintenance et documents liés corrigés", caseRow.Id);
    }

    // ------------------------------------------------------------------ Retour au détenteur (bon d'enlèvement)

    private async Task<string> ReturnToHolderAsync(CaseRecord caseRow, string work, string? technician, decimal cost, string pickupAt,
        string eventType, string summary)
    {
        var pickupNumber = await NextVoucherNumberAsync("pickup_number", pickupAt);
        var restoredLogistic = !string.IsNullOrEmpty(caseRow.PreviousLogisticState) && caseRow.PreviousLogisticState is not ("InInternalRepair" or "InExternalRepair")
            ? caseRow.PreviousLogisticState
            : (await equipment.GetActiveHolderAsync(caseRow.EquipmentId) is not null ? "InService" : "InStock");
        await equipment.SetMaintenanceStateAsync(new MaintenanceStateChange(caseRow.EquipmentId, "Functional", restoredLogistic, caseRow.PreviousLocationId));
        await db.ExecuteAsync("""
            UPDATE maintenance_cases
            SET status = 'Repaired', pickup_number = @pickupNumber, pickup_at = @pickupAt, intervention_summary = @summary, closed_at = @pickupAt,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { pickupNumber, pickupAt, summary, id = caseRow.Id });
        await db.ExecuteAsync("""
            INSERT INTO maintenance_interventions (
              id, equipment_id, document_id, intervention_type, fault_description, diagnostic, work_performed,
              technician_name, cost, started_at, completed_at, result_status
            ) VALUES (@id, @equipmentId, @documentId, 'Corrective', @fault, @diagnostic, @work, @technician, @cost, @startedAt, @pickupAt, 'Completed')
            """, new
        {
            id = NewId("maint"), equipmentId = caseRow.EquipmentId, documentId = caseRow.C7DocumentId, fault = caseRow.FaultDescription,
            diagnostic = NullIfEmpty(caseRow.InternalDiagnosis), work, technician = NullIfEmpty(technician), cost,
            startedAt = caseRow.DepositedAt, pickupAt,
        });
        await RecordEventAsync(caseRow.Id, caseRow.EquipmentId, eventType, caseRow.Status, "Repaired",
            $"Bon d'enlèvement N° {pickupNumber} — {summary}. Équipement remis au détenteur (C12 inchangé).");
        await audit.WriteAsync(user.UserId, "MAINTENANCE_PICKUP", "Equipment", caseRow.EquipmentId, new
        {
            case_id = caseRow.Id, pickup_number = pickupNumber, from = caseRow.Status,
        });
        return pickupNumber;
    }

    // ------------------------------------------------------------------ Étape 2 : réparation interne réussie

    public async Task<MaintenanceStepResult> HandleAsync(RepairedInternalCommand command, CancellationToken cancellationToken = default)
    {
        DemandRepair();
        var caseRow = await LoadCaseAsync(command.CaseId);
        RequireStatus(caseRow, "Internal");
        var f = command.Form;
        var work = Clean(f.InternalWork);
        if (work.Length == 0) throw new BusinessRuleException("Saisissez la nature de l’intervention", 400);
        var pickupAt = NullIfEmpty(f.PickupAt) ?? Today();
        await db.ExecuteAsync("""
            UPDATE maintenance_cases SET internal_diagnosis = @diagnosis, internal_work = @work, internal_technician = @technician,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { diagnosis = NullIfEmpty(f.InternalDiagnosis), work, technician = NullIfEmpty(f.InternalTechnician), id = caseRow.Id });
        caseRow.InternalDiagnosis = NullIfEmpty(f.InternalDiagnosis);
        var pickupNumber = await ReturnToHolderAsync(caseRow, work, Clean(f.InternalTechnician), 0, pickupAt, "INTERNAL_REPAIR", work);
        return new MaintenanceStepResult($"Réparé en interne — bon d'enlèvement N° {pickupNumber}", caseRow.Id);
    }

    // ------------------------------------------------------------------ Étape 3 : C7 vers le service externe

    public async Task<MaintenanceStepResult> HandleAsync(SendExternalCommand command, CancellationToken cancellationToken = default)
    {
        DemandRepair();
        var caseRow = await LoadCaseAsync(command.CaseId);
        RequireStatus(caseRow, "Internal");
        var f = command.Form;
        var reason = Clean(f.ExternalReason);
        var service = Clean(f.ExternalService);
        if (reason.Length == 0) throw new BusinessRuleException("Saisissez le motif d’envoi en réparation externe", 400);
        if (service.Length == 0) throw new BusinessRuleException("Indiquez le service externe compétent", 400);
        var sentAt = NullIfEmpty(f.ExternalSentAt) ?? Today();
        var eq = await equipment.GetMaintenanceEquipmentAsync(caseRow.EquipmentId) ?? throw new NotFoundException("Équipement introuvable");
        var requester = caseRow.MaintenanceUnitId is null ? null
            : await db.QueryFirstOrDefaultAsync<UnitRecord>("SELECT id, code, name, name_ar, name_fr FROM organizational_units WHERE id = @id",
                new { id = caseRow.MaintenanceUnitId });
        var docId = NewId("doc");
        var docNumber = NullIfEmpty(f.C7Number) ?? await documents.NextAnnualNumberAsync("C7", DocumentYear(sentAt));
        if (await documents.NumberExistsAsync(docNumber)) throw new BusinessRuleException($"Le numéro C7 {docNumber} est déjà utilisé", 409);

        var snapshot = new JsonObject
        {
            ["maintenance_case_id"] = caseRow.Id,
            ["c7_operation"] = "repair",
            ["c7_requester_name"] = requester is null ? "" : (NullIfEmpty(requester.NameAr) ?? requester.Name),
            ["c7_repairer_name"] = service,
            ["c7_request"] = reason,
            ["deposit_number"] = caseRow.DepositNumber,
            ["fault_description"] = caseRow.FaultDescription,
        };
        await documents.CreateC7RepairAsync(new C7RepairOrder(
            docId, docNumber, NullIfEmpty(caseRow.MaintenanceUnitId) ?? NullIfEmpty(eq.CustodianUnitId), NullIfEmpty(eq.AccountingUnitId),
            sentAt, reason, JsonText.Write(snapshot),
            eq.Id, eq.CategoryCode ?? "", eq.Designation,
            string.Join(" - ", new[] { eq.Brand, eq.Model, eq.SerialNumber }.Where(s => !string.IsNullOrEmpty(s))),
            eq.InventoryNumber, eq.SerialNumber ?? "", service, requester?.Name ?? "",
            user.UserId, $"c7-{caseRow.Id}",
            JsonText.Serialize(new { state = eq.LogisticState }), JsonText.Serialize(new { state = "InExternalRepair" }),
            "خروج مؤقت للتصليح (C7)", $"إرسال العتاد {eq.InventoryNumber} ({eq.Designation}) إلى {service}: {reason}"));
        await equipment.SetMaintenanceStateAsync(new MaintenanceStateChange(eq.Id, "UnderRepair", "InExternalRepair"));
        await db.ExecuteAsync("""
            UPDATE maintenance_cases
            SET status = 'External', internal_diagnosis = COALESCE(@diagnosis, internal_diagnosis), external_reason = @reason,
                external_service = @service, external_sent_at = @sentAt, c7_document_id = @docId, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { diagnosis = NullIfEmpty(f.InternalDiagnosis), reason, service, sentAt, docId, id = caseRow.Id });
        await RecordEventAsync(caseRow.Id, caseRow.EquipmentId, "SEND_EXTERNAL", "Internal", "External", $"C7 N° {docNumber} — {service} : {reason}", docId);
        await audit.WriteAsync(user.UserId, "MAINTENANCE_SEND_EXTERNAL", "Equipment", eq.Id, new { case_id = caseRow.Id, c7 = docNumber, service });
        return new MaintenanceStepResult($"C7 N° {docNumber} établi — équipement en réparation externe", caseRow.Id, docId, docNumber);
    }

    // ------------------------------------------------------------------ Étape 4 : retour réparé du service externe

    public async Task<MaintenanceStepResult> HandleAsync(ExternalRepairedCommand command, CancellationToken cancellationToken = default)
    {
        DemandRepair();
        var caseRow = await LoadCaseAsync(command.CaseId);
        RequireStatus(caseRow, "External");
        var f = command.Form;
        var work = Clean(f.ExternalWork);
        if (work.Length == 0) throw new BusinessRuleException("Saisissez les informations de réparation externe", 400);
        if (!f.Validated) throw new BusinessRuleException("Validez la réparation avant de remettre l’équipement", 400);
        var returnAt = NullIfEmpty(f.ExternalReturnAt) ?? Today();
        var pickupAt = NullIfEmpty(f.PickupAt) ?? returnAt;
        var cost = Number(f.ExternalCost);
        await db.ExecuteAsync("""
            UPDATE maintenance_cases SET external_work = @work, external_cost = @cost, external_return_at = @returnAt, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { work, cost, returnAt, id = caseRow.Id });
        var c7 = caseRow.C7DocumentId is null ? null : await documents.GetStatusAsync(caseRow.C7DocumentId);
        await documents.RecordRepairReturnAsync(new RepairReturnEntry(
            caseRow.C7DocumentId, c7?.Number ?? "C7-RET", caseRow.EquipmentId, user.UserId, $"c7-ret-{caseRow.Id}",
            JsonText.Serialize(new { state = "InExternalRepair" }), JsonText.Serialize(new { technical_state = "Functional" }),
            "دخول بعد الصيانة (C7)", $"عودة العتاد مصلحاً: {work}"));
        var pickupNumber = await ReturnToHolderAsync(caseRow, work, caseRow.ExternalService, cost, pickupAt, "EXTERNAL_REPAIR", work);
        return new MaintenanceStepResult($"Réparation externe validée — bon d'enlèvement N° {pickupNumber}", caseRow.Id);
    }

    // ------------------------------------------------------------------ Étape 5 : irréparable → C12 de réintégration

    private sealed class SourceDocument
    {
        public string Id { get; set; } = "";
        public string? SourceUnitId { get; set; }
    }

    private sealed class PersonRecord
    {
        public string Id { get; set; } = "";
        public string? Matricule { get; set; }
        public string LastName { get; set; } = "";
        public string FirstName { get; set; } = "";
        public string? FullNameAr { get; set; }
        public string? PositionId { get; set; }
        public string? PositionLabelFr { get; set; }
        public string? PositionLabelAr { get; set; }
        public string? JobPostLabelFr { get; set; }
        public string? JobPostLabelAr { get; set; }
        public string? RankLabelFr { get; set; }
        public string? RankLabelAr { get; set; }
    }

    public async Task<MaintenanceStepResult> HandleAsync(DeclareIrreparableCommand command, CancellationToken cancellationToken = default)
    {
        DemandRepair();
        var caseRow = await LoadCaseAsync(command.CaseId);
        RequireStatus(caseRow, "Internal", "External");
        var f = command.Form;
        var report = Clean(f.IrreparableReport);
        if (report.Length == 0) throw new BusinessRuleException("Saisissez le rapport d’irréparabilité / motif de réforme", 400);
        var returnAt = NullIfEmpty(f.ExternalReturnAt) ?? Today();
        var eq = await equipment.GetMaintenanceEquipmentAsync(caseRow.EquipmentId) ?? throw new NotFoundException("Équipement introuvable");
        var holder = await equipment.GetActiveHolderAsync(eq.Id);

        await db.ExecuteAsync(
            "UPDATE maintenance_cases SET irreparable_report = @report, external_return_at = @returnAt, updated_at = CURRENT_TIMESTAMP WHERE id = @id",
            new { report, returnAt = caseRow.Status == "External" ? returnAt : null, id = caseRow.Id });

        (string Id, string Number)? reintegration = null;
        if (holder is not null) reintegration = await CreateReintegrationC12Async(eq, holder, caseRow, report, returnAt);

        // Irréparable, de retour au magasin (réforme). Sans détenteur, aucun C12 à modifier.
        await equipment.SetMaintenanceStateAsync(new MaintenanceStateChange(eq.Id, "NotRepairable", "InStock", caseRow.PreviousLocationId));
        await db.ExecuteAsync("""
            UPDATE maintenance_cases
            SET status = 'Irreparable', reintegration_document_id = @documentId, closed_at = @returnAt, updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
            """, new { documentId = reintegration?.Id, returnAt, id = caseRow.Id });
        await db.ExecuteAsync("""
            INSERT INTO maintenance_interventions (
              id, equipment_id, document_id, intervention_type, fault_description, work_performed, technician_name,
              started_at, completed_at, result_status
            ) VALUES (@id, @equipmentId, @documentId, 'Corrective', @fault, @report, @technician, @startedAt, @returnAt, 'NotRepairable')
            """, new
        {
            id = NewId("maint"), equipmentId = eq.Id, documentId = caseRow.C7DocumentId, fault = caseRow.FaultDescription, report,
            technician = NullIfEmpty(caseRow.ExternalService), startedAt = caseRow.DepositedAt, returnAt,
        });
        await RecordEventAsync(caseRow.Id, caseRow.EquipmentId, "IRREPARABLE", caseRow.Status, "Irreparable", reintegration is { } r
            ? $"Déclaré irréparable : {report}. C12 de réintégration N° {r.Number} exécuté (détenteur déchargé)."
            : $"Déclaré irréparable : {report}. Équipement sans détenteur, aucun C12 à modifier.", reintegration?.Id);
        await audit.WriteAsync(user.UserId, "MAINTENANCE_IRREPARABLE", "Equipment", eq.Id, new
        {
            case_id = caseRow.Id, reintegration = reintegration?.Number,
        });
        return new MaintenanceStepResult(
            reintegration is { } done
                ? $"Équipement réformé — C12 de réintégration N° {done.Number} exécuté"
                : "Équipement déclaré irréparable (aucun détenteur à décharger)",
            caseRow.Id, reintegration?.Id, reintegration?.Number);
    }

    private async Task<(string Id, string Number)> CreateReintegrationC12Async(
        MaintenanceEquipmentDto eq, EquipmentHolderDto holder, CaseRecord caseRow, string report, string returnAt)
    {
        var distributionSource = holder.DocumentId is null ? null : await db.QueryFirstOrDefaultAsync<SourceDocument>(
            "SELECT id, source_unit_id FROM accounting_documents WHERE id = @id", new { id = holder.DocumentId });
        var sourceUnitId = NullIfEmpty(distributionSource?.SourceUnitId)
            ?? await db.ExecuteScalarAsync<string>("SELECT id FROM organizational_units WHERE is_accounting_entity = 1 AND is_active = 1 ORDER BY created_at LIMIT 1");
        const string unitSql = "SELECT id, code, name, name_ar, name_fr FROM organizational_units WHERE id = @id";
        var sourceUnit = sourceUnitId is null ? null : await db.QueryFirstOrDefaultAsync<UnitRecord>(unitSql, new { id = sourceUnitId });
        var targetUnit = holder.OrganizationalUnitId is null ? null : await db.QueryFirstOrDefaultAsync<UnitRecord>(unitSql, new { id = holder.OrganizationalUnitId });
        var organization = await organisation.GetProfileAsync();
        var person = holder.PersonnelId is null ? null : await db.QueryFirstOrDefaultAsync<PersonRecord>("""
            SELECT pe.*, po.label_fr AS position_label_fr, po.label_ar AS position_label_ar,
              jp.label_fr AS job_post_label_fr, jp.label_ar AS job_post_label_ar,
              r.label_fr AS rank_label_fr, r.label_ar AS rank_label_ar
            FROM personnel pe
            LEFT JOIN positions po ON po.id = pe.position_id
            LEFT JOIN job_posts jp ON jp.id = pe.job_post_id
            LEFT JOIN ranks r ON r.id = pe.rank_id
            WHERE pe.id = @id
            """, new { id = holder.PersonnelId });
        var reasonAr = $"إصلاح غير ممكن — إرجاع للإصلاح (شطب): {report}";
        var id = NewId("doc");
        var number = await documents.NextAnnualNumberAsync("C12", DocumentYear(returnAt), "restitution");

        var snapshot = new JsonObject
        {
            ["organization"] = new JsonObject
            {
                ["institution_name"] = organization?.InstitutionName ?? "",
                ["institution_name_fr"] = organization?.InstitutionNameFr ?? "",
                ["institution_acronym_fr"] = NullIfEmpty(organization?.InstitutionAcronymFr) ?? "E.S.G",
                ["unit_name"] = organization?.UnitName ?? "",
                ["managing_service"] = organization?.ManagingService ?? "",
            },
            ["source_unit"] = sourceUnit?.ToJson(),
            ["target_unit"] = targetUnit?.ToJson(),
            ["movement_kind"] = "restitution",
            ["movement_reason"] = reasonAr,
            ["maintenance_case_id"] = caseRow.Id,
        };
        if (distributionSource is not null) snapshot["cloned_from_document_id"] = distributionSource.Id;
        snapshot["receiver_name"] = person is null ? "" : $"{person.LastName} {person.FirstName}".Trim();
        snapshot["receiver_name_ar"] = person?.FullNameAr ?? "";
        snapshot["receiver_rank_ar"] = person?.RankLabelAr ?? "";
        snapshot["personnel"] = person is null ? null : new JsonObject
        {
            ["id"] = person.Id, ["matricule"] = person.Matricule, ["last_name"] = person.LastName, ["first_name"] = person.FirstName,
            ["full_name_ar"] = person.FullNameAr ?? "", ["rank_label_ar"] = person.RankLabelAr ?? "", ["rank_label_fr"] = person.RankLabelFr ?? "",
            ["position_id"] = person.PositionId,
            ["position_label_fr"] = person.PositionLabelFr ?? "", ["position_label_ar"] = person.PositionLabelAr ?? "",
            ["job_post_label_fr"] = person.JobPostLabelFr ?? "", ["job_post_label_ar"] = person.JobPostLabelAr ?? "",
        };
        snapshot["equipment_return_states"] = new JsonObject { [eq.Id] = "NotRepairable" };

        await documents.CreateAndExecuteRestitutionAsync(new C12RestitutionDocument(
            id, number, $"سند استرجاع C12 — عتاد غير قابل للإصلاح ({eq.InventoryNumber})",
            sourceUnitId, holder.OrganizationalUnitId, holder.PersonnelId, person?.PositionId, reasonAr, returnAt, "C12-MAINT-1.0",
            JsonText.Write(snapshot),
            eq.Id, eq.CategoryCode ?? "", eq.Designation,
            string.Join(" - ", new[] { eq.Brand, eq.Model }.Where(s => !string.IsNullOrEmpty(s))), eq.InventoryNumber,
            NullIfEmpty(eq.SerialNumber), targetUnit?.Name ?? "", "NotRepairable"));
        return (id, number);
    }

    // ------------------------------------------------------------------ Suppression en cascade

    public async Task<MaintenanceStepResult> HandleAsync(DeleteMaintenanceCaseCommand command, CancellationToken cancellationToken = default)
    {
        DemandRepair();
        var result = await cascade.DeleteAsync(command.CaseId, command.Reason);
        return new MaintenanceStepResult($"Dossier de maintenance et bon de dépôt N° {result.DepositNumber} supprimés en cascade");
    }

    [GeneratedRegex(@"^(\d{4})-")]
    private static partial Regex YearPrefix();

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}$")]
    private static partial Regex IsoDate();
}
