using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Consommables.Core.Features.Stock;
using GEMI.Modules.Documents.Core.Features.Registry;
using GEMI.Modules.Documents.Core.Features.Workflow;
using GEMI.Modules.Equipements.Core.Features.Import;
using GEMI.Modules.Identite.Core.Features.Audit;
using GEMI.Modules.Identite.Core.Features.ChangePassword;
using GEMI.Modules.Identite.Core.Maintenance;
using GEMI.Modules.Identite.Core.Security;
using GEMI.Modules.Maintenance.Core.Features.Cases;
using GEMI.Modules.Organisation.Core.Features.Settings;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Portage de test-security-backup.mjs : droits par rôle, changement du mot de passe initial, pagination des documents,
/// téléchargement de la base. Les contrôles HTTP purs (401 avant changement du mot de passe, cookie renouvelé) relèvent
/// du middleware ASP.NET Core et ne sont pas couverts ici.
/// </summary>
public sealed class SecurityBackupTests
{
    private static async Task<int> StatusAsync(Func<Task> action)
    {
        try
        {
            await action();
            return 200;
        }
        catch (BusinessRuleException error)
        {
            return error.StatusCode;
        }
    }

    private static Task AddUserAsync(GemiTestHost host, string id, string role, int mustChangePassword = 0) => host.ExecuteAsync("""
        INSERT INTO users (id, username, display_name, password_hash, must_change_password, role, is_active)
        VALUES (@id, @id, @id, @hash, @mustChangePassword, @role, 1)
        """, new { id, role, mustChangePassword, hash = Scrypt.Hash("OldPass123!") });

    [Fact]
    public async Task Each_role_only_reaches_its_own_actions()
    {
        await using var host = await GemiTestHost.StartAsync();
        var emptyImport = new ImportEquipmentCommand("equipment_only", [], null, null, null, null, null, null, null, null);

        await using (var viewer = host.As(Roles.Viewer, "test-viewer", "test-viewer"))
        {
            Assert.Equal(200, await StatusAsync(() => viewer.QueryAsync(new GetDocumentsQuery(new DocumentFilter()))));
            Assert.Equal(403, await StatusAsync(() => viewer.SendAsync(new CreateDocumentCommand(new DocumentForm()))));
            Assert.Equal(403, await StatusAsync(() => viewer.SendAsync(emptyImport)));
            Assert.Equal(403, await StatusAsync(() => viewer.SendAsync(new SaveConsumableArticleCommand(new ConsumableArticleForm()))));
            Assert.Equal(403, await StatusAsync(() => viewer.QueryAsync(new GetAuditLogsQuery())));
            Assert.Equal("", (await viewer.QueryAsync(new GetSettingsPageQuery(IsAdmin: false))).Organization.BackupDirectory ?? "");
        }
        await using (var keeper = host.As(Roles.Storekeeper, "test-keeper", "test-keeper"))
        {
            Assert.Equal(400, await StatusAsync(() => keeper.SendAsync(new CreateDocumentCommand(new DocumentForm()))));
            Assert.Equal(403, await StatusAsync(() => keeper.SendAsync(new DepositEquipmentCommand(new DepositForm()))));
        }
        await using (var technician = host.As(Roles.Technician, "test-technician", "test-technician"))
        {
            // Autorisé : la demande vide échoue sur le matériel introuvable (404), comme l'action « deposit » de Next.js.
            Assert.Equal(404, await StatusAsync(() => technician.SendAsync(new DepositEquipmentCommand(new DepositForm()))));
            Assert.Equal(403, await StatusAsync(() => technician.SendAsync(emptyImport)));
        }
        await using (var accountant = host.As(Roles.MaterialAccountant, "test-accountant", "test-accountant"))
        {
            Assert.Equal(200, await StatusAsync(() => accountant.QueryAsync(new GetAuditLogsQuery())));
        }
    }

    [Fact]
    public async Task The_initial_password_must_be_changed_before_use()
    {
        await using var host = await GemiTestHost.StartAsync();
        await AddUserAsync(host, "test-bootstrap", Roles.Viewer, mustChangePassword: 1);
        await using var bootstrap = host.As(Roles.Viewer, "test-bootstrap", "test-bootstrap");
        Assert.Equal(400, await StatusAsync(() => bootstrap.SendAsync(new ChangePasswordCommand("faux", "NewPass456!", "NewPass456!"))));
        await bootstrap.SendAsync(new ChangePasswordCommand("OldPass123!", "NewPass456!", "NewPass456!"));
        var user = Assert.Single(await host.QueryAsync<(long MustChange, string Hash)>(
            "SELECT must_change_password, password_hash FROM users WHERE id = 'test-bootstrap'"));
        Assert.Equal(0, user.MustChange);
        Assert.True(Scrypt.Verify("NewPass456!", user.Hash));
    }

    [Fact]
    public async Task Document_pages_do_not_overlap()
    {
        await using var host = await GemiTestHost.StartAsync();
        for (var i = 1; i <= 8; i++)
        {
            await host.ExecuteAsync("INSERT INTO accounting_documents (id, type, number, status) VALUES (@id, 'C7', @number, 'Approved')",
                new { id = $"doc-page-{i}", number = $"C7 {i:00}/2020" });
        }
        await using var admin = host.As(Roles.Admin);
        var first = await admin.QueryAsync(new GetDocumentsQuery(new DocumentFilter(Page: 1, PageSize: 5)));
        var second = await admin.QueryAsync(new GetDocumentsQuery(new DocumentFilter(Page: 2, PageSize: 5)));
        Assert.True(first.Documents.Count <= 5 && first.Total >= first.Documents.Count);
        Assert.Equal(8, first.Total);
        Assert.DoesNotContain(second.Documents, d => first.Documents.Any(f => f.Id == d.Id));
    }

    [Fact]
    public async Task The_downloaded_database_is_a_consistent_copy()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As(Roles.Admin);
        var bytes = await admin.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>().SnapshotAsync());
        var copy = Path.Combine(host.Database.Directory, "test-download.db");
        await File.WriteAllBytesAsync(copy, bytes);
        await using (var connection = new SqliteConnection($"Data Source={copy};Mode=ReadOnly;Pooling=False"))
        {
            await connection.OpenAsync();
            await using var integrity = connection.CreateCommand();
            integrity.CommandText = "PRAGMA integrity_check";
            Assert.Equal("ok", await integrity.ExecuteScalarAsync());
            await using var users = connection.CreateCommand();
            users.CommandText = "SELECT COUNT(*) FROM users";
            Assert.Equal(await host.ScalarAsync<long>("SELECT COUNT(*) FROM users"), (long)(await users.ExecuteScalarAsync())!);
        }

        await using var viewer = host.As(Roles.Viewer, "test-viewer", "test-viewer");
        Assert.Equal(403, await StatusAsync(() => viewer.RunAsync(sp => sp.GetRequiredService<DatabaseAdministration>().SnapshotAsync())));
    }

    [Fact]
    public async Task Structures_show_the_full_name_of_their_responsible_person()
    {
        await using var host = await GemiTestHost.StartAsync();
        var person = await TestData.PersonAsync(host, TestData.ServiceUnit, "Benali");
        await host.ExecuteAsync("UPDATE organizational_units SET responsible_person_id = @person WHERE id = @unit",
            new { person, unit = TestData.ServiceUnit });
        var expected = await host.ScalarAsync<string>("SELECT last_name || ' ' || first_name FROM personnel WHERE id = @person", new { person });
        await using var admin = host.As(Roles.Admin);
        var structure = (await admin.QueryAsync(new GetSettingsPageQuery(IsAdmin: true))).Structures.Single(s => s.Id == TestData.ServiceUnit);
        Assert.Equal(expected, structure.ResponsiblePersonName);
    }
}
