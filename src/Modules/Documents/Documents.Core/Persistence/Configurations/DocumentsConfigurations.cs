using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using GEMI.Modules.Documents.Core.Domain;

namespace GEMI.Modules.Documents.Core.Persistence.Configurations;

// Généré depuis le schéma SQLite de GEMI (mêmes tables, colonnes, index et clés).
// Les références vers les tables d'un autre module restent de simples identifiants (isolation des modules).

internal sealed class AccountingDocumentConfiguration : IEntityTypeConfiguration<AccountingDocument>
{
    public void Configure(EntityTypeBuilder<AccountingDocument> builder)
    {
        builder.ToTable("accounting_documents");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Title).HasColumnType("nvarchar(max)");
        builder.Property(x => x.IssuedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.Status).HasDefaultValue("Draft");
        builder.Property(x => x.SourceUnitId).HasMaxLength(100);
        builder.Property(x => x.TargetUnitId).HasMaxLength(100);
        builder.Property(x => x.RemittingAccountantId).HasMaxLength(100);
        builder.Property(x => x.ReceivingAccountantId).HasMaxLength(100);
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.PersonnelId).HasMaxLength(100);
        builder.Property(x => x.PositionId).HasMaxLength(100);
        builder.Property(x => x.IsOutOfPlan).HasDefaultValue(false);
        builder.Property(x => x.SentByUserId).HasMaxLength(100);
        builder.HasIndex(x => x.Status).HasDatabaseName("idx_documents_status");
        builder.HasIndex(x => x.Type).HasDatabaseName("idx_documents_type");
        builder.HasIndex(x => x.Number).IsUnique();
    }
}

internal sealed class AccountingDocumentSnapshotConfiguration : IEntityTypeConfiguration<AccountingDocumentSnapshot>
{
    public void Configure(EntityTypeBuilder<AccountingDocumentSnapshot> builder)
    {
        builder.ToTable("accounting_document_snapshots");
        builder.HasKey(x => x.DocumentId);
        builder.Property(x => x.DocumentId).HasMaxLength(100);
        builder.Property(x => x.PayloadJson).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasOne<AccountingDocument>().WithMany().HasForeignKey(x => x.DocumentId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class AccountingDocumentLineConfiguration : IEntityTypeConfiguration<AccountingDocumentLine>
{
    public void Configure(EntityTypeBuilder<AccountingDocumentLine> builder)
    {
        builder.ToTable("accounting_document_lines");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.DocumentId).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.LineOrder).HasDefaultValue(1);
        builder.Property(x => x.Nomenclature).HasColumnType("nvarchar(max)");
        builder.Property(x => x.MaterialDetails).HasColumnType("nvarchar(max)");
        builder.Property(x => x.QuantityRequested).HasDefaultValue(1m);
        builder.Property(x => x.QuantityDelivered).HasDefaultValue(1m);
        builder.Property(x => x.QuantityRemaining).HasDefaultValue(0m);
        builder.Property(x => x.AuditNote).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.VerificationNote).HasColumnType("nvarchar(max)");
        builder.Property(x => x.ConsumableId).HasMaxLength(100);
        builder.Property(x => x.ComponentId).HasMaxLength(100);
        builder.HasIndex(x => x.EquipmentId).HasDatabaseName("idx_document_lines_equipment");
        builder.HasIndex(x => new { x.DocumentId, x.LineOrder }).HasDatabaseName("idx_document_lines_document");
        builder.HasOne<AccountingDocument>().WithMany().HasForeignKey(x => x.DocumentId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class AccountingMovementConfiguration : IEntityTypeConfiguration<AccountingMovement>
{
    public void Configure(EntityTypeBuilder<AccountingMovement> builder)
    {
        builder.ToTable("accounting_movements");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.DocumentId).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.Impacts).HasColumnType("nvarchar(max)");
        builder.Property(x => x.OccurredAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.ActorUserId).HasMaxLength(100);
        builder.Property(x => x.IdempotencyKey).HasColumnType("nvarchar(max)");
        builder.Property(x => x.BeforeState).HasColumnType("nvarchar(max)");
        builder.Property(x => x.AfterState).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.EquipmentId).HasDatabaseName("idx_movements_equipment");
        builder.HasIndex(x => x.DocumentId).HasDatabaseName("idx_movements_document");
        builder.HasOne<AccountingDocument>().WithMany().HasForeignKey(x => x.DocumentId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class JournalC13EntryConfiguration : IEntityTypeConfiguration<JournalC13Entry>
{
    public void Configure(EntityTypeBuilder<JournalC13Entry> builder)
    {
        builder.ToTable("journal_c13");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.MovementId).HasMaxLength(100);
        builder.Property(x => x.RecordedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.Details).HasColumnType("nvarchar(max)");
        builder.HasOne<AccountingMovement>().WithMany().HasForeignKey(x => x.MovementId).OnDelete(DeleteBehavior.Cascade);
    }
}
