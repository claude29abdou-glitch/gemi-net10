using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Maintenance.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class NomsColonnesNumerotees : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "c_7_document_id",
                schema: "maintenance",
                table: "maintenance_cases",
                newName: "c7_document_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "c7_document_id",
                schema: "maintenance",
                table: "maintenance_cases",
                newName: "c_7_document_id");
        }
    }
}
