import { type Db, signInAttempts } from '@project180/db'
import { eq, inArray } from 'drizzle-orm'
import { audit } from './audit'

/**
 * Wrong passwords allowed before a pause: for one email from one network, for one network, and
 * for one email from everywhere. Someone typing wrong passwords for your email only stops their
 * own network, so they can't lock you out; the last limit still stops guessing from many places.
 */
export const EMAIL_LIMIT = 5
export const EMAIL_ANYWHERE_LIMIT = 25
export const IP_LIMIT = 20
/** Failures count within this window, and a lock lasts this long. */
export const WINDOW_MS = 15 * 60 * 1000

export interface SignInKeys {
  email: string | null
  ip: string | null
}

/** Every counter this try belongs to, with its limit. */
function keysOf(k: SignInKeys): Array<{ key: string; limit: number }> {
  const email = k.email ? `email:${k.email.trim().toLowerCase()}` : null
  const keys: Array<{ key: string; limit: number }> = []
  // No network address (local development): the email alone, at the strict limit.
  if (email) keys.push({ key: email, limit: k.ip ? EMAIL_ANYWHERE_LIMIT : EMAIL_LIMIT })
  if (email && k.ip) keys.push({ key: `${email}|ip:${k.ip}`, limit: EMAIL_LIMIT })
  if (k.ip) keys.push({ key: `ip:${k.ip}`, limit: IP_LIMIT })
  return keys
}

/** Minutes left on a lock for this email or address, or 0 when they may try. */
export async function minutesLocked(db: Db, k: SignInKeys, now = Date.now()): Promise<number> {
  const keys = keysOf(k).map((x) => x.key)
  if (!keys.length) return 0
  const rows = await db.select().from(signInAttempts).where(inArray(signInAttempts.key, keys))
  const until = Math.max(0, ...rows.map((r) => r.lockedUntil?.getTime() ?? 0))
  return until > now ? Math.ceil((until - now) / 60000) : 0
}

/** Counts a wrong password against the email and the address; locks either one at its limit. */
export async function recordFailure(db: Db, k: SignInKeys, now = Date.now()) {
  for (const { key, limit } of keysOf(k)) {
    const [row] = await db.select().from(signInAttempts).where(eq(signInAttempts.key, key))
    const fresh = !row || now - row.firstAt.getTime() > WINDOW_MS
    const failures = fresh ? 1 : row.failures + 1
    const values = {
      failures,
      firstAt: fresh ? new Date(now) : row.firstAt,
      lockedUntil: failures >= limit ? new Date(now + WINDOW_MS) : null,
    }
    await db
      .insert(signInAttempts)
      .values({ key, ...values })
      .onConflictDoUpdate({ target: signInAttempts.key, set: values })
    // Just locked: noted in the platform admin's record (which email or network, never a name).
    if (failures === limit)
      await audit(db, {
        action: 'signin.locked',
        detail: key.startsWith('email:') ? 'by email' : 'by network',
      })
  }
}

/** A right password clears the counts for that email (not the address: others share it). */
export async function clearFailures(db: Db, k: SignInKeys) {
  const keys = keysOf(k)
    .map((x) => x.key)
    .filter((key) => key.startsWith('email:'))
  if (keys.length) await db.delete(signInAttempts).where(inArray(signInAttempts.key, keys))
}

/**
 * Counts one try at something that sends email or makes an account (sign-up, "forgot
 * password", resend) and answers false once `limit` tries within `windowMs` are used up for
 * this key. Shares the sign-in table: keys are prefixed, so they never mix.
 */
export async function takeAttempt(
  db: Db,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<boolean> {
  const [row] = await db.select().from(signInAttempts).where(eq(signInAttempts.key, key))
  const fresh = !row || now - row.firstAt.getTime() > windowMs
  const tries = fresh ? 1 : row.failures + 1
  if (!fresh && row.failures >= limit) return false
  const values = {
    failures: tries,
    firstAt: fresh ? new Date(now) : row.firstAt,
    lockedUntil: null,
  }
  await db
    .insert(signInAttempts)
    .values({ key, ...values })
    .onConflictDoUpdate({ target: signInAttempts.key, set: values })
  return true
}
