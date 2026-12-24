// Invitations, the record of who did what, errors, first steps for coaches, the business name
// in the app and "download my data". Each checks nobody sees anyone else's.
import { env } from 'cloudflare:test'
import { describe, expect, it, vi } from 'vitest'
import {
  ADMIN,
  call,
  createAdmin,
  MEMBER,
  PLATFORM,
  setupHousehold,
  signIn,
  signInAsIs,
  signInPlatform,
} from './helpers'

type Json = Record<string, any>

const SOLO = { name: 'Sam Solo', email: 'sam@example.com', password: 'solo-password-1' }
const OTHER = { name: 'Olga', email: 'olga@other.example', password: 'other-password-1' }
const NEW = { name: 'Nina New', email: 'nina@example.com' }

const tokenOf = (link: string) => new URL(link).searchParams.get('token') as string

/** Someone who signed up in the app and confirmed their email: training on their own. */
async function soloUser() {
  const res = await call<Json>('/account/signup', {
    method: 'POST',
    body: { ...SOLO, acceptTerms: true },
  })
  await call('/account/verify', { method: 'POST', body: { token: tokenOf(res.data.link) } })
  return signIn(SOLO.email, SOLO.password)
}

const invite = (cookie: string, body: Json) =>
  call<Json>('/admin/invitations', { method: 'POST', cookie, body })

describe('invitations', () => {
  it('someone new accepts from the link and joins the coach’s business', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const sent = await invite(coach, NEW)
    expect(sent.status).toBe(201)
    expect(sent.data.invitations).toEqual([
      expect.objectContaining({ email: NEW.email, name: NEW.name, status: 'pending' }),
    ])
    const token = tokenOf(sent.data.link)
    const look = await call<Json>('/account/invite/look', { method: 'POST', body: { token } })
    expect(look.data.invitation).toMatchObject({ email: NEW.email, existing: false })

    const refused = await call('/account/invite/accept', {
      method: 'POST',
      body: { token, name: 'Nina', password: 'nina-password-1' },
    })
    expect(refused.status).toBe(400) // the terms tick is required
    const accepted = await call<Json>('/account/invite/accept', {
      method: 'POST',
      body: { token, name: 'Nina', password: 'nina-password-1', acceptTerms: true },
    })
    expect(accepted.status).toBe(201)
    // Signed in straight away (the link proved the email), with a coach and no welcome wizard.
    const nina = await signIn(NEW.email, 'nina-password-1')
    const me = (await call<Json>('/me', { cookie: nina })).data.user
    expect(me).toMatchObject({ coachName: ADMIN.name, needsOnboarding: false })
    expect(me.coachId).toBeGreaterThan(0)
    // The link works once.
    expect((await call('/account/invite/look', { method: 'POST', body: { token } })).status).toBe(
      400,
    )
    const clients = await call<Json>('/admin/users', { cookie: coach })
    expect(JSON.stringify(clients.data)).toContain(NEW.email)
  })

  it('someone on their own accepts in the app and keeps what they logged', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const solo = await soloUser()
    await call('/me/water', {
      method: 'POST',
      cookie: solo,
      body: { clientUuid: crypto.randomUUID(), date: '2026-11-14', ml: 500 },
    })
    const sent = await invite(coach, { name: SOLO.name, email: SOLO.email })
    const look = await call<Json>('/account/invite/look', {
      method: 'POST',
      body: { token: tokenOf(sent.data.link) },
    })
    expect(look.data.invitation.existing).toBe(true)
    // They can't make a second account from the link.
    const twice = await call('/account/invite/accept', {
      method: 'POST',
      body: { token: tokenOf(sent.data.link), name: 'x', password: 'xxxxxxxx1', acceptTerms: true },
    })
    expect(twice.status).toBe(409)

    const mine = await call<Json>('/me/invitations', { cookie: solo })
    expect(mine.data.invitations).toEqual([
      expect.objectContaining({ coachName: ADMIN.name, businessName: 'Project 180' }),
    ])
    const id = mine.data.invitations[0].id
    expect(
      (await call(`/me/invitations/${id}/accept`, { method: 'POST', cookie: solo })).status,
    ).toBe(200)
    const me = (await call<Json>('/me', { cookie: solo })).data.user
    expect(me.coachName).toBe(ADMIN.name)
    const water = await call<Json>('/me/water?date=2026-11-14', { cookie: solo })
    expect(water.data.water.ml).toBe(500)
    // With a coach now: no more invitations, and the coach sets their targets.
    expect((await call<Json>('/me/invitations', { cookie: solo })).data.invitations).toEqual([])
    const targets = await call('/me/nutrition-targets', {
      method: 'PUT',
      cookie: solo,
      body: { kcal: 2000, proteinG: 120 },
    })
    expect(targets.status).toBe(403)
  })

  it('never invites someone who already has a coach, and keeps businesses apart', async () => {
    const { admin } = await setupHousehold()
    await createAdmin(OTHER, 'business_admin', 'Other Gym')
    const other = await signIn(OTHER.email, OTHER.password)
    // Another business's client: listed exactly like an invitation to someone new, but nothing
    // is sent, so nobody learns that they train with someone else.
    const taken = await invite(other, { name: 'Wife', email: MEMBER.email })
    expect(taken.status).toBe(201)
    expect(taken.data.link).toBe(null)
    const fresh = await invite(other, { name: 'Wife', email: 'nobody-yet@example.com' })
    const shape = ({ id: _id, email: _e, ...rest }: Json) => ({
      ...rest,
      ...Object.fromEntries(
        Object.entries(rest)
          .filter(([, v]) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v))
          .map(([k]) => [k, 'a date']),
      ),
    })
    const rowOf = (list: Json[], email: string) => list.find((i) => i.email === email) as Json
    const theirs = rowOf(fresh.data.invitations, MEMBER.email)
    expect(shape(theirs)).toEqual(shape(rowOf(fresh.data.invitations, 'nobody-yet@example.com')))
    // Sending it again and cancelling it work like any other, too.
    const again = await call<Json>(`/admin/invitations/${theirs.id}/resend`, {
      method: 'POST',
      cookie: other,
    })
    expect(again.status).toBe(200)
    expect(again.data.link).toBe(null)
    expect(rowOf(again.data.invitations, MEMBER.email).status).toBe(theirs.status)
    for (const i of again.data.invitations)
      await call(`/admin/invitations/${i.id}`, { method: 'DELETE', cookie: other })
    // Your own client.
    expect((await invite(admin, { name: 'Wife', email: MEMBER.email })).status).toBe(409)

    const sent = await invite(admin, NEW)
    const id = sent.data.invitations[0].id
    // The other business sees none of it and can't cancel or resend it.
    expect((await call<Json>('/admin/invitations', { cookie: other })).data.invitations).toEqual([])
    expect(
      (await call(`/admin/invitations/${id}`, { method: 'DELETE', cookie: other })).status,
    ).toBe(404)
    expect(
      (await call(`/admin/invitations/${id}/resend`, { method: 'POST', cookie: other })).status,
    ).toBe(404)
    // Clients can't use the staff routes.
    const member = await signIn(MEMBER.email, MEMBER.password)
    expect((await call('/admin/invitations', { cookie: member })).status).toBe(403)
    // A client with a coach never sees invitations, even to their email.
    await invite(other, { name: 'Wife', email: MEMBER.email })
    expect((await call<Json>('/me/invitations', { cookie: member })).data.invitations).toEqual([])
    // Cancelling stops the link.
    const cancelled = await call<Json>(`/admin/invitations/${id}`, {
      method: 'DELETE',
      cookie: admin,
    })
    expect(cancelled.data.invitations).toEqual([])
    expect(
      (
        await call('/account/invite/look', {
          method: 'POST',
          body: { token: tokenOf(sent.data.link) },
        })
      ).status,
    ).toBe(400)
  })

  it('declining keeps them on their own', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const solo = await soloUser()
    await invite(coach, { name: SOLO.name, email: SOLO.email })
    const id = (await call<Json>('/me/invitations', { cookie: solo })).data.invitations[0].id
    const declined = await call<Json>(`/me/invitations/${id}/decline`, {
      method: 'POST',
      cookie: solo,
    })
    expect(declined.data.invitations).toEqual([])
    expect((await call<Json>('/me', { cookie: solo })).data.user.coachId).toBe(null)
  })
})

describe('Add client: set up first, then a link to choose a password', () => {
  const SET_UP = { name: 'Thandi Set-Up', email: 'thandi@example.com' }

  it('sends nothing until the coach chooses to, by email or by copying the link', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const log = vi.spyOn(console, 'log')
    const emailsTo = (to: string) =>
      log.mock.calls.filter(
        (args) => /^\[email\]/.test(String(args[0])) && String(args[0]).includes(to),
      ).length
    const added = await call<Json>('/admin/users', {
      method: 'POST',
      cookie: coach,
      body: { ...SET_UP, role: 'member' },
    })
    expect(added.status).toBe(201)
    expect(emailsTo(SET_UP.email)).toBe(0)
    const id = added.data.invitationId
    const waiting = await call<Json>('/admin/invitations', { cookie: coach })
    expect(waiting.data.invitations).toEqual([
      expect.objectContaining({ id, emailedAt: null, userId: added.data.user.id }),
    ])

    // Copying a fresh link (for WhatsApp) still sends nothing, and the first link stops working.
    const copied = await call<Json>(`/admin/invitations/${id}/link`, {
      method: 'POST',
      cookie: coach,
    })
    expect(copied.status).toBe(200)
    expect(copied.data.invitations[0].emailedAt).toBeNull()
    expect(emailsTo(SET_UP.email)).toBe(0)
    const first = await call('/account/invite/look', {
      method: 'POST',
      body: { token: tokenOf(added.data.link) },
    })
    expect(first.status).not.toBe(200)

    // Emailing it marks it sent.
    const emailed = await call<Json>(`/admin/invitations/${id}/resend`, {
      method: 'POST',
      cookie: coach,
    })
    expect(emailed.status).toBe(200)
    expect(emailed.data.invitations[0].emailedAt).toEqual(expect.any(String))
    expect(emailsTo(SET_UP.email)).toBe(1)
    const look = await call<Json>('/account/invite/look', {
      method: 'POST',
      body: { token: tokenOf(emailed.data.link) },
    })
    expect(look.data.invitation).toMatchObject({ email: SET_UP.email, prepared: true })
    log.mockRestore()
  })

  it('the client is ready when they open the link, and only chooses a password', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const program = await call<Json>('/programs', {
      method: 'POST',
      cookie: coach,
      body: {
        name: '4 Weeks',
        durationWeeks: 4,
        days: [{ weekNumber: 1, dayNumber: 1, workoutId: null, checkinRequired: true }],
      },
    })
    const added = await call<Json>('/admin/users', {
      method: 'POST',
      cookie: coach,
      body: {
        ...SET_UP,
        role: 'member',
        currentWeightKg: 72,
        program: { programId: program.data.program.id, startDate: '2026-11-23' },
        checkIn: { dueDate: '2026-12-07', repeatWeeks: 2 },
      },
    })
    expect(added.status).toBe(201)
    expect(added.data.user).toMatchObject({ email: SET_UP.email, mustChangePassword: false })
    expect(added.data.enrollment).toBeTruthy()
    // The coach gets the link (to send on WhatsApp too) and sees them waiting to join.
    const token = tokenOf(added.data.link)
    const waiting = await call<Json>('/admin/invitations', { cookie: coach })
    expect(waiting.data.invitations).toEqual([
      expect.objectContaining({ email: SET_UP.email, userId: added.data.user.id }),
    ])
    // Nobody can sign in to it before they choose a password.
    const early = await call('/auth/sign-in/email', {
      method: 'POST',
      body: { email: SET_UP.email, password: 'guessing-password-1' },
    })
    expect(early.status).not.toBe(200)

    const look = await call<Json>('/account/invite/look', { method: 'POST', body: { token } })
    expect(look.data.invitation).toMatchObject({
      email: SET_UP.email,
      prepared: true,
      existing: false,
    })
    const accepted = await call<Json>('/account/invite/accept', {
      method: 'POST',
      body: { token, name: 'ignored', password: 'thandi-password-1', acceptTerms: true },
    })
    expect(accepted.status).toBe(201)

    // In, with everything their coach set up, and no welcome wizard or forced password change.
    const thandi = await signIn(SET_UP.email, 'thandi-password-1')
    const me = (await call<Json>('/me', { cookie: thandi })).data.user
    expect(me).toMatchObject({
      name: SET_UP.name,
      coachName: ADMIN.name,
      needsOnboarding: false,
      mustChangePassword: false,
    })
    const plan = await call<Json>('/me/plan', { cookie: thandi })
    expect(plan.data.plan.enrollment.programName).toBe('4 Weeks')
    const checkIn = await call<Json>('/me/check-in', { cookie: thandi })
    expect(JSON.stringify(checkIn.data)).toContain('2026-12-07')
    // The link works once, and they've left the waiting list.
    expect((await call('/account/invite/look', { method: 'POST', body: { token } })).status).toBe(
      400,
    )
    expect((await call<Json>('/admin/invitations', { cookie: coach })).data.invitations).toEqual([])
    // Deleting them later still works (the link row goes with them).
    const gone = await call(`/admin/users/${added.data.user.id}`, {
      method: 'DELETE',
      cookie: coach,
    })
    expect(gone.status).toBe(200)
  })

  it('a fresh link replaces the old one, and the link dies once they’ve signed in', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const added = await call<Json>('/admin/users', {
      method: 'POST',
      cookie: coach,
      body: { ...SET_UP, role: 'member' },
    })
    const first = tokenOf(added.data.link)
    const id = (await call<Json>('/admin/invitations', { cookie: coach })).data.invitations[0].id
    const again = await call<Json>(`/admin/invitations/${id}/resend`, {
      method: 'POST',
      cookie: coach,
    })
    const second = tokenOf(again.data.link)
    expect(
      (await call('/account/invite/look', { method: 'POST', body: { token: first } })).status,
    ).toBe(400)
    // They get in another way (a temporary password from their coach) and sign in…
    await call(`/admin/users/${added.data.user.id}/password`, {
      method: 'POST',
      cookie: coach,
      body: { password: 'temporary-pass-1' },
    })
    const cookie = await signInAsIs(SET_UP.email, 'temporary-pass-1')
    expect((await call('/me', { cookie })).status).toBe(200)
    // …so the link can never set their password again, and they've left the waiting list.
    expect(
      (await call('/account/invite/look', { method: 'POST', body: { token: second } })).status,
    ).toBe(400)
    expect((await call<Json>('/admin/invitations', { cookie: coach })).data.invitations).toEqual([])
  })

  it('someone already on their own gets an invitation instead, and nothing else is made', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const solo = await soloUser()
    const added = await call<Json>('/admin/users', {
      method: 'POST',
      cookie: coach,
      body: { name: SOLO.name, email: SOLO.email, role: 'member' },
    })
    expect(added.status).toBe(201)
    expect(added.data).toMatchObject({ invited: true })
    expect(added.data.user).toBeUndefined()
    const mine = await call<Json>('/me/invitations', { cookie: solo })
    expect(mine.data.invitations).toEqual([expect.objectContaining({ coachName: ADMIN.name })])
    // One of yours: refused as before.
    const again = await call('/admin/users', {
      method: 'POST',
      cookie: coach,
      body: { name: 'Pieter', email: ADMIN.email, role: 'member' },
    })
    expect(again.status).toBe(409)
  })

  it('adding another gym’s client looks like any invitation, and they never get it', async () => {
    const { member } = await setupHousehold()
    await createAdmin(OTHER, 'business_admin', 'Other Gym')
    const other = await signIn(OTHER.email, OTHER.password)
    const added = await call<Json>('/admin/users', {
      method: 'POST',
      cookie: other,
      body: { name: MEMBER.name, email: MEMBER.email, role: 'member' },
    })
    // The same answer as for someone on their own: nothing says they train elsewhere.
    expect(added.status).toBe(201)
    expect(added.data).toMatchObject({ invited: true })
    expect(added.data.user).toBeUndefined()
    // Sending the link answers like it went, but nothing is sent and they can't see it.
    const sent = await call<Json>(`/admin/invitations/${added.data.invitationId}/resend`, {
      method: 'POST',
      cookie: other,
    })
    expect(sent.status).toBe(200)
    expect(sent.data.link ?? null).toBeNull()
    expect((await call<Json>('/me/invitations', { cookie: member })).data.invitations).toEqual([])
  })

  it('a coach still needs a password; other businesses see none of it', async () => {
    const { admin } = await setupHousehold()
    expect(
      (
        await call('/admin/users', {
          method: 'POST',
          cookie: admin,
          body: { name: 'Coach C', email: 'c@example.com', role: 'coach' },
        })
      ).status,
    ).toBe(400)
    await call('/admin/users', {
      method: 'POST',
      cookie: admin,
      body: { ...SET_UP, role: 'member' },
    })
    await createAdmin(OTHER, 'business_admin', 'Other Gym')
    const other = await signIn(OTHER.email, OTHER.password)
    expect((await call<Json>('/admin/invitations', { cookie: other })).data.invitations).toEqual([])
  })
})

describe('the record and errors (platform admin only)', () => {
  it('records account changes with names only, and only the platform admin reads it', async () => {
    const { admin } = await setupHousehold()
    await invite(admin, NEW)
    const platform = await signInPlatform()
    const audit = await call<Json>('/platform/audit', { cookie: platform, asAdminApp: true })
    const actions = audit.data.audit.events.map((e: Json) => e.action)
    expect(actions).toEqual(expect.arrayContaining(['user.created', 'invite.sent']))
    expect(JSON.stringify(audit.data)).not.toContain('@')
    expect((await call('/platform/audit', { cookie: admin })).status).toBe(404)

    const errors = await call<Json>('/platform/errors', { cookie: platform, asAdminApp: true })
    expect(errors.data.errors).toMatchObject({ last24h: 0, lastHour: 0, recent: [] })
    expect((await call('/platform/errors', { cookie: admin })).status).toBe(404)
  })

  it('saves errors and prunes them after 30 days', async () => {
    const { recordError, dailyCleanup } = await import('../src/index')
    await recordError(env, 'cron', 'daily cleanup', 'boom')
    const platform = await signInPlatform()
    const errors = await call<Json>('/platform/errors', { cookie: platform, asAdminApp: true })
    expect(errors.data.errors.recent).toEqual([
      expect.objectContaining({ source: 'cron', where: 'daily cleanup', message: 'boom' }),
    ])
    const { createDb } = await import('@project180/db')
    await dailyCleanup(createDb(env.DB), Date.now() + 31 * 24 * 60 * 60 * 1000)
    // The cleanup 31 days ahead also ended that sign-in: sign in again.
    const again = await call('/auth/sign-in/email', {
      method: 'POST',
      body: { email: PLATFORM.email, password: PLATFORM.password },
      asAdminApp: true,
    })
    const cookie = again.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')
    const after = await call<Json>('/platform/errors', { cookie, asAdminApp: true })
    expect(after.data.errors.recent).toEqual([])
  })
})

describe('first steps, business name and my data', () => {
  it('ticks a new coach’s first steps from what they did', async () => {
    await createAdmin()
    const coach = await signIn(ADMIN.email, ADMIN.password)
    const before = await call<Json>('/admin/overview/first-steps', { cookie: coach })
    expect(before.data.steps).toEqual({
      client: false,
      program: false,
      assigned: false,
      message: false,
    })
    await invite(coach, NEW)
    const after = await call<Json>('/admin/overview/first-steps', { cookie: coach })
    expect(after.data.steps.client).toBe(true)
  })

  it('shows the business and coach by name, and exports only your own data', async () => {
    const { admin, member } = await setupHousehold()
    const me = (await call<Json>('/me', { cookie: member })).data.user
    expect(me).toMatchObject({ businessName: 'Project 180', coachName: ADMIN.name })
    await call('/me/water', {
      method: 'POST',
      cookie: member,
      body: { clientUuid: crypto.randomUUID(), date: '2026-11-14', ml: 250 },
    })
    await call('/me/water', {
      method: 'POST',
      cookie: admin,
      body: { clientUuid: crypto.randomUUID(), date: '2026-11-14', ml: 750 },
    })
    const file = await call<Json>('/me/export', { cookie: member })
    expect(file.status).toBe(200)
    expect(file.headers.get('content-disposition')).toContain('attachment')
    expect(file.data.account.email).toBe(MEMBER.email)
    expect(file.data.water).toEqual([expect.objectContaining({ ml: 250 })])
    expect(JSON.stringify(file.data)).not.toContain(ADMIN.email)
    expect((await call('/me/export')).status).toBe(401)
  })
})

describe('sign-ins and the database (platform admin only)', () => {
  it('notes every try to sign in, right or wrong, in either app', async () => {
    await createAdmin()
    await call('/auth/sign-in/email', {
      method: 'POST',
      body: { email: ADMIN.email, password: 'not-the-password' },
    })
    await call('/auth/sign-in/email', {
      method: 'POST',
      body: { email: 'nobody@example.com', password: 'guessing-1' },
      asAdminApp: true,
    })
    const admin = await signIn(ADMIN.email, ADMIN.password)
    const platform = await signInPlatform()
    const res = await call<Json>('/platform/sign-ins', { cookie: platform, asAdminApp: true })
    const outcomes = res.data.signIns.events.map((e: Json) => [e.app, e.email, e.outcome])
    expect(outcomes).toEqual(
      expect.arrayContaining([
        ['app', ADMIN.email, 'wrong_password'],
        ['admin', 'nobody@example.com', 'no_account'],
        ['app', ADMIN.email, 'ok'],
      ]),
    )
    expect(res.data.signIns.last24h.failed).toBeGreaterThanOrEqual(2)
    const onlyFailed = await call<Json>('/platform/sign-ins?failed=1&app=admin', {
      cookie: platform,
      asAdminApp: true,
    })
    expect(onlyFailed.data.signIns.events.map((e: Json) => e.email)).toEqual(['nobody@example.com'])
    expect((await call('/platform/sign-ins', { cookie: admin })).status).toBe(404)
  })

  it('lists every table with its rows, never the rows themselves', async () => {
    const { admin } = await setupHousehold()
    const platform = await signInPlatform()
    const res = await call<Json>('/platform/database', { cookie: platform, asAdminApp: true })
    const users = res.data.database.tables.find((t: Json) => t.name === 'users')
    expect(users.rows).toBeGreaterThanOrEqual(3)
    expect(JSON.stringify(res.data)).not.toContain(MEMBER.email)
    expect((await call('/platform/database', { cookie: admin })).status).toBe(404)
  })
})
