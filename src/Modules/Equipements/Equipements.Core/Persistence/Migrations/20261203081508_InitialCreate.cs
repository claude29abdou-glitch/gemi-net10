using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Equipements.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "equipements");

            migrationBuilder.CreateTable(
                name: "equipment",
                schema: "equipements",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    inventory_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    designation = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    category_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    brand = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    model = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    serial_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    accounting_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    custodian_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    location_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    technical_state = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Functional"),
                    accounting_state = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Registered"),
                    logistic_state = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "InStock"),
                    acquisition_date = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    metadata_json = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false, defaultValue: "{}"),
                    parent_lot_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_equipment", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "equipment_assignments",
                schema: "equipements",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    personnel_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    organizational_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    assignment_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "ASSIGNMENT"),
                    effective_from = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    effective_to = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    snapshot_json = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_equipment_assignments", x => x.id);
                    table.ForeignKey(
                        name: "FK_equipment_assignments_equipment_equipment_id",
                        column: x => x.equipment_id,
                        principalSchema: "equipements",
                        principalTable: "equipment",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "equipment_components",
                schema: "equipements",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    component_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "OTHER"),
                    designation = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    brand = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    model = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    serial_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    sort_order = table.Column<int>(type: "int", nullable: false, defaultValue: 0),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    installed_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    removed_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    original_equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    parent_lot_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "InLot"),
                    source_notes = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    detached_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    c_12_document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    inventory_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    category_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    quantity = table.Column<int>(type: "int", nullable: false, defaultValue: 1)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_equipment_components", x => x.id);
                    table.ForeignKey(
                        name: "FK_equipment_components_equipment_equipment_id",
                        column: x => x.equipment_id,
                        principalSchema: "equipements",
                        principalTable: "equipment",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_equipment_components_equipment_original_equipment_id",
                        column: x => x.original_equipment_id,
                        principalSchema: "equipements",
                        principalTable: "equipment",
                        principalColumn: "id");
                });

            migrationBuilder.CreateTable(
                name: "equipment_management_history",
                schema: "equipements",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    old_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    new_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    old_unit_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    new_unit_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    warehouse_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    actor_user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    changed_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_equipment_management_history", x => x.id);
                    table.ForeignKey(
                        name: "FK_equipment_management_history_equipment_equipment_id",
                        column: x => x.equipment_id,
                        principalSchema: "equipements",
                        principalTable: "equipment",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "idx_equipment_category",
                schema: "equipements",
                table: "equipment",
                column: "category_id");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_custodian",
                schema: "equipements",
                table: "equipment",
                column: "custodian_unit_id");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_inventory_number",
                schema: "equipements",
                table: "equipment",
                column: "inventory_number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "idx_equipment_location",
                schema: "equipements",
                table: "equipment",
                column: "location_id");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_parent_lot",
                schema: "equipements",
                table: "equipment",
                column: "parent_lot_number");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_assignments_equipment",
                schema: "equipements",
                table: "equipment_assignments",
                columns: new[] { "equipment_id", "effective_from" });

            migrationBuilder.CreateIndex(
                name: "idx_equipment_assignments_personnel",
                schema: "equipements",
                table: "equipment_assignments",
                columns: new[] { "personnel_id", "effective_from" });

            migrationBuilder.CreateIndex(
                name: "idx_equipment_components_cat",
                schema: "equipements",
                table: "equipment_components",
                column: "category_id");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_components_equipment",
                schema: "equipements",
                table: "equipment_components",
                columns: new[] { "equipment_id", "is_active", "sort_order" });

            migrationBuilder.CreateIndex(
                name: "idx_equipment_components_inv",
                schema: "equipements",
                table: "equipment_components",
                column: "inventory_number");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_components_orig",
                schema: "equipements",
                table: "equipment_components",
                column: "original_equipment_id");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_components_serial",
                schema: "equipements",
                table: "equipment_components",
                column: "serial_number");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_components_status",
                schema: "equipements",
                table: "equipment_components",
                column: "status");

            migrationBuilder.CreateIndex(
                name: "idx_equipment_management_history",
                schema: "equipements",
                table: "equipment_management_history",
                columns: new[] { "equipment_id", "changed_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "equipment_assignments",
                schema: "equipements");

            migrationBuilder.DropTable(
                name: "equipment_components",
                schema: "equipements");

            migrationBuilder.DropTable(
                name: "equipment_management_history",
                schema: "equipements");

            migrationBuilder.DropTable(
                name: "equipment",
                schema: "equipements");
        }
    }
}
