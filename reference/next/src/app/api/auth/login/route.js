import { NextResponse } from 'next/server';
import db, { logAudit, normalizeClientIp, rememberClientIp } from '@/lib/db';
import { AUTH_COOKIE_NAME, createSessionToken, getSessionCookieOptions, hashPassword, verifyPassword } from '@/lib/auth';

// Brute-force protection (GEMI can be reached from the whole intranet):
// 5 wrong passwords lock the username for 15 minutes; 20 failures from the same PC lock that PC.
const USER_MAX_FAILURES = 5;
const IP_MAX_FAILURES = 20;
const LOCK_MS = 15 * 60 * 1000;
const TIMING_DUMMY_HASH = hashPassword('gemi-timing-placeholder');

const readLock = (scope, key) => db.prepare('SELECT failures, locked_until FROM security_lockouts WHERE scope = ? AND user_id = ?')
  .get(scope, key) || { failures: 0, locked_until: 0 };

const writeLock = (scope, key, failures, lockedUntil) => db.prepare(`
  INSERT INTO security_lockouts (scope, user_id, failures, locked_until, updated_at)
  VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
  ON CONFLICT(scope, user_id) DO UPDATE SET
    failures = excluded.failures, locked_until = excluded.locked_until, updated_at = CURRENT_TIMESTAMP
`).run(scope, key, failures, lockedUntil);

// Returns the new lock time (0 if not locked yet).
function recordFailure(scope, key, max, now) {
  const current = readLock(scope, key);
  // A finished lock starts a fresh count.
  const failures = (current.locked_until > 0 && current.locked_until <= now ? 0 : current.failures) + 1;
  const lockedUntil = failures >= max ? now + LOCK_MS : 0;
  writeLock(scope, key, lockedUntil ? 0 : failures, lockedUntil);
  return lockedUntil;
}

function lockedResponse(lockedUntil, now) {
  const minutes = Math.max(1, Math.ceil((lockedUntil - now) / 60000));
  return NextResponse.json(
    { error: `محاولات كثيرة خاطئة. أعد المحاولة بعد ${minutes} دقيقة. / Trop de tentatives : réessayez dans ${minutes} min.` },
    { status: 429 }
  );
}

export async function POST(req) {
  try {
    const body = await req.json();
    const username = (body.username || '').trim().toLowerCase();
    const password = body.password || '';
    const ip = normalizeClientIp(req.headers.get('x-forwarded-for'));
    const now = Date.now();

    if (!username) {
      return NextResponse.json({ error: 'يرجى إدخال اسم المستخدم' }, { status: 400 });
    }

    const ipLock = readLock('login_ip', ip);
    if (ipLock.locked_until > now) return lockedResponse(ipLock.locked_until, now);
    const userLock = readLock('login', username);
    if (userLock.locked_until > now) return lockedResponse(userLock.locked_until, now);

    const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = ?').get(username);
    // Unknown usernames still pay the scrypt cost, so response time does not reveal valid accounts.
    let passwordOk = false;
    if (user) passwordOk = verifyPassword(password, user.password_hash);
    else verifyPassword(password, TIMING_DUMMY_HASH);

    if (!user || !passwordOk) {
      const userLockedUntil = recordFailure('login', username, USER_MAX_FAILURES, now);
      const ipLockedUntil = recordFailure('login_ip', ip, IP_MAX_FAILURES, now);
      logAudit(user?.id || null, userLockedUntil || ipLockedUntil ? 'LOGIN_LOCKED' : 'LOGIN_FAILED', 'User', user?.id || null,
        { username, locked_until: userLockedUntil || ipLockedUntil || null }, ip);
      if (userLockedUntil || ipLockedUntil) return lockedResponse(Math.max(userLockedUntil, ipLockedUntil), now);
      return NextResponse.json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' }, { status: 401 });
    }

    if (!user.is_active) {
      return NextResponse.json({ error: 'هذا الحساب معطل حالياً' }, { status: 403 });
    }

    writeLock('login', username, 0, 0);
    writeLock('login_ip', ip, 0, 0);
    rememberClientIp(user.id, ip);

    // Record login time
    db.prepare("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?").run(user.id);
    logAudit(user.id, 'LOGIN', 'User', user.id, { username: user.username }, ip);

    const mustChangePassword = Boolean(user.must_change_password) || user.password_hash === '';
    const sessionToken = createSessionToken({ ...user, must_change_password: mustChangePassword ? 1 : 0 });

    const response = NextResponse.json({
      success: true,
      mustChangePassword,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.role,
        mustChangePassword,
      },
    });

    response.cookies.set(AUTH_COOKIE_NAME, sessionToken, getSessionCookieOptions());
    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'حدث خطأ في الخادم أثناء تسجيل الدخول' }, { status: 500 });
  }
}
