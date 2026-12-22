// The platform admin (the developer): sees the Platform page (Claude switches, models, limits,
// costs, coaches, site health) and nothing of the gym's people or their data.
import { env } from 'cloudflare:test'
import { createDb } from '@project180/db'
import { describe, expect, it } from 'vitest'
import {
  type ClaudeMeter,
  claimClaudeCall,
  claudeCallsToday,
  recordClaudeCall,
  releaseClaudeCall,
} from '../src/claude-calls'
import { assertClaudeBudget, claudeFeature } from '../src/settings'
import { ADMIN, call, createAdmin, MEMBER, PLATFORM, signIn, signInPlatform } from './helpers'

type Json = Record<string, any>

const COACH = { name: 'Coach Kim', email: 'kim@example.com', password: 'coach-password-1' }

/** An owner with one client, a coach, and the platform admin. */
async function setup() {
  await createAdmin()
  const owner = await signIn(ADMIN.email, ADMIN.password)
  const client = await call<Json>('/admin/users', { method: 'POST', cookie: owner, body: MEMBER })
  await call('/admin/users', { method: 'POST', cookie: owner, body: { ...COACH, role: 'coach' } })
  const member = await signIn(MEMBER.email, MEMBER.password)
  const coach = await signIn(COACH.email, COACH.password)
  const platform = await signInPlatform()
  const platformId = (
    await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(PLATFORM.email).first<{
      id: number
    }>()
  )?.id as number
  return { owner, member, coach, platform, platformId, clientId: client.data.user.id as number }
}

const asPlatform = (path: string, cookie: string, opts: { method?: string; body?: unknown } = {}) =>
  call<Json>(path, { ...opts, cookie, asAdminApp: true })

describe('platform admin access', () => {
  it('signs in to the dashboard only, never the phone app', async () => {
    await createAdmin(PLATFORM, 'platform_admin')
    const app = await call<Json>('/auth/sign-in/email', {
      method: 'POST',
      body: { email: PLATFORM.email, password: PLATFORM.password },
    })
    // Answered exactly like a wrong password (never "this is an admin account"), with no session.
    const wrong = await call<Json>('/auth/sign-in/email', {
      method: 'POST',
      body: { email: PLATFORM.email, password: 'not-the-password-1' },
    })
    expect(app.status).toBe(401)
    expect(app.status).toBe(wrong.status)
    expect(app.data).toEqual({ code: wrong.data.code, message: wrong.data.message })
    expect(app.headers.get('set-cookie') ?? '').not.toContain('session_token=')
    const dashboard = await signInPlatform()
    const me = await asPlatform('/me', dashboard)
    expect(me.data.user.role).toBe('platform_admin')
  })

  it('sees the Platform page and none of the gym’s people or their data', async () => {
    const { platform, clientId } = await setup()
    for (const path of [
      '/platform/claude',
      '/platform/costs',
      '/platform/coaches',
      '/platform/health',
    ])
      expect((await asPlatform(path, platform)).status).toBe(200)
    for (const path of [
      '/admin/users',
      '/admin/users/directory',
      `/admin/users/${clientId}`,
      `/admin/users/${clientId}/food`,
      `/admin/users/${clientId}/activity`,
      '/admin/overview',
      '/admin/chat',
      '/workouts',
      '/programs',
    ])
      expect((await asPlatform(path, platform)).status, path).toBe(403)
    // Exercises: only the shared library they look after (none is picked here), never a gym's.
    const lib = await asPlatform('/exercises', platform)
    expect(lib.status).toBe(200)
    expect((lib.data as { exercises: unknown[] }).exercises).toEqual([])
  })

  it('is invisible to owners: not in their lists, and they can’t open, block or delete them', async () => {
    const { owner, platformId } = await setup()
    const people = await call<Json>('/admin/users', { cookie: owner })
    expect(people.data.users.map((u: Json) => u.email)).not.toContain(PLATFORM.email)
    const team = await call<Json>('/admin/users/directory?view=team', { cookie: owner })
    expect(team.data.people.map((u: Json) => u.email)).not.toContain(PLATFORM.email)
    expect((await call(`/admin/users/${platformId}/activity`, { cookie: owner })).status).toBe(404)
    const block = await call(`/admin/users/${platformId}/access`, {
      method: 'POST',
      cookie: owner,
      body: { blocked: true },
    })
    expect(block.status).toBe(404)
    expect(
      (await call(`/admin/users/${platformId}`, { method: 'DELETE', cookie: owner })).status,
    ).toBe(404)
  })

  it('keeps everyone else out of the Platform page', async () => {
    const { owner, coach, member } = await setup()
    for (const cookie of [owner, coach, member])
      for (const path of [
        '/platform/claude',
        '/platform/costs',
        '/platform/coaches',
        '/admin/email',
      ])
        expect((await call(path, { cookie })).status, path).toBe(404)
  })
})

describe('platform admin controls Claude', () => {
  it('switches features, picks models and sets hard limits, checked on the way in', async () => {
    const { platform } = await setup()
    const db = createDb(env.DB)
    const put = (body: Json) => asPlatform('/platform/claude', platform, { method: 'PUT', body })

    expect((await claudeFeature(db, env, 'food_photo')).model).toBe('claude-sonnet-5-5')
    const changed = await put({ feature: 'food_photo', model: 'claude-haiku-5-5', limitPerDay: 5 })
    expect(changed.status).toBe(200)
    const photo = changed.data.claude.features.find((f: Json) => f.feature === 'food_photo')
    expect(photo).toMatchObject({ model: 'claude-haiku-5-5', limitPerDay: 5, enabled: true })
    expect(await claudeFeature(db, env, 'food_photo')).toMatchObject({ model: 'claude-haiku-5-5' })

    expect((await put({ feature: 'food_photo', model: 'gpt-6' })).status).toBe(400)
    expect((await put({ feature: 'food_photo', limitPerDay: 501 })).status).toBe(400)
    expect((await put({ feature: 'nope', enabled: false })).status).toBe(400)

    // The hard limit is a ceiling for everyone, owners included.
    const setup_ = await call<Json>('/me/food/setup', {
      cookie: await signIn(ADMIN.email, ADMIN.password),
    })
    expect(setup_.data.photosPerDay).toBe(5)
  })

  it('a burst of builds can’t pass the daily limit', async () => {
    const { owner } = await setup()
    const db = createDb(env.DB)
    const ownerId = (await call<Json>('/me', { cookie: owner })).data.user.id as number
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        claimClaudeCall(db, ownerId, 'workout_builder', { model: 'claude-sonnet-5-5' }, 2),
      ),
    )
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2)
  })

  it('pauses every Claude feature once the month’s spend cap is reached', async () => {
    const { platform, owner } = await setup()
    const db = createDb(env.DB)
    const ownerId = (await call<Json>('/me', { cookie: owner })).data.user.id as number
    const cap = (body: Json) =>
      call<Json>('/platform/claude/cap', {
        method: 'PUT',
        cookie: platform,
        body,
        asAdminApp: true,
      })
    expect((await cap({ monthlyCapUsd: -1 })).status).toBe(400)
    const set = await cap({ monthlyCapUsd: 1 })
    expect(set.status).toBe(200)
    expect(set.data.claude).toMatchObject({ monthlyCapUsd: 1, spentThisMonthMicros: 0 })
    // Under the cap: the builders still answer (here: not set up, so 503, not "paused").
    const build = () =>
      call<Json>('/workout-builder', {
        method: 'POST',
        cookie: owner,
        body: { prompt: 'A short leg workout' },
      })
    expect((await build()).status).not.toBe(403)
    // Over a dollar spent this month: paused for everyone.
    await recordClaudeCall(db, ownerId, 'workout_builder', {
      model: 'claude-sonnet-5-5',
      outcome: 'ok',
      usage: { inputTokens: 0, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 },
    })
    const config = await call<Json>('/platform/claude', { cookie: platform, asAdminApp: true })
    expect(config.data.claude.spentThisMonthMicros).toBeGreaterThanOrEqual(1_000_000)
    await expect(assertClaudeBudget(db)).rejects.toMatchObject({ status: 403 })
    // No cap: nothing paused.
    await cap({ monthlyCapUsd: 0 })
    await expect(assertClaudeBudget(db)).resolves.toBeUndefined()
  })

  it('saves every call with its cost, shows it on the page and counts it against the limit', async () => {
    const { platform, owner } = await setup()
    const db = createDb(env.DB)
    const ownerId = (await call<Json>('/me', { cookie: owner })).data.user.id as number
    await recordClaudeCall(db, ownerId, 'workout_builder', {
      model: 'claude-sonnet-5-5',
      outcome: 'ok',
      usage: { inputTokens: 1800, outputTokens: 600, cacheReadTokens: 0, cacheWriteTokens: 0 },
      durationMs: 4200,
    })
    await recordClaudeCall(db, ownerId, 'workout_builder', {
      model: 'claude-sonnet-5-5',
      failReason: 'Claude took longer than 90s',
    })
    expect(await claudeCallsToday(db, ownerId, 'workout_builder')).toBe(2)
    // A call is claimed before asking Claude, in the same statement that checks the limit.
    await expect(
      claimClaudeCall(db, ownerId, 'workout_builder', { model: 'claude-sonnet-5-5' }, 2),
    ).rejects.toMatchObject({ status: 429 })
    const meter: ClaudeMeter = { model: 'claude-sonnet-5-5' }
    await claimClaudeCall(db, ownerId, 'workout_builder', meter, 3)
    expect(meter.callId).toBeTypeOf('number')
    expect(await claudeCallsToday(db, ownerId, 'workout_builder')).toBe(3)
    // It never reached Claude (say, an empty library): it gives its place back.
    await releaseClaudeCall(db, meter)
    expect(await claudeCallsToday(db, ownerId, 'workout_builder')).toBe(2)

    const costs = (await asPlatform('/platform/costs', platform)).data.costs
    expect(costs.month).toEqual([
      expect.objectContaining({
        feature: 'workout_builder',
        calls: 2,
        failed: 1,
        costMicros: 9600,
      }),
    ])
    expect(costs.failures[0]).toMatchObject({ reason: 'Claude took longer than 90s' })
    expect(costs.topUsers[0]).toMatchObject({ name: ADMIN.name, calls: 2, costMicros: 9600 })

    const coaches = (await asPlatform('/platform/coaches', platform)).data.coaches
    const pieter = coaches.find((c: Json) => c.email === ADMIN.email)
    expect(pieter).toMatchObject({
      role: 'business_admin',
      clients: 1,
      monthCalls: 2,
      monthCostMicros: 9600,
    })
    expect(coaches.map((c: Json) => c.email)).not.toContain(PLATFORM.email)
    expect(coaches.map((c: Json) => c.email)).not.toContain(MEMBER.email)
  })

  it('never saves the photo, the note or the prompt', async () => {
    const columns = (
      await env.DB.prepare('PRAGMA table_info(claude_calls)').all<{ name: string }>()
    ).results.map((c) => c.name)
    for (const banned of ['photo', 'note', 'hint', 'prompt', 'text', 'answer'])
      expect(columns).not.toContain(banned)
  })
})
