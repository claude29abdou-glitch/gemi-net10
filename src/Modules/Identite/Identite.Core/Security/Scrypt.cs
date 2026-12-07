using System.Buffers.Binary;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;

namespace GEMI.Modules.Identite.Core.Security;

/// <summary>
/// scrypt (RFC 7914) avec les paramètres par défaut de Node.js (N=16384, r=8, p=1, 64 octets).
/// Format stocké : « scrypt$&lt;sel hex&gt;$&lt;hash hex&gt; », identique à lib/auth.js : les mots de passe
/// des comptes importés depuis l'ancienne base restent valables.
/// </summary>
internal static class Scrypt
{
    private const int N = 16384;
    private const int R = 8;
    private const int P = 1;
    private const int KeyLength = 64;

    public static string Hash(string password)
    {
        if (string.IsNullOrEmpty(password)) return "";
        var salt = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        var hash = DeriveKey(Encoding.UTF8.GetBytes(password), Encoding.UTF8.GetBytes(salt));
        return $"scrypt${salt}${Convert.ToHexString(hash).ToLowerInvariant()}";
    }

    public static bool Verify(string? password, string? storedHash)
    {
        // Compte sans mot de passe (admin initial) : seul un mot de passe vide est accepté.
        if (string.IsNullOrEmpty(storedHash)) return string.IsNullOrWhiteSpace(password);
        try
        {
            var parts = storedHash.Split('$');
            if (parts.Length != 3 || parts[0] != "scrypt" || parts[1].Length == 0 || parts[2].Length == 0) return false;
            var stored = Convert.FromHexString(parts[2]);
            var candidate = DeriveKey(Encoding.UTF8.GetBytes(password ?? ""), Encoding.UTF8.GetBytes(parts[1]));
            return stored.Length == candidate.Length && CryptographicOperations.FixedTimeEquals(stored, candidate);
        }
        catch
        {
            return false;
        }
    }

    public static byte[] DeriveKey(byte[] password, byte[] salt)
    {
        var blockSize = 128 * R;
        var b = Rfc2898DeriveBytes.Pbkdf2(password, salt, 1, HashAlgorithmName.SHA256, P * blockSize);
        var xy = new uint[64 * R];
        var v = new uint[32 * R * N];
        for (var i = 0; i < P; i++)
        {
            RoMix(b, i * blockSize, v, xy);
        }
        return Rfc2898DeriveBytes.Pbkdf2(password, b, 1, HashAlgorithmName.SHA256, KeyLength);
    }

    private static void RoMix(byte[] b, int offset, uint[] v, uint[] xy)
    {
        var words = 32 * R;
        var x = new uint[words];
        for (var k = 0; k < words; k++)
        {
            x[k] = BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(offset + k * 4, 4));
        }
        for (var i = 0; i < N; i++)
        {
            Array.Copy(x, 0, v, i * words, words);
            BlockMix(x, xy);
        }
        for (var i = 0; i < N; i++)
        {
            var j = (int)(x[(2 * R - 1) * 16] & (N - 1));
            for (var k = 0; k < words; k++)
            {
                x[k] ^= v[j * words + k];
            }
            BlockMix(x, xy);
        }
        for (var k = 0; k < words; k++)
        {
            BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(offset + k * 4, 4), x[k]);
        }
    }

    private static void BlockMix(uint[] b, uint[] y)
    {
        Span<uint> x = stackalloc uint[16];
        b.AsSpan((2 * R - 1) * 16, 16).CopyTo(x);
        for (var i = 0; i < 2 * R; i++)
        {
            for (var k = 0; k < 16; k++)
            {
                x[k] ^= b[i * 16 + k];
            }
            Salsa208(x);
            // Blocs pairs dans la première moitié, impairs dans la seconde.
            var dest = (i / 2 + (i % 2) * R) * 16;
            x.CopyTo(y.AsSpan(dest, 16));
        }
        Array.Copy(y, b, 32 * R);
    }

    private static void Salsa208(Span<uint> b)
    {
        Span<uint> x = stackalloc uint[16];
        b.CopyTo(x);
        for (var i = 0; i < 8; i += 2)
        {
            x[4] ^= BitOperations.RotateLeft(x[0] + x[12], 7); x[8] ^= BitOperations.RotateLeft(x[4] + x[0], 9);
            x[12] ^= BitOperations.RotateLeft(x[8] + x[4], 13); x[0] ^= BitOperations.RotateLeft(x[12] + x[8], 18);
            x[9] ^= BitOperations.RotateLeft(x[5] + x[1], 7); x[13] ^= BitOperations.RotateLeft(x[9] + x[5], 9);
            x[1] ^= BitOperations.RotateLeft(x[13] + x[9], 13); x[5] ^= BitOperations.RotateLeft(x[1] + x[13], 18);
            x[14] ^= BitOperations.RotateLeft(x[10] + x[6], 7); x[2] ^= BitOperations.RotateLeft(x[14] + x[10], 9);
            x[6] ^= BitOperations.RotateLeft(x[2] + x[14], 13); x[10] ^= BitOperations.RotateLeft(x[6] + x[2], 18);
            x[3] ^= BitOperations.RotateLeft(x[15] + x[11], 7); x[7] ^= BitOperations.RotateLeft(x[3] + x[15], 9);
            x[11] ^= BitOperations.RotateLeft(x[7] + x[3], 13); x[15] ^= BitOperations.RotateLeft(x[11] + x[7], 18);
            x[1] ^= BitOperations.RotateLeft(x[0] + x[3], 7); x[2] ^= BitOperations.RotateLeft(x[1] + x[0], 9);
            x[3] ^= BitOperations.RotateLeft(x[2] + x[1], 13); x[0] ^= BitOperations.RotateLeft(x[3] + x[2], 18);
            x[6] ^= BitOperations.RotateLeft(x[5] + x[4], 7); x[7] ^= BitOperations.RotateLeft(x[6] + x[5], 9);
            x[4] ^= BitOperations.RotateLeft(x[7] + x[6], 13); x[5] ^= BitOperations.RotateLeft(x[4] + x[7], 18);
            x[11] ^= BitOperations.RotateLeft(x[10] + x[9], 7); x[8] ^= BitOperations.RotateLeft(x[11] + x[10], 9);
            x[9] ^= BitOperations.RotateLeft(x[8] + x[11], 13); x[10] ^= BitOperations.RotateLeft(x[9] + x[8], 18);
            x[12] ^= BitOperations.RotateLeft(x[15] + x[14], 7); x[13] ^= BitOperations.RotateLeft(x[12] + x[15], 9);
            x[14] ^= BitOperations.RotateLeft(x[13] + x[12], 13); x[15] ^= BitOperations.RotateLeft(x[14] + x[13], 18);
        }
        for (var i = 0; i < 16; i++)
        {
            b[i] += x[i];
        }
    }
}
