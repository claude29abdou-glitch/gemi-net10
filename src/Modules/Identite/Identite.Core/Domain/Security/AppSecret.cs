namespace GEMI.Modules.Identite.Core.Domain;

/// <summary>Table identite.app_secrets (reprise de la table SQLite « app_secrets » de GEMI).</summary>
public class AppSecret
{
    public string Name { get; set; } = "";
    public string Value { get; set; } = "";
}
