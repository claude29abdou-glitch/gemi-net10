using GEMI.Modules.Identite.Core.Security;
using Xunit;

namespace Identite.Tests;

/// <summary>Les mots de passe importés de l'ancienne base (scrypt de Node.js) doivent rester valables.</summary>
public sealed class ScryptTests
{
    // Valeur produite par Node.js : crypto.scryptSync('Gemi-Test-2026', '0f1e2d3c4b5a69788796a5b4c3d2e1f0', 64).toString('hex')
    private const string NodeHash = "scrypt$0f1e2d3c4b5a69788796a5b4c3d2e1f0$8c9855118aa30a08c04c105c987cbe31cc64f6105c23f9cc7f383d8e68360db61534e3352e4912014c3bb0fbbb807fb553edbac62331dc00122609d3b8d05bf3";

    [Fact]
    public void Verify_accepts_a_hash_produced_by_node() => Assert.True(Scrypt.Verify("Gemi-Test-2026", NodeHash));

    [Fact]
    public void Verify_rejects_a_wrong_password() => Assert.False(Scrypt.Verify("autre-mot-de-passe", NodeHash));

    [Fact]
    public void Hash_then_verify_round_trips()
    {
        var hash = Scrypt.Hash("Nouveau-Mot-2026");
        Assert.StartsWith("scrypt$", hash);
        Assert.True(Scrypt.Verify("Nouveau-Mot-2026", hash));
    }

    [Fact]
    public void Empty_hash_accepts_only_an_empty_password()
    {
        Assert.True(Scrypt.Verify("", ""));
        Assert.False(Scrypt.Verify("x", ""));
    }
}
