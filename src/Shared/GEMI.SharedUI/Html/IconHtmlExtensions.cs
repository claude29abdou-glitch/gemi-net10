using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Html;
using Microsoft.AspNetCore.Mvc.Rendering;

namespace GEMI.SharedUI.Html;

public static class IconHtmlExtensions
{
    /// <summary>Icône Lucide dans une vue MVC : @Html.Icon("Monitor", "h-4 w-4").</summary>
    public static IHtmlContent Icon(this IHtmlHelper html, string name, string? cssClass = null) =>
        new HtmlString(IconRegistry.Svg(name, cssClass));
}
