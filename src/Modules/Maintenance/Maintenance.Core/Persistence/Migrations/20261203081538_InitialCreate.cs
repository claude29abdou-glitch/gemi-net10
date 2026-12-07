using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Maintenance.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "maintenance");

            migrationBuilder.CreateTable(
                name: "maintenance_cases",
                schema: "maintenance",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Internal"),
                    deposit_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    deposited_at = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    depositor_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    holder_personnel_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    holder_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    holder_position = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    maintenance_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    fault_description = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    accessories = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    previous_logistic_state = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    previous_technical_state = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    previous_location_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    internal_diagnosis = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    internal_work = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    internal_technician = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    external_reason = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    external_service = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    external_sent_at = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    c_7_document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    external_return_at = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    external_work = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    external_cost = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: true),
                    irreparable_report = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    reintegration_document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    pickup_number = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    pickup_at = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    intervention_summary = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    closed_at = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    created_by = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    equipment_designation_override = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    equipment_serial_override = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_maintenance_cases", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "maintenance_interventions",
                schema: "maintenance",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    intervention_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Corrective"),
                    fault_description = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    diagnostic = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    work_performed = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    parts_replaced = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    technician_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    cost = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: true, defaultValue: 0m),
                    started_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    completed_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    result_status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "Completed"),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_maintenance_interventions", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "maintenance_case_events",
                schema: "maintenance",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    case_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    equipment_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    event_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    from_status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    to_status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    details = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    document_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    actor_user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    occurred_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_maintenance_case_events", x => x.id);
                    table.ForeignKey(
                        name: "FK_maintenance_case_events_maintenance_cases_case_id",
                        column: x => x.case_id,
                        principalSchema: "maintenance",
                        principalTable: "maintenance_cases",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "idx_maintenance_case_events_case",
                schema: "maintenance",
                table: "maintenance_case_events",
                columns: new[] { "case_id", "occurred_at" });

            migrationBuilder.CreateIndex(
                name: "idx_maintenance_cases_equipment",
                schema: "maintenance",
                table: "maintenance_cases",
                columns: new[] { "equipment_id", "status" });

            migrationBuilder.CreateIndex(
                name: "idx_maintenance_cases_status",
                schema: "maintenance",
                table: "maintenance_cases",
                columns: new[] { "status", "created_at" });

            migrationBuilder.CreateIndex(
                name: "idx_maintenance_equipment",
                schema: "maintenance",
                table: "maintenance_interventions",
                column: "equipment_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "maintenance_case_events",
                schema: "maintenance");

            migrationBuilder.DropTable(
                name: "maintenance_interventions",
                schema: "maintenance");

            migrationBuilder.DropTable(
                name: "maintenance_cases",
                schema: "maintenance");
        }
    }
}
