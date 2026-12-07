using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using GEMI.Modules.Maintenance.Core.Domain;

namespace GEMI.Modules.Maintenance.Core.Persistence.Configurations;

// Généré depuis le schéma SQLite de GEMI (mêmes tables, colonnes, index et clés).
// Les références vers les tables d'un autre module restent de simples identifiants (isolation des modules).

internal sealed class MaintenanceCaseConfiguration : IEntityTypeConfiguration<MaintenanceCase>
{
    public void Configure(EntityTypeBuilder<MaintenanceCase> builder)
    {
        builder.ToTable("maintenance_cases");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.Status).HasDefaultValue("Internal");
        builder.Property(x => x.HolderPersonnelId).HasMaxLength(100);
        builder.Property(x => x.HolderUnitId).HasMaxLength(100);
        builder.Property(x => x.MaintenanceUnitId).HasMaxLength(100);
        builder.Property(x => x.FaultDescription).HasColumnType("nvarchar(max)");
        builder.Property(x => x.Accessories).HasColumnType("nvarchar(max)");
        builder.Property(x => x.PreviousLocationId).HasMaxLength(100);
        builder.Property(x => x.InternalDiagnosis).HasColumnType("nvarchar(max)");
        builder.Property(x => x.InternalWork).HasColumnType("nvarchar(max)");
        builder.Property(x => x.ExternalReason).HasColumnType("nvarchar(max)");
        builder.Property(x => x.C7DocumentId).HasMaxLength(100);
        builder.Property(x => x.ExternalWork).HasColumnType("nvarchar(max)");
        builder.Property(x => x.IrreparableReport).HasColumnType("nvarchar(max)");
        builder.Property(x => x.ReintegrationDocumentId).HasMaxLength(100);
        builder.Property(x => x.InterventionSummary).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.Status, x.CreatedAt }).HasDatabaseName("idx_maintenance_cases_status");
        builder.HasIndex(x => new { x.EquipmentId, x.Status }).HasDatabaseName("idx_maintenance_cases_equipment");
    }
}

internal sealed class MaintenanceCaseEventConfiguration : IEntityTypeConfiguration<MaintenanceCaseEvent>
{
    public void Configure(EntityTypeBuilder<MaintenanceCaseEvent> builder)
    {
        builder.ToTable("maintenance_case_events");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.CaseId).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.Details).HasColumnType("nvarchar(max)");
        builder.Property(x => x.DocumentId).HasMaxLength(100);
        builder.Property(x => x.ActorUserId).HasMaxLength(100);
        builder.Property(x => x.OccurredAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.CaseId, x.OccurredAt }).HasDatabaseName("idx_maintenance_case_events_case");
        builder.HasOne<MaintenanceCase>().WithMany().HasForeignKey(x => x.CaseId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class MaintenanceInterventionConfiguration : IEntityTypeConfiguration<MaintenanceIntervention>
{
    public void Configure(EntityTypeBuilder<MaintenanceIntervention> builder)
    {
        builder.ToTable("maintenance_interventions");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.DocumentId).HasMaxLength(100);
        builder.Property(x => x.InterventionType).HasDefaultValue("Corrective");
        builder.Property(x => x.FaultDescription).HasColumnType("nvarchar(max)");
        builder.Property(x => x.Diagnostic).HasColumnType("nvarchar(max)");
        builder.Property(x => x.WorkPerformed).HasColumnType("nvarchar(max)");
        builder.Property(x => x.PartsReplaced).HasColumnType("nvarchar(max)");
        builder.Property(x => x.Cost).HasDefaultValue(0m);
        builder.Property(x => x.StartedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.ResultStatus).HasDefaultValue("Completed");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.EquipmentId).HasDatabaseName("idx_maintenance_equipment");
    }
}
