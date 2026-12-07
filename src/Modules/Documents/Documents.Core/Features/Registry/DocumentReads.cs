using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Documents.Core.Features.Registry;

/// <summary>Lectures communes à la liste des documents et aux opérations (getDocumentItems, getC12ReintegrationInfo...).</summary>
internal static class DocumentReads
{
    private sealed class LegacyMovementLine
    {
        public string Id { get; set; } = "";
        public string? EquipmentId { get; set; }
        public string? BeforeState { get; set; }
        public string? AfterState { get; set; }
        public string? RegistrationNumber { get; set; }
        public string? Nomenclature { get; set; }
        public string? Brand { get; set; }
        public string? Model { get; set; }
        public string? SerialNumber { get; set; }
        public string? ArticleCode { get; set; }
    }

    /// <summary>
    /// Lignes d'un document. La marque et le modèle viennent du matériel (ou du composant du lot) pour que la
    /// désignation imprimée les montre : seule l'unité centrale reprend ceux de l'appareil ; un accessoire montre les
    /// siens, sauf la copie exacte faite par les anciens C12.
    /// </summary>
    public static async Task<IReadOnlyList<DocumentItem>> GetItemsAsync(IDbSession db, string documentId)
    {
        var saved = await db.QueryAsync<DocumentItem>("""
            SELECT l.*,
              CASE
                WHEN l.component_id IS NULL THEN NULLIF(LTRIM(RTRIM(e.brand)), '')
                WHEN UPPER(COALESCE(ec.component_type, '')) IN ('SYSTEM_UNIT', 'CENTRAL_UNIT')
                  THEN COALESCE(NULLIF(LTRIM(RTRIM(ec.brand)), ''), NULLIF(LTRIM(RTRIM(e.brand)), ''))
                WHEN COALESCE(LTRIM(RTRIM(ec.brand)), '') = COALESCE(LTRIM(RTRIM(e.brand)), '')
                  AND COALESCE(LTRIM(RTRIM(ec.model)), '') = COALESCE(LTRIM(RTRIM(e.model)), '') THEN NULL
                ELSE NULLIF(LTRIM(RTRIM(ec.brand)), '')
              END AS brand,
              CASE
                WHEN l.component_id IS NULL THEN NULLIF(LTRIM(RTRIM(e.model)), '')
                WHEN UPPER(COALESCE(ec.component_type, '')) IN ('SYSTEM_UNIT', 'CENTRAL_UNIT')
                  THEN COALESCE(NULLIF(LTRIM(RTRIM(ec.model)), ''), NULLIF(LTRIM(RTRIM(e.model)), ''))
                WHEN COALESCE(LTRIM(RTRIM(ec.brand)), '') = COALESCE(LTRIM(RTRIM(e.brand)), '')
                  AND COALESCE(LTRIM(RTRIM(ec.model)), '') = COALESCE(LTRIM(RTRIM(e.model)), '') THEN NULL
                ELSE NULLIF(LTRIM(RTRIM(ec.model)), '')
              END AS model
            FROM accounting_document_lines l
            LEFT JOIN equipment e ON e.id = l.equipment_id
            LEFT JOIN equipment_components ec ON ec.id = l.component_id
            WHERE l.document_id = @documentId
            ORDER BY l.line_order, l.created_at
            """, new { documentId });
        if (saved.Count > 0) return saved;

        // C12 produits avant l'existence des lignes figées : reconstitués depuis les mouvements.
        var legacy = await db.QueryAsync<LegacyMovementLine>("""
            SELECT m.id, m.equipment_id, m.before_state, m.after_state,
                   e.inventory_number AS registration_number, e.designation AS nomenclature, e.brand, e.model, e.serial_number,
                   c.code AS article_code
            FROM accounting_movements m
            JOIN equipment e ON e.id = m.equipment_id
            LEFT JOIN equipment_categories c ON c.id = e.category_id
            WHERE m.document_id = @documentId
            ORDER BY m.occurred_at, m.created_at
            """, new { documentId });
        return legacy.Select(line =>
        {
            var historical = Parse(line.AfterState) ?? Parse(line.BeforeState) ?? new JsonObject();
            string? H(string key) => DocumentSnapshot.Read(historical, key);
            var serial = First(H("serial_number"), line.SerialNumber);
            return new DocumentItem
            {
                Id = line.Id,
                DocumentId = documentId,
                EquipmentId = line.EquipmentId,
                ArticleCode = First(line.ArticleCode, H("category_code")) ?? "",
                Nomenclature = First(H("designation"), line.Nomenclature),
                MaterialDetails = string.Join(" - ", new[] { First(H("brand"), line.Brand), First(H("model"), line.Model), serial }
                    .Where(v => !string.IsNullOrEmpty(v))),
                SerialNumber = serial ?? "",
                RegistrationNumber = First(H("inventory_number"), line.RegistrationNumber),
                Brand = line.Brand,
                Model = line.Model,
                QuantityRequested = 1,
                QuantityDelivered = 1,
                QuantityRemaining = 0,
                QuantityAfter = 1,
            };
        }).ToList();
    }

    private sealed class RelatedDocument
    {
        public string Id { get; set; } = "";
        public string Number { get; set; } = "";
        public string Status { get; set; } = "";
    }

    private sealed class RestitutionAssignment
    {
        public string? DocumentId { get; set; }
        public string Number { get; set; } = "";
        public string Status { get; set; } = "";
    }

    /// <summary>Suivi des C12 de réintégration qui ont repris le matériel d'un C12 de distribution.</summary>
    public static async Task<ReintegrationInfo?> GetReintegrationInfoAsync(
        IDbSession db, string docId, string docNumber, string? docTitle, string? movementKind, string docStatus, IReadOnlyList<DocumentItem> items)
    {
        if (movementKind == "restitution" || DocumentSnapshot.IsRestitutionTitle(docTitle) || docStatus == "Cancelled") return null;
        var eqIds = items.Where(i => !string.IsNullOrEmpty(i.EquipmentId)).Select(i => i.EquipmentId!).Distinct().ToList();
        if (eqIds.Count == 0) return null;

        var related = await db.QueryAsync<RelatedDocument>("""
            SELECT d2.id, d2.number, d2.status
            FROM accounting_documents d2
            LEFT JOIN accounting_document_snapshots s2 ON s2.document_id = d2.id
            WHERE d2.type = 'C12' AND d2.status <> 'Cancelled'
              AND (
                s2.payload_json LIKE CONCAT('%"cloned_from_document_id":"', @docId, '"%')
                OR d2.title LIKE CONCAT('%', @docNumber, '%')
                OR d2.notes LIKE CONCAT('%', @docNumber, '%')
              )
            """, new { docId, docNumber });

        var returned = new HashSet<string>();
        var executing = new List<string>();
        var inProgress = new List<string>();
        foreach (var r in related)
        {
            var lines = await db.QueryAsync<string>("""
                SELECT DISTINCT equipment_id FROM accounting_document_lines
                WHERE document_id = @id AND equipment_id IS NOT NULL
                """, new { id = r.Id });
            foreach (var id in lines.Where(eqIds.Contains)) returned.Add(id);
            (r.Status == "Executed" ? executing : inProgress).Add(r.Number);
        }

        // Restitution enregistrée sous un autre C12 : lecture des affectations du matériel.
        foreach (var eqId in eqIds.Where(id => !returned.Contains(id)))
        {
            var assignment = await db.QueryFirstOrDefaultAsync<RestitutionAssignment>("""
                SELECT ea.document_id, ad.number, ad.status
                FROM equipment_assignments ea
                JOIN accounting_documents ad ON ad.id = ea.document_id
                WHERE ea.equipment_id = @eqId
                  AND ea.assignment_type = 'RESTITUTION'
                  AND ad.status <> 'Cancelled'
                  AND ea.created_at >= (
                    SELECT COALESCE(MIN(created_at), '1970-01-01') FROM equipment_assignments
                    WHERE equipment_id = @eqId AND document_id = @docId) LIMIT 1
                """, new { eqId, docId });
            if (assignment is null) continue;
            returned.Add(eqId);
            if (assignment.Status == "Executed" && !executing.Contains(assignment.Number)) executing.Add(assignment.Number);
        }

        var full = eqIds.All(returned.Contains);
        var partial = !full && returned.Count > 0;
        var isExecuted = executing.Count > 0;
        return new ReintegrationInfo(
            eqIds.Count, returned.Count, full, partial,
            (executing.Count > 0 ? executing : inProgress).Select(FormatDocumentNumber).ToList(),
            full ? (isExecuted ? "fully_reintegrated" : "reintegration_pending_execution") : partial ? "partially_reintegrated" : "active");
    }

    /// <summary>« C12R 01/2026 » / « C12C 01/2026 » s'affichent « C12 01/2026 ».</summary>
    public static string FormatDocumentNumber(string? value) =>
        Regex.Replace((value ?? "").Trim(), @"^C12[RC](?=[\s-])", "C12", RegexOptions.IgnoreCase);

    public static JsonObject? Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            return JsonNode.Parse(json) as JsonObject;
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
    }

    public static string? First(params string?[] values) => values.FirstOrDefault(v => !string.IsNullOrEmpty(v));
}
