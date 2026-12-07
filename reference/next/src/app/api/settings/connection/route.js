import { NextResponse } from 'next/server';
import { logAudit } from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';
import { getConnectionConfig, lanAddresses, runtimeInfo, saveConnectionConfig } from '@/lib/connection-mode';
import { getSyncConfigPublic } from '@/lib/sync/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getCurrentSession();
  if (!session || session.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Réservé à l’administrateur. / خاص بالمسؤول.' }, { status: 403 });
  }
  const sync = getSyncConfigPublic();
  return NextResponse.json({
    config: getConnectionConfig(),
    runtime: runtimeInfo(),
    addresses: lanAddresses(),
    sqlserver: {
      configured: Boolean(sync.server && sync.database_name),
      enabled: sync.enabled,
      server: sync.server,
      database: sync.database_name,
      last_sync_at: sync.last_sync_at,
      last_status: sync.last_status,
      last_message: sync.last_message,
    },
  });
}

export async function POST(req) {
  const session = await getCurrentSession();
  if (!session || session.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Réservé à l’administrateur. / خاص بالمسؤول.' }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const config = saveConnectionConfig(body);
    logAudit(session.userId, 'CONNECTION_MODE_SAVED', 'Settings', null, config);
    return NextResponse.json({ success: true, config });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
