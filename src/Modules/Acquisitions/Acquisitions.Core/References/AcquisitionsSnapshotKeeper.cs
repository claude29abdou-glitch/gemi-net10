using System.Text.Json.Nodes;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Acquisitions.Core.References;

/// <summary>Fige les structures fournisseur / réceptrice des commandes de matériel (fin de freezeDocumentReferences).</summary>
internal sealed class AcquisitionsSnapshotKeeper(IDbSession db) : IReferenceSnapshotKeeper
{
    private sealed record OrderRef(string Id, string? SupplierUnitId, string? ReceivingUnitId, string? UnitSnapshotJson);

    private static readonly System.Text.Json.JsonSerializerOptions Options = new()
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public async Task FreezeAsync(ReferenceSnapshotSource source)
    {
        var orders = await db.QueryAsync<OrderRef>(
            "SELECT id, supplier_unit_id, receiving_unit_id, unit_snapshot_json FROM acquisition_orders WHERE kind = 'equipment'");
        foreach (var order in orders)
        {
            JsonObject snapshot;
            try { snapshot = JsonNode.Parse(string.IsNullOrEmpty(order.UnitSnapshotJson) ? "{}" : order.UnitSnapshotJson) as JsonObject ?? []; }
            catch (System.Text.Json.JsonException) { snapshot = []; }

            if (order.SupplierUnitId is { } s && source.Units.TryGetValue(s, out var supplier))
                snapshot["supplier_unit"] = Merge(supplier, snapshot["supplier_unit"]);
            if (order.ReceivingUnitId is { } r && source.Units.TryGetValue(r, out var receiving))
                snapshot["receiving_unit"] = Merge(receiving, snapshot["receiving_unit"]);
            var payload = snapshot.ToJsonString(Options);
            if (payload != order.UnitSnapshotJson)
            {
                await db.ExecuteAsync("UPDATE acquisition_orders SET unit_snapshot_json = @payload WHERE id = @Id", new { payload, order.Id });
            }
        }
    }

    private static JsonObject Merge(IReadOnlyDictionary<string, object?> current, JsonNode? saved)
    {
        var merged = new JsonObject();
        foreach (var (key, value) in current) merged[key] = value is null ? null : System.Text.Json.JsonSerializer.SerializeToNode(value, value.GetType());
        if (saved is JsonObject savedObject)
        {
            foreach (var (key, value) in savedObject)
            {
                var empty = value is null || (value is JsonValue v && v.TryGetValue<string>(out var text) && text == "");
                if (!empty) merged[key] = value!.DeepClone();
            }
        }
        return merged;
    }
}
