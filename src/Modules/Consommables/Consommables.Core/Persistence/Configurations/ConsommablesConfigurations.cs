using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using GEMI.Modules.Consommables.Core.Domain;

namespace GEMI.Modules.Consommables.Core.Persistence.Configurations;

// Généré depuis le schéma SQLite de GEMI (mêmes tables, colonnes, index et clés).
// Les références vers les tables d'un autre module restent de simples identifiants (isolation des modules).

internal sealed class ConsumableConfiguration : IEntityTypeConfiguration<Consumable>
{
    public void Configure(EntityTypeBuilder<Consumable> builder)
    {
        builder.ToTable("consumables");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Designation).HasColumnType("nvarchar(max)");
        builder.Property(x => x.UnitOfMeasure).HasDefaultValue("Unité");
        builder.Property(x => x.StockQuantity).HasDefaultValue(0m);
        builder.Property(x => x.MinimumStock).HasDefaultValue(0m);
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.CategoryId).HasMaxLength(100);
        builder.Property(x => x.MetadataJson).HasColumnType("nvarchar(max)").HasDefaultValue("{}");
        builder.Property(x => x.WarehouseId).HasMaxLength(100);
        builder.HasIndex(x => x.Code).HasDatabaseName("idx_consumables_code");
        builder.HasIndex(x => x.Code).IsUnique();
    }
}

internal sealed class ConsumableReceiptConfiguration : IEntityTypeConfiguration<ConsumableReceipt>
{
    public void Configure(EntityTypeBuilder<ConsumableReceipt> builder)
    {
        builder.ToTable("consumable_receipts");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.ConsumableId).HasMaxLength(100);
        builder.Property(x => x.UnitPrice).HasDefaultValue(0m);
        builder.Property(x => x.VatRate).HasDefaultValue(0m);
        builder.Property(x => x.DiscountRate).HasDefaultValue(0m);
        builder.Property(x => x.TotalExcludingTax).HasDefaultValue(0m);
        builder.Property(x => x.TotalIncludingTax).HasDefaultValue(0m);
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.ActorUserId).HasMaxLength(100);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.AcquisitionOrderId).HasMaxLength(100);
        builder.HasIndex(x => new { x.ConsumableId, x.ReceiptDate }).HasDatabaseName("idx_consumable_receipts_article");
        builder.HasOne<Consumable>().WithMany().HasForeignKey(x => x.ConsumableId).OnDelete(DeleteBehavior.ClientSetNull);
    }
}

internal sealed class ConsumableMovementConfiguration : IEntityTypeConfiguration<ConsumableMovement>
{
    public void Configure(EntityTypeBuilder<ConsumableMovement> builder)
    {
        builder.ToTable("consumable_movements");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.ConsumableId).HasMaxLength(100);
        builder.Property(x => x.DocumentId).HasMaxLength(100);
        builder.Property(x => x.PersonnelId).HasMaxLength(100);
        builder.Property(x => x.OrganizationalUnitId).HasMaxLength(100);
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.ActorUserId).HasMaxLength(100);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.DocumentId).HasDatabaseName("idx_consumable_movements_document");
        builder.HasIndex(x => new { x.ConsumableId, x.OccurredAt }).HasDatabaseName("idx_consumable_movements_article");
        builder.HasOne<Consumable>().WithMany().HasForeignKey(x => x.ConsumableId).OnDelete(DeleteBehavior.ClientSetNull);
    }
}
