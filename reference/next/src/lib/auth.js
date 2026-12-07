import crypto from 'crypto';
import db, { rememberClientIp } from './db.js';

export const AUTH_COOKIE_NAME = 'gemi_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours
const HASH_KEY_LENGTH = 64;

function getSessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (secret && secret.length >= 32) return secret;
  const stored = db.prepare("SELECT value FROM app_secrets WHERE name = 'session_signing'").get();
  if (stored?.value) return stored.value;
  db.prepare("INSERT OR IGNORE INTO app_secrets (name, value) VALUES ('session_signing', ?)")
    .run(crypto.randomBytes(32).toString('hex'));
  return db.prepare("SELECT value FROM app_secrets WHERE name = 'session_signing'").get().value;
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString('base64url');
}

function signPayload(payload) {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
}

export function hashPassword(password) {
  if (!password) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, HASH_KEY_LENGTH).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, storedHash) {
  // If storedHash is empty, account has no password yet (initial admin state)
  if (!storedHash || storedHash === '') {
    return !password || password.trim() === '';
  }

  try {
    const [algo, salt, hash] = storedHash.split('$');
    if (algo !== 'scrypt' || !salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, HASH_KEY_LENGTH);
    const stored = Buffer.from(hash, 'hex');
    return stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate);
  } catch {
    return false;
  }
}

export function createSessionToken(user) {
  const expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  const credentialStamp = crypto.createHmac('sha256', getSessionSecret())
    .update(user.password_hash || '')
    .digest('base64url');
  const payload = base64UrlEncode(JSON.stringify({
    userId: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    mustChangePassword: Boolean(user.must_change_password),
    credentialStamp,
    expiresAt,
  }));
  const signature = signPayload(payload);
  return `${payload}.${signature}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;

  const expectedSignature = signPayload(payload);
  if (
    signature.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
  ) {
    return null;
  }

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (Number(session.expiresAt) <= Date.now()) return null;
    return session;
  } catch {
    return null;
  }
}

export const WRITE_ROLES = Object.freeze({
  equipment: ['ADMIN', 'MATERIAL_ACCOUNTANT', 'STOREKEEPER'],
  consumables: ['ADMIN', 'MATERIAL_ACCOUNTANT', 'STOREKEEPER'],
  documents: ['ADMIN', 'MATERIAL_ACCOUNTANT', 'STOREKEEPER'],
  repair: ['ADMIN', 'TECHNICIAN'],
  audit: ['ADMIN', 'MATERIAL_ACCOUNTANT'],
});

export function canPerform(session, operation) {
  return Boolean(session && WRITE_ROLES[operation]?.includes(session.role));
}

export async function getCurrentSession({ allowPasswordChangeRequired = false } = {}) {
  try {
    const { cookies, headers } = await import('next/headers');
    const cookieStore = await cookies();
    const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
    if (!token) return null;
    const session = verifySessionToken(token);
    if (!session) return null;
    try {
      rememberClientIp(session.userId, (await headers()).get('x-forwarded-for'));
    } catch { /* outside a request: keep the previous address */ }

    // Check user active in db
    const user = db.prepare('SELECT id, username, display_name, role, password_hash, must_change_password, is_active FROM users WHERE id = ?').get(session.userId);
    if (!user || !user.is_active) return null;
    const currentCredentialStamp = crypto.createHmac('sha256', getSessionSecret())
      .update(user.password_hash || '')
      .digest('base64url');
    if (session.credentialStamp !== currentCredentialStamp) return null;
    const mustChangePassword = Boolean(user.must_change_password || !user.password_hash);
    if (mustChangePassword && !allowPasswordChangeRequired) return null;

    return {
      userId: user.id,
      username: user.username,
      displayName: user.display_name,
      role: user.role,
      mustChangePassword,
      hasPassword: Boolean(user.password_hash),
      expiresAt: session.expiresAt,
    };
  } catch {
    return null;
  }
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.SESSION_COOKIE_SECURE === 'true',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
