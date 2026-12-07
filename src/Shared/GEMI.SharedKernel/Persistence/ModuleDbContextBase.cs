using System.Text;
using Microsoft.EntityFrameworkCore;

namespace GEMI.SharedKernel.Persistence;

/// <summary>
/// Base des DbContext de module : un schéma SQL par module, noms de colonnes en snake_case
/// (identiques à l'ancienne base SQLite, ce qui garde l'import et les requêtes Dapper simples),
/// connexion et transaction partagées via <see cref="IDbSession"/>.
/// </summary>
public abstract class ModuleDbContextBase : DbContext
{
    protected ModuleDbContextBase(DbContextOptions options, IDbSession? session) : base(options)
    {
        session?.Enlist(this);
    }

    /// <summary>Schéma SQL du module (ex. "equipements").</summary>
    public abstract string Schema { get; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        base.ConfigureConventions(configurationBuilder);
        // Textes courts par défaut ; les textes longs (notes, JSON) sont déclarés nvarchar(max) explicitement.
        configurationBuilder.Properties<string>().HaveMaxLength(400);
        configurationBuilder.Properties<decimal>().HavePrecision(18, 4);
        configurationBuilder.Properties<DateTime>().HaveColumnType("datetime2(0)");
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema(Schema);
        base.OnModelCreating(modelBuilder);
        ApplyModuleConfigurations(modelBuilder);

        foreach (var entity in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entity.GetProperties())
            {
                var storeName = property.GetColumnName();
                if (storeName == property.Name)
                {
                    property.SetColumnName(ToSnakeCase(property.Name));
                }
            }
        }
    }

    /// <summary>Appliquer ici les IEntityTypeConfiguration du module.</summary>
    protected abstract void ApplyModuleConfigurations(ModelBuilder modelBuilder);

    public static string ToSnakeCase(string name)
    {
        var sb = new StringBuilder(name.Length + 8);
        for (var i = 0; i < name.Length; i++)
        {
            var c = name[i];
            if (char.IsUpper(c))
            {
                if (i > 0 && (!char.IsUpper(name[i - 1]) || (i + 1 < name.Length && char.IsLower(name[i + 1]))))
                {
                    sb.Append('_');
                }
                sb.Append(char.ToLowerInvariant(c));
            }
            else
            {
                sb.Append(c);
            }
        }
        return sb.ToString();
    }
}
