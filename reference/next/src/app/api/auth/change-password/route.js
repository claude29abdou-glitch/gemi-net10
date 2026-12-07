import { NextResponse } from 'next/server';
import db, { logAudit } from '@/lib/db';
import { AUTH_COOKIE_NAME, createSessionToken, getCurrentSession, getSessionCookieOptions, hashPassword, verifyPassword } from '@/lib/auth';

const MIN_PASSWORD_LENGTH = 8;

export async function POST(req) {
  try {
    // Accepts sessions that still must change their password (first login of "admin"
    // with an empty password, or an account reset by an administrator).
    const session = await getCurrentSession({ allowPasswordChangeRequired: true });
    if (!session) {
      return NextResponse.json({ error: 'يرجى تسجيل الدخول أولاً / Veuillez vous reconnecter' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    const confirmPassword = String(body.confirmPassword || '');

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.userId);
    if (!user) {
      return NextResponse.json({ error: 'المستخدم غير موجود' }, { status: 404 });
    }

    // An account without a password yet (first login) has nothing to confirm.
    const hasPassword = Boolean(user.password_hash);
    if (hasPassword && !verifyPassword(currentPassword, user.password_hash)) {
      logAudit(user.id, 'PASSWORD_CHANGE_DENIED', 'User', user.id, { reason: 'wrong_current_password' });
      return NextResponse.json({ error: 'كلمة المرور الحالية غير صحيحة / Mot de passe actuel incorrect' }, { status: 400 });
    }

    if (newPassword.trim().length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json({ error: 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل / 8 caractères minimum' }, { status: 400 });
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: 'تأكيد كلمة المرور غير مطابق / La confirmation ne correspond pas' }, { status: 400 });
    }

    if (hasPassword && verifyPassword(newPassword, user.password_hash)) {
      return NextResponse.json({ error: 'كلمة المرور الجديدة يجب أن تختلف عن الحالية / Le nouveau mot de passe doit être différent' }, { status: 400 });
    }

    const newHash = hashPassword(newPassword);
    db.transaction(() => {
      db.prepare(`
        UPDATE users
        SET password_hash = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(newHash, user.id);
      // A new password also clears a pending login lock on this account.
      db.prepare("DELETE FROM security_lockouts WHERE scope = 'login' AND user_id = ?").run(String(user.username).toLowerCase());
    })();

    logAudit(user.id, 'PASSWORD_CHANGE', 'User', user.id, { username: user.username, first_password: !hasPassword });

    // The session is bound to the password hash: issue a fresh cookie for the new one.
    const refreshedToken = createSessionToken({
      ...user,
      password_hash: newHash,
      must_change_password: 0,
    });

    const response = NextResponse.json({
      success: true,
      message: 'تم تعيين كلمة المرور الجديدة بنجاح',
    });
    response.cookies.set(AUTH_COOKIE_NAME, refreshedToken, getSessionCookieOptions());
    return response;
  } catch (error) {
    console.error('Change password error:', error);
    return NextResponse.json({ error: 'حدث خطأ أثناء تغيير كلمة المرور' }, { status: 500 });
  }
}
