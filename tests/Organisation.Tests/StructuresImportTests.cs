using GEMI.Modules.Organisation.Core.Features.Settings;
using Xunit;

namespace Organisation.Tests;

public class StructuresImportTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Le_modele_vierge_se_relit_avec_ses_exemples(bool isAr)
    {
        using var stream = new MemoryStream(StructuresExport.TemplateExcel(isAr));
        var rows = StructuresImportReader.Read(stream);

        Assert.Equal(["DIR-INFRA", "SRV-RESEAUX", "SRV-DEV", "BUR-MAINT"], rows.Select(r => r.Code));
        Assert.Equal(["", "DIR-INFRA", "DIR-INFRA", "SRV-RESEAUX"], rows.Select(r => r.ParentCode));
        Assert.Equal("Service Réseaux & Télécommunications", rows[1].NameFr);
        Assert.Equal("مصلحة الشبكات والاتصالات السلكية", rows[1].NameAr);
        Assert.Equal(isAr ? "نعم" : "Oui", rows[0].IsAccountingEntity);
        Assert.Equal(2, rows[0].Line);
    }

    [Fact]
    public void NormalizeKey_suit_la_version_javascript() =>
        Assert.Equal("رمز المصلحه الاعلي", StructuresImportReader.NormalizeKey("رمز_المصلحة_الأعلى"));

    [Fact]
    public void Export_Word_est_un_docx() =>
        Assert.Equal((byte)'P', StructuresExport.StructuresWord([], isAr: false)[0]);
}
