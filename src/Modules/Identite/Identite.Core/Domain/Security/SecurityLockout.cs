namespace GEMI.Modules.Identite.Core.Domain;

/// <summary>Table identite.security_lockouts (reprise de la table SQLite « security_lockouts » de GEMI).</summary>
public class SecurityLockout
{
    public string Scope { get; set; } = "";
    public string UserId { get; set; } = "";
    public int Failures { get; set; }
    public long LockedUntil { get; set; }
    public DateTime UpdatedAt { get; set; }
}
