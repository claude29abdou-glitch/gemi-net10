namespace GEMI.SharedUI.Components;

/// <summary>Demande de confirmation (ex-ConfirmProvider / useConfirm).</summary>
public sealed record ConfirmRequest(
    string? Title = null,
    string? Message = null,
    IReadOnlyList<string>? Details = null,
    string Tone = "danger",
    string? ConfirmLabel = null,
    string? CancelLabel = null);

/// <summary>
/// Remplace window.confirm : suit la langue et le sens RTL. Usage dans un composant :
/// <c>if (!await Confirm.AskAsync(new ConfirmRequest(...))) return;</c> — <see cref="ConfirmHost"/> affiche la boîte.
/// </summary>
public sealed class ConfirmService
{
    private TaskCompletionSource<bool>? _pending;

    public ConfirmRequest? Current { get; private set; }

    public event Action? Changed;

    public Task<bool> AskAsync(ConfirmRequest request)
    {
        _pending?.TrySetResult(false);
        _pending = new TaskCompletionSource<bool>();
        Current = request;
        Changed?.Invoke();
        return _pending.Task;
    }

    public void Close(bool result)
    {
        Current = null;
        Changed?.Invoke();
        _pending?.TrySetResult(result);
        _pending = null;
    }
}
