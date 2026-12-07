namespace GEMI.Modules.Organisation.Core.Domain;

/// <summary>Table organisation.settings (reprise de la table SQLite « settings » de GEMI).</summary>
public class Setting
{
    public string Key { get; set; } = "";
    public string Value { get; set; } = "";
    public string? Description { get; set; }
    public DateTime UpdatedAt { get; set; }
}
