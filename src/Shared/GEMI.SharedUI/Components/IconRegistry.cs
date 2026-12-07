using System.Text.Json;

namespace GEMI.SharedUI.Components;

/// <summary>Icônes Lucide (mêmes tracés que lucide-react), servies sans CDN.</summary>
public static class IconRegistry
{
    private static readonly Dictionary<string, string> Icons = Load();

    private static Dictionary<string, string> Load()
    {
        using var stream = typeof(IconRegistry).Assembly.GetManifestResourceStream("GEMI.icons.json")!;
        return JsonSerializer.Deserialize<Dictionary<string, string>>(stream)!;
    }

    public static string Svg(string name, string? cssClass = null, string? extraAttributes = null)
    {
        var body = Icons.TryGetValue(name, out var svg) ? svg : Icons.GetValueOrDefault("Circle", "");
        var kebab = System.Text.RegularExpressions.Regex.Replace(name, "([a-z0-9])([A-Z])", "$1-$2").ToLowerInvariant();
        return $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" " +
               $"stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" " +
               $"class=\"lucide lucide-{kebab} {cssClass}\" aria-hidden=\"true\" {extraAttributes}>{body}</svg>";
    }
}
