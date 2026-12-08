using GEMI.Modules.Identite.Core.Features.Audit;
using GEMI.Modules.Identite.Core.Features.Connection;
using GEMI.Modules.Identite.Core.Features.Users;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Hosting;
using GEMI.SharedUI.Components;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Forms;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.JSInterop;

namespace GEMI.Modules.Identite.Web.Components;

/// <summary>
/// Utilisateurs, sécurité, journal d'audit, sauvegardes et connexion réseau (ex-app/administration/page.jsx).
/// Le changement de mot de passe reste un formulaire classique : le cookie de session est réémis par le serveur.
/// </summary>
public partial class AdministrationPage
{
    [Parameter] public bool ForcePasswordChange { get; set; }
    [Parameter] public bool HasPassword { get; set; } = true;
    [Parameter] public bool IsAdmin { get; set; }
    [Parameter] public string? Tab { get; set; }
    [Parameter] public string? AntiforgeryToken { get; set; }
    [Parameter] public string? PasswordError { get; set; }
    [Parameter] public bool PasswordChanged { get; set; }

    private sealed record Feedback(string Type, string Message);

    private sealed class UserForm
    {
        public string? Id { get; set; }
        public string Username { get; set; } = "";
        public string DisplayName { get; set; } = "";
        public string Role { get; set; } = "STOREKEEPER";
        public string Password { get; set; } = "";
        public bool MustChangePassword { get; set; } = true;
        public bool IsActive { get; set; } = true;
    }

    private sealed class ResetForm
    {
        public string Password { get; set; } = "";
        public string Confirmation { get; set; } = "";
        public bool Acknowledged { get; set; }
    }

    private sealed class RestoreForm
    {
        public IBrowserFile? File { get; set; }
        public string Password { get; set; } = "";
        public bool Acknowledged { get; set; }
    }

    private string activeTab = "users";
    private IReadOnlyList<UserListItem> users = [];
    private DatabaseStats? stats;
    private bool loading = true;
    private bool saving;
    private Feedback? feedback;
    private CancellationTokenSource? feedbackTimer;
    private string? modal;
    private UserForm userForm = new();

    private IReadOnlyList<AuditLogEntry> auditLogs = [];
    private string auditSearch = "";
    private bool loadingAudit;

    private ResetForm resetForm = new();
    private bool resetting;
    private string resetError = "";

    private RestoreForm restoreForm = new();
    private bool restoring;
    private string restoreError = "";
    private string restoreDone = "";

    // Connexion & réseau
    private ConnectionConfig? connectionForm;
    private IReadOnlyList<LanAddress> addresses = [];
    private bool listeningOnNetwork;
    private GEMI.Modules.Identite.Contracts.SqlServerSyncConfigDto? sqlServer;
    private bool savingConnection;

    private string Tr(string fr, string ar) => L.IsAr ? ar : fr;
    private bool CanSubmitReset => resetForm.Acknowledged && resetForm.Password.Length > 0 && resetForm.Confirmation.Trim() == DatabaseAdministration.ResetPhrase;
    private bool CanSubmitRestore => restoreForm.File is not null && restoreForm.Password.Length > 0 && restoreForm.Acknowledged;

    protected override async Task OnInitializedAsync()
    {
        activeTab = ForcePasswordChange ? "users" : Tab is "audit" or "backup" or "connection" ? Tab! : "users";
        if (activeTab == "connection" && !IsAdmin) activeTab = "users";
        if (PasswordChanged) feedback = new("success", Tr("Mot de passe mis à jour avec succès", "تم تحديث كلمة المرور بنجاح"));
        if (!string.IsNullOrEmpty(PasswordError)) feedback = new("error", PasswordError);
        await LoadDataAsync();
        await LoadTabAsync();
    }

    private void Notify(string type, string message)
    {
        feedback = new(type, message);
        feedbackTimer?.Cancel();
        feedbackTimer = new CancellationTokenSource();
        var token = feedbackTimer.Token;
        _ = Task.Delay(4500, token).ContinueWith(_ => InvokeAsync(() =>
        {
            feedback = null;
            StateHasChanged();
        }), TaskContinuationOptions.OnlyOnRanToCompletion);
    }

    private async Task LoadDataAsync()
    {
        loading = true;
        try
        {
            if (IsAdmin) users = await Dispatcher.QueryAsync(new GetUsersQuery());
            stats = await Dispatcher.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>().GetStatsAsync());
        }
        catch (Exception ex)
        {
            Notify("error", ex is BusinessRuleException ? ex.Message : Tr("Chargement impossible", "تعذر تحميل البيانات"));
        }
        finally
        {
            loading = false;
        }
    }

    private async Task SelectTab(string id)
    {
        activeTab = id;
        await LoadTabAsync();
    }

    private async Task LoadTabAsync()
    {
        if (activeTab == "audit") await LoadAuditLogsAsync(auditSearch);
        if (activeTab == "connection" && IsAdmin) await LoadConnectionAsync();
    }

    private async Task LoadAuditLogsAsync(string query)
    {
        try
        {
            loadingAudit = true;
            auditLogs = await Dispatcher.QueryAsync(new GetAuditLogsQuery(query));
        }
        catch (Exception)
        {
            Notify("error", Tr("Échec du chargement du journal d’audit", "تعذر تحميل سجل الرقابة والتتبع"));
        }
        finally
        {
            loadingAudit = false;
        }
    }

    private async Task OnAuditSearch(ChangeEventArgs e)
    {
        auditSearch = e.Value?.ToString() ?? "";
        await LoadAuditLogsAsync(auditSearch);
    }

    // ------------------------------------------------------------------ comptes

    private void OpenNewUser()
    {
        userForm = new UserForm();
        modal = "user";
    }

    private void OpenEditUser(UserListItem u)
    {
        userForm = new UserForm
        {
            Id = u.Id, Username = u.Username, DisplayName = u.DisplayName, Role = u.Role, Password = "",
            MustChangePassword = u.MustChangePassword, IsActive = u.IsActive,
        };
        modal = "user";
    }

    private async Task HandleSaveUser()
    {
        saving = true;
        try
        {
            var result = await Dispatcher.SendAsync(new SaveUserCommand(userForm.Id, userForm.Username, userForm.DisplayName, userForm.Role,
                userForm.Password, userForm.MustChangePassword, userForm.IsActive));
            if (result.SessionEnded)
            {
                // Votre propre mot de passe a changé : la session en cours n'est plus valable.
                Nav.NavigateTo("/login", forceLoad: true);
                return;
            }
            Notify("success", result.Message);
            modal = null;
            await LoadDataAsync();
        }
        catch (BusinessRuleException ex)
        {
            Notify("error", ex.Message);
        }
        finally
        {
            saving = false;
        }
    }

    private async Task HandleDeleteUser(string id)
    {
        if (!await Confirm.AskAsync(new ConfirmRequest(Message: Tr("Voulez-vous supprimer cet utilisateur ?", "هل أنت متأكد من حذف هذا الحساب؟")))) return;
        try
        {
            var result = await Dispatcher.SendAsync(new DeleteUserCommand(id));
            Notify("success", result.Message);
            await LoadDataAsync();
        }
        catch (BusinessRuleException ex)
        {
            Notify("error", ex.Message);
        }
    }

    // ------------------------------------------------------------------ sauvegardes

    private async Task HandleCreateBackup()
    {
        saving = true;
        try
        {
            var message = await Dispatcher.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>().CreateBackupAsync());
            Notify("success", message);
            await LoadDataAsync();
        }
        catch (Exception ex)
        {
            Notify("error", ex.Message);
        }
        finally
        {
            saving = false;
        }
    }

    private void OpenRestore()
    {
        restoreForm = new RestoreForm();
        restoreError = "";
        restoreDone = "";
        modal = "restore";
    }

    private async Task HandleRestore()
    {
        if (!CanSubmitRestore || restoring) return;
        restoring = true;
        restoreError = "";
        try
        {
            var file = restoreForm.File!;
            var password = restoreForm.Password;
            await using var stream = file.OpenReadStream(maxAllowedSize: 1024L * 1024 * 1024);
            using var buffer = new MemoryStream();
            await stream.CopyToAsync(buffer);
            buffer.Position = 0;
            restoreDone = await Dispatcher.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>().RestoreAsync(buffer, file.Name, password));
            restoreForm = new RestoreForm();
        }
        catch (Exception ex)
        {
            restoreError = ex is BusinessRuleException ? ex.Message : $"{Tr("Échec de la restauration", "فشل الاسترجاع")} : {ex.Message}";
            restoreForm.Password = "";
        }
        finally
        {
            restoring = false;
        }
    }

    private void OpenReset()
    {
        resetForm = new ResetForm();
        resetError = "";
        modal = "reset";
    }

    private async Task HandleReset()
    {
        if (!CanSubmitReset || resetting) return;
        resetting = true;
        resetError = "";
        try
        {
            var password = resetForm.Password;
            var confirmation = resetForm.Confirmation;
            var result = await Dispatcher.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>().ResetAsync(password, confirmation));
            DataChanges.Notify("DatabaseReset");
            modal = null;
            resetForm = new ResetForm();
            Notify("success", Tr($"Base réinitialisée. Sauvegarde : {result.BackupPath}", $"تمت إعادة تهيئة القاعدة. النسخة الاحتياطية: {result.BackupPath}"));
            await LoadDataAsync();
        }
        catch (Exception ex)
        {
            resetError = ex is BusinessRuleException ? ex.Message : Tr("Échec de la réinitialisation", "فشلت إعادة التهيئة");
            resetForm.Password = "";
        }
        finally
        {
            resetting = false;
        }
    }

    private async Task CloseModal()
    {
        if (restoring || resetting) return;
        modal = null;
        await Task.CompletedTask;
    }

    // ------------------------------------------------------------------ connexion & réseau

    private async Task LoadConnectionAsync()
    {
        var current = ConnectionSettings.Current(Configuration, HostEnvironment);
        connectionForm = new ConnectionConfig
        {
            Mode = current.Mode, Port = current.Port, ServerAddress = current.ServerAddress, SyncIntervalMinutes = current.SyncIntervalMinutes,
        };
        addresses = ConnectionSettings.LanAddresses();
        listeningOnNetwork = ConnectionSettings.ListeningOnNetwork(Configuration);
        // État SQL Server affiché pour le mode « Synchronisé avec SQL Server » (ex-réponse sqlserver de /api/settings/connection).
        try
        {
            sqlServer = (await Dispatcher.RunAsync(sp => sp.GetRequiredService<GEMI.Modules.Identite.Contracts.ISqlServerSyncApi>().GetStateAsync())).Config;
        }
        catch (Exception)
        {
            sqlServer = null;
        }
    }

    private async Task SaveConnection()
    {
        if (connectionForm is null) return;
        savingConnection = true;
        try
        {
            await Dispatcher.SendAsync(new SaveConnectionModeCommand(connectionForm.Mode, connectionForm.Port, connectionForm.ServerAddress, connectionForm.SyncIntervalMinutes));
            Notify("success", Tr("Mode enregistré. Fermez GEMI puis relancez-le avec le raccourci GEMI pour l’appliquer.",
                "تم حفظ النمط. أغلق GEMI ثم أعد تشغيله من الاختصار لتطبيقه."));
            await LoadConnectionAsync();
        }
        catch (BusinessRuleException ex)
        {
            Notify("error", ex.Message);
        }
        finally
        {
            savingConnection = false;
        }
    }

    private async Task CopyAddress(string url)
    {
        try
        {
            await JS.InvokeVoidAsync("navigator.clipboard.writeText", url);
            Notify("success", Tr("Adresse copiée", "تم نسخ العنوان"));
        }
        catch (Exception)
        {
            // presse-papiers indisponible (page non sécurisée) : ignoré, comme l'original
        }
    }

    public void Dispose() => feedbackTimer?.Cancel();
}
