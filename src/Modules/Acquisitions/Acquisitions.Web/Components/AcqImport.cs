using GEMI.Modules.Organisation.Contracts;
using GEMI.Modules.Organisation.Contracts.Dtos;
using GEMI.SharedKernel.Import;
using Microsoft.AspNetCore.Components.Forms;

namespace GEMI.Modules.Acquisitions.Web.Components;

/// <summary>Remplissage des fenêtres depuis un fichier Excel ou Word (readFileRows + mapRowFields de lib/import-templates.js).</summary>
public static class AcqImport
{
    /// <summary>Structure comparable par id, code ou nom (matchUnit).</summary>
    public sealed record UnitMatch(string Id, string? Code, string? Name, string? NameFr, string? NameAr) : IImportMatchable
    {
        public static UnitMatch From(UnitDto unit) => new(unit.Id, unit.Code, unit.Name, unit.NameFr, unit.NameAr);
    }

    public static async Task<List<Dictionary<string, string>>> ReadRowsAsync(IBrowserFile file)
    {
        using var buffer = new MemoryStream();
        await using (var stream = file.OpenReadStream(maxAllowedSize: 20 * 1024 * 1024))
        {
            await stream.CopyToAsync(buffer);
        }
        buffer.Position = 0;
        return ImportFiles.ReadRows(buffer, file.Name).Select(ImportFiles.MapRowFields).ToList();
    }

    public static string F(IReadOnlyDictionary<string, string> row, string key) => row.TryGetValue(key, out var v) ? v ?? "" : "";

    /// <summary>Liens de téléchargement des modèles officiels (route /import/template.xlsx|docx).</summary>
    public static string TemplateUrl(string key, string extension, bool isAr) => $"/import/template.{extension}?key={key}&lang={(isAr ? "ar" : "fr")}";
}
