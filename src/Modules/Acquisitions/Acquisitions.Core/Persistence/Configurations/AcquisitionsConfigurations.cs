using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using GEMI.Modules.Acquisitions.Core.Domain;

namespace GEMI.Modules.Acquisitions.Core.Persistence.Configurations;

// Généré depuis le schéma SQLite de GEMI (mêmes tables, colonnes, index et clés).
// Les références vers les tables d'un autre module restent de simples identifiants (isolation des modules).

internal sealed class AcquisitionOrderConfiguration : IEntityTypeConfiguration<AcquisitionOrder>
{
    public void Configure(EntityTypeBuilder<AcquisitionOrder> builder)
    {
        builder.ToTable("acquisition_orders");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.Kind).HasDefaultValue("equipment");
        builder.Property(x => x.IsOutOfPlan).HasDefaultValue(false);
        builder.Property(x => x.SupplierUnitId).HasMaxLength(100);
        builder.Property(x => x.ReceivingUnitId).HasMaxLength(100);
        builder.Property(x => x.VatRate).HasDefaultValue(0m);
        builder.Property(x => x.DiscountRate).HasDefaultValue(0m);
        builder.Property(x => x.Status).HasDefaultValue("Ordered");
        builder.Property(x => x.C11DocumentId).HasMaxLength(100);
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UnitSnapshotJson).HasColumnType("nvarchar(max)").HasDefaultValue("{}");
        builder.Property(x => x.LinkedExistingStock).HasDefaultValue(false);
        builder.HasIndex(x => new { x.Kind, x.Status }).HasDatabaseName("idx_acquisition_orders_kind");
    }
}

internal sealed class AcquisitionOrderLineConfiguration : IEntityTypeConfiguration<AcquisitionOrderLine>
{
    public void Configure(EntityTypeBuilder<AcquisitionOrderLine> builder)
    {
        builder.ToTable("acquisition_order_lines");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.OrderId).HasMaxLength(100);
        builder.Property(x => x.LineOrder).HasDefaultValue(1);
        builder.Property(x => x.Designation).HasColumnType("nvarchar(max)");
        builder.Property(x => x.Quantity).HasDefaultValue(0m);
        builder.Property(x => x.QuantityReceived).HasDefaultValue(0m);
        builder.Property(x => x.UnitPrice).HasDefaultValue(0m);
        builder.Property(x => x.ConsumableId).HasMaxLength(100);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.CategoryId).HasMaxLength(100);
        builder.Property(x => x.MetadataJson).HasColumnType("nvarchar(max)").HasDefaultValue("{}");
        builder.Property(x => x.SourceReceiptId).HasMaxLength(100);
        builder.HasIndex(x => new { x.OrderId, x.LineOrder }).HasDatabaseName("idx_acquisition_order_lines_order");
        builder.HasOne<AcquisitionOrder>().WithMany().HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class AcquisitionOrderEquipmentConfiguration : IEntityTypeConfiguration<AcquisitionOrderEquipment>
{
    public void Configure(EntityTypeBuilder<AcquisitionOrderEquipment> builder)
    {
        builder.ToTable("acquisition_order_equipment");
        builder.HasKey(x => new { x.OrderId, x.EquipmentId });
        builder.Property(x => x.OrderId).HasMaxLength(100);
        builder.Property(x => x.EquipmentId).HasMaxLength(100);
        builder.Property(x => x.LinkedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.OrderId, x.ReceivedAt }).HasDatabaseName("idx_acquisition_order_equipment_order");
        builder.HasIndex(x => x.EquipmentId).IsUnique();
        builder.HasOne<AcquisitionOrder>().WithMany().HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class AcquisitionAttachmentConfiguration : IEntityTypeConfiguration<AcquisitionAttachment>
{
    public void Configure(EntityTypeBuilder<AcquisitionAttachment> builder)
    {
        builder.ToTable("acquisition_attachments");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.OrderId).HasMaxLength(100);
        builder.Property(x => x.Step).HasDefaultValue("general");
        builder.Property(x => x.FilePath).HasColumnType("nvarchar(max)");
        builder.Property(x => x.FileSize).HasDefaultValue(0L);
        builder.Property(x => x.Notes).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => new { x.OrderId, x.Step }).HasDatabaseName("idx_acq_attachments_order");
        builder.HasOne<AcquisitionOrder>().WithMany().HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Cascade);
    }
}
