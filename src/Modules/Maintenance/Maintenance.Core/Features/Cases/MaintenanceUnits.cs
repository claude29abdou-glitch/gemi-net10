using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace GEMI.Modules.Maintenance.Core.Features.Cases;

/// <summary>Service de maintenance proposé par défaut (ex-lib/maintenance-unit.js).</summary>
public static partial class MaintenanceUnits
{
    private static string Searchable(MaintenanceUnitOption unit)
    {
        var text = string.Join(' ', new[] { unit.Code, unit.Name, unit.NameFr, unit.NameAr }.Where(s => !string.IsNullOrEmpty(s)))
            .Normalize(NormalizationForm.FormD);
        return new string(text.Where(ch => ch is < '̀' or > 'ͯ').ToArray()).ToLowerInvariant();
    }

    /// <summary>
    /// Le bon de dépôt appartient à l'unité comptable interne chargée de l'informatique : « Division informatique… »
    /// de préférence, puis les replis de l'ancienne version.
    /// </summary>
    public static MaintenanceUnitOption? PreferredInternal(IEnumerable<MaintenanceUnitOption> units)
    {
        var active = units.Where(u => u.IsActive && string.IsNullOrEmpty(u.ArchivedAt)).ToList();
        var internalAccounting = active.Where(u => u.IsAccountingEntity && !string.IsNullOrEmpty(u.ParentId)).ToList();
        bool DivisionInfo(MaintenanceUnitOption u)
        {
            var name = Searchable(u);
            return Division().IsMatch(name) && InformationTechnology().IsMatch(name);
        }
        return internalAccounting.FirstOrDefault(DivisionInfo)
            ?? active.FirstOrDefault(DivisionInfo)
            ?? internalAccounting.FirstOrDefault(u => InformationTechnology().IsMatch(Searchable(u)))
            ?? active.FirstOrDefault(u => MaintenanceWord().IsMatch(Searchable(u)))
            ?? internalAccounting.FirstOrDefault();
    }

    [GeneratedRegex(@"\bdivision\b|\bdiv\.?\b|قسم")]
    private static partial Regex Division();

    [GeneratedRegex(@"informat|\binfo\b|systeme.*information|الاعلام|الإعلام|إعلام|المعلومات")]
    private static partial Regex InformationTechnology();

    [GeneratedRegex("maint|صيان")]
    private static partial Regex MaintenanceWord();
}
