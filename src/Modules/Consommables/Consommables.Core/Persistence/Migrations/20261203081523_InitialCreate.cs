using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Consommables.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "consommables");

            migrationBuilder.CreateTable(
                name: "consumables",
                schema: "consommables",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    designation = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    category = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    unit_of_measure = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Unité"),
                    stock_quantity = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    minimum_stock = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    category_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    metadata_json = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false, defaultValue: "{}"),
                    warehouse_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_consumables", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "consumable_movements",
                schema: "consommables",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    consumable_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    movement_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    quantity = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    personnel_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    organizational_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    reference_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    occurred_at = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    actor_user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_consumable_movements", x => x.id);
                    table.ForeignKey(
                        name: "FK_consumable_movements_consumables_consumable_id",
                        column: x => x.consumable_id,
                        principalSchema: "consommables",
                        principalTable: "consumables",
                        principalColumn: "id");
                });

            migrationBuilder.CreateTable(
                name: "consumable_receipts",
                schema: "consommables",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    consumable_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    purchase_order_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    supplier_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    invoice_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    receipt_date = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    quantity = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    unit_price = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    vat_rate = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    discount_rate = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    total_excluding_tax = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    total_including_tax = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    actor_user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    acquisition_order_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_consumable_receipts", x => x.id);
                    table.ForeignKey(
                        name: "FK_consumable_receipts_consumables_consumable_id",
                        column: x => x.consumable_id,
                        principalSchema: "consommables",
                        principalTable: "consumables",
                        principalColumn: "id");
                });

            migrationBuilder.CreateIndex(
                name: "idx_consumable_movements_article",
                schema: "consommables",
                table: "consumable_movements",
                columns: new[] { "consumable_id", "occurred_at" });

            migrationBuilder.CreateIndex(
                name: "idx_consumable_movements_document",
                schema: "consommables",
                table: "consumable_movements",
                column: "document_id");

            migrationBuilder.CreateIndex(
                name: "idx_consumable_receipts_article",
                schema: "consommables",
                table: "consumable_receipts",
                columns: new[] { "consumable_id", "receipt_date" });

            migrationBuilder.CreateIndex(
                name: "idx_consumables_code",
                schema: "consommables",
                table: "consumables",
                column: "code",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "consumable_movements",
                schema: "consommables");

            migrationBuilder.DropTable(
                name: "consumable_receipts",
                schema: "consommables");

            migrationBuilder.DropTable(
                name: "consumables",
                schema: "consommables");
        }
    }
}
