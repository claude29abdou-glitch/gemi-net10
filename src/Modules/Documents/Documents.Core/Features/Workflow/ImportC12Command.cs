using System.Text.Json.Nodes;
using GEMI.Modules.Consommables.Contracts;
using GEMI.Modules.Equipements.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Import;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using static GEMI.SharedKernel.Import.ImportValues;

namespace GEMI.Modules.Documents.Core.Features.Workflow;

/// <summary>
/// Centre d'importation, modèle « C12 » (import_c12 de POST /api/import) : le C12 est créé avec le matériel
/// (N° d'inventaire) et les consommables (code et quantité) du fichier, puis exécuté.
/// </summary>
public sealed record ImportC12Command(
    IReadOnlyList<IReadOnlyDictionary<string, string>> Items, string? DocumentDate, string? RecipientUnitId, string? Notes)
    : ICommand<ImportCenterResult>;

internal sealed class ImportC12Handler(
    IDbSession db, ICurrentUser user, DocumentEngine engine, IOrganisationApi organisation, IEquipementsApi equipment,
    IConsommablesApi consumables) : ICommandHandler<ImportC12Command, ImportCenterResult>
{
    private sealed record Ref(string Id, string? Code, string? Name, string? NameFr, string? NameAr) : IImportMatchable;

    public async Task<ImportCenterResult> HandleAsync(ImportC12Command body, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(Operation.Equipment) && !user.CanPerform(Operation.Documents))
        {
            throw new BusinessRuleException("ليس لديك صلاحية إنشاء سندات C12", 403);
        }
        var items = body.Items ?? [];
        if (items.Count == 0) throw new BusinessRuleException("الملف لا يحتوي على عتاد أو مستهلكات صالحة لسند C12", 400);

        var allUnits = (await organisation.GetUnitsAsync(activeOnly: true, creationOrder: true)).ToList();
        var unitRefs = allUnits.Select(u => new Ref(u.Id, u.Code, u.Name, u.NameFr, u.NameAr)).ToList();
        var activeConsumables = await consumables.GetActiveAsync();

        var firstRow = items[0];
        var docDate = Clean(body.DocumentDate) is { Length: > 0 } date ? date : Field(firstRow, "document_date") is { Length: > 0 } fileDate ? fileDate : Today();
        var recipientRef = ImportFiles.Resolve(Clean(body.RecipientUnitId) is { Length: > 0 } r ? r : Field(firstRow, "recipient_unit"), unitRefs)
            ?? unitRefs.ElementAtOrDefault(1) ?? unitRefs.FirstOrDefault()
            ?? throw new BusinessRuleException("لا توجد وحدات تنظيمية نشطة", 400);
        var recipient = allUnits.First(u => u.Id == recipientRef.Id);
        var movementKind = Field(firstRow, "movement_kind").ToLowerInvariant() == "restitution" ? "restitution" : "distribution";

        // Matériel reconnu par son N° d'inventaire, consommables par leur code (quantités cumulées par article).
        var equipmentLines = new List<MaintenanceEquipmentDto>();
        var consumableQuantities = new List<(ConsumableStockDto Article, decimal Quantity)>();
        foreach (var row in items)
        {
            var inventory = Field(row, "inventory_number", "registration_number").ToUpperInvariant();
            if (inventory.Length > 0 && await equipment.FindByInventoryNumberAsync(inventory) is { } eq) equipmentLines.Add(eq);
            var code = Field(row, "consumable_code", "code");
            var quantity = Math.Max(0, Number(Field(row, "consumable_quantity", "quantity")));
            if (code.Length > 0 && quantity > 0
                && activeConsumables.FirstOrDefault(c => string.Equals(c.Code, code, StringComparison.OrdinalIgnoreCase)) is { } article)
            {
                var index = consumableQuantities.FindIndex(c => c.Article.Id == article.Id);
                if (index < 0) consumableQuantities.Add((article, quantity));
                else consumableQuantities[index] = (article, consumableQuantities[index].Quantity + quantity);
            }
        }
        if (equipmentLines.Count == 0 && consumableQuantities.Count == 0)
        {
            throw new BusinessRuleException("لم يتم العثور على أرقام جرد عتاد أو رموز مستهلكات مطابقة في قاعدة البيانات", 400);
        }

        // Les distributions de consommables seuls ont leur propre série ; un C12 mixte compte comme matériel.
        var docNum = await engine.NextAnnualNumberAsync("C12", DocumentEngine.DocumentYear(docDate), movementKind, consumablesOnly: equipmentLines.Count == 0);
        var docId = NewId("doc");
        var profile = await organisation.GetProfileAsync();
        var recipientName = string.IsNullOrEmpty(recipient.NameAr) ? recipient.Name : recipient.NameAr;
        await db.ExecuteAsync("""
            INSERT INTO accounting_documents (id, type, number, title, status, target_unit_id, notes, issued_at, rule_version)
            VALUES (@docId, 'C12', @docNum, @title, 'Approved', @target, @notes, @docDate, 'C12-IMPORT-1.0')
            """, new
        {
            docId, docNum, title = $"سند C12 مستورد - {recipientName}", target = recipient.Id,
            notes = Clean(body.Notes) is { Length: > 0 } n ? n : Field(firstRow, "notes") is { Length: > 0 } fn ? fn : null, docDate,
        });
        var snapshot = new JsonObject
        {
            ["organization"] = new JsonObject
            {
                ["institution_name"] = profile?.InstitutionName ?? "",
                ["institution_name_fr"] = profile?.InstitutionNameFr ?? "",
                ["institution_acronym_fr"] = string.IsNullOrEmpty(profile?.InstitutionAcronymFr) ? "E.S.G" : profile.InstitutionAcronymFr,
                ["unit_name"] = profile?.UnitName ?? "",
                ["managing_service"] = profile?.ManagingService ?? "",
            },
            ["target_unit"] = new JsonObject
            {
                ["id"] = recipient.Id,
                ["code"] = recipient.Code,
                ["name"] = recipientName,
                ["name_fr"] = string.IsNullOrEmpty(recipient.NameFr) ? recipient.Name : recipient.NameFr,
            },
            ["movement_kind"] = movementKind,
            ["c12_document_date"] = docDate,
        };
        await db.ExecuteAsync("INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@docId, @payload)",
            new { docId, payload = JsonText.Write(snapshot) });

        var order = 1;
        foreach (var eq in equipmentLines)
        {
            await InsertLineAsync(docId, eq.Id, null, order++, eq.Designation, eq.InventoryNumber, 1);
        }
        foreach (var (article, quantity) in consumableQuantities)
        {
            await InsertLineAsync(docId, null, article.Id, order++, article.Designation, article.Code, quantity);
        }

        var doc = await engine.GetDocumentAsync(docId) ?? throw new BusinessRuleException("السند غير موجود", 404);
        await engine.ExecuteC12Async(doc);
        await engine.AuditAsync("IMPORT_C12", docId, new { c12_number = docNum, equipment_count = equipmentLines.Count });

        return new ImportCenterResult(
            $"تم بنجاح إنشاء وتنفيذ سند C12 رقم {docNum} ({equipmentLines.Count} عتاد و {consumableQuantities.Count} مستهلكات)",
            DocumentId: docId, DocumentNumber: docNum);
    }

    private Task InsertLineAsync(string docId, string? equipmentId, string? consumableId, int lineOrder, string? nomenclature,
        string? registrationNumber, decimal quantity) => db.ExecuteAsync("""
        INSERT INTO accounting_document_lines (
          id, document_id, equipment_id, consumable_id, line_order, nomenclature, registration_number,
          quantity_requested, quantity_delivered)
        VALUES (@id, @docId, @equipmentId, @consumableId, @lineOrder, @nomenclature, @registrationNumber, @quantity, @quantity)
        """, new { id = NewId("line"), docId, equipmentId, consumableId, lineOrder, nomenclature, registrationNumber, quantity });
}
