// The admin PC alone synchronises its working database with SQL Server. Clients
// use the admin PC's GEMI over HTTP and see changes immediately.
import { getConnectionConfig } from '@/lib/connection-mode';
import { getSyncConfigPublic } from '@/lib/sync/config';
import { runConfiguredSync } from '@/lib/sync/run';

const FIRST_RUN_DELAY_MS = 20 * 1000;
const state = globalThis.__gemiAutoSync || (globalThis.__gemiAutoSync = { timer: null });

async function tick() {
  try {
    // Re-read each time: the mode or the SQL Server settings may change while the server runs.
    if (!['server', 'sqlserver'].includes(getConnectionConfig().mode)) return;
    if (!getSyncConfigPublic().enabled) return;
    await runConfiguredSync({ direction: 'both', origin: 'auto' });
  } catch (error) {
    // 409 = a manual run is in progress; other errors are already recorded in sync_runs.
    if (error?.status !== 409) console.error('Synchronisation automatique :', error?.message || error);
  } finally {
    schedule();
  }
}

function schedule(delay) {
  const minutes = getConnectionConfig().sync_interval_minutes || 5;
  state.timer = setTimeout(tick, delay ?? minutes * 60 * 1000);
  state.timer.unref?.();
}

export function startAutoSync() {
  if (state.timer) return;
  schedule(FIRST_RUN_DELAY_MS);
}
