// How this PC uses GEMI. Stored in connection.json next to the database, because the Windows
// launcher (Launch-GEMI.ps1) reads it before the server starts.
//   local     : this PC only (server reachable from this PC only)
//   server    : this PC shares its SQLite database: other PCs open http://<this PC IP>:<port>
//   client    : this PC opens the GEMI of another PC (the admin PC) at server_address:port
//   sqlserver : the admin PC shares GEMI and synchronises its database with SQL Server
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DB_PATH } from '@/lib/db';

export const CONNECTION_MODES = ['local', 'server', 'client', 'sqlserver'];
export const DEFAULT_NETWORK_PORT = 37653;
const CONFIG_PATH = path.join(path.dirname(DB_PATH), 'connection.json');

const DEFAULTS = { mode: 'local', port: DEFAULT_NETWORK_PORT, server_address: '', sync_interval_minutes: 5 };

export function getConnectionConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return { ...DEFAULTS, ...raw, mode: CONNECTION_MODES.includes(raw.mode) ? raw.mode : 'local' };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveConnectionConfig(input) {
  const mode = String(input.mode || '');
  if (!CONNECTION_MODES.includes(mode)) throw new Error('Mode de connexion inconnu.');
  const port = Number.parseInt(input.port, 10) || DEFAULT_NETWORK_PORT;
  if (port < 1024 || port > 65535) throw new Error('Port invalide (1024 à 65535).');
  const serverAddress = String(input.server_address || '').trim().replace(/^https?:\/\//i, '').replace(/[:/].*$/, '');
  if (mode === 'client' && !/^[A-Za-z0-9.\-]+$/.test(serverAddress)) {
    throw new Error('Indiquez l’adresse IP (ou le nom) du PC administrateur, par ex. 192.168.1.10.');
  }
  const interval = Math.min(240, Math.max(1, Number.parseInt(input.sync_interval_minutes, 10) || 5));
  const config = { mode, port, server_address: serverAddress, sync_interval_minutes: interval };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
  return config;
}

// Virtual adapters (Hyper-V/WSL, VMware, VirtualBox, VPN...) are not reachable from the intranet.
const VIRTUAL_ADAPTER = /vEthernet|WSL|Hyper-V|VMware|VirtualBox|VBox|Loopback|Docker|TAP-|Tailscale|ZeroTier/i;

// IPv4 addresses of this PC on the local network (what other PCs must type).
export function lanAddresses() {
  const all = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries || []) {
      const family = typeof entry.family === 'string' ? entry.family : `IPv${entry.family}`;
      if (family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        all.push({ interface: name, address: entry.address, virtual: VIRTUAL_ADAPTER.test(name) });
      }
    }
  }
  const physical = all.filter((a) => !a.virtual);
  return physical.length > 0 ? physical : all;
}

// What the running server is actually doing (the saved mode applies at the next GEMI start).
export function runtimeInfo() {
  const host = process.env.HOSTNAME || '';
  return {
    listening_on_network: host === '0.0.0.0' || host === '::',
    port: Number(process.env.PORT) || null,
    hostname: os.hostname(),
  };
}
