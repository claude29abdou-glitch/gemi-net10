namespace GEMI.Modules.Organisation.Contracts.Extensibility;

// Points d'extension du module Organisation. Les modules qui dépendent d'Organisation (Equipements, Documents,
// Consommables, Acquisitions) les implémentent : Organisation n'interroge jamais leurs tables directement.
// Toutes les implémentations s'exécutent dans la même portée, donc dans la même connexion et transaction (IDbSession).

/// <summary>Catégorie de consommables telle que l'ancienne version la reconnaissait (id, code ou libellé arabe).</summary>
public sealed record ConsumableCategoryKey(string Id, string Code, string NameAr);

/// <summary>Matériel actuellement remis à une personne (dossier de dotation).</summary>
public sealed record PersonEquipmentDto(
    string Id, string InventoryNumber, string Designation, string? Brand, string? Model, string? SerialNumber,
    string? LogisticState, string EffectiveFrom, string? DocumentId, string? DocumentNumber);

/// <summary>Ligne de l'historique des remises et restitutions d'une personne.</summary>
public sealed record PersonEquipmentHistoryDto(
    string Id, string InventoryNumber, string Designation, string AssignmentType,
    string EffectiveFrom, string? EffectiveTo, string? DocumentId, string? DocumentNumber);

/// <summary>Document comptable rattaché à une personne.</summary>
public sealed record PersonDocumentDto(string Id, string Number, string Type, string? Title, string Status);

/// <summary>
/// Utilisation des référentiels d'Organisation par les autres modules : compteurs affichés dans les Paramètres,
/// garde-fous avant suppression, dossier d'une personne. Chaque module ne surcharge que ce qui le concerne ;
/// Organisation additionne les réponses de tous les fournisseurs enregistrés.
/// </summary>
public interface IOrganisationReferenceProvider
{
    private static Task<IReadOnlyDictionary<string, int>> None() =>
        Task.FromResult<IReadOnlyDictionary<string, int>>(new Dictionary<string, int>());

    /// <summary>Matériel par structure détentrice (custodian_unit_id).</summary>
    Task<IReadOnlyDictionary<string, int>> CountEquipmentByCustodianUnitAsync() => None();

    /// <summary>Matériel par catégorie.</summary>
    Task<IReadOnlyDictionary<string, int>> CountEquipmentByCategoryAsync() => None();

    /// <summary>Remises en cours par personne (equipment_assignments sans date de fin).</summary>
    Task<IReadOnlyDictionary<string, int>> CountActiveAssignmentsByPersonAsync() => None();

    /// <summary>Bons C12 par personne.</summary>
    Task<IReadOnlyDictionary<string, int>> CountC12ByPersonAsync() => None();

    /// <summary>Articles consommables par catégorie (clé = id de la catégorie).</summary>
    Task<IReadOnlyDictionary<string, int>> CountConsumablesByCategoryAsync(IReadOnlyList<ConsumableCategoryKey> categories, bool activeOnly) => None();

    /// <summary>Références historiques d'une structure (matériel détenu ou géré, documents émis ou reçus).</summary>
    Task<int> CountUnitReferencesAsync(string unitId) => Task.FromResult(0);

    /// <summary>Matériel rangé dans l'un des emplacements donnés.</summary>
    Task<int> CountEquipmentInLocationsAsync(IReadOnlyCollection<string> locationIds) => Task.FromResult(0);

    Task<IReadOnlyList<PersonEquipmentDto>> GetAssignedEquipmentAsync(string personId) =>
        Task.FromResult<IReadOnlyList<PersonEquipmentDto>>([]);

    Task<IReadOnlyList<PersonEquipmentHistoryDto>> GetEquipmentHistoryAsync(string personId) =>
        Task.FromResult<IReadOnlyList<PersonEquipmentHistoryDto>>([]);

    Task<IReadOnlyList<PersonDocumentDto>> GetPersonDocumentsAsync(string personId) =>
        Task.FromResult<IReadOnlyList<PersonDocumentDto>>([]);

    /// <summary>Numéros des documents comptables (le matériel ne connaît que leur id).</summary>
    Task<IReadOnlyDictionary<string, string>> GetDocumentNumbersAsync(IReadOnlyCollection<string> documentIds) =>
        Task.FromResult<IReadOnlyDictionary<string, string>>(new Dictionary<string, string>());

    /// <summary>Archivage d'une personne : clôture de ses remises en cours (date du jour).</summary>
    Task ClosePersonAssignmentsAsync(string personId) => Task.CompletedTask;
}

/// <summary>Nouvelle structure gestionnaire d'un magasin (ex-transferEquipmentManagement de lib/management-transfer.js).</summary>
public sealed record ManagementTransfer(
    IReadOnlyCollection<string> LocationIds,
    string OldUnitId,
    string NewUnitId,
    string NewUnitName,
    string WarehouseId,
    string? ActorUserId,
    IReadOnlyDictionary<string, string> UnitNames);

/// <summary>Transfert de la responsabilité du matériel d'un magasin ou d'un emplacement (module Equipements).</summary>
public interface IEquipmentManagementTransfer
{
    /// <summary>Matériel géré dans ces emplacements (ex-managedEquipment).</summary>
    Task<int> CountManagedEquipmentAsync(IReadOnlyCollection<string> locationIds);

    Task TransferAsync(ManagementTransfer transfer);
}

/// <summary>
/// Valeurs d'une structure ou d'une personne au moment de la modification, pour figer les désignations
/// affichées par les documents déjà émis (ex-freezeDocumentReferences de lib/document-history.js).
/// Les dictionnaires reprennent les colonnes des tables (u.* avec parent_name…, pe.* avec rank_label…).
/// </summary>
public sealed record ReferenceSnapshotSource(
    IReadOnlyDictionary<string, IReadOnlyDictionary<string, object?>> Units,
    IReadOnlyDictionary<string, IReadOnlyDictionary<string, object?>> People);

/// <summary>Implémenté par Documents (instantanés des bons) et Acquisitions (instantanés des commandes).</summary>
public interface IReferenceSnapshotKeeper
{
    Task FreezeAsync(ReferenceSnapshotSource source);
}
