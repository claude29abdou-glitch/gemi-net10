using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Organisation.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "organisation");

            migrationBuilder.CreateTable(
                name: "consumable_categories",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    name_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    description = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    metadata_schema = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false, defaultValue: "[]"),
                    family_key = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    family_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    family_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    family_icon = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_consumable_categories", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "equipment_categories",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    requires_inventory_number = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    requires_serial_number = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    metadata_schema = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false, defaultValue: "[]"),
                    name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    name_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    family_key = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    family_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    family_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    family_icon = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_equipment_categories", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "job_posts",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    description = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_job_posts", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "organization_profile",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    singleton_key = table.Column<int>(type: "int", nullable: false, defaultValue: 1),
                    institution_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    unit_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    managing_service = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    language_code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "ar"),
                    backup_directory = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false, defaultValue: ""),
                    configured_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    institution_name_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    institution_name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    unit_name_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    unit_name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    managing_service_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    managing_service_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    institution_acronym_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "E.S.G")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_organization_profile", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "organizational_units",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    is_accounting_entity = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    parent_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    name_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    responsible_person_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    observations = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    archived_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_organizational_units", x => x.id);
                    table.ForeignKey(
                        name: "FK_organizational_units_organizational_units_parent_id",
                        column: x => x.parent_id,
                        principalSchema: "organisation",
                        principalTable: "organizational_units",
                        principalColumn: "id");
                });

            migrationBuilder.CreateTable(
                name: "positions",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    description = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_positions", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "ranks",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    category = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true, defaultValue: "OFFICER"),
                    sort_order = table.Column<int>(type: "int", nullable: false, defaultValue: 0),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ranks", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "reference_values",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    reference_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    label_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    description = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    parent_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    sort_order = table.Column<int>(type: "int", nullable: false, defaultValue: 0),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_reference_values", x => x.id);
                    table.ForeignKey(
                        name: "FK_reference_values_reference_values_parent_id",
                        column: x => x.parent_id,
                        principalSchema: "organisation",
                        principalTable: "reference_values",
                        principalColumn: "id");
                });

            migrationBuilder.CreateTable(
                name: "settings",
                schema: "organisation",
                columns: table => new
                {
                    key = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    value = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    description = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_settings", x => x.key);
                });

            migrationBuilder.CreateTable(
                name: "warehouses",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    organizational_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    name_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_warehouses", x => x.id);
                    table.ForeignKey(
                        name: "FK_warehouses_organizational_units_organizational_unit_id",
                        column: x => x.organizational_unit_id,
                        principalSchema: "organisation",
                        principalTable: "organizational_units",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "personnel",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    matricule = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    last_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    first_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    full_name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    rank_title = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    organizational_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    position_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    job_post_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    status = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "ACTIVE"),
                    assignment_date = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    observations = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    archived_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    rank_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    is_unit_head = table.Column<bool>(type: "bit", nullable: false, defaultValue: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_personnel", x => x.id);
                    table.ForeignKey(
                        name: "FK_personnel_job_posts_job_post_id",
                        column: x => x.job_post_id,
                        principalSchema: "organisation",
                        principalTable: "job_posts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_personnel_organizational_units_organizational_unit_id",
                        column: x => x.organizational_unit_id,
                        principalSchema: "organisation",
                        principalTable: "organizational_units",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_personnel_positions_position_id",
                        column: x => x.position_id,
                        principalSchema: "organisation",
                        principalTable: "positions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_personnel_ranks_rank_id",
                        column: x => x.rank_id,
                        principalSchema: "organisation",
                        principalTable: "ranks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "storage_locations",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    code = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    warehouse_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    name_ar = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    name_fr = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_storage_locations", x => x.id);
                    table.ForeignKey(
                        name: "FK_storage_locations_warehouses_warehouse_id",
                        column: x => x.warehouse_id,
                        principalSchema: "organisation",
                        principalTable: "warehouses",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "personnel_assignment_history",
                schema: "organisation",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    personnel_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    organizational_unit_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    position_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    job_post_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    effective_from = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    effective_to = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    change_reason = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    snapshot_json = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_personnel_assignment_history", x => x.id);
                    table.ForeignKey(
                        name: "FK_personnel_assignment_history_job_posts_job_post_id",
                        column: x => x.job_post_id,
                        principalSchema: "organisation",
                        principalTable: "job_posts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_personnel_assignment_history_organizational_units_organizational_unit_id",
                        column: x => x.organizational_unit_id,
                        principalSchema: "organisation",
                        principalTable: "organizational_units",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_personnel_assignment_history_personnel_personnel_id",
                        column: x => x.personnel_id,
                        principalSchema: "organisation",
                        principalTable: "personnel",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_personnel_assignment_history_positions_position_id",
                        column: x => x.position_id,
                        principalSchema: "organisation",
                        principalTable: "positions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateIndex(
                name: "IX_consumable_categories_code",
                schema: "organisation",
                table: "consumable_categories",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_equipment_categories_code",
                schema: "organisation",
                table: "equipment_categories",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_job_posts_code",
                schema: "organisation",
                table: "job_posts",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_organization_profile_singleton_key",
                schema: "organisation",
                table: "organization_profile",
                column: "singleton_key",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_organizational_units_code",
                schema: "organisation",
                table: "organizational_units",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_organizational_units_parent_id",
                schema: "organisation",
                table: "organizational_units",
                column: "parent_id");

            migrationBuilder.CreateIndex(
                name: "idx_personnel_position",
                schema: "organisation",
                table: "personnel",
                column: "position_id");

            migrationBuilder.CreateIndex(
                name: "idx_personnel_unit",
                schema: "organisation",
                table: "personnel",
                column: "organizational_unit_id");

            migrationBuilder.CreateIndex(
                name: "IX_personnel_job_post_id",
                schema: "organisation",
                table: "personnel",
                column: "job_post_id");

            migrationBuilder.CreateIndex(
                name: "IX_personnel_matricule",
                schema: "organisation",
                table: "personnel",
                column: "matricule",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_personnel_rank_id",
                schema: "organisation",
                table: "personnel",
                column: "rank_id");

            migrationBuilder.CreateIndex(
                name: "idx_personnel_history_person",
                schema: "organisation",
                table: "personnel_assignment_history",
                columns: new[] { "personnel_id", "effective_from" });

            migrationBuilder.CreateIndex(
                name: "IX_personnel_assignment_history_job_post_id",
                schema: "organisation",
                table: "personnel_assignment_history",
                column: "job_post_id");

            migrationBuilder.CreateIndex(
                name: "IX_personnel_assignment_history_organizational_unit_id",
                schema: "organisation",
                table: "personnel_assignment_history",
                column: "organizational_unit_id");

            migrationBuilder.CreateIndex(
                name: "IX_personnel_assignment_history_position_id",
                schema: "organisation",
                table: "personnel_assignment_history",
                column: "position_id");

            migrationBuilder.CreateIndex(
                name: "IX_positions_code",
                schema: "organisation",
                table: "positions",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ranks_code",
                schema: "organisation",
                table: "ranks",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "idx_reference_values_type",
                schema: "organisation",
                table: "reference_values",
                columns: new[] { "reference_type", "is_active", "sort_order" });

            migrationBuilder.CreateIndex(
                name: "IX_reference_values_parent_id",
                schema: "organisation",
                table: "reference_values",
                column: "parent_id");

            migrationBuilder.CreateIndex(
                name: "IX_reference_values_reference_type_code",
                schema: "organisation",
                table: "reference_values",
                columns: new[] { "reference_type", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_storage_locations_code",
                schema: "organisation",
                table: "storage_locations",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_storage_locations_warehouse_id",
                schema: "organisation",
                table: "storage_locations",
                column: "warehouse_id");

            migrationBuilder.CreateIndex(
                name: "IX_warehouses_code",
                schema: "organisation",
                table: "warehouses",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_warehouses_organizational_unit_id",
                schema: "organisation",
                table: "warehouses",
                column: "organizational_unit_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "consumable_categories",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "equipment_categories",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "organization_profile",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "personnel_assignment_history",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "reference_values",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "settings",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "storage_locations",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "personnel",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "warehouses",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "job_posts",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "positions",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "ranks",
                schema: "organisation");

            migrationBuilder.DropTable(
                name: "organizational_units",
                schema: "organisation");
        }
    }
}
