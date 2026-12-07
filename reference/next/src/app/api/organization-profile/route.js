import { NextResponse } from 'next/server';
import db from '@/lib/db';

export const dynamic = 'force-dynamic';

// Public, read-only identity of this local GEMI installation. No operational,
// personnel or security data is exposed; the login screen uses it for branding.
export async function GET() {
  try {
    const organization = db.prepare(`
      SELECT institution_name, institution_name_fr, institution_name_ar, institution_acronym_fr,
             unit_name, unit_name_fr, unit_name_ar,
             managing_service, managing_service_fr, managing_service_ar,
             language_code, updated_at
      FROM organization_profile
      WHERE singleton_key = 1
    `).get();

    // First use: "admin" has no password yet (empty password, to be set right after login).
    const initialAdmin = db.prepare("SELECT password_hash, must_change_password FROM users WHERE username = ? AND role = 'ADMIN' AND is_active = 1").get('admin');
    const configuredUser = db.prepare(`
      SELECT 1 FROM users
      WHERE is_active = 1 AND role IN ('MATERIAL_ACCOUNTANT', 'STOREKEEPER', 'TECHNICIAN', 'VIEWER')
      LIMIT 1
    `).get();
    return NextResponse.json({
      organization: organization || null,
      requires_initial_setup: Boolean(initialAdmin && !initialAdmin.password_hash),
      client_install_ready: Boolean(initialAdmin?.password_hash && !initialAdmin.must_change_password && configuredUser),
    });
  } catch (error) {
    console.error('Organization profile GET error:', error);
    return NextResponse.json({ organization: null }, { status: 500 });
  }
}
