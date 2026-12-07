using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Equipements.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class NomsColonnesNumerotees : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "c_12_document_id",
                schema: "equipements",
                table: "equipment_components",
                newName: "c12_document_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "c12_document_id",
                schema: "equipements",
                table: "equipment_components",
                newName: "c_12_document_id");
        }
    }
}
