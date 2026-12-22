import { users } from '@project180/db'
import { canUseAdmin, isPlatformAdmin, isStaff } from '@project180/shared'
import { eq } from 'drizzle-orm'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from './env'
import { withinLimit } from './rate-limit'
import { toMe } from './users'

/** How often "last seen" is written: at most once per this many ms per person. */
const SEEN_EVERY_MS = 2 * 60 * 1000

/**
 * When this Worker last wrote someone's "last seen". With the cookie cache on, the user in
 * the cookie keeps an old lastSeenAt for a while, so without this every call would write.
 */
const seenWritten = new Map<number, number>()
/** Past this many people, the oldest entries go: the map lives as long as the Worker does. */
const SEEN_MAX = 5000

function noteSeen(id: number, at: number) {
  seenWritten.delete(id)
  seenWritten.set(id, at)
  // Maps keep insertion order, so the first keys are the longest ago.
  while (seenWritten.size > SEEN_MAX) {
    const oldest = seenWritten.keys().next().value
    if (oldest === undefined) break
    seenWritten.delete(oldest)
  }
}

/** While someone still has a temporary password, these are the only calls they may make. */
const ALLOWED_BEFORE_CHOOSING = new Set(['GET /api/me', 'POST /api/me/first-password'])

/**
 * 401 unless signed in; puts the user on c.var.user. Also notes when they were last seen, and
 * blocks everything but choosing a password while they still have a temporary one.
 */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const { auth } = c.var
  const headers = c.req.raw.headers
  // The dashboard always asks the database: staff access changes (a client handed to another
  // coach, a business change) must take effect at once, not when the cached cookie runs out.
  const fresh = c.var.appKind === 'admin'
  let result = await auth.api.getSession({
    headers,
    returnHeaders: true,
    ...(fresh ? { query: { disableCookieCache: true } } : {}),
  })
  // A temporary password in the cached cookie may already be changed: ask the database.
  if (!fresh && result.response?.user.mustChangePassword) {
    result = await auth.api.getSession({
      headers,
      query: { disableCookieCache: true },
      returnHeaders: true,
    })
  }
  const session = result.response
  if (!session) return c.json({ error: 'Not signed in' }, 401)
  const me = toMe(session.user)
  if (c.var.appKind === 'admin' && !canUseAdmin(me.role))
    return c.json({ error: 'Not signed in' }, 401)
  // The platform admin's account is for the dashboard only, never the phone app.
  if (c.var.appKind === 'app' && isPlatformAdmin(me.role))
    return c.json({ error: 'Not signed in' }, 401)
  // Blocked: their sessions were deleted, but a cached cookie could still hold one for a moment.
  if (session.user.blockedAt) return c.json({ error: 'Not signed in' }, 401)
  c.set('user', me)
  c.set('sessionId', Number(session.session.id))

  if (!(await withinLimit(c.env.API_LIMIT, `user:${me.id}`)))
    return c.json({ error: 'Too many requests. Please wait a minute.' }, 429)

  const lastSeen = Math.max(
    session.user.lastSeenAt ? new Date(session.user.lastSeenAt as Date | string).getTime() : 0,
    seenWritten.get(me.id) ?? 0,
  )
  const now = Date.now()
  if (now - lastSeen > SEEN_EVERY_MS) {
    noteSeen(me.id, now)
    // Written in the background so the reply doesn't wait for it.
    const write = c.var.db
      .update(users)
      .set({ lastSeenAt: new Date(now) })
      .where(eq(users.id, me.id))
      .then(() => undefined)
    try {
      c.executionCtx.waitUntil(write)
    } catch {
      await write // No execution context (tests).
    }
  }

  const path = c.req.path.replace(/\/$/, '')
  if (me.mustChangePassword && !ALLOWED_BEFORE_CHOOSING.has(`${c.req.method} ${path}`)) {
    return c.json({ error: 'Choose your own password first', code: 'CHOOSE_PASSWORD' }, 403)
  }
  await next()
  // A refreshed session or cookie cache from Better Auth goes back to the browser.
  for (const cookie of result.headers.getSetCookie()) c.res.headers.append('set-cookie', cookie)
})

/**
 * 403 unless the signed-in user is staff (an owner or a coach). Use after requireUser. The
 * platform admin is not staff, so every gym route refuses them.
 */
export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!isStaff(c.var.user.role)) return c.json({ error: 'Admins only' }, 403)
  await next()
})

/** 403 unless the signed-in user is the platform admin. Use after requireUser. */
export const requirePlatform = createMiddleware<AppEnv>(async (c, next) => {
  if (!isPlatformAdmin(c.var.user.role)) return c.json({ error: 'Not found' }, 404)
  await next()
})
