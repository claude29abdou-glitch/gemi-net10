namespace GEMI.Modules.Documents.Contracts;

/// <summary>
/// C7 établi par un dossier de maintenance envoyé en réparation externe (sendExternal de app/api/maintenance) :
/// document exécuté, instantané d'impression, ligne unique, mouvement « RepairSent » et écriture au journal C13.
/// </summary>
public sealed record C7RepairOrder(
    string DocumentId, string Number, string? SourceUnitId, string? TargetUnitId, string IssuedAt, string Notes, string SnapshotJson,
    string EquipmentId, string ArticleCode, string Nomenclature, string MaterialDetails, string RegistrationNumber, string SerialNumber,
    string StoragePosition, string UnitOrService,
    string? ActorUserId, string IdempotencyKey, string BeforeStateJson, string AfterStateJson,
    string JournalDirection, string JournalDetails);

/// <summary>Retour d'un matériel réparé à l'extérieur : mouvement « RepairReturned » du C7 et écriture au journal C13.</summary>
public sealed record RepairReturnEntry(
    string? DocumentId, string DocumentNumber, string EquipmentId, string? ActorUserId, string IdempotencyKey,
    string BeforeStateJson, string AfterStateJson, string JournalDirection, string JournalDetails);

/// <summary>
/// Correction d'un C7 depuis la fenêtre « Corriger les documents » du dossier de maintenance (editCase).
/// <see cref="RequesterName"/> null : le demandeur de l'instantané est conservé.
/// </summary>
public sealed record C7RepairUpdate(
    string DocumentId, string OldNumber, string Number, string IssuedAt, string Notes, string? SourceUnitId,
    string EquipmentId, string? RequesterName, string RepairerName, string Request, string DepositNumber, string FaultDescription,
    string Nomenclature, string MaterialDetails, string SerialNumber, string StoragePosition, string UnitOrService);

/// <summary>
/// C12 de réintégration d'un matériel déclaré irréparable (createReintegrationC12) : créé en brouillon avec sa ligne,
/// puis exécuté immédiatement (détenteur déchargé, retour au magasin).
/// </summary>
public sealed record C12RestitutionDocument(
    string DocumentId, string Number, string Title, string? SourceUnitId, string? TargetUnitId, string? PersonnelId, string? PositionId,
    string Notes, string IssuedAt, string RuleVersion, string SnapshotJson,
    string EquipmentId, string ArticleCode, string Nomenclature, string MaterialDetails, string RegistrationNumber, string? SerialNumber,
    string UnitOrService, string ResultingTechnicalState);
