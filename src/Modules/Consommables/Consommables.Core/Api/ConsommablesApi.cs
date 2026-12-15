using GEMI.Modules.Consommables.Contracts;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Consommables.Core.Api;

internal sealed partial class ConsommablesApi(IDbSession db) : IConsommablesApi
{
    private const string SelectColumns = """
        SELECT c.id, c.code, c.designation, c.unit_of_measure, c.stock_quantity,
               cat.code AS category_code, cat.name_fr AS category_name_fr, cat.name_ar AS category_name_ar
        FROM consumables c
        LEFT JOIN consumable_categories cat ON cat.id = c.category_id
        """;

    public async Task<IReadOnlyList<ConsumableStockDto>> GetActiveAsync() =>
        (await db.QueryAsync<ConsumableStockDto>($"{SelectColumns} WHERE c.is_active = 1 ORDER BY c.designation, c.code")).ToList();

    public Task<ConsumableStockDto?> GetAsync(string id) =>
        db.QueryFirstOrDefaultAsync<ConsumableStockDto>($"{SelectColumns} WHERE c.id = @id", new { id });

    public async Task<bool> TryDistributeAsync(ConsumableDistribution d)
    {
        var changed = await db.ExecuteAsync("""
            UPDATE consumables
            SET stock_quantity = stock_quantity - @Quantity, updated_at = CURRENT_TIMESTAMP
            WHERE id = @ConsumableId AND stock_quantity >= @Quantity
            """, d);
        if (changed != 1) return false;
        await db.ExecuteAsync("""
            INSERT INTO consumable_movements (
              id, consumable_id, document_id, movement_type, quantity, personnel_id, organizational_unit_id,
              reference_number, occurred_at, notes, actor_user_id)
            VALUES (@id, @ConsumableId, @DocumentId, 'DISTRIBUTION', @negative, @PersonnelId, @UnitId,
              @ReferenceNumber, @occurredAt, @Notes, @ActorUserId)
            """, new
        {
            id = $"mov-cons-{Guid.NewGuid()}",
            d.ConsumableId, d.DocumentId, negative = -d.Quantity, d.PersonnelId, d.UnitId, d.ReferenceNumber,
            // occurred_at est une chaîne ISO, comme new Date().toISOString() côté Node.
            occurredAt = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
            d.Notes, d.ActorUserId,
        });
        return true;
    }

    private const string CatalogColumns = """
        SELECT c.id, c.code, c.designation, c.unit_of_measure, c.stock_quantity, c.category_id,
               cat.code AS category_code, cat.name_fr AS category_name_fr, cat.name_ar AS category_name_ar,
               c.metadata_json
        """;

    private const string OutstandingSql = """
        (SELECT CASE WHEN -COALESCE(SUM(m.quantity), 0) > 0 THEN -COALESCE(SUM(m.quantity), 0) ELSE 0 END
         FROM consumable_movements m WHERE m.consumable_id = c.id AND m.personnel_id = @personnelId)
        """;

    public async Task<IReadOnlyList<ConsumableCatalogItem>> GetCatalogAsync(string? personnelId = null)
    {
        var outstanding = string.IsNullOrEmpty(personnelId) ? "0.0" : OutstandingSql;
        return (await db.QueryAsync<ConsumableCatalogItem>($"""
            {CatalogColumns}, {outstanding} AS outstanding_quantity
            FROM consumables c
            LEFT JOIN consumable_categories cat ON cat.id = c.category_id
            WHERE c.is_active = 1
            ORDER BY c.designation, c.code
            """, new { personnelId })).ToList();
    }

    public Task<ConsumableCatalogItem?> GetActiveItemAsync(string id) => db.QueryFirstOrDefaultAsync<ConsumableCatalogItem>($"""
        {CatalogColumns}, 0.0 AS outstanding_quantity
        FROM consumables c
        LEFT JOIN consumable_categories cat ON cat.id = c.category_id
        WHERE c.id = @id AND c.is_active = 1
        """, new { id });

    public async Task<decimal> GetOutstandingAsync(string consumableId, string personnelId)
    {
        var total = await db.ExecuteScalarAsync<decimal?>("""
            SELECT SUM(quantity) FROM consumable_movements WHERE consumable_id = @consumableId AND personnel_id = @personnelId
            """, new { consumableId, personnelId }) ?? 0;
        return Math.Max(0, -total);
    }

    public async Task ReintegrateAsync(ConsumableDistribution d)
    {
        await db.ExecuteAsync("""
            UPDATE consumables SET stock_quantity = stock_quantity + @Quantity, updated_at = CURRENT_TIMESTAMP
            WHERE id = @ConsumableId
            """, d);
        await db.ExecuteAsync("""
            INSERT INTO consumable_movements (
              id, consumable_id, document_id, movement_type, quantity, personnel_id, organizational_unit_id,
              reference_number, occurred_at, notes, actor_user_id)
            VALUES (@id, @ConsumableId, @DocumentId, 'REINTEGRATION', @Quantity, @PersonnelId, @UnitId,
              @ReferenceNumber, @occurredAt, @Notes, @ActorUserId)
            """, new
        {
            id = $"cons-movement-{Guid.NewGuid()}",
            d.ConsumableId, d.DocumentId, d.Quantity, d.PersonnelId, d.UnitId, d.ReferenceNumber,
            occurredAt = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
            d.Notes, d.ActorUserId,
        });
    }

    public async Task ReassignAsync(ConsumableDistribution d, string fromPersonnelId)
    {
        var occurredAt = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'");
        foreach (var (type, quantity, personnelId) in new[] { ("REASSIGNMENT_OUT", d.Quantity, fromPersonnelId), ("REASSIGNMENT_IN", -d.Quantity, d.PersonnelId) })
        {
            await db.ExecuteAsync("""
                INSERT INTO consumable_movements (
                  id, consumable_id, document_id, movement_type, quantity, personnel_id, organizational_unit_id,
                  reference_number, occurred_at, notes, actor_user_id)
                VALUES (@id, @ConsumableId, @DocumentId, @type, @quantity, @personnelId, @UnitId,
                  @ReferenceNumber, @occurredAt, @Notes, @ActorUserId)
                """, new
            {
                id = $"cons-movement-{Guid.NewGuid()}",
                d.ConsumableId, d.DocumentId, type, quantity, personnelId, d.UnitId, d.ReferenceNumber, occurredAt, d.Notes, d.ActorUserId,
            });
        }
    }

    public async Task RevertDocumentAsync(string documentId, IReadOnlyList<ConsumableQuantity> lines, bool restitution)
    {
        foreach (var line in lines.Where(l => l.Quantity > 0))
        {
            await db.ExecuteAsync(restitution
                ? """
                  UPDATE consumables
                  SET stock_quantity = CASE WHEN stock_quantity - @Quantity > 0 THEN stock_quantity - @Quantity ELSE 0 END,
                      updated_at = CURRENT_TIMESTAMP
                  WHERE id = @ConsumableId
                  """
                : "UPDATE consumables SET stock_quantity = stock_quantity + @Quantity, updated_at = CURRENT_TIMESTAMP WHERE id = @ConsumableId",
                line);
        }
        await db.ExecuteAsync("DELETE FROM consumable_movements WHERE document_id = @documentId", new { documentId });
    }

    public async Task<IReadOnlyList<ConsumableQuantity>> GetAcquisitionEntriesAsync(string documentId) =>
        (await db.QueryAsync<(string ConsumableId, decimal Quantity)>("""
            SELECT consumable_id, SUM(quantity) FROM consumable_movements
            WHERE document_id = @documentId AND movement_type = 'ACQUISITION'
            GROUP BY consumable_id
            """, new { documentId })).Select(x => new ConsumableQuantity(x.ConsumableId, x.Quantity)).ToList();

    public async Task RemoveStockAsync(IReadOnlyList<ConsumableQuantity> quantities)
    {
        foreach (var q in quantities)
        {
            await db.ExecuteAsync(
                "UPDATE consumables SET stock_quantity = stock_quantity - @Quantity, updated_at = CURRENT_TIMESTAMP WHERE id = @ConsumableId", q);
        }
    }
}
