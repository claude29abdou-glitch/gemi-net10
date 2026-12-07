namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.organization_profile (reprise de la table SQLite « organization_profile » de GEMI).</summary>
public class OrganizationProfile
{
    public string Id { get; set; } = "";
    public int SingletonKey { get; set; }
    public string InstitutionName { get; set; } = "";
    public string UnitName { get; set; } = "";
    public string ManagingService { get; set; } = "";
    public string LanguageCode { get; set; } = "";
    public string BackupDirectory { get; set; } = "";
    public DateTime ConfiguredAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? InstitutionNameFr { get; set; }
    public string? InstitutionNameAr { get; set; }
    public string? UnitNameFr { get; set; }
    public string? UnitNameAr { get; set; }
    public string? ManagingServiceFr { get; set; }
    public string? ManagingServiceAr { get; set; }
    public string InstitutionAcronymFr { get; set; } = "";
}
