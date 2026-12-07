using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GEMI.Modules.Identite.Core.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "identite");

            migrationBuilder.CreateTable(
                name: "app_secrets",
                schema: "identite",
                columns: table => new
                {
                    name = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    value = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_app_secrets", x => x.name);
                });

            migrationBuilder.CreateTable(
                name: "audit_logs",
                schema: "identite",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    action = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    entity_type = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    entity_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    details = table.Column<string>(type: "nvarchar(max)", maxLength: 400, nullable: true),
                    ip_address = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_audit_logs", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "security_lockouts",
                schema: "identite",
                columns: table => new
                {
                    scope = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    user_id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    failures = table.Column<int>(type: "int", nullable: false, defaultValue: 0),
                    locked_until = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_security_lockouts", x => new { x.scope, x.user_id });
                });

            migrationBuilder.CreateTable(
                name: "users",
                schema: "identite",
                columns: table => new
                {
                    id = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    username = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    display_name = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    password_hash = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: ""),
                    must_change_password = table.Column<bool>(type: "bit", nullable: false, defaultValue: false),
                    role = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false, defaultValue: "VIEWER"),
                    is_active = table.Column<bool>(type: "bit", nullable: false, defaultValue: true),
                    last_login_at = table.Column<DateTime>(type: "datetime2(0)", nullable: true),
                    created_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    updated_at = table.Column<DateTime>(type: "datetime2(0)", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_users", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "idx_audit_logs_created",
                schema: "identite",
                table: "audit_logs",
                column: "created_at");

            migrationBuilder.CreateIndex(
                name: "IX_users_username",
                schema: "identite",
                table: "users",
                column: "username",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "app_secrets",
                schema: "identite");

            migrationBuilder.DropTable(
                name: "audit_logs",
                schema: "identite");

            migrationBuilder.DropTable(
                name: "security_lockouts",
                schema: "identite");

            migrationBuilder.DropTable(
                name: "users",
                schema: "identite");
        }
    }
}
