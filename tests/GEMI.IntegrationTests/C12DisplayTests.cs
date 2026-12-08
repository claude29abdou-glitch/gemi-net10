using GEMI.Modules.Documents.Web.Components;
using GEMI.SharedUI.Formatting;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Portage de test-c12-display.mjs (lib/c12-display.js → DocumentDisplay / DocumentView).
/// extractC12LotHeaders n'est appelée nulle part dans l'interface Next.js (seulement par son test) : elle n'a pas
/// d'équivalent .NET et n'est donc pas testée ici. hasC12ConsumableItems est une expression en ligne de
/// C12OfficialDocument.razor (doc.Items.Any(i => ConsumableId non vide)).
/// </summary>
public sealed class C12DisplayTests
{
    [Theory]
    [InlineData("C12 05/2026", "05/2026")]
    [InlineData("C12C 05/2026", "05/2026")]
    [InlineData("C12R 05/2026", "05/2026")]
    [InlineData("C12-865901", "865901")]
    [InlineData("C 12 / 07/2026", "07/2026")]
    [InlineData("C12", "")]
    [InlineData("120235", "120235")]
    public void Display_number_drops_the_C12_prefix(string number, string expected) =>
        Assert.Equal(expected, DocumentDisplay.C12DisplayNumber(number));

    [Theory]
    [InlineData("Micro portable", "HP", "ProBook 500", "Micro portable - HP ProBook 500")]
    [InlineData("Micro portable", "", "ProBook 500", "Micro portable - ProBook 500")]
    [InlineData("Micro portable", null, null, "Micro portable")]
    [InlineData("Laptop Dell Latitude 5420", "Dell", "Latitude 5420", "Laptop Dell Latitude 5420")]
    [InlineData("Écran HP", "HP", "P24 G5", "Écran HP - P24 G5")]
    public void Line_designation_adds_brand_and_model_once(string designation, string? brand, string? model, string expected) =>
        Assert.Equal(expected, DocumentView.C12LineDesignation(designation, brand, model));

    [Fact]
    public void Arabic_rank_and_beneficiary_identity()
    {
        Assert.Equal("الرائد", DocumentDisplay.DefineArabicRank("رائد"));
        Assert.Equal("العقيد", DocumentDisplay.DefineArabicRank("العقيد"));
        Assert.Equal("الملازم أول أحمد بن محمد", DocumentDisplay.C12BeneficiaryIdentity("ملازم أول", "أحمد بن محمد"));
    }

    [Theory]
    [InlineData("حاسوب مكتبي HP EliteDesk (الوحدة المركزية)", true, "الوحدة المركزية")]
    [InlineData("Desktop Fujitsu Z4 (الشاشة) [أصل: 2026/0015]", true, "الشاشة")]
    [InlineData("لوحة المفاتيح mc", false, "لوحة المفاتيح mc")]
    [InlineData("طابعة متعددة الوظائف OKI", false, "طابعة متعددة الوظائف OKI")]
    [InlineData("Cartouche de toner noir (Réf : E260A11E)", false, "Cartouche de toner noir (Réf : E260A11E)")]
    public void Line_nomenclature_keeps_only_the_component_name(string nomenclature, bool isComponent, string expected) =>
        Assert.Equal(expected, DocumentView.CleanLineNomenclature(nomenclature, isComponent));

    [Fact]
    public void Lot_titles_lose_their_inventory_references()
    {
        Assert.Equal("Desktop Fujitsu Z4", DocumentView.StripInventoryRefs("Desktop Fujitsu Z4 [INV-2026-0015]"));
        Assert.Equal("حاسوب مكتبي HP EliteDesk", DocumentView.StripInventoryRefs("حاسوب مكتبي HP EliteDesk [أصل: 2026/0042]"));
    }

    [Theory]
    [InlineData("Division Informatique et Documentation", "قسم الإعلام الآلي والتوثيق")]
    [InlineData("Centre Informatique", "مركز الإعلام الآلي")]
    [InlineData("قسم التعليم", "قسم التعليم")]
    [InlineData("مركز الإعلام الآلي", "مركز الإعلام الآلي")]
    public void Unit_names_are_translated_to_arabic(string unit, string expected) =>
        Assert.Equal(expected, DocumentView.ToArabicUnitName(unit));
}
