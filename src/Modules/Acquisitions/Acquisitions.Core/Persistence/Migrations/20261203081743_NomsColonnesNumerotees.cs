using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Acquisitions.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class NomsColonnesNumerotees : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "c_11_document_id",
                schema: "acquisitions",
                table: "acquisition_orders",
                newName: "c11_document_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "c11_document_id",
                schema: "acquisitions",
                table: "acquisition_orders",
                newName: "c_11_document_id");
        }
    }
}
