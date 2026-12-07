using System.Security.Cryptography;
using System.Text;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Identite.Core.Security;

/// <summary>
/// Secret de signature des sessions (app_secrets.session_signing). L'empreinte « credentialStamp »
/// = HMAC(secret, password_hash) : changer de mot de passe invalide toutes les sessions ouvertes.
/// </summary>
internal sealed class SessionSecret(IDbSession db)
{
    public async Task<string> GetAsync()
    {
        var stored = await db.ExecuteScalarAsync<string>("SELECT value FROM app_secrets WHERE name = 'session_signing'");
        if (!string.IsNullOrEmpty(stored)) return stored;
        var secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        await db.ExecuteAsync("""
            INSERT OR IGNORE INTO app_secrets (name, value) VALUES ('session_signing', @secret)
            """, new { secret });
        return (await db.ExecuteScalarAsync<string>("SELECT value FROM app_secrets WHERE name = 'session_signing'"))!;
    }

    public async Task<string> CredentialStampAsync(string? passwordHash)
    {
        var secret = await GetAsync();
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
        return Convert.ToBase64String(hmac.ComputeHash(Encoding.UTF8.GetBytes(passwordHash ?? "")))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }
}
