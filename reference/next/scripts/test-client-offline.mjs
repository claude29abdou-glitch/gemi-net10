import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

if (process.platform !== 'win32') {
  console.log('Offline client launcher test requires Windows.');
  process.exit(0);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemi-client-offline-'));
const app = path.join(root, 'app');
const data = path.join(root, 'data');
try {
  fs.mkdirSync(app);
  fs.copyFileSync(new URL('../installer/Launch-GEMI.ps1', import.meta.url), path.join(root, 'Launch-GEMI.ps1'));
  fs.writeFileSync(path.join(root, 'node.exe'), '');
  fs.writeFileSync(path.join(app, 'server.js'), '');
  fs.writeFileSync(path.join(root, 'connection-default.json'), JSON.stringify({
    mode: 'client', server_address: '127.0.0.1', port: 65534,
  }));

  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'Launch-GEMI.ps1'),
    '-NoBrowser', '-NoDialog', '-DataDirectory', data,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr + result.stdout, /Allumez le PC administrateur et d.marrez GEMI/);
  assert.equal(fs.existsSync(path.join(data, 'gemi.db')), false);
  console.log('Offline client launcher: clear instruction, no browser or local database.');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
