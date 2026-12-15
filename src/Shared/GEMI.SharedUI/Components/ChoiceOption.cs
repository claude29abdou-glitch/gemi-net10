namespace GEMI.SharedUI.Components;

/// <summary>Choix proposé par <see cref="SearchSelect"/> : valeur, libellé, repère court (code, référence) et mots de recherche en plus.</summary>
public sealed record ChoiceOption(string Value, string Label, string? Hint = null, string? Search = null);
