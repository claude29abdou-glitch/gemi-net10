namespace GEMI.Modules.Equipements.Contracts;

/// <summary>Matériel vu par le module Maintenance (dépôt, C7, réintégration).</summary>
public sealed class MaintenanceEquipmentDto
{
    public string Id { get; set; } = "";
    public string InventoryNumber { get; set; } = "";
    public string Designation { get; set; } = "";
    public string? SerialNumber { get; set; }
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public string TechnicalState { get; set; } = "";
    public string LogisticState { get; set; } = "";
    public string? LocationId { get; set; }
    public string? CustodianUnitId { get; set; }
    public string? AccountingUnitId { get; set; }
    public string? CategoryId { get; set; }
    public string? CategoryCode { get; set; }
}

/// <summary>Affectation nominative en cours d'un matériel (activeHolder de app/api/maintenance).</summary>
public sealed class EquipmentHolderDto
{
    public string Id { get; set; } = "";
    public string? PersonnelId { get; set; }
    public string? OrganizationalUnitId { get; set; }
    public string? DocumentId { get; set; }
    public string? FullNameAr { get; set; }
    public string? LastName { get; set; }
    public string? FirstName { get; set; }
    public string? Matricule { get; set; }
    public string? RankLabelAr { get; set; }
    public string? RankLabelFr { get; set; }
    public string? PositionLabelFr { get; set; }
    public string? PositionLabelAr { get; set; }
    public string? JobPostLabelFr { get; set; }
    public string? JobPostLabelAr { get; set; }
    public string? UnitName { get; set; }
    public string? UnitNameFr { get; set; }
    public string? UnitNameAr { get; set; }

    /// <summary>holderLabel : grade français puis « NOM Prénom » (ou nom arabe).</summary>
    public string Label()
    {
        var name = string.Join(' ', new[] { LastName, FirstName }.Where(s => !string.IsNullOrEmpty(s)));
        if (name.Length == 0) name = FullNameAr ?? "";
        return string.Join(' ', new[] { RankLabelFr, name }.Where(s => !string.IsNullOrEmpty(s)));
    }

    /// <summary>holderPosition : poste (ou position) — structure.</summary>
    public string Position() => string.Join(" — ", new[]
    {
        string.IsNullOrEmpty(JobPostLabelFr) ? PositionLabelFr : JobPostLabelFr,
        string.IsNullOrEmpty(UnitNameFr) ? UnitName : UnitNameFr,
    }.Where(s => !string.IsNullOrEmpty(s)));
}

/// <summary>États technique et logistique d'un matériel pendant un dossier de maintenance (emplacement inchangé si null).</summary>
public sealed record MaintenanceStateChange(string EquipmentId, string TechnicalState, string LogisticState, string? LocationId = null);
