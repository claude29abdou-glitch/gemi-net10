using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Acquisitions.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "acquisitions");

            migrationBuilder.CreateTable(
                name: "acquisition_orders",
                schema: "acquisitions",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    kind = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "equipment"),
                    reference_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    reference_date = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    plan_year = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    is_out_of_plan = table.Column<bool>(type: "bit", nullable: false, defaultValue: false),
                    supplier_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    receiving_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    supplier_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    invoice_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    vat_rate = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    discount_rate = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Ordered"),
                    c_11_document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    exit_voucher_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    exit_voucher_date = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    received_at = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    created_by = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    unit_snapshot_json = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false, defaultValue: "{}"),
                    linked_existing_stock = table.Column<bool>(type: "bit", nullable: false, defaultValue: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_acquisition_orders", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "acquisition_attachments",
                schema: "acquisitions",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    order_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    step = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "general"),
                    file_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    file_path = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    file_size = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    file_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_acquisition_attachments", x => x.id);
                    table.ForeignKey(
                        name: "FK_acquisition_attachments_acquisition_orders_order_id",
                        column: x => x.order_id,
                        principalSchema: "acquisitions",
                        principalTable: "acquisition_orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "acquisition_order_equipment",
                schema: "acquisitions",
                columns: table => new
                {
                    order_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    linked_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    received_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_acquisition_order_equipment", x => new { x.order_id, x.equipment_id });
                    table.ForeignKey(
                        name: "FK_acquisition_order_equipment_acquisition_orders_order_id",
                        column: x => x.order_id,
                        principalSchema: "acquisitions",
                        principalTable: "acquisition_orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "acquisition_order_lines",
                schema: "acquisitions",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    order_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    line_order = table.Column<int>(type: "int", nullable: false, defaultValue: 1),
                    designation = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    quantity = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    quantity_received = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    unit_price = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    consumable_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    category_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    brand = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    metadata_json = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false, defaultValue: "{}"),
                    source_receipt_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_acquisition_order_lines", x => x.id);
                    table.ForeignKey(
                        name: "FK_acquisition_order_lines_acquisition_orders_order_id",
                        column: x => x.order_id,
                        principalSchema: "acquisitions",
                        principalTable: "acquisition_orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "idx_acq_attachments_order",
                schema: "acquisitions",
                table: "acquisition_attachments",
                columns: new[] { "order_id", "step" });

            migrationBuilder.CreateIndex(
                name: "idx_acquisition_order_equipment_order",
                schema: "acquisitions",
                table: "acquisition_order_equipment",
                columns: new[] { "order_id", "received_at" });

            migrationBuilder.CreateIndex(
                name: "IX_acquisition_order_equipment_equipment_id",
                schema: "acquisitions",
                table: "acquisition_order_equipment",
                column: "equipment_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "idx_acquisition_order_lines_order",
                schema: "acquisitions",
                table: "acquisition_order_lines",
                columns: new[] { "order_id", "line_order" });

            migrationBuilder.CreateIndex(
                name: "idx_acquisition_orders_kind",
                schema: "acquisitions",
                table: "acquisition_orders",
                columns: new[] { "kind", "status" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "acquisition_attachments",
                schema: "acquisitions");

            migrationBuilder.DropTable(
                name: "acquisition_order_equipment",
                schema: "acquisitions");

            migrationBuilder.DropTable(
                name: "acquisition_order_lines",
                schema: "acquisitions");

            migrationBuilder.DropTable(
                name: "acquisition_orders",
                schema: "acquisitions");
        }
    }
}
