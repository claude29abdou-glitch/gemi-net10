using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.Modules.Documents.Contracts;
using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Catalog;
using GEMI.SharedKernel.Json;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;

namespace GEMI.Modules.Acquisitions.Core.Features.Orders;

/// <summary>Ordre d'acquisition tel qu'il est enregistré (requireOrder).</summary>
internal sealed class OrderRecord
{
    public string Id { get; set; } = "";
    public string Kind { get; set; } = "";
    public string ReferenceNumber { get; set; } = "";
    public string? ReferenceDate { get; set; }
    public string? PlanYear { get; set; }
    public bool IsOutOfPlan { get; set; }
    public string? SupplierUnitId { get; set; }
    public string? ReceivingUnitId { get; set; }
    public string Status { get; set; } = "";
    public string? C11DocumentId { get; set; }
    public string? Notes { get; set; }
    public string? UnitSnapshotJson { get; set; }
    public bool LinkedExistingStock { get; set; }
}

internal sealed class OrderLineRecord
{
    public string Id { get; set; } = "";
    public int LineOrder { get; set; }
    public string Designation { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal QuantityReceived { get; set; }
}

/// <summary>Ligne nettoyée (cleanOrderLines).</summary>
internal sealed record CleanLine(string? Id, string Designation, int Quantity);

/// <summary>Règles et utilitaires partagés par les actions de app/api/acquisitions/route.js.</summary>
internal static partial class AcquisitionSupport
{
    public const string C11OperationLabel = "تحصيل - إستلام";

    public static string Clean(string? value) => (value ?? "").Trim();

    public static string? NullIfEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    public static string Today() => DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    public static bool IsIsoDate(string value) => IsoDate().IsMatch(value);

    public static int DocumentYear(string? date)
    {
        var match = YearPrefix().Match(Clean(date));
        return match.Success ? int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture) : DateTime.Today.Year;
    }

    public static DateTime ParseDate(string? date) =>
        DateTime.TryParse(date, CultureInfo.InvariantCulture, DateTimeStyles.None, out var value) ? value : DateTime.Today;

    public static decimal Round2(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

    /// <summary>Droit d'écriture de l'action : consommables pour les bons de commande, matériel sinon.</summary>
    public static void Demand(ICurrentUser user, Operation operation)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        if (!user.CanPerform(operation)) throw new BusinessRuleException("ليس لديك صلاحية تنفيذ هذه العملية", 403);
    }

    /// <summary>cleanOrderLines : désignation renseignée et quantité entière positive.</summary>
    public static List<CleanLine> CleanLines(IEnumerable<ExpectedLineForm>? lines) =>
        (lines ?? Enumerable.Empty<ExpectedLineForm>()).Select(l => new CleanLine(NullIfEmpty(l.Id), Clean(l.Designation), (int)Math.Max(0, Math.Floor(l.Quantity))))
            .Where(l => l.Designation.Length > 0 && l.Quantity > 0)
            .ToList();

    public static async Task<OrderRecord> RequireOrderAsync(IDbSession db, string? id, string? kind)
    {
        var order = await db.QueryFirstOrDefaultAsync<OrderRecord>("""
            SELECT id, kind, reference_number, reference_date, plan_year, is_out_of_plan, supplier_unit_id, receiving_unit_id,
                   status, c11_document_id, notes, unit_snapshot_json, linked_existing_stock
            FROM acquisition_orders WHERE id = @id
            """, new { id = Clean(id) });
        if (order is null || (kind is not null && order.Kind != kind)) throw new BusinessRuleException("ملف التحقيق غير موجود", 404);
        return order;
    }

    public static Task<IReadOnlyList<OrderLineRecord>> LinesAsync(IDbSession db, string orderId) => db.QueryAsync<OrderLineRecord>(
        "SELECT id, line_order, designation, quantity, quantity_received FROM acquisition_order_lines WHERE order_id = @orderId ORDER BY line_order",
        new { orderId });

    /// <summary>unitLabel : identité de la structure figée dans les documents.</summary>
    public static JsonObject? UnitLabel(UnitDto? unit) => unit is null ? null : new JsonObject
    {
        ["id"] = unit.Id,
        ["code"] = unit.Code,
        ["name"] = First(unit.NameAr, unit.Name),
        ["name_ar"] = First(unit.NameAr, unit.Name),
        ["name_fr"] = First(unit.NameFr, unit.Name),
    };

    public static string OrderUnitSnapshot(UnitDto? supplier, UnitDto? receiving) => JsonText.Write(new JsonObject
    {
        ["supplier_unit"] = UnitLabel(supplier),
        ["receiving_unit"] = UnitLabel(receiving),
    });

    /// <summary>isMovementParty : ESG ou structure externe principale (active, sans parent).</summary>
    public static bool IsMovementParty(UnitDto? unit) => unit is not null && unit.IsActive && string.IsNullOrEmpty(unit.ParentId);

    public static async Task<JsonObject> SnapshotAsync(IDocumentsApi documents, string documentId) =>
        EquipmentCatalog.ParseJsonObject(await documents.GetSnapshotJsonAsync(documentId));

    public static Task SaveSnapshotAsync(IDocumentsApi documents, string documentId, JsonObject snapshot) =>
        documents.SaveSnapshotJsonAsync(documentId, JsonText.Write(snapshot));

    public static JsonArray ExpectedLines(IEnumerable<OrderLineRecord> lines, bool delivered = true) =>
        new(lines.Select(line => (JsonNode)new JsonObject
        {
            ["line_id"] = line.Id,
            ["designation"] = line.Designation,
            ["quantity"] = line.Quantity,
            ["quantity_delivered"] = delivered ? line.QuantityReceived : 0,
        }).ToArray());

    /// <summary>updateExpectedEquipmentLines : lignes attendues de l'O.M (et du C11), sans descendre sous le déjà reçu.</summary>
    public static async Task UpdateExpectedLinesAsync(IDbSession db, IDocumentsApi documents, OrderRecord order, IReadOnlyList<CleanLine> lines)
    {
        if (lines.Count == 0) throw new BusinessRuleException("Ajoutez au moins un article à l’O.M", 400);
        var saved = await LinesAsync(db, order.Id);
        var byId = saved.ToDictionary(l => l.Id);
        var kept = new HashSet<string>();
        for (var index = 0; index < lines.Count; index++)
        {
            var line = lines[index];
            var previous = line.Id is null ? null : byId.GetValueOrDefault(line.Id);
            if (line.Id is not null && previous is null) throw new BusinessRuleException("Une ligne de l’O.M a changé sur le serveur", 409);
            if (previous is not null && line.Quantity < previous.QuantityReceived)
            {
                throw new BusinessRuleException(
                    $"La quantité de « {previous.Designation} » ne peut être inférieure à la quantité déjà reçue", 409);
            }
            if (previous is not null)
            {
                kept.Add(previous.Id);
                await db.ExecuteAsync(
                    "UPDATE acquisition_order_lines SET line_order = @lineOrder, designation = @designation, quantity = @quantity WHERE id = @id",
                    new { lineOrder = index + 1, designation = line.Designation, quantity = line.Quantity, id = previous.Id });
            }
            else
            {
                await InsertLineAsync(db, order.Id, index + 1, line.Designation, line.Quantity);
            }
        }
        foreach (var line in saved.Where(l => !kept.Contains(l.Id)))
        {
            if (line.QuantityReceived > 0)
            {
                throw new BusinessRuleException($"L’article « {line.Designation} » a déjà été reçu et ne peut être retiré ici", 409);
            }
            await db.ExecuteAsync("DELETE FROM acquisition_order_lines WHERE id = @id", new { id = line.Id });
        }
        var refreshed = await LinesAsync(db, order.Id);
        if (!string.IsNullOrEmpty(order.C11DocumentId))
        {
            var snapshot = await SnapshotAsync(documents, order.C11DocumentId);
            snapshot["c11_expected_lines"] = ExpectedLines(refreshed);
            await SaveSnapshotAsync(documents, order.C11DocumentId, snapshot);
        }
        if (order.Status is "Received" or "PartiallyReceived")
        {
            var fullyReceived = refreshed.All(l => l.QuantityReceived >= l.Quantity);
            await db.ExecuteAsync("UPDATE acquisition_orders SET status = @status WHERE id = @id",
                new { status = fullyReceived ? "Received" : "PartiallyReceived", id = order.Id });
        }
    }

    public static Task InsertLineAsync(IDbSession db, string orderId, int lineOrder, string designation, decimal quantity) => db.ExecuteAsync("""
        INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity)
        VALUES (@id, @orderId, @lineOrder, @designation, @quantity)
        """, new { id = $"acql-{Guid.NewGuid()}", orderId, lineOrder, designation, quantity });

    public static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}$")]
    private static partial Regex IsoDate();

    [GeneratedRegex(@"^(\d{4})-")]
    private static partial Regex YearPrefix();
}
