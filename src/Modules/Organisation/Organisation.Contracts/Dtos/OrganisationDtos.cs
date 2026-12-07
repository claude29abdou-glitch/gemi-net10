namespace GEMI.Modules.Organisation.Contracts.Dtos;

/// <summary>Profil de l'établissement (organisation.organization_profile, ligne unique).</summary>
public sealed class OrganizationProfileDto
{
    public string Id { get; set; } = "";
    public string InstitutionName { get; set; } = "";
    public string? InstitutionNameFr { get; set; }
    public string? InstitutionNameAr { get; set; }
    public string InstitutionAcronymFr { get; set; } = "E.S.G";
    public string UnitName { get; set; } = "";
    public string? UnitNameFr { get; set; }
    public string? UnitNameAr { get; set; }
    public string ManagingService { get; set; } = "";
    public string? ManagingServiceFr { get; set; }
    public string? ManagingServiceAr { get; set; }
    public string LanguageCode { get; set; } = "fr";
    public string BackupDirectory { get; set; } = "";
    public DateTime UpdatedAt { get; set; }

    /// <summary>Libellé dans la langue demandée, avec repli sur les autres (comme organizationLabel() côté React).</summary>
    public string Label(string field, bool isAr)
    {
        var (main, fr, ar) = field switch
        {
            "institution_name" => (InstitutionName, InstitutionNameFr, InstitutionNameAr),
            "unit_name" => (UnitName, UnitNameFr, UnitNameAr),
            "managing_service" => (ManagingService, ManagingServiceFr, ManagingServiceAr),
            _ => ("", null, null),
        };
        return isAr
            ? First(ar, main, fr)
            : First(fr, main, ar);
    }

    private static string First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";
}

public sealed record UnitDto(string Id, string Code, string Name, string? NameFr, string? NameAr, bool IsAccountingEntity, string? ParentId, bool IsActive);

public sealed record WarehouseDto(string Id, string Code, string Name, string? NameAr, string? NameFr, string OrganizationalUnitId, bool IsActive);

public sealed record StorageLocationDto(string Id, string Code, string Name, string? NameAr, string? NameFr, string WarehouseId, bool IsActive);

public sealed record EquipmentCategoryDto(
    string Id, string Code, string Name, string? NameAr, string? NameFr,
    string? FamilyKey, string? FamilyAr, string? FamilyFr, string? FamilyIcon,
    bool RequiresInventoryNumber, bool RequiresSerialNumber, string MetadataSchema, bool IsActive);

/// <summary>Emplacement avec son magasin et l'unité propriétaire du magasin.</summary>
public sealed record LocationWarehouseDto(
    string LocationId, string? LocationName, string? LocationNameAr, string? LocationNameFr,
    string WarehouseId, string? WarehouseName, string? WarehouseNameAr, string? WarehouseNameFr, string? OrganizationalUnitId);
