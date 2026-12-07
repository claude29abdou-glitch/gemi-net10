using System.Text.Json;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.Logging;

namespace GEMI.Modules.Identite.Core.Audit;

/// <summary>Écriture dans audit_logs (ex-logAudit de lib/db.js). Ne fait jamais échouer l'opération.</summary>
internal sealed class AuditLogWriter(IDbSession db, ICurrentUser currentUser, ILogger<AuditLogWriter> logger) : IAuditLog
{
    private static readonly JsonSerializerOptions Json = new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public async Task WriteAsync(string? userId, string action, string entityType, string? entityId, object? details, string? ipAddress = null)
    {
        try
        {
            var id = $"audit-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}-{Guid.NewGuid().ToString("N")[..5]}";
            var text = details switch
            {
                null => null,
                string s => s,
                _ => JsonSerializer.Serialize(details, Json),
            };
            await db.ExecuteAsync("""
                INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, ip_address)
                VALUES (@id, @userId, @action, @entityType, @entityId, @text, @ip)
                """, new { id, userId, action, entityType, entityId, text, ip = NormalizeIp(ipAddress ?? currentUser.IpAddress) });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Audit log error");
        }
    }

    public static string NormalizeIp(string? value)
    {
        var ip = (value ?? "").Split(',')[0].Trim();
        if (ip.StartsWith("::ffff:", StringComparison.OrdinalIgnoreCase)) ip = ip[7..];
        if (ip.Length == 0 || ip == "::1") return "127.0.0.1";
        return System.Text.RegularExpressions.Regex.IsMatch(ip, "^[0-9a-fA-F:.]{2,45}$") ? ip : "127.0.0.1";
    }
}
