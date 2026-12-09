using GEMI.Modules.Maintenance.Core.Features.Cases;
using GEMI.Modules.Maintenance.Web.Components;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>Retours utilisateur : bons de dépôt et d'enlèvement avec les deux logos et les titres des structures en arabe.</summary>
public sealed class MaintenanceVoucherTests
{
    [Fact]
    public void Deposit_and_pickup_vouchers_show_both_logos_arabic_titles_and_the_maintenance_office()
    {
        var row = new MaintenanceCaseRow
        {
            DepositNumber = "D-01/2026", DepositedAt = "2026-12-09", PickupNumber = "E-01/2026", PickupAt = "2026-12-10",
            Designation = "Imprimante", SerialNumber = "SN-1",
        };
        foreach (var html in new[] { MaintenanceVouchers.BonDepot(row), MaintenanceVouchers.BonEnlevement(row) })
        {
            Assert.Contains("/branding/esg.png", html);
            Assert.Contains("/branding/anp.png", html);
            Assert.Contains("وزارة الدفاع الوطني", html);
            Assert.Contains("مكتب تسيير وصيانة عتاد الإعلام الآلي", html);
            Assert.DoesNotContain("MINISTERE DE LA DEFENSE", html);
            Assert.DoesNotContain("RESPONSABLE DE MAINTENANCE", html);
        }
        if (Environment.GetEnvironmentVariable("GEMI_VOUCHER_PREVIEW") is { Length: > 0 } dir)
        {
            File.WriteAllText(Path.Combine(dir, "bon-depot.html"), MaintenanceVouchers.BonDepot(row));
            File.WriteAllText(Path.Combine(dir, "bon-enlevement.html"), MaintenanceVouchers.BonEnlevement(row));
        }
    }
}
