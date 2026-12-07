namespace GEMI.Modules.Equipements.Contracts;

/// <summary>Composant actif d'un lot proposé dans un C12 (components_json de GET /api/equipment).</summary>
public sealed class C12CandidateComponent
{
    public string Id { get; init; } = "";
    public string? ComponentType { get; init; }
    public string Designation { get; init; } = "";
    public string? Brand { get; init; }
    public string? Model { get; init; }
    public string? SerialNumber { get; init; }
    /// <summary>N° d'inventaire propre, sinon « N° du lot/NN ».</summary>
    public string? InventoryNumber { get; init; }
    public string? Notes { get; init; }
    public int SortOrder { get; init; }
    public string? ParentLotNumber { get; init; }
    public int Quantity { get; init; } = 1;
}

/// <summary>Matériel proposé dans la fenêtre C12 de la page Documents (liste « equipment » de loadReferences).</summary>
public sealed class C12CandidateEquipment
{
    public string Id { get; init; } = "";
    public string InventoryNumber { get; init; } = "";
    public string Designation { get; init; } = "";
    public string CategoryId { get; init; } = "";
    public string? CategoryName { get; init; }
    public string? CategoryNameFr { get; init; }
    public string? CategoryNameAr { get; init; }
    public string? CategoryCode { get; init; }
    public string? Brand { get; init; }
    public string? Model { get; init; }
    public string? SerialNumber { get; init; }
    public string AccountingUnitId { get; init; } = "";
    public string CustodianUnitId { get; init; } = "";
    public string LocationId { get; init; } = "";
    public string LogisticState { get; init; } = "";
    public string TechnicalState { get; init; } = "";
    public string? ParentLotNumber { get; init; }
    public string? CurrentAssignmentPersonnelId { get; init; }
    public string? AccountingUnitName { get; init; }
    public string? AccountingUnitNameFr { get; init; }
    public string? CustodianUnitName { get; init; }
    public string? CustodianUnitNameFr { get; init; }
    /// <summary>Emplacement affiché en arabe (« موزع », « المخزن 2 », « المخزن الرئيسي »).</summary>
    public string? LocationName { get; init; }
    public string? LocationNameFr { get; init; }
    /// <summary>Composants actifs du lot, triés (sort_order, created_at).</summary>
    public IReadOnlyList<C12CandidateComponent> Components { get; init; } = [];
    /// <summary>getLotStatusInfo : composition totale, composants encore dans le lot, composants détachés.</summary>
    public int LotTotalCount { get; init; }
    public int LotActiveCount { get; init; }
    public IReadOnlyList<string> DetachedDesignations { get; init; } = [];

    public bool IsLot => LotTotalCount > 0;
    public bool IsIncompleteLot => IsLot && DetachedDesignations.Count > 0;
}

/// <summary>Données d'un composant modifiées ou remplacées dans la fenêtre C12 (equipment_components_customizations).</summary>
public sealed record C12ComponentUpdate(
    string ComponentId, string Designation, string? SerialNumber, string? Brand, string? Model, string InventoryNumber);

/// <summary>Matériel d'un C12 à exécuter : première ligne du bordereau qui le concerne.</summary>
public sealed record C12ExecutionItem(string EquipmentId, string RegistrationNumber, string Nomenclature, string? ResultingTechnicalState);

/// <summary>
/// Exécution d'un C12 côté matériel (runC12Execution de lib/c12-execution.js) : affectations nominatives,
/// structure détentrice, états et composants. <see cref="PersonnelSnapshotJson"/> et <see cref="TargetUnitSnapshotJson"/>
/// sont les objets « personnel » et « target_unit » de l'instantané du document (ou null).
/// </summary>
public sealed record C12ExecutionRequest(
    string DocumentId, string DocumentNumber, string MovementKind, string? PersonnelId, string? SourcePersonnelId,
    string TargetUnitId, string ExecutedAt, string? PersonnelSnapshotJson, string? TargetUnitSnapshotJson,
    IReadOnlyList<C12ExecutionItem> Equipment, IReadOnlyList<string> ComponentIds);

/// <summary>États avant / après d'un matériel (colonnes before_state / after_state de accounting_movements).</summary>
public sealed record C12EquipmentMovement(string EquipmentId, string BeforeStateJson, string AfterStateJson);

/// <summary>Matériel d'un C12 à annuler, avec le before_state de son mouvement C12 (null pour les anciens documents).</summary>
public sealed record C12ReversalItem(string EquipmentId, string? BeforeStateJson);

public sealed record C12ReversalRequest(
    string DocumentId, string DocumentNumber, string MovementKind, string? SourceUnitId, IReadOnlyList<C12ReversalItem> Equipment);

/// <summary>Retour d'un matériel à son état d'avant un dossier de maintenance supprimé.</summary>
public sealed record MaintenanceRestore(
    string EquipmentId, string TechnicalState, string LogisticState, string? LocationId, string? HolderUnitId);

/// <summary>
/// API publique du module Equipements : seul point d'entrée autorisé pour les autres modules.
/// Les opérations sont ajoutées au fur et à mesure du portage des écrans de GEMI.
/// </summary>
public interface IEquipementsApi
{
    /// <summary>Tout le registre, avec composants et détenteur actuel (fenêtre C12 de la page Documents).</summary>
    Task<IReadOnlyList<C12CandidateEquipment>> GetC12CandidatesAsync();

    Task<C12CandidateEquipment?> GetC12CandidateAsync(string equipmentId);

    Task<string?> GetInventoryNumberAsync(string equipmentId);

    /// <summary>Composants laissés au magasin lors d'une distribution partielle d'un lot.</summary>
    Task DetachComponentsForC12Async(string equipmentId, IReadOnlyCollection<string> componentIds, string lotNumber, string documentReference);

    Task UpdateComponentForC12Async(C12ComponentUpdate update);

    /// <summary>Contrôle des détenteurs avant exécution (erreurs 409 de runC12Execution).</summary>
    Task ValidateC12Async(C12ExecutionRequest request);

    Task<IReadOnlyList<C12EquipmentMovement>> ExecuteC12Async(C12ExecutionRequest request);

    /// <summary>reverseC12Execution : affectations, structure, états et emplacement d'avant le C12.</summary>
    Task ReverseC12Async(C12ReversalRequest request);

    /// <summary>Composants distribués ou détachés par ce document remis au magasin.</summary>
    Task RevertC12ComponentsAsync(string documentId, string documentNumber);

    /// <summary>Annulation d'un document exécuté autre qu'un C12 (affectations closes, matériel remis en état).</summary>
    Task RevertDocumentEquipmentAsync(string documentId, IReadOnlyCollection<string> equipmentIds, string logisticState, string? sourceUnitId);

    /// <summary>Suppression du matériel créé par un C11 supprimé en cascade.</summary>
    Task DeleteEquipmentAsync(IReadOnlyCollection<string> equipmentIds);

    Task RestoreAfterMaintenanceAsync(MaintenanceRestore restore);

    /// <summary>Matériel par identifiant ou numéro d'inventaire.</summary>
    Task<MaintenanceEquipmentDto?> GetMaintenanceEquipmentAsync(string idOrInventoryNumber);

    /// <summary>Matériel par son N° d'inventaire, sans tenir compte de la casse ni des espaces (import C12).</summary>
    Task<MaintenanceEquipmentDto?> FindByInventoryNumberAsync(string inventoryNumber);

    /// <summary>Affectation en cours (effective_to IS NULL) la plus récente, avec la personne et sa structure.</summary>
    Task<EquipmentHolderDto?> GetActiveHolderAsync(string equipmentId);

    Task SetMaintenanceStateAsync(MaintenanceStateChange change);

    // ------------------------------------------------------------------ acquisitions (bon de sortie)

    /// <summary>
    /// Contrôle puis inscrit au registre le matériel d'un bon de sortie, avec ses composants (inventaire automatique,
    /// numéros de série uniques). Lève une erreur métier 400 / 409 sans rien écrire si une ligne est invalide.
    /// </summary>
    Task<IReadOnlyList<AcquiredEquipmentResult>> RegisterAcquiredEquipmentAsync(AcquiredEquipmentBatch batch);

    /// <summary>Modifie un matériel reçu et sa composition ; null si rien n'a changé (erreurs 400 / 409 sinon).</summary>
    Task<AcquiredEquipmentUpdate?> UpdateAcquiredEquipmentAsync(AcquiredEquipmentEdit edit);
}
