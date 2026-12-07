namespace GEMI.SharedUI.Components;

/// <summary>Structure proposée par <see cref="UnitPicker"/> (organizational_units).</summary>
public sealed record PickerUnit(
    string Id, string? Code, string? Name, string? NameFr, string? NameAr, string? ParentId, bool IsActive, bool IsAccountingEntity)
{
    /// <summary>unitName de components/UnitPicker.jsx.</summary>
    public string Label(bool isAr) => (isAr
        ? new[] { NameAr, Name, NameFr, Code }
        : new[] { NameFr, Name, NameAr, Code }).FirstOrDefault(v => !string.IsNullOrEmpty(v)) ?? "";
}

/// <summary>Position du panneau de choix (fixe, au-dessus ou au-dessous du bouton) calculée côté navigateur.</summary>
public sealed class PickerAnchor
{
    public double Left { get; set; }
    public double Top { get; set; }
    public double Bottom { get; set; }
    public double Width { get; set; }
    public double ViewportWidth { get; set; }
    public double ViewportHeight { get; set; }
}
