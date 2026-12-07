namespace GEMI.SharedKernel.Security;

/// <summary>Journal d'audit (table identite.audit_logs). Implémenté par le module Identite.</summary>
public interface IAuditLog
{
    /// <param name="details">Texte ou objet sérialisé en JSON, comme logAudit() de l'ancienne version.</param>
    Task WriteAsync(string? userId, string action, string entityType, string? entityId, object? details, string? ipAddress = null);
}
