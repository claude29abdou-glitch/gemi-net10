using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using GEMI.Modules.Equipements.Core.Domain;

namespace GEMI.Modules.Equipements.Core.Persistence.Configurations;

// Généré depuis le schéma SQLite de GEMI (mêmes tables, colonnes, index et clés).
// Les références vers les tables d'un autre module restent de simples identifiants (isolation des modules).

internal sealed class EquipmentConfiguration : IEntityTypeConfiguration<Equipment>
{
    public void Configure(EntityTypeBuilder<Equipment> builder)
    {
        builder.ToTable("equipment");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Designation).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CategoryId).HasMaxLength(100);
        builder.Property(x => x.AccountingUnitId).HasMaxLength(100);
        builder.Property(x => x.CustodianUnitId).HasMaxLength(100);
        builder.Property(x => x.LocationId).HasMaxLength(100);
        builder.Property(x => x.TechnicalState).HasDefaultValue("Functional");
        builder.Property(x => x.AccountingState).HasDefaultValue("Registered");
        builder.Property(x => x.LogisticState).HasDefaultValue("InStock");
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.MetadataJson).HasColumnType("nvarchar(max)").HasDefaultValue("{}");
        builder.HasIndex(x => x.ParentLotNumber).HasDatabaseName("idx_equipment_parent_lot");
        builder.HasIndex(x => x.LocationId).HasDatabaseName("idx_equipment_location");
        builder.HasIndex(x => x.CustodianUnitId).HasDatabaseName("idx_equipment_custodian");
        builder.HasIndex(x => x.CategoryId).HasDatabaseName("idx_equipment_category");
        builder.HasIndex(x => x.InventoryNumber).HasDatabaseName("idx_equipment_inventory_number");
        builder.HasIndex(x => x.InventoryNumber).IsUnique();
    }
}

internal sealed class EquipmentComponentConfiguration : IEntityTypeConfiguration<EquipmentComponent>
{
    public void Configure(EntityTypeBuilder<EquipmentComponent> builder)
    {
        builder.ToTable("equipment_components");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.ComponentType).HasDefaultValue("OTHER");
        builder.Property(x => x.Designation).HasColumnType("nvarchar(max)");
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.SortOrder).HasDefaultValue(0);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.InstalledAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.OriginalEquipmentId).HasMaxLength(100);
        builder.Property(x => x.Status).HasDefaultValue("InLot");
        builder.Property(x => x.SourceNotes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.C12DocumentId).HasMaxLength(100);
        builder.Property(x => x.CategoryId).HasMaxLength(100);
        builder.Property(x => x.Quantity).HasDefaultValue(1);
        builder.HasIndex(x => x.CategoryId).HasDatabaseName("idx_equipment_components_cat");
        builder.HasIndex(x => x.InventoryNumber).HasDatabaseName("idx_equipment_components_inv");
        builder.HasIndex(x => x.Status).HasDatabaseName("idx_equipment_components_status");
        builder.HasIndex(x => x.OriginalEquipmentId).HasDatabaseName("idx_equipment_components_orig");
        builder.HasIndex(x => x.SerialNumber).HasDatabaseName("idx_equipment_components_serial");
        builder.HasIndex(x => new { x.EquipmentId, x.IsActive, x.SortOrder }).HasDatabaseName("idx_equipment_components_equipment");
        builder.HasOne<Equipment>().WithMany().HasForeignKey(x => x.OriginalEquipmentId).OnDelete(DeleteBehavior.ClientSetNull);
        builder.HasOne<Equipment>().WithMany().HasForeignKey(x => x.EquipmentId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class EquipmentManagementHistoryConfiguration : IEntityTypeConfiguration<EquipmentManagementHistory>
{
    public void Configure(EntityTypeBuilder<EquipmentManagementHistory> builder)
    {
        builder.ToTable("equipment_management_history");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.OldUnitId).HasMaxLength(100);
        builder.Property(x => x.NewUnitId).HasMaxLength(100);
        builder.Property(x => x.WarehouseId).HasMaxLength(100);
        builder.Property(x => x.ActorUserId).HasMaxLength(100);
        builder.Property(x => x.ChangedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.EquipmentId, x.ChangedAt }).HasDatabaseName("idx_equipment_management_history");
        builder.HasOne<Equipment>().WithMany().HasForeignKey(x => x.EquipmentId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class EquipmentAssignmentConfiguration : IEntityTypeConfiguration<EquipmentAssignment>
{
    public void Configure(EntityTypeBuilder<EquipmentAssignment> builder)
    {
        builder.ToTable("equipment_assignments");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.PersonnelId).HasMaxLength(100);
        builder.Property(x => x.OrganizationalUnitId).HasMaxLength(100);
        builder.Property(x => x.DocumentId).HasMaxLength(100);
        builder.Property(x => x.AssignmentType).HasDefaultValue("ASSIGNMENT");
        builder.Property(x => x.SnapshotJson).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.PersonnelId, x.EffectiveFrom }).HasDatabaseName("idx_equipment_assignments_personnel");
        builder.HasIndex(x => new { x.EquipmentId, x.EffectiveFrom }).HasDatabaseName("idx_equipment_assignments_equipment");
        builder.HasOne<Equipment>().WithMany().HasForeignKey(x => x.EquipmentId).OnDelete(DeleteBehavior.Cascade);
    }
}
