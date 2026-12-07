using Microsoft.AspNetCore.Http;

namespace GEMI.SharedUI.Localization;

/// <summary>
/// Langue de l'interface (fr / ar). L'ancienne version la gardait dans localStorage ; elle est ici dans
/// le cookie « gemi_language » pour que les vues MVC et les composants Blazor la connaissent dès le rendu.
/// Sans cookie, la langue par défaut de l'organisation (organization_profile.language_code) s'applique.
/// </summary>
public sealed class LanguageState(Translator translator)
{
    public const string CookieName = "gemi_language";

    public string Language { get; private set; } = "fr";

    public bool IsAr => Language == "ar";

    public string Direction => IsAr ? "rtl" : "ltr";

    public void Set(string? language) => Language = language == "ar" ? "ar" : "fr";

    public void InitializeFrom(HttpContext? context, string? organizationDefault = null)
    {
        var cookie = context?.Request.Cookies[CookieName];
        Set(cookie is "ar" or "fr" ? cookie : organizationDefault);
    }

    /// <summary>Clé de lib/translations.js.</summary>
    public string T(string key) => translator.T(Language, key);

    public string T(string key, object variables) =>
        translator.T(Language, key, variables.GetType().GetProperties().ToDictionary(p => p.Name, p => p.GetValue(variables)));

    /// <summary>Équivalent de l'idiome « isAr ? ar : fr » omniprésent dans les pages React.</summary>
    public string Tr(string fr, string ar) => IsAr ? ar : fr;
}
