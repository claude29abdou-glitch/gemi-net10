using System.Text.Json;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using GEMI.SharedKernel.Text;

namespace GEMI.Modules.Organisation.Core.Features.Settings;

// Personnel (actions save_personnel / archive_personnel de /api/administration).

public sealed class PersonForm
{
    public string? Id { get; set; }
    public string? Matricule { get; set; }
    public string LastName { get; set; } = "";
    public string FirstName { get; set; } = "";
    public string? FullNameAr { get; set; }
    public string? RankId { get; set; }
    public string? RankTitle { get; set; }
    public bool IsUnitHead { get; set; }
    public string? OrganizationalUnitId { get; set; }
    public string Status { get; set; } = "ACTIVE";
    public string? AssignmentDate { get; set; } = DateTime.Now.ToString("yyyy-MM-dd");
    public string? Observations { get; set; }
    /// <summary>updated_at de la fiche à l'ouverture du formulaire (contrôle des modifications concurrentes).</summary>
    public DateTime? ExpectedUpdatedAt { get; set; }
}

public sealed record SavePersonnelCommand(PersonForm Form) : ICommand<SettingsResult>;

internal sealed class SavePersonnelHandler(IDbSession db, ICurrentUser user, IAuditLog audit, ReferenceFreezer freezer)
    : ICommandHandler<SavePersonnelCommand, SettingsResult>
{
    private sealed record Previous(string? OrganizationalUnitId, string? PositionId, string? JobPostId, bool IsUnitHead, DateTime UpdatedAt, string Matricule);

    public async Task<SettingsResult> HandleAsync(SavePersonnelCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var f = command.Form;
        var editing = !string.IsNullOrEmpty(f.Id);
        var matricule = SettingsAccess.Clean(f.Matricule)?.ToUpperInvariant();
        var lastName = SettingsAccess.Clean(f.LastName) ?? "";
        var firstName = SettingsAccess.Clean(f.FirstName) ?? "";
        var fullNameAr = SettingsAccess.Clean(f.FullNameAr);
        if (fullNameAr is null && lastName == "" && firstName == "")
        {
            throw new BusinessRuleException("يرجى إدخال اسم واحد على الأقل بالعربية أو الفرنسية");
        }

        var previous = editing
            ? await db.QueryFirstOrDefaultAsync<Previous>(
                "SELECT organizational_unit_id, position_id, job_post_id, is_unit_head, updated_at, matricule FROM personnel WHERE id = @Id", new { f.Id })
            : null;

        // Identifiant automatique ID-0001, ID-0002... si aucun n'est saisi.
        if (matricule is null)
        {
            matricule = previous?.Matricule;
            if (string.IsNullOrEmpty(matricule))
            {
                var next = await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM personnel") + 1;
                matricule = $"ID-{next:D4}";
                while (await db.ExecuteScalarAsync<string>("SELECT id FROM personnel WHERE matricule = @matricule", new { matricule }) is not null)
                {
                    next++;
                    matricule = $"ID-{next:D4}";
                }
            }
        }

        var duplicate = await db.ExecuteScalarAsync<string>(
            "SELECT id FROM personnel WHERE matricule = @matricule AND id <> COALESCE(@Id, '')", new { matricule, f.Id });
        if (duplicate is not null) throw new BusinessRuleException("هذا المعرف مستخدم مسبقاً", 409);

        var assignmentDate = SettingsAccess.Clean(f.AssignmentDate) ?? SettingsAccess.Today();
        var rankId = SettingsAccess.Clean(f.RankId);
        var rankTitle = SettingsAccess.Clean(f.RankTitle);
        if (rankId is not null && rankTitle is null)
        {
            var rank = await db.QueryFirstOrDefaultAsync<(string LabelAr, string? LabelFr)>(
                "SELECT label_ar, label_fr FROM ranks WHERE id = @rankId", new { rankId });
            rankTitle = string.IsNullOrEmpty(rank.LabelAr) ? rank.LabelFr : rank.LabelAr;
        }
        var id = editing ? f.Id! : Ids.New("person");
        if (previous is not null && f.ExpectedUpdatedAt is { } expected && expected != previous.UpdatedAt)
        {
            throw new BusinessRuleException("Cet élément a été modifié par un autre utilisateur depuis son ouverture. Fermez la fenêtre, actualisez la page puis refaites vos modifications. / تم تعديل هذا العنصر من طرف مستخدم آخر منذ فتحه. أغلق النافذة وحدّث الصفحة ثم أعد التعديل.", 409);
        }

        var next2 = new
        {
            id, matricule, lastName, firstName, fullNameAr, rankId, rankTitle,
            isUnitHead = f.IsUnitHead,
            unitId = SettingsAccess.Clean(f.OrganizationalUnitId),
            positionId = (string?)null,
            jobPostId = (string?)null,
            status = SettingsAccess.Clean(f.Status) ?? "ACTIVE",
            assignmentDate,
            observations = SettingsAccess.Clean(f.Observations),
        };
        var snapshot = JsonSerializer.Serialize(new Dictionary<string, object?>
        {
            ["matricule"] = matricule,
            ["last_name"] = lastName,
            ["first_name"] = firstName,
            ["full_name_ar"] = fullNameAr ?? "",
            ["rank_id"] = rankId,
            ["rank_title"] = rankTitle ?? "",
            ["is_unit_head"] = f.IsUnitHead ? 1 : 0,
            ["organizational_unit_id"] = next2.unitId,
            ["position_id"] = null,
            ["job_post_id"] = null,
            ["status"] = next2.status,
        }, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });

        if (previous is not null)
        {
            await freezer.FreezeAsync();
            await db.ExecuteAsync("""
                UPDATE personnel SET matricule = @matricule, last_name = @lastName, first_name = @firstName,
                  full_name_ar = @fullNameAr, rank_id = @rankId, rank_title = @rankTitle, is_unit_head = @isUnitHead,
                  organizational_unit_id = @unitId, position_id = @positionId, job_post_id = @jobPostId, status = @status,
                  assignment_date = @assignmentDate, observations = @observations,
                  archived_at = CASE WHEN @status = 'ARCHIVED' THEN COALESCE(archived_at, CURRENT_TIMESTAMP) ELSE NULL END,
                  updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, next2);
            var assignmentChanged = previous.OrganizationalUnitId != next2.unitId || previous.PositionId != null || previous.JobPostId != null;
            if (assignmentChanged)
            {
                await db.ExecuteAsync("UPDATE personnel_assignment_history SET effective_to = @assignmentDate WHERE personnel_id = @id AND effective_to IS NULL",
                    new { assignmentDate, id });
                await InsertHistoryAsync(id, next2.unitId, assignmentDate, "Modification administrative", snapshot);
            }
        }
        else
        {
            await db.ExecuteAsync("""
                INSERT INTO personnel
                  (id, matricule, last_name, first_name, full_name_ar, rank_id, rank_title, is_unit_head, organizational_unit_id,
                   position_id, job_post_id, status, assignment_date, observations)
                VALUES (@id, @matricule, @lastName, @firstName, @fullNameAr, @rankId, @rankTitle, @isUnitHead, @unitId,
                   @positionId, @jobPostId, @status, @assignmentDate, @observations)
                """, next2);
            await InsertHistoryAsync(id, next2.unitId, assignmentDate, "Affectation initiale", snapshot);
        }

        if (next2.unitId is not null)
        {
            if (f.IsUnitHead)
            {
                await db.ExecuteAsync("UPDATE organizational_units SET responsible_person_id = @id WHERE id = @unitId", new { id, next2.unitId });
            }
            else if (previous is { IsUnitHead: true } && previous.OrganizationalUnitId == next2.unitId)
            {
                await db.ExecuteAsync("UPDATE organizational_units SET responsible_person_id = NULL WHERE id = @unitId AND responsible_person_id = @id",
                    new { id, next2.unitId });
            }
        }
        await audit.WriteAsync(user.UserId, editing ? "UPDATE_PERSONNEL" : "CREATE_PERSONNEL", "Personnel", id, new { matricule, assignmentDate });
        return new SettingsResult(editing ? "Personnel modifié" : "Personnel ajouté");
    }

    private Task InsertHistoryAsync(string personId, string? unitId, string from, string reason, string snapshot) =>
        db.ExecuteAsync("""
            INSERT INTO personnel_assignment_history
              (id, personnel_id, organizational_unit_id, position_id, job_post_id, effective_from, change_reason, snapshot_json)
            VALUES (@historyId, @personId, @unitId, NULL, NULL, @from, @reason, @snapshot)
            """, new { historyId = Ids.New("history"), personId, unitId, from, reason, snapshot });
}

public sealed record ArchivePersonnelCommand(string Id) : ICommand<SettingsResult>;

internal sealed class ArchivePersonnelHandler(IDbSession db, ICurrentUser user, IAuditLog audit, IEnumerable<IOrganisationReferenceProvider> providers)
    : ICommandHandler<ArchivePersonnelCommand, SettingsResult>
{
    public async Task<SettingsResult> HandleAsync(ArchivePersonnelCommand command, CancellationToken cancellationToken = default)
    {
        user.DemandAdministrationAdmin();
        var id = SettingsAccess.Clean(command.Id);
        var today = SettingsAccess.Today();
        await db.ExecuteAsync("UPDATE personnel SET status = 'ARCHIVED', archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = @id", new { id });
        await db.ExecuteAsync("UPDATE personnel_assignment_history SET effective_to = COALESCE(effective_to, @today) WHERE personnel_id = @id AND effective_to IS NULL",
            new { id, today });
        foreach (var provider in providers) await provider.ClosePersonAssignmentsAsync(id!);
        await audit.WriteAsync(user.UserId, "ARCHIVE_PERSONNEL", "Personnel", id, new { });
        return new SettingsResult("Personnel archivé; son historique est conservé");
    }
}
