import { NextResponse } from 'next/server';
import { logAudit } from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';
import { testMssqlConnection } from '@/lib/sync/mssql-adapter';
import { configForTest, getSyncConfigPublic, listSyncRuns, saveSyncConfig } from '@/lib/sync/config';
import { friendlySyncError, isSyncRunning, runConfiguredSync } from '@/lib/sync/run';

export const dynamic = 'force-dynamic';

async function requireAdmin() {
  const session = await getCurrentSession();
  if (!session) return { error: NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 }) };
  if (session.role !== 'ADMIN') {
    return { error: NextResponse.json({ error: 'Réservé à l’administrateur. / خاص بالمسؤول.' }, { status: 403 }) };
  }
  return { session };
}

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  return NextResponse.json({ config: getSyncConfigPublic(), runs: listSyncRuns(10), running: isSyncRunning() });
}

export async function POST(req) {
  const { session, error } = await requireAdmin();
  if (error) return error;
  const body = await req.json().catch(() => ({}));

  try {
    if (body.action === 'save_config') {
      const config = saveSyncConfig(body.config || {});
      logAudit(session.userId, 'SYNC_CONFIG_SAVED', 'Sync', null, {
        server: config.server, database: config.database_name, direction: config.direction, enabled: config.enabled,
      });
      return NextResponse.json({ success: true, config });
    }

    if (body.action === 'test_connection') {
      const info = await testMssqlConnection(configForTest(body.config || {}));
      return NextResponse.json({ success: true, info });
    }

    if (body.action === 'run_sync') {
      try {
        const { summary, message } = await runConfiguredSync({ userId: session.userId });
        return NextResponse.json({ success: true, summary, message });
      } catch (syncError) {
        return NextResponse.json({ error: syncError.message, backupPath: syncError.backupPath || null }, { status: syncError.status || 502 });
      }
    }

    return NextResponse.json({ error: 'Action inconnue' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: friendlySyncError(err) }, { status: 400 });
  }
}
