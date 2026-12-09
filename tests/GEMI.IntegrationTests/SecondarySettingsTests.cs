using GEMI.IntegrationTests.Infrastructure;
using GEMI.Modules.Organisation.Core.Features.Settings;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Security;
using Xunit;

namespace GEMI.IntegrationTests;

/// <summary>
/// Étape 6 : actions secondaires de /api/administration et /api/settings (fonctions, postes, valeurs de référence,
/// unités, emplacements, paramètres système), avec les mêmes règles que la version Next.js.
/// </summary>
public sealed class SecondarySettingsTests
{
    [Fact]
    public async Task Positions_and_job_posts_are_saved_and_archived_when_they_have_history()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();

        var empty = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new SaveJobReferenceCommand(JobReferenceKind.Position, new JobReferenceForm { Code = "x" })));
        Assert.Equal("Le code et le libellé français sont obligatoires", empty.Message);

        var position = await admin.SendAsync(new SaveJobReferenceCommand(JobReferenceKind.Position,
            new JobReferenceForm { Code = " chef-sec ", LabelFr = "Chef de section", LabelAr = "رئيس فرع" }));
        Assert.StartsWith("pos-", position.Id);
        Assert.Equal("Référentiel ajouté", position.Message);
        Assert.Equal("CHEF-SEC", await host.ScalarAsync<string>("SELECT code FROM positions WHERE id = @Id", new { position.Id }));
        Assert.Equal(1L, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'CREATE_POSITION' AND entity_id = @Id", new { position.Id }));

        var duplicate = await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new SaveJobReferenceCommand(JobReferenceKind.Position,
            new JobReferenceForm { Code = "CHEF-SEC", LabelFr = "Autre" })));
        Assert.Equal(409, duplicate.StatusCode);

        var post = await admin.SendAsync(new SaveJobReferenceCommand(JobReferenceKind.JobPost, new JobReferenceForm { Code = "CHEF-SEC", LabelFr = "Poste" }));
        Assert.StartsWith("post-", post.Id);
        var edited = await admin.SendAsync(new SaveJobReferenceCommand(JobReferenceKind.JobPost,
            new JobReferenceForm { Id = post.Id, Code = "POSTE-1", LabelFr = "Poste 1", IsActive = false }));
        Assert.Equal("Référentiel modifié", edited.Message);
        Assert.Equal(0L, await host.ScalarAsync<long>("SELECT is_active FROM job_posts WHERE id = @Id", new { post.Id }));
        Assert.Equal(1L, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'UPDATE_JOBPOST'"));

        // Utilisée par un personnel : désactivée, pas supprimée.
        var person = await TestData.PersonAsync(host);
        await host.ExecuteAsync("UPDATE personnel SET position_id = @Id WHERE id = @person", new { position.Id, person });
        var archived = await admin.SendAsync(new DeleteJobReferenceCommand(JobReferenceKind.Position, position.Id));
        Assert.True(archived.Archived);
        Assert.Equal(0L, await host.ScalarAsync<long>("SELECT is_active FROM positions WHERE id = @Id", new { position.Id }));

        var deleted = await admin.SendAsync(new DeleteJobReferenceCommand(JobReferenceKind.JobPost, post.Id));
        Assert.False(deleted.Archived);
        Assert.Equal(0L, await host.ScalarAsync<long>("SELECT COUNT(*) FROM job_posts WHERE id = @Id", new { post.Id }));

        await using var viewer = host.As(Roles.Viewer, "viewer-id", "viewer");
        Assert.Equal(403, (await Assert.ThrowsAsync<BusinessRuleException>(() =>
            viewer.SendAsync(new DeleteJobReferenceCommand(JobReferenceKind.Position, position.Id)))).StatusCode);
    }

    [Fact]
    public async Task Reference_values_are_unique_per_type_and_parents_are_only_deactivated()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();

        var parent = await admin.SendAsync(new SaveReferenceValueCommand(new ReferenceValueForm { ReferenceType = "os", Code = "win", LabelFr = "Windows", SortOrder = 2 }));
        var child = await admin.SendAsync(new SaveReferenceValueCommand(new ReferenceValueForm
        {
            ReferenceType = "OS", Code = "WIN11", LabelFr = "Windows 11", ParentId = parent.Id,
        }));
        Assert.Equal("OS", await host.ScalarAsync<string>("SELECT reference_type FROM reference_values WHERE id = @Id", new { parent.Id }));
        Assert.Equal(2L, await host.ScalarAsync<long>("SELECT sort_order FROM reference_values WHERE id = @Id", new { parent.Id }));

        Assert.Equal(409, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new SaveReferenceValueCommand(
            new ReferenceValueForm { ReferenceType = "OS", Code = "WIN", LabelFr = "Doublon" })))).StatusCode);
        // Même code dans un autre référentiel : accepté.
        await admin.SendAsync(new SaveReferenceValueCommand(new ReferenceValueForm { ReferenceType = "BRAND", Code = "WIN", LabelFr = "Marque" }));

        Assert.True((await admin.SendAsync(new DeleteReferenceValueCommand(parent.Id))).Archived);
        Assert.Equal(0L, await host.ScalarAsync<long>("SELECT is_active FROM reference_values WHERE id = @Id", new { parent.Id }));
        Assert.False((await admin.SendAsync(new DeleteReferenceValueCommand(child.Id))).Archived);
        Assert.Equal(0L, await host.ScalarAsync<long>("SELECT COUNT(*) FROM reference_values WHERE id = @Id", new { child.Id }));
        Assert.Equal(3L, await host.ScalarAsync<long>("SELECT COUNT(*) FROM audit_logs WHERE action = 'CREATE_REFERENCE'"));
    }

    [Fact]
    public async Task Units_are_created_deleted_or_archived_like_the_legacy_settings_action()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();

        Assert.Equal("تمت إضافة الوحدة بنجاح", (await admin.SendAsync(new SaveUnitCommand(new UnitForm { Code = " svc-a ", Name = " Service A ", ParentId = "unit-root-01" }))).Message);
        var unit = await host.ScalarAsync<string>("SELECT id FROM organizational_units WHERE code = 'SVC-A'");
        Assert.StartsWith("unit-", unit);
        Assert.Equal("رمز الوحدة موجود مسبقاً", (await Assert.ThrowsAsync<BusinessRuleException>(() =>
            admin.SendAsync(new SaveUnitCommand(new UnitForm { Code = "SVC-A", Name = "Doublon" })))).Message);

        await admin.SendAsync(new SaveUnitCommand(new UnitForm { Id = unit, Code = "SVC-A", Name = "Service A bis", IsAccountingEntity = true, ParentId = "unit-root-01" }));
        Assert.Equal("Service A bis", await host.ScalarAsync<string>("SELECT name FROM organizational_units WHERE id = @unit", new { unit }));

        // Une unité qui gère un magasin ne perd pas sa qualité d'unité gestionnaire et ne s'archive pas.
        Assert.Equal(400, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new SaveUnitCommand(
            new UnitForm { Id = TestData.AccountingUnit, Code = "CI", Name = "C.I", IsAccountingEntity = false })))).StatusCode);
        Assert.Equal(409, (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new DeleteUnitCommand(TestData.AccountingUnit)))).StatusCode);

        // Avec un personnel : archivée ; vide : supprimée.
        await TestData.PersonAsync(host, unit);
        Assert.True((await admin.SendAsync(new DeleteUnitCommand(unit))).Archived);
        Assert.Equal(0L, await host.ScalarAsync<long>("SELECT is_active FROM organizational_units WHERE id = @unit", new { unit }));
        await admin.SendAsync(new SaveUnitCommand(new UnitForm { Code = "SVC-B", Name = "Service B" }));
        var empty = await host.ScalarAsync<string>("SELECT id FROM organizational_units WHERE code = 'SVC-B'");
        Assert.False((await admin.SendAsync(new DeleteUnitCommand(empty))).Archived);
        Assert.Equal(0L, await host.ScalarAsync<long>("SELECT COUNT(*) FROM organizational_units WHERE id = @empty", new { empty }));
    }

    [Fact]
    public async Task Moving_a_location_to_another_managing_unit_asks_for_confirmation_then_transfers_its_equipment()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();

        await admin.SendAsync(new SaveLocationCommand(new LocationForm { Code = "rayon-1", NameAr = "رف 1", NameFr = "Rayon 1", WarehouseId = TestData.MainWarehouse }));
        var location = await host.ScalarAsync<string>("SELECT id FROM storage_locations WHERE code = 'RAYON-1'");
        Assert.Equal("رمز مكان التخزين موجود مسبقاً", (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(
            new SaveLocationCommand(new LocationForm { Code = "RAYON-1", Name = "x", WarehouseId = TestData.MainWarehouse })))).Message);

        var equipment = await TestData.EquipmentInStockAsync(host);
        await host.ExecuteAsync("UPDATE equipment SET location_id = @location WHERE id = @equipment", new { location, equipment });
        Assert.Equal("لا يمكن حذف هذا المكان لأنه يحتوي على عتاد مودع به",
            (await Assert.ThrowsAsync<BusinessRuleException>(() => admin.SendAsync(new DeleteLocationCommand(location)))).Message);

        // Magasin d'une autre unité gestionnaire.
        await admin.SendAsync(new SaveUnitCommand(new UnitForm { Code = "SVC-MAG", Name = "Service magasin", IsAccountingEntity = true, ParentId = "unit-root-01" }));
        var unit = await host.ScalarAsync<string>("SELECT id FROM organizational_units WHERE code = 'SVC-MAG'");
        await admin.SendAsync(new SaveWarehouseCommand(new WarehouseForm { Code = "MAG-2", NameAr = "مخزن 2", OrganizationalUnitId = unit }));
        var warehouse = await host.ScalarAsync<string>("SELECT id FROM warehouses WHERE code = 'MAG-2'");

        var form = new LocationForm { Id = location, Code = "RAYON-1", NameAr = "رف 1", WarehouseId = warehouse };
        var preview = await admin.SendAsync(new SaveLocationCommand(form));
        Assert.True(preview.RequiresConfirmation);
        Assert.Equal(TestData.MainWarehouse, preview.PreviousWarehouseId);
        Assert.Equal(1, preview.AffectedEquipmentCount);
        Assert.Equal(TestData.MainWarehouse, await host.ScalarAsync<string>("SELECT warehouse_id FROM storage_locations WHERE id = @location", new { location }));

        var done = await admin.SendAsync(new SaveLocationCommand(form, true, preview.PreviousWarehouseId, preview.AffectedEquipmentCount));
        Assert.False(done.RequiresConfirmation);
        Assert.Equal(warehouse, await host.ScalarAsync<string>("SELECT warehouse_id FROM storage_locations WHERE id = @location", new { location }));
        Assert.Equal(unit, await host.ScalarAsync<string>("SELECT accounting_unit_id FROM equipment WHERE id = @equipment", new { equipment }));
        Assert.Equal(1L, await host.ScalarAsync<long>("SELECT COUNT(*) FROM equipment_management_history WHERE equipment_id = @equipment AND warehouse_id = @warehouse", new { equipment, warehouse }));

        await host.ExecuteAsync("UPDATE equipment SET location_id = @main WHERE id = @equipment", new { main = TestData.MainLocation, equipment });
        Assert.Equal("تم حذف مكان التخزين", (await admin.SendAsync(new DeleteLocationCommand(location))).Message);
    }

    [Fact]
    public async Task System_settings_are_upserted_as_javascript_strings()
    {
        await using var host = await GemiTestHost.StartAsync();
        await using var admin = host.As();

        await admin.SendAsync(new UpdateSystemSettingsCommand([new("test_flag", true), new("test_count", 3.5), new("test_empty", null)]));
        await admin.SendAsync(new UpdateSystemSettingsCommand([new("test_count", 4)]));
        await admin.SendAsync(new UpdateSystemSettingsCommand(null));

        Assert.Equal("true", await host.ScalarAsync<string>("SELECT value FROM settings WHERE key = 'test_flag'"));
        Assert.Equal("4", await host.ScalarAsync<string>("SELECT value FROM settings WHERE key = 'test_count'"));
        Assert.Equal("null", await host.ScalarAsync<string>("SELECT value FROM settings WHERE key = 'test_empty'"));

        await using var viewer = host.As(Roles.Viewer, "viewer-id", "viewer");
        Assert.Equal(403, (await Assert.ThrowsAsync<BusinessRuleException>(() =>
            viewer.SendAsync(new UpdateSystemSettingsCommand([new("test_flag", false)])))).StatusCode);
    }
}
