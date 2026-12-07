using System.Text.Json.Nodes;
using GEMI.Modules.Organisation.Contracts.Extensibility;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Documents.Core.References;

/// <summary>Documents comptables liés aux structures et au personnel d'Organisation.</summary>
internal sealed class DocumentsOrganisationProvider(IDbSession db) : IOrganisationReferenceProvider, IReferenceSnapshotKeeper
{
    public async Task<IReadOnlyDictionary<string, int>> CountC12ByPersonAsync()
    {
        var rows = await db.QueryAsync<(string Key, int Count)>("""
            SELECT personnel_id, COUNT(*) FROM accounting_documents
            WHERE personnel_id IS NOT NULL AND type = 'C12' GROUP BY personnel_id
            """);
        return rows.ToDictionary(r => r.Key, r => r.Count);
    }

    public Task<int> CountUnitReferencesAsync(string unitId) =>
        db.QuerySingleAsync<int>("SELECT COUNT(*) FROM accounting_documents WHERE source_unit_id = @unitId OR target_unit_id = @unitId", new { unitId });

    public Task<IReadOnlyList<PersonDocumentDto>> GetPersonDocumentsAsync(string personId) =>
        db.QueryAsync<PersonDocumentDto>("""
            SELECT id, number, type, title, status FROM accounting_documents
            WHERE personnel_id = @personId ORDER BY issued_at DESC, created_at DESC
            """, new { personId });

    public async Task<IReadOnlyDictionary<string, string>> GetDocumentNumbersAsync(IReadOnlyCollection<string> documentIds)
    {
        var rows = await db.QueryAsync<(string Id, string Number)>(
            "SELECT id, number FROM accounting_documents WHERE id IN @documentIds", new { documentIds });
        return rows.ToDictionary(r => r.Id, r => r.Number);
    }

    // ---- Instantanés des documents émis (ex-freezeDocumentReferences) ----

    private sealed record DocumentRef(string Id, string Type, string? SourceUnitId, string? TargetUnitId, string? PersonnelId, string? PayloadJson);

    public async Task FreezeAsync(ReferenceSnapshotSource source)
    {
        var documents = await db.QueryAsync<DocumentRef>("""
            SELECT d.id, d.type, d.source_unit_id, d.target_unit_id, d.personnel_id, s.payload_json
            FROM accounting_documents d
            LEFT JOIN accounting_document_snapshots s ON s.document_id = d.id
            """);
        foreach (var document in documents)
        {
            var snapshot = SnapshotJson.Parse(document.PayloadJson);
            if (document.SourceUnitId is { } src && source.Units.TryGetValue(src, out var sourceUnit))
                snapshot["source_unit"] = SnapshotJson.Merge(sourceUnit, snapshot["source_unit"]);
            if (document.TargetUnitId is { } dst && source.Units.TryGetValue(dst, out var targetUnit))
                snapshot["target_unit"] = SnapshotJson.Merge(targetUnit, snapshot["target_unit"]);
            if (document.PersonnelId is { } pid && source.People.TryGetValue(pid, out var person))
            {
                snapshot["personnel"] = SnapshotJson.Merge(person, snapshot["personnel"]);
                if (document.Type == "C12") snapshot["beneficiary_personnel"] = SnapshotJson.Merge(person, snapshot["beneficiary_personnel"]);
            }
            var payload = snapshot.ToJsonString(SnapshotJson.Options);
            if (payload == document.PayloadJson) continue;
            await db.ExecuteAsync("""
                UPDATE accounting_document_snapshots SET payload_json = @payload WHERE document_id = @Id;
                IF @@ROWCOUNT = 0 INSERT INTO accounting_document_snapshots (document_id, payload_json) VALUES (@Id, @payload);
                """, new { document.Id, payload });
        }
    }
}

/// <summary>Fusion « les valeurs déjà figées l'emportent » de mergeSavedValues (lib/document-history.js).</summary>
public static class SnapshotJson
{
    public static readonly System.Text.Json.JsonSerializerOptions Options = new()
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static JsonObject Parse(string? json)
    {
        try
        {
            return json is null ? [] : JsonNode.Parse(json) as JsonObject ?? [];
        }
        catch (System.Text.Json.JsonException)
        {
            return [];
        }
    }

    public static JsonObject Merge(IReadOnlyDictionary<string, object?> current, JsonNode? saved)
    {
        var merged = new JsonObject();
        foreach (var (key, value) in current)
        {
            merged[key] = value is null ? null : System.Text.Json.JsonSerializer.SerializeToNode(value, value.GetType());
        }
        if (saved is JsonObject savedObject)
        {
            foreach (var (key, value) in savedObject)
            {
                var empty = value is null || (value is JsonValue v && v.TryGetValue<string>(out var s) && s == "");
                if (!empty) merged[key] = value!.DeepClone();
            }
        }
        return merged;
    }
}
