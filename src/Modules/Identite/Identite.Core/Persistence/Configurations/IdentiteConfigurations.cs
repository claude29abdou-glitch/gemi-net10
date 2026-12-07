using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using GEMI.Modules.Identite.Core.Domain;

namespace GEMI.Modules.Identite.Core.Persistence.Configurations;

// Généré depuis le schéma SQLite de GEMI (mêmes tables, colonnes, index et clés).
// Les références vers les tables d'un autre module restent de simples identifiants (isolation des modules).

internal sealed class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> builder)
    {
        builder.ToTable("users");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.PasswordHash).HasDefaultValue("");
        builder.Property(x => x.MustChangePassword).HasDefaultValue(false);
        builder.Property(x => x.Role).HasDefaultValue("VIEWER");
        builder.Property(x => x.IsActive).HasDefaultValue(true);
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.Username).IsUnique();
    }
}

internal sealed class AppSecretConfiguration : IEntityTypeConfiguration<AppSecret>
{
    public void Configure(EntityTypeBuilder<AppSecret> builder)
    {
        builder.ToTable("app_secrets");
        builder.HasKey(x => x.Name);
        builder.Property(x => x.Name).HasMaxLength(100);
        builder.Property(x => x.Value).HasColumnType("nvarchar(max)");
    }
}

internal sealed class SecurityLockoutConfiguration : IEntityTypeConfiguration<SecurityLockout>
{
    public void Configure(EntityTypeBuilder<SecurityLockout> builder)
    {
        builder.ToTable("security_lockouts");
        builder.HasKey(x => new { x.Scope, x.UserId });
        builder.Property(x => x.Scope).HasMaxLength(100);
        builder.Property(x => x.UserId).HasMaxLength(100);
        builder.Property(x => x.Failures).HasDefaultValue(0);
        builder.Property(x => x.LockedUntil).HasDefaultValue(0L);
        builder.Property(x => x.UpdatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
    }
}

internal sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> builder)
    {
        builder.ToTable("audit_logs");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasMaxLength(100);
        builder.Property(x => x.UserId).HasMaxLength(100);
        builder.Property(x => x.EntityId).HasMaxLength(100);
        builder.Property(x => x.Details).HasColumnType("nvarchar(max)");
        builder.Property(x => x.CreatedAt).HasDefaultValueSql("SYSUTCDATETIME()");
        builder.HasIndex(x => x.CreatedAt).HasDatabaseName("idx_audit_logs_created");
    }
}
