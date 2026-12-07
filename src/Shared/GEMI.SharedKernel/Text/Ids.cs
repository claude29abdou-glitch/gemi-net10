namespace GEMI.SharedKernel.Text;

/// <summary>Identifiants texte au format de l'ancienne base (préfixe-uuid), pour rester compatibles avec les données importées.</summary>
public static class Ids
{
    public static string New(string prefix) => $"{prefix}-{Guid.NewGuid():D}";

    /// <summary>Format "prefix-{timestamp}-{aléa}" utilisé par plusieurs routes de GEMI.</summary>
    public static string NewShort(string prefix) =>
        $"{prefix}-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}-{Guid.NewGuid().ToString("N")[..5]}";
}
