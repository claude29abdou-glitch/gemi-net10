using System.Text.RegularExpressions;
using GEMI.Modules.Equipements.Core.Features.Registry;
using GEMI.Modules.Organisation.Contracts;
using GEMI.SharedKernel.Application;

namespace GEMI.Modules.Equipements.Core.Features.Entry;

/// <summary>Structures proposées par défaut dans la fenêtre C11 (supplierUnit / beneficiaryUnit de C11BatchModal.jsx).</summary>
public sealed record C11Defaults(string SupplierUnitId, string BeneficiaryUnitId);

public sealed record GetC11DefaultsQuery(IReadOnlyList<UnitOption> Units) : IQuery<C11Defaults>;

internal sealed partial class GetC11DefaultsHandler(IOrganisationApi organisation) : IQueryHandler<GetC11DefaultsQuery, C11Defaults>
{
    public async Task<C11Defaults> HandleAsync(GetC11DefaultsQuery query, CancellationToken cancellationToken = default)
    {
        var units = query.Units;
        var profile = await organisation.GetProfileAsync();
        var supplier = SupplierUnit(units);
        var names = new[] { profile?.InstitutionName, profile?.InstitutionNameAr, profile?.UnitName, profile?.UnitNameAr }
            .Select(Normalized).Where(n => n.Length > 0).ToList();
        var others = units.Where(u => u.Id != supplier?.Id).ToList();
        var beneficiary = others.FirstOrDefault(u => names.Any(n => Normalized(u.Name).Contains(n) || n.Contains(Normalized(u.Name))))
            ?? others.FirstOrDefault(u => Normalized(u.Code) == "esg-hq")
            ?? others.FirstOrDefault(u => string.IsNullOrEmpty(u.ParentId))
            ?? others.FirstOrDefault()
            ?? units.FirstOrDefault();
        return new C11Defaults(supplier?.Id ?? "", beneficiary?.Id ?? "");
    }

    private static UnitOption? SupplierUnit(IReadOnlyList<UnitOption> units) =>
        units.FirstOrDefault(u => Normalized(u.Code) == "dcnsi")
        ?? units.FirstOrDefault(u => Normalized($"{u.Code} {u.Name}").Contains("dcnsi"))
        ?? units.FirstOrDefault(u => SupplierHint().IsMatch($"{u.Code} {u.Name}"))
        ?? units.FirstOrDefault(u => u.IsAccountingEntity)
        ?? units.FirstOrDefault();

    private static string Normalized(string? value) => (value ?? "").Trim().ToLower(System.Globalization.CultureInfo.GetCultureInfo("fr"));

    [GeneratedRegex("ممون|خارجية|externe|supplier", RegexOptions.IgnoreCase)]
    private static partial Regex SupplierHint();
}
