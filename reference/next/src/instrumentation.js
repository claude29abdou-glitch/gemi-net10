// Runs once when the GEMI server starts.
// The Node-only imports must sit inside `if (NEXT_RUNTIME === 'nodejs')` (not after an early
// return) so webpack drops them from the edge bundle; otherwise mssql/tedious break compilation.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Test servers (scripts/run-tests.mjs) must not write daily backups or synchronise.
    if (process.env.GEMI_DISABLE_AUTO_TASKS === '1') return;
    const [{ startAutoSync }, { startAutoBackup }] = await Promise.all([
      import('./lib/sync/auto-sync.js'),
      import('./lib/auto-backup.js'),
    ]);
    startAutoBackup();
    startAutoSync();
  }
}
