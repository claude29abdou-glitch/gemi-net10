using GEMI.SharedKernel.Modules;
using GEMI.SharedKernel.Persistence;
using Microsoft.EntityFrameworkCore;
using GEMI.Modules.Documents.Core.Domain;

namespace GEMI.Modules.Documents.Core.Persistence;

/// <summary>DbContext du module Documents — schéma SQL « documents ».</summary>
public sealed class DocumentsDbContext(DbContextOptions<DocumentsDbContext> options, IDbSession? session)
    : ModuleDbContextBase(options, session)
{
    public const string SchemaName = "documents";

    public override string Schema => SchemaName;

    public DbSet<AccountingDocument> AccountingDocuments => Set<AccountingDocument>();
    public DbSet<AccountingDocumentSnapshot> AccountingDocumentSnapshots => Set<AccountingDocumentSnapshot>();
    public DbSet<AccountingDocumentLine> AccountingDocumentLines => Set<AccountingDocumentLine>();
    public DbSet<AccountingMovement> AccountingMovements => Set<AccountingMovement>();
    public DbSet<JournalC13Entry> JournalC13Entries => Set<JournalC13Entry>();

    protected override void ApplyModuleConfigurations(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(DocumentsDbContext).Assembly);
}

/// <summary>Utilisée uniquement par « dotnet ef migrations add ».</summary>
internal sealed class DocumentsDesignTimeFactory : DesignTimeContextFactory<DocumentsDbContext>
{
    protected override string SchemaName => DocumentsDbContext.SchemaName;
}
