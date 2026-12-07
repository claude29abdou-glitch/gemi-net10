using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using GEMI.Modules.Organisation.Core.Domain;

namespace GEMI.Modules.Organisation.Core.Persistence.Configurations;

// Généré depuis le schéma SQLite de GEMI (mêmes tables, colonnes, index et clés).
// Les références vers les tables d'un autre module restent de simples identifiants (isolation des modules).

internal sealed class OrganizationProfileConfiguration : IEntityTypeConfiguration<OrganizationProfile>
{
    public void Configure(EntityTypeBuilder<OrganizationProfile> builder)
    {
        builder.ToTable("organization_profile");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.SingletonKey).HasDefaultValue(1);
        builder.Property(x => x.LanguageCode).HasDefaultValue("ar");
        builder.Property(x => x.BackupDirectory).HasColumnType("nvarchar(max)").HasDefaultValue("");
        builder.Property(x => x.ConfiguredAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.InstitutionAcronymFr).HasDefaultValue("E.S.G");
        builder.HasIndex(x => x.SingletonKey).IsUnique();
    }
}

internal sealed class OrganizationalUnitConfiguration : IEntityTypeConfiguration<OrganizationalUnit>
{
    public void Configure(EntityTypeBuilder<OrganizationalUnit> builder)
    {
        builder.ToTable("organizational_units");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.IsAccountingEntity).HasDefaultValue(true);
        builder.Property(x => x.ParentId).HasMaxLength(100);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.ResponsiblePersonId).HasMaxLength(100);
        builder.Property(x => x.Observations).HasColumnType("nvarchar(max)");
        builder.HasIndex(x => x.Code).IsUnique();
        builder.HasOne<OrganizationalUnit>().WithMany().HasForeignKey(x => x.ParentId).OnDelete(DeleteBehavior.ClientSetNull);
    }
}

internal sealed class WarehouseConfiguration : IEntityTypeConfiguration<Warehouse>
{
    public void Configure(EntityTypeBuilder<Warehouse> builder)
    {
        builder.ToTable("warehouses");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.OrganizationalUnitId).HasMaxLength(100);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.Code).IsUnique();
        builder.HasOne<OrganizationalUnit>().WithMany().HasForeignKey(x => x.OrganizationalUnitId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class StorageLocationConfiguration : IEntityTypeConfiguration<StorageLocation>
{
    public void Configure(EntityTypeBuilder<StorageLocation> builder)
    {
        builder.ToTable("storage_locations");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.WarehouseId).HasMaxLength(100);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.Code).IsUnique();
        builder.HasOne<Warehouse>().WithMany().HasForeignKey(x => x.WarehouseId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class EquipmentCategoryConfiguration : IEntityTypeConfiguration<EquipmentCategory>
{
    public void Configure(EntityTypeBuilder<EquipmentCategory> builder)
    {
        builder.ToTable("equipment_categories");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.RequiresInventoryNumber).HasDefaultValue(true);
        builder.Property(x => x.RequiresSerialNumber).HasDefaultValue(true);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.MetadataSchema).HasColumnType("nvarchar(max)").HasDefaultValue("[]");
        builder.HasIndex(x => x.Code).IsUnique();
    }
}

internal sealed class ConsumableCategoryConfiguration : IEntityTypeConfiguration<ConsumableCategory>
{
    public void Configure(EntityTypeBuilder<ConsumableCategory> builder)
    {
        builder.ToTable("consumable_categories");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Description).HasColumnType("nvarchar(max)");
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.MetadataSchema).HasColumnType("nvarchar(max)").HasDefaultValue("[]");
        builder.HasIndex(x => x.Code).IsUnique();
    }
}

internal sealed class RankConfiguration : IEntityTypeConfiguration<Rank>
{
    public void Configure(EntityTypeBuilder<Rank> builder)
    {
        builder.ToTable("ranks");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Category).HasDefaultValue("OFFICER");
        builder.Property(x => x.SortOrder).HasDefaultValue(0);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.Code).IsUnique();
    }
}

internal sealed class PositionConfiguration : IEntityTypeConfiguration<Position>
{
    public void Configure(EntityTypeBuilder<Position> builder)
    {
        builder.ToTable("positions");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Description).HasColumnType("nvarchar(max)");
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.Code).IsUnique();
    }
}

internal sealed class JobPostConfiguration : IEntityTypeConfiguration<JobPost>
{
    public void Configure(EntityTypeBuilder<JobPost> builder)
    {
        builder.ToTable("job_posts");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Description).HasColumnType("nvarchar(max)");
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.Code).IsUnique();
    }
}

internal sealed class PersonConfiguration : IEntityTypeConfiguration<Person>
{
    public void Configure(EntityTypeBuilder<Person> builder)
    {
        builder.ToTable("personnel");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.OrganizationalUnitId).HasMaxLength(100);
        builder.Property(x => x.PositionId).HasMaxLength(100);
        builder.Property(x => x.JobPostId).HasMaxLength(100);
        builder.Property(x => x.Status).HasDefaultValue("ACTIVE");
        builder.Property(x => x.Observations).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.RankId).HasMaxLength(100);
        builder.Property(x => x.IsUnitHead).HasDefaultValue(false);
        builder.HasIndex(x => x.PositionId).HasDatabaseName("idx_personnel_position");
        builder.HasIndex(x => x.OrganizationalUnitId).HasDatabaseName("idx_personnel_unit");
        builder.HasIndex(x => x.Matricule).IsUnique();
        builder.HasOne<Rank>().WithMany().HasForeignKey(x => x.RankId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<JobPost>().WithMany().HasForeignKey(x => x.JobPostId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<Position>().WithMany().HasForeignKey(x => x.PositionId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<OrganizationalUnit>().WithMany().HasForeignKey(x => x.OrganizationalUnitId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class PersonnelAssignmentHistoryConfiguration : IEntityTypeConfiguration<PersonnelAssignmentHistory>
{
    public void Configure(EntityTypeBuilder<PersonnelAssignmentHistory> builder)
    {
        builder.ToTable("personnel_assignment_history");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.PersonnelId).HasMaxLength(100);
        builder.Property(x => x.OrganizationalUnitId).HasMaxLength(100);
        builder.Property(x => x.PositionId).HasMaxLength(100);
        builder.Property(x => x.JobPostId).HasMaxLength(100);
        builder.Property(x => x.ChangeReason).HasColumnType("nvarchar(max)");
        builder.Property(x => x.SnapshotJson).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.PersonnelId, x.EffectiveFrom }).HasDatabaseName("idx_personnel_history_person");
        builder.HasOne<JobPost>().WithMany().HasForeignKey(x => x.JobPostId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<Position>().WithMany().HasForeignKey(x => x.PositionId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<OrganizationalUnit>().WithMany().HasForeignKey(x => x.OrganizationalUnitId).OnDelete(DeleteBehavior.SetNull);
        builder.HasOne<Person>().WithMany().HasForeignKey(x => x.PersonnelId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class ReferenceValueConfiguration : IEntityTypeConfiguration<ReferenceValue>
{
    public void Configure(EntityTypeBuilder<ReferenceValue> builder)
    {
        builder.ToTable("reference_values");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Description).HasColumnType("nvarchar(max)");
        builder.Property(x => x.ParentId).HasMaxLength(100);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.SortOrder).HasDefaultValue(0);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.ReferenceType, x.IsActive, x.SortOrder }).HasDatabaseName("idx_reference_values_type");
        builder.HasIndex(x => new { x.ReferenceType, x.Code }).IsUnique();
        builder.HasOne<ReferenceValue>().WithMany().HasForeignKey(x => x.ParentId).OnDelete(DeleteBehavior.ClientSetNull);
    }
}

internal sealed class SettingConfiguration : IEntityTypeConfiguration<Setting>
{
    public void Configure(EntityTypeBuilder<Setting> builder)
    {
        builder.ToTable("settings");
        builder.HasKey(x => x.Key);
        builder.Property(x => x.Key).HasColumnName("key").HasMaxLength(100);
        builder.Property(x => x.Value).HasColumnType("nvarchar(max)");
        builder.Property(x => x.Description).HasColumnType("nvarchar(max)");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
    }
}
