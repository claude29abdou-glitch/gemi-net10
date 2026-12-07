import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  generateSqlServerDatabaseScript,
  generatePowerShellDeployScript,
  generateBatchDeployScript,
  generateInstructionsText,
  buildDeploymentZip,
} from '../src/lib/sqlserver-generator.js';

const db = new Database('gemi.db');

console.log('Testing SQL Server database script generator...');

// Outside public/: these files hold the database contents and must not be served without login.
const outDir = path.join(process.cwd(), 'dist', 'sqlserver');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

const fullSql = generateSqlServerDatabaseScript({ db, includeData: true, databaseName: 'GEMI' });
fs.writeFileSync(path.join(outDir, 'GEMI_SQLServer_Full_Snapshot.sql'), fullSql, 'utf8');
console.log(`Generated GEMI_SQLServer_Full_Snapshot.sql (${(fullSql.length / 1024).toFixed(1)} KB)`);

const cleanSql = generateSqlServerDatabaseScript({ db, includeData: false, databaseName: 'GEMI' });
fs.writeFileSync(path.join(outDir, 'GEMI_SQLServer_Clean_Schema.sql'), cleanSql, 'utf8');
console.log(`Generated GEMI_SQLServer_Clean_Schema.sql (${(cleanSql.length / 1024).toFixed(1)} KB)`);

const ps1 = generatePowerShellDeployScript({ databaseName: 'GEMI' });
fs.writeFileSync(path.join(outDir, 'deploy_to_sqlserver.ps1'), ps1, 'utf8');

const bat = generateBatchDeployScript();
fs.writeFileSync(path.join(outDir, 'deploy.bat'), bat, 'utf8');

const guide = generateInstructionsText({ databaseName: 'GEMI' });
fs.writeFileSync(path.join(outDir, 'GUIDE_DEPLOIEMENT_SQLSERVER.txt'), guide, 'utf8');

console.log('Building deployment zip...');
const { buffer } = await buildDeploymentZip({ db, databaseName: 'GEMI' });
fs.writeFileSync(path.join(outDir, 'GEMI_SQLServer_Deployment_Pack.zip'), buffer);
console.log(`Generated GEMI_SQLServer_Deployment_Pack.zip (${(buffer.length / 1024).toFixed(1)} KB)`);

console.log('All SQL Server deployment artifacts successfully built!');
