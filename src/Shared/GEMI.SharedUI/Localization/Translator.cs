using System.Reflection;
using System.Text.Json;

namespace GEMI.SharedUI.Localization;

/// <summary>Dictionnaire FR/AR repris tel quel de lib/translations.js (ressource incorporée).</summary>
public sealed class Translator
{
    private readonly Dictionary<string, Dictionary<string, string>> _languages;

    public Translator()
    {
        using var stream = typeof(Translator).Assembly.GetManifestResourceStream("GEMI.translations.json")
            ?? throw new InvalidOperationException("Ressource translations.json introuvable.");
        _languages = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(stream)!;
    }

    public string T(string language, string key, IReadOnlyDictionary<string, object?>? variables = null)
    {
        var template = (_languages.TryGetValue(language, out var lang) && lang.TryGetValue(key, out var value))
            ? value
            : (_languages["fr"].TryGetValue(key, out var fr) ? fr : key);
        if (variables is null) return template;
        foreach (var (name, val) in variables)
        {
            template = template.Replace("{" + name + "}", Convert.ToString(val, System.Globalization.CultureInfo.InvariantCulture));
        }
        return template;
    }
}
