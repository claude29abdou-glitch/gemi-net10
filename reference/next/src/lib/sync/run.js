// One SQL Server synchronisation run, shared by the manual button (/api/sync) and the
// automatic synchronisation of the "sqlserver" connection mode.
import db, { logAudit } from '@/lib/db';
import { resolveBackupDir } from '@/lib/backup-dir';
import { runSync } from '@/lib/sync/engine';
import { createMssqlAdapter } from '@/lib/sync/mssql-adapter';
import {
  backupBeforeSync, finishSyncRun, getSyncConfigWithSecret, recordSyncResult, startSyncRun,
} from '@/lib/sync/config';

// Shared across route bundles and the startup timer of the same server process.
const state = globalThis.__gemiSyncState || (globalThis.__gemiSyncState = { running: false });

export function isSyncRunning() {
  return state.running;
}

export function friendlySyncError(error) {
  const message = String(error?.message || error);
  if (/ESOCKET|ECONNREFUSED|getaddrinfo|ETIMEOUT|Failed to connect/i.test(message)) {
    return `Serveur SQL Server injoignable (${message}). Vérifiez le nom, le port ou l’instance, et le pare-feu.`;
  }
  if (/Login failed/i.test(message)) return 'Identifiant ou mot de passe SQL Server refusé.';
  if (/Cannot open database/i.test(message)) return 'Base de données introuvable ou accès refusé sur SQL Server.';
  return message;
}

// Throws { status, message } style errors for the caller; returns { summary, message } on success.
export async function runConfiguredSync({ userId = null, direction: forcedDirection = null, origin = 'manual' } = {}) {
  const config = getSyncConfigWithSecret();
  if (!config) throw Object.assign(new Error('Configurez d’abord la connexion SQL Server.'), { status: 400 });
  if (!config.enabled) throw Object.assign(new Error('La synchronisation est désactivée dans les paramètres.'), { status: 400 });
  if (state.running) throw Object.assign(new Error('Une synchronisation est déjà en cours.'), { status: 409 });

  const direction = forcedDirection || config.direction;
  state.running = true;
  const runId = startSyncRun(direction, userId);
  let backupPath = null;
  try {
    const summary = await runSync({
      db,
      adapter: createMssqlAdapter(config),
      direction,
      beforeLocalWrite: async () => { backupPath = await backupBeforeSync(resolveBackupDir()); },
    });
    summary.backupPath = backupPath;
    finishSyncRun(runId, { status: 'success', summary });
    const message = `${summary.pushed} envoi(s), ${summary.pulled} réception(s), ${summary.conflicts.length} conflit(s)`;
    recordSyncResult({ status: 'success', message });
    // Automatic runs that changed nothing are not written to the audit log (one every few minutes).
    if (origin === 'manual' || summary.pushed || summary.pulled || summary.conflicts.length) {
      logAudit(userId, origin === 'auto' ? 'SYNC_AUTO_RUN' : 'SYNC_RUN', 'Sync', String(runId), { direction, ...summary, conflicts: summary.conflicts.length });
    }
    return { summary, message };
  } catch (syncError) {
    const message = friendlySyncError(syncError);
    finishSyncRun(runId, { status: 'error', error: message });
    recordSyncResult({ status: 'error', message });
    logAudit(userId, origin === 'auto' ? 'SYNC_AUTO_FAILED' : 'SYNC_FAILED', 'Sync', String(runId), { direction, error: message });
    throw Object.assign(new Error(message), { status: 502, backupPath });
  } finally {
    state.running = false;
  }
}
