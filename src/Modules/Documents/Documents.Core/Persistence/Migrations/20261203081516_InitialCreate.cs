using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Documents.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "documents");

            migrationBuilder.CreateTable(
                name: "accounting_documents",
                schema: "documents",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    title = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    issued_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Draft"),
                    source_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    target_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    remitting_accountant_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    remitting_validated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    receiving_accountant_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    receiving_validated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    executed_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    rule_version = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    personnel_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    position_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    movement_order_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    movement_order_date = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    equipment_plan_year = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    exit_voucher_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    exit_voucher_date = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    is_out_of_plan = table.Column<bool>(type: "bit", nullable: false, defaultValue: false),
                    sent_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    sent_by_user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    cancelled_original_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_accounting_documents", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "accounting_document_lines",
                schema: "documents",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    line_order = table.Column<int>(type: "int", nullable: false, defaultValue: 1),
                    article_code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    nomenclature = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    material_details = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    registration_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    quantity_requested = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 1m),
                    quantity_delivered = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 1m),
                    quantity_remaining = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false, defaultValue: 0m),
                    unit_price = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: true),
                    quantity_after = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: true),
                    audit_note = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    quantity_invoiced = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: true),
                    account_code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    verification_note = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    storage_position = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    unit_or_service = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    resulting_technical_state = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    consumable_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    serial_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    component_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    parent_inventory_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_accounting_document_lines", x => x.id);
                    table.ForeignKey(
                        name: "FK_accounting_document_lines_accounting_documents_document_id",
                        column: x => x.document_id,
                        principalSchema: "documents",
                        principalTable: "accounting_documents",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "accounting_document_snapshots",
                schema: "documents",
                columns: table => new
                {
                    document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    payload_json = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_accounting_document_snapshots", x => x.document_id);
                    table.ForeignKey(
                        name: "FK_accounting_document_snapshots_accounting_documents_document_id",
                        column: x => x.document_id,
                        principalSchema: "documents",
                        principalTable: "accounting_documents",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "accounting_movements",
                schema: "documents",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    document_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    document_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    movement_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    scope = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    impacts = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    occurred_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    actor_user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    idempotency_key = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    rule_version = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    before_state = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    after_state = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_accounting_movements", x => x.id);
                    table.ForeignKey(
                        name: "FK_accounting_movements_accounting_documents_document_id",
                        column: x => x.document_id,
                        principalSchema: "documents",
                        principalTable: "accounting_documents",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "journal_c13",
                schema: "documents",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    movement_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    document_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    recorded_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    direction = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    details = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_journal_c13", x => x.id);
                    table.ForeignKey(
                        name: "FK_journal_c13_accounting_movements_movement_id",
                        column: x => x.movement_id,
                        principalSchema: "documents",
                        principalTable: "accounting_movements",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "idx_document_lines_document",
                schema: "documents",
                table: "accounting_document_lines",
                columns: new[] { "document_id", "line_order" });

            migrationBuilder.CreateIndex(
                name: "idx_document_lines_equipment",
                schema: "documents",
                table: "accounting_document_lines",
                column: "equipment_id");

            migrationBuilder.CreateIndex(
                name: "idx_documents_status",
                schema: "documents",
                table: "accounting_documents",
                column: "status");

            migrationBuilder.CreateIndex(
                name: "idx_documents_type",
                schema: "documents",
                table: "accounting_documents",
                column: "type");

            migrationBuilder.CreateIndex(
                name: "IX_accounting_documents_number",
                schema: "documents",
                table: "accounting_documents",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "idx_movements_document",
                schema: "documents",
                table: "accounting_movements",
                column: "document_id");

            migrationBuilder.CreateIndex(
                name: "idx_movements_equipment",
                schema: "documents",
                table: "accounting_movements",
                column: "equipment_id");

            migrationBuilder.CreateIndex(
                name: "IX_journal_c13_movement_id",
                schema: "documents",
                table: "journal_c13",
                column: "movement_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "accounting_document_lines",
                schema: "documents");

            migrationBuilder.DropTable(
                name: "accounting_document_snapshots",
                schema: "documents");

            migrationBuilder.DropTable(
                name: "journal_c13",
                schema: "documents");

            migrationBuilder.DropTable(
                name: "accounting_movements",
                schema: "documents");

            migrationBuilder.DropTable(
                name: "accounting_documents",
                schema: "documents");
        }
    }
}
