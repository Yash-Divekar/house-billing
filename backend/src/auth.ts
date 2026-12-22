// Single-user login. The landlord sets APP_USERNAME and APP_PASSWORD in Script Properties.
// On first successful login the password is replaced by a salted hash. Setting APP_PASSWORD
// again later acts as a password reset.
import { ApiError, props } from './errors';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const HASH_ITERATIONS = 1000;
const MAX_FAILS = 5;
const FAIL_WINDOW_S = 15 * 60;
const FAILS_KEY = 'login_fails';

function sha256Hex(text: string): string {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

export function hashPassword(password: string, salt: string): string {
  let h = sha256Hex(salt + password);
  for (let i = 1; i < HASH_ITERATIONS; i++) h = sha256Hex(salt + h);
  return h;
}

/** Compares without bailing out at the first differing character. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function newToken(): string {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

/** Save a new password and log out every other device (e.g. a lost phone). */
function storeHash(password: string, keepToken = ''): void {
  const p = props();
  for (const key of Object.keys(p.getProperties()))
    if (key.startsWith('session_') && key !== `session_${keepToken}`) p.deleteProperty(key);
  const salt = newToken();
  p.setProperty('PASSWORD_SALT', salt);
  p.setProperty('PASSWORD_HASH', hashPassword(password, salt));
  p.deleteProperty('APP_PASSWORD');
}

/** True if the password matches. Plain APP_PASSWORD (initial setup or reset) takes priority. */
function passwordMatches(password: string): { ok: boolean; viaPlain: boolean } {
  const p = props();
  const plain = p.getProperty('APP_PASSWORD');
  if (plain) return { ok: safeEqual(password, plain), viaPlain: true };
  const hash = p.getProperty('PASSWORD_HASH');
  const salt = p.getProperty('PASSWORD_SALT');
  if (!hash || !salt) throw new ApiError('SERVER', 'No password set. Add APP_PASSWORD in Script Properties.');
  return { ok: safeEqual(hashPassword(password, salt), hash), viaPlain: false };
}

function pruneSessions(): void {
  const p = props();
  const now = Date.now();
  for (const [key, value] of Object.entries(p.getProperties())) {
    if (key.startsWith('session_') && Number(value) < now) p.deleteProperty(key);
  }
}

export function login(username: string, password: string): { token: string } {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get(FAILS_KEY) || 0);
  if (fails >= MAX_FAILS) throw new ApiError('AUTH', 'Too many failed logins. Try again in 15 minutes.');

  const expectedUser = props().getProperty('APP_USERNAME');
  if (!expectedUser) throw new ApiError('SERVER', 'APP_USERNAME is not set in Script Properties.');

  const userOk = safeEqual(String(username).trim(), expectedUser);
  const pw = passwordMatches(String(password));
  if (!userOk || !pw.ok) {
    cache.put(FAILS_KEY, String(fails + 1), FAIL_WINDOW_S);
    throw new ApiError('AUTH', 'Wrong username or password.');
  }

  cache.remove(FAILS_KEY);
  if (pw.viaPlain) storeHash(String(password));
  pruneSessions();
  const token = newToken();
  props().setProperty(`session_${token}`, String(Date.now() + SESSION_TTL_MS));
  return { token };
}

export function requireSession(token: unknown): void {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/i.test(token)) throw new ApiError('AUTH', 'Please log in.');
  const expiry = props().getProperty(`session_${token}`);
  if (!expiry || Number(expiry) < Date.now()) throw new ApiError('AUTH', 'Session expired. Please log in again.');
}

export function logout(token: string): { ok: true } {
  props().deleteProperty(`session_${token}`);
  return { ok: true };
}

export function changePassword(oldPassword: string, newPassword: string, token: string): { ok: true } {
  if (!passwordMatches(String(oldPassword)).ok) throw new ApiError('AUTH', 'Current password is wrong.');
  if (typeof newPassword !== 'string' || newPassword.length < 6)
    throw new ApiError('BAD_REQUEST', 'New password must be at least 6 characters.');
  storeHash(newPassword, token);
  return { ok: true };
}
