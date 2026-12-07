// SQL Server side of the synchronisation (driver: mssql / tedious, pure JavaScript).
// Each SQLite table is mirrored in [schema].[table] with every column as NVARCHAR plus:
//   __modified_at DATETIME2  last change time (kept current by a trigger for external edits)
//   __deleted     BIT        soft delete, so a deletion carries its own time

import sql from 'mssql';
import { normalizeValue, pkKey, rowHash, toMillis } from './engine.js';

const bracket = (name) => `[${String(name).replace(/]/g, ']]')}]`;
const literal = (text) => String(text).replace(/'/g, "''");
const safeName = (name) => String(name).replace(/[^A-Za-z0-9_]/g, '_');

export function buildMssqlConfig(config) {
  const options = {
    encrypt: Boolean(config.encrypt),
    trustServerCertificate: Boolean(config.trust_server_certificate),
    enableArithAbort: true,
    useUTC: true,
  };
  if (config.instance_name) options.instanceName = config.instance_name;
  return {
    server: config.server,
    port: config.instance_name ? undefined : Number(config.port) || 1433,
    database: config.database_name,
    user: config.username,
    password: config.password,
    options,
    connectionTimeout: 15000,
    requestTimeout: 120000,
    pool: { max: 2, min: 0, idleTimeoutMillis: 10000 },
  };
}

export async function testMssqlConnection(config) {
  const pool = new sql.ConnectionPool(buildMssqlConfig(config));
  try {
    await pool.connect();
    const result = await pool.request().query('SELECT @@VERSION AS version, DB_NAME() AS db, SCHEMA_NAME() AS default_schema');
    const row = result.recordset[0];
    return { version: String(row.version).split('\n')[0].trim(), database: row.db, defaultSchema: row.default_schema };
  } finally {
    await pool.close().catch(() => {});
  }
}

export function createMssqlAdapter(config) {
  const schema = config.schema_name || 'dbo';
  const S = bracket(schema);
  let pool = null;
  let tx = null;
  const request = () => new sql.Request(tx);
  const full = (table) => `${S}.${bracket(table.name)}`;

  return {
    async begin() {
      pool = new sql.ConnectionPool(buildMssqlConfig(config));
      await pool.connect();
      tx = new sql.Transaction(pool);
      await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    },

    // Serialises synchronisations coming from several GEMI workstations.
    async lock() {
      const result = await request().query(`
        DECLARE @r INT;
        EXEC @r = sp_getapplock @Resource = 'gemi_sync', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 60000;
        SELECT @r AS r;
      `);
      if (result.recordset[0].r < 0) throw new Error('Une autre synchronisation est en cours sur SQL Server. Réessayez plus tard.');
      await request().query(`IF SCHEMA_ID(N'${literal(schema)}') IS NULL EXEC(N'CREATE SCHEMA ${literal(bracket(schema))}')`);
    },

    async ensureTable(table) {
      const pkDefs = table.pkColumns.map((c) => `${bracket(c)} NVARCHAR(450) NOT NULL`);
      const otherDefs = table.columns.filter((c) => !table.pkColumns.includes(c)).map((c) => `${bracket(c)} NVARCHAR(MAX) NULL`);
      const pkName = bracket(`PK_gemi_${safeName(table.name)}`);
      await request().query(`
        IF OBJECT_ID(N'${literal(full(table))}', N'U') IS NULL
        CREATE TABLE ${full(table)} (
          ${[...pkDefs, ...otherDefs].join(',\n          ')},
          [__modified_at] DATETIME2(3) NOT NULL CONSTRAINT ${bracket(`DF_gemi_${safeName(table.name)}_mod`)} DEFAULT SYSUTCDATETIME(),
          [__deleted] BIT NOT NULL CONSTRAINT ${bracket(`DF_gemi_${safeName(table.name)}_del`)} DEFAULT 0,
          CONSTRAINT ${pkName} PRIMARY KEY (${table.pkColumns.map(bracket).join(', ')})
        );
      `);

      // Columns added to SQLite after the first synchronisation.
      const existing = await request()
        .input('schema', sql.NVarChar(128), schema)
        .input('table', sql.NVarChar(128), table.name)
        .query('SELECT COLUMN_NAME AS name FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table');
      const present = new Set(existing.recordset.map((row) => row.name.toLowerCase()));
      for (const column of table.columns) {
        if (!present.has(column.toLowerCase())) {
          await request().query(`ALTER TABLE ${full(table)} ADD ${bracket(column)} NVARCHAR(MAX) NULL`);
        }
      }

      // Rows edited directly in SQL Server (other tools) get a fresh modification time.
      const trigger = `${S}.${bracket(`TR_gemi_${safeName(table.name)}_touch`)}`;
      const join = table.pkColumns.map((c) => `t.${bracket(c)} = i.${bracket(c)}`).join(' AND ');
      await request().query(`
        IF OBJECT_ID(N'${literal(trigger)}', N'TR') IS NULL
        EXEC(N'CREATE TRIGGER ${literal(trigger)} ON ${literal(full(table))} AFTER UPDATE AS
          BEGIN
            SET NOCOUNT ON;
            IF NOT UPDATE([__modified_at])
              UPDATE t SET [__modified_at] = SYSUTCDATETIME()
              FROM ${literal(full(table))} t JOIN inserted i ON ${literal(join)};
          END')
      `);
    },

    async readTable(table) {
      const cols = table.columns.map(bracket).join(', ');
      const result = await request().query(`SELECT ${cols}, [__modified_at], [__deleted] FROM ${full(table)}`);
      const rows = new Map();
      const deletedTimes = new Map();
      for (const row of result.recordset) {
        const key = pkKey(table.pkColumns.map((c) => normalizeValue(row[c])));
        const time = toMillis(row.__modified_at);
        if (row.__deleted) { deletedTimes.set(key, time); continue; }
        const values = table.columns.map((c) => normalizeValue(row[c]));
        rows.set(key, { values, hash: rowHash(values), time });
      }
      return { rows, deletedTimes };
    },

    async upsert(table, key, values, time) {
      const pkValues = JSON.parse(key);
      const req = request();
      table.columns.forEach((column, index) => {
        const isPk = table.pkColumns.includes(column);
        req.input(`c${index}`, isPk ? sql.NVarChar(450) : sql.NVarChar(sql.MAX), values[index]);
      });
      pkValues.forEach((value, index) => req.input(`k${index}`, sql.NVarChar(450), value));
      req.input('modified', sql.DateTime2(3), new Date(time));
      const where = table.pkColumns.map((c, i) => `${bracket(c)} = @k${i}`).join(' AND ');
      const sets = table.columns.map((c, i) => `${bracket(c)} = @c${i}`).join(', ');
      await req.query(`
        UPDATE ${full(table)} SET ${sets}, [__modified_at] = @modified, [__deleted] = 0 WHERE ${where};
        IF @@ROWCOUNT = 0
          INSERT INTO ${full(table)} (${table.columns.map(bracket).join(', ')}, [__modified_at], [__deleted])
          VALUES (${table.columns.map((_, i) => `@c${i}`).join(', ')}, @modified, 0);
      `);
    },

    async markDeleted(table, key, time) {
      const req = request();
      JSON.parse(key).forEach((value, index) => req.input(`k${index}`, sql.NVarChar(450), value));
      req.input('modified', sql.DateTime2(3), new Date(time));
      const where = table.pkColumns.map((c, i) => `${bracket(c)} = @k${i}`).join(' AND ');
      await req.query(`UPDATE ${full(table)} SET [__deleted] = 1, [__modified_at] = @modified WHERE ${where}`);
    },

    async commit() {
      await tx.commit();
      tx = null;
      await pool.close();
    },

    async rollback() {
      try { if (tx) await tx.rollback(); } finally { tx = null; if (pool) await pool.close().catch(() => {}); }
    },
  };
}
