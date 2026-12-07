using GEMI.Modules.Organisation.Contracts.Dtos;

namespace GEMI.Modules.Organisation.Contracts;

/// <summary>API publique du module Organisation (profil, structure, magasins, catégories, paramètres).</summary>
public interface IOrganisationApi
{
    // creationOrder : tri par date de création (ordre des lignes de l'ancienne base SQLite), sinon par nom / code.

    Task<OrganizationProfileDto?> GetProfileAsync();

    Task<IReadOnlyList<UnitDto>> GetUnitsAsync(bool activeOnly = true, bool creationOrder = false);

    Task<IReadOnlyList<WarehouseDto>> GetWarehousesAsync(bool activeOnly = true);

    Task<IReadOnlyList<StorageLocationDto>> GetStorageLocationsAsync(bool activeOnly = true, bool creationOrder = false);

    Task<IReadOnlyList<EquipmentCategoryDto>> GetEquipmentCategoriesAsync(bool activeOnly = true, bool creationOrder = false);

    /// <summary>
    /// Unité qui détient et gère le matériel entrant (resolveHolderUnitId de lib/holder-unit.js) : l'unité comptable
    /// interne propriétaire du magasin, sinon le destinataire s'il est une unité comptable interne, sinon la
    /// première unité comptable interne, sinon le destinataire.
    /// </summary>
    Task<string?> ResolveHolderUnitIdAsync(string? locationId, string? recipientUnitId);

    /// <summary>Emplacement par défaut d'un C11 : magasin de l'unité indiquée en priorité, puis le plus ancien.</summary>
    Task<string?> DefaultStorageLocationIdAsync(string? preferredUnitId);

    /// <summary>Emplacement par défaut des imports de matériel (defaultEquipmentLocation : Magasin Principal).</summary>
    Task<LocationWarehouseDto?> DefaultEquipmentLocationAsync();

    /// <summary>Magasin d'un emplacement (pour la confirmation de destination des imports).</summary>
    Task<LocationWarehouseDto?> GetLocationWarehouseAsync(string locationId);

    /// <summary>Valeur de organisation.settings (clé/valeur).</summary>
    Task<string?> GetSettingAsync(string key);
}
