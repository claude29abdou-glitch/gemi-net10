namespace GEMI.SharedKernel.Events;

/// <summary>
/// Signal « les données ont changé » (ex-lib/data-events.js) : la barre latérale recalcule ses compteurs
/// et les pages ouvertes peuvent se rafraîchir après toute écriture réussie.
/// </summary>
public interface IDataChangeNotifier
{
    event Action<string>? Changed;
    void Notify(string area);
}

public sealed class DataChangeNotifier : IDataChangeNotifier
{
    public event Action<string>? Changed;

    public void Notify(string area) => Changed?.Invoke(area);
}
