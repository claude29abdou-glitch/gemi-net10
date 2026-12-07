import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { getCurrentSession } from '@/lib/auth';
import {
  generateSqlServerDatabaseScript,
  generatePowerShellDeployScript,
  generateBatchDeployScript,
  generateInstructionsText,
  buildDeploymentZip,
} from '@/lib/sqlserver-generator';

export const dynamic = 'force-dynamic';

async function checkAdminAuth() {
  const session = await getCurrentSession();
  if (!session) {
    return { error: NextResponse.json({ error: 'Non authentifié / غير مصرح بالدخول' }, { status: 401 }) };
  }
  if (session.role !== 'ADMIN') {
    return { error: NextResponse.json({ error: 'Réservé à l’administrateur. / خاص بالمسؤول.' }, { status: 403 }) };
  }
  return { session };
}

export async function GET(req) {
  const { error } = await checkAdminAuth();
  if (error) return error;

  const url = new URL(req.url);
  const type = url.searchParams.get('type') || 'bundle'; // bundle, full, clean, ps1, bat, guide
  const databaseName = url.searchParams.get('dbname') || 'GEMI';

  try {
    if (type === 'bundle' || type === 'zip') {
      const { buffer } = await buildDeploymentZip({ db, databaseName });
      return new Response(buffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="GEMI_SQLServer_Deployment_Pack.zip"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (type === 'full') {
      const sql = generateSqlServerDatabaseScript({ db, includeData: true, databaseName });
      return new Response(sql, {
        status: 200,
        headers: {
          'Content-Type': 'application/sql; charset=utf-8',
          'Content-Disposition': `attachment; filename="GEMI_SQLServer_Full_Snapshot.sql"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (type === 'clean') {
      const sql = generateSqlServerDatabaseScript({ db, includeData: false, databaseName });
      return new Response(sql, {
        status: 200,
        headers: {
          'Content-Type': 'application/sql; charset=utf-8',
          'Content-Disposition': `attachment; filename="GEMI_SQLServer_Clean_Schema.sql"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (type === 'ps1') {
      const ps1 = generatePowerShellDeployScript({ databaseName });
      return new Response(ps1, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="deploy_to_sqlserver.ps1"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (type === 'bat') {
      const bat = generateBatchDeployScript();
      return new Response(bat, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="deploy.bat"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (type === 'guide') {
      const guide = generateInstructionsText({ databaseName });
      return new Response(guide, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="GUIDE_DEPLOIEMENT_SQLSERVER.txt"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json({ error: 'Type de fichier non reconnu' }, { status: 400 });
  } catch (err) {
    console.error('Error generating SQL Server files:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
