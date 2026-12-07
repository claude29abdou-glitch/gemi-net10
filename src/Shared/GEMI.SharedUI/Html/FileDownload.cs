using Microsoft.JSInterop;

namespace GEMI.SharedUI.Html;

/// <summary>
/// Téléchargement d'un fichier produit dans un composant Blazor (ex-downloadExcel / Blob + lien côté navigateur) :
/// les octets sont transmis par flux au navigateur, qui les enregistre sous le nom indiqué.
/// </summary>
public static class FileDownload
{
    public static async Task SaveAsync(this IJSRuntime js, byte[] content, string fileName, string mime)
    {
        using var stream = new MemoryStream(content);
        using var reference = new DotNetStreamReference(stream);
        await js.InvokeVoidAsync("gemi.saveStream", fileName, mime, reference);
    }
}
