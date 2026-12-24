// The privacy gaps and bugs found in the 22 December 2026 review, kept as tests.
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/index'
import { FOOD_REMINDER_CRON, HOURLY_CRON, jobFor } from '../src/jobs'
import {
  EMAIL_ANYWHERE_LIMIT,
  EMAIL_LIMIT,
  minutesLocked,
  recordFailure,
} from '../src/sign-in-limit'
import { ADMIN, call, createAdmin, MEMBER, signIn, signInPlatform } from './helpers'

type Json = Record<string, any>
const PASSWORD = 'long-password-1'
const mail = (name: string) => `${name.toLowerCase()}@example.com`

async function owner(name: string, business: string) {
  await createAdmin({ name, email: mail(name), password: PASSWORD }, 'business_admin', business)
  return signIn(mail(name), PASSWORD)
}
async function add(cookie: string, name: string, extra: Json = {}) {
  const res = await call<Json>('/admin/users', {
    method: 'POST',
    cookie,
    body: { name, email: mail(name), password: PASSWORD, ...extra },
  })
  expect(res.status).toBe(201)
  return { id: res.data.user.id as number, cookie: await signIn(mail(name), PASSWORD) }
}
const exercise = async (cookie: string, name: string) =>
  (
    await call<Json>('/exercises', {
      method: 'POST',
      cookie,
      body: { name, muscleGroup: 'legs' },
    })
  ).data.exercise.id as number

const makeStarter = async (name: string) => {
  const row = await env.DB.prepare('SELECT id FROM businesses WHERE name = ?')
    .bind(name)
    .first<{ id: number }>()
  return call<Json>('/platform/starter', {
    method: 'PUT',
    cookie: await signInPlatform(),
    asAdminApp: true,
    body: { businessId: row?.id },
  })
}

describe('check-in report', () => {
  it('never shows the answers of a check-in that is not this person’s', async () => {
    const anna = await owner('Anna', 'A')
    const ben = await owner('Ben', 'B')
    const al = await add(anna, 'Al')
    const bo = await add(ben, 'Bo')
    const set = await call<Json>(`/admin/users/${bo.id}/check-ins/next`, {
      method: 'PUT',
      cookie: ben,
      body: { dueDate: '2026-12-28', repeatWeeks: null },
    })
    const answers = { week: 3, sleep: 2, stress: 5, hunger: 3, wins: 'x', struggles: 'private' }
    await call('/me/check-in/answers', {
      method: 'PUT',
      cookie: bo.cookie,
      body: { ...answers, notes: null },
    })
    const id = set.data.checkIns.next.id
    const days = 'from=2026-12-01&to=2026-12-22'
    const report = (person: number, cookie: string) =>
      call<Json>(`/admin/users/${person}/check-ins/report?${days}&checkInId=${id}`, { cookie })
    expect((await report(al.id, anna)).status).toBe(404)
    const own = await report(bo.id, ben)
    expect(own.status).toBe(200)
    expect(own.data.report.answers.struggles).toBe('private')
  })
})

describe('swap options', () => {
  it('leave out the ids of other businesses’ private exercises', async () => {
    const library = await owner('Lib', 'Library')
    const shared = await exercise(library, 'Shared squat')
    expect((await makeStarter('Library')).status).toBe(200)
    const ben = await owner('Ben', 'B')
    const secret = await exercise(ben, 'Secret squat')
    const put = await call(`/exercises/${secret}/alternatives`, {
      method: 'PUT',
      cookie: ben,
      body: { alternativeIds: [shared] },
    })
    expect(put.status).toBe(200)
    const options = async (cookie: string) =>
      JSON.stringify((await call<Json>('/sessions/swap-options', { cookie })).data)
    const anna = await owner('Anna', 'A')
    const key = `"${secret}":`
    expect(await options(ben)).toContain(key)
    expect(await options((await add(anna, 'Al')).cookie)).not.toContain(key)
  })
})

describe('the shared library business', () => {
  it('can’t be given clients or invitations', async () => {
    const lib = await owner('Lib', 'Library')
    expect((await makeStarter('Library')).status).toBe(200)
    const client = await call('/admin/users', {
      method: 'POST',
      cookie: lib,
      body: { name: 'Zed', email: mail('Zed'), password: PASSWORD },
    })
    expect(client.status).toBe(409)
    const invited = await call('/admin/invitations', {
      method: 'POST',
      cookie: lib,
      body: { name: 'Zed', email: mail('Zed') },
    })
    expect(invited.status).toBe(409)
    // Another coach for the library is fine.
    await add(lib, 'Helper', { role: 'coach' })
  })

  it('can’t be picked while invitations are waiting', async () => {
    const lib = await owner('Lib', 'Library')
    await call('/admin/invitations', {
      method: 'POST',
      cookie: lib,
      body: { name: 'Zed', email: mail('Zed') },
    })
    expect((await makeStarter('Library')).status).toBe(409)
  })
})

describe('owners and their coaches', () => {
  it('see other coaches’ clients but change nothing, and never see a coach’s own', async () => {
    const olga = await owner('Olga', 'Gym')
    const carl = await add(olga, 'Carl', { role: 'coach' })
    const mia = await add(carl.cookie, 'Mia')
    const squat = await exercise(carl.cookie, 'Squat')
    const workout = await call<Json>('/workouts', {
      method: 'POST',
      cookie: carl.cookie,
      body: { name: 'Legs', exercises: [{ exerciseId: squat, targetSets: 3 }] },
    })
    const program = await call<Json>('/programs', {
      method: 'POST',
      cookie: carl.cookie,
      body: {
        name: 'Plan',
        durationWeeks: 1,
        days: [{ weekNumber: 1, dayNumber: 1, workoutId: workout.data.workout.id }],
      },
    })
    await call('/enrollments', {
      method: 'POST',
      cookie: carl.cookie,
      body: { userId: mia.id, programId: program.data.program.id, startDate: '2026-12-21' },
    })
    const plan = (await call<Json>('/me/plan', { cookie: mia.cookie })).data.plan
    const day = plan.days.find((d: Json) => d.workoutId)
    const session = await call<Json>('/sessions', {
      method: 'POST',
      cookie: mia.cookie,
      body: {
        clientUuid: crypto.randomUUID(),
        workoutId: day.workoutId,
        programDayId: day.programDayId,
      },
    })
    const sessionId = session.data.session.id

    const pages = ['food', 'water', 'habits', 'profile']
    for (const page of pages) {
      const look = (id: number) => call(`/admin/users/${id}/${page}`, { cookie: olga })
      expect([page, (await look(mia.id)).status]).toEqual([page, 200])
      expect([page, (await look(carl.id)).status]).toEqual([page, 404])
    }
    const change = (cookie: string) => [
      call(`/admin/users/${mia.id}/workouts/${sessionId}/cancel`, { method: 'POST', cookie }),
      call(`/admin/users/${mia.id}/water/goal`, { method: 'PUT', cookie, body: { goalMl: 2000 } }),
      call(`/admin/users/${mia.id}/habits/step-goal`, {
        method: 'PUT',
        cookie,
        body: { steps: 8000 },
      }),
      call(`/admin/users/${mia.id}/profile`, { method: 'PUT', cookie, body: { heightCm: 170 } }),
    ]
    expect((await Promise.all(change(olga))).map((r) => r.status)).toEqual([404, 404, 404, 404])
    for (const r of await Promise.all(change(carl.cookie))) expect(r.status).toBeLessThan(300)

    // The People list says nothing about a coach's own training either.
    await call('/enrollments', {
      method: 'POST',
      cookie: carl.cookie,
      body: { userId: carl.id, programId: program.data.program.id, startDate: '2026-12-21' },
    })
    const team = await call<Json>('/admin/users/directory?view=team', { cookie: olga })
    expect(team.data.people.find((p: Json) => p.id === carl.id).programName).toBe(null)
  })
})

describe('customising a shared exercise', () => {
  it('twice gives one copy', async () => {
    const lib = await owner('Lib', 'Library')
    const shared = await exercise(lib, 'Shared squat')
    await makeStarter('Library')
    const anna = await owner('Anna', 'A')
    const tap = () => call<Json>(`/exercises/${shared}/customise`, { method: 'POST', cookie: anna })
    const [one, two] = await Promise.all([tap(), tap()])
    const three = await tap()
    expect(new Set([one, two, three].map((r) => r.data.exercise.id)).size).toBe(1)
  })
})

describe('workout kinds', () => {
  it('counts an AMRAP as conditioning', async () => {
    const anna = await owner('Anna', 'A')
    const burpee = await call<Json>('/exercises', {
      method: 'POST',
      cookie: anna,
      body: { name: 'Burpee', muscleGroup: 'full_body' },
    })
    const made = await call<Json>('/workouts', {
      method: 'POST',
      cookie: anna,
      body: {
        name: 'Quick one',
        exercises: [{ exerciseId: burpee.data.exercise.id, targetSets: 3, supersetGroup: 1 }],
        groups: [{ groupNumber: 1, kind: 'amrap', rounds: 3, workSeconds: 600, restSeconds: null }],
      },
    })
    expect(made.data.workout.kind).toBe('conditioning')
    const list = await call<Json>('/workouts', { cookie: anna })
    expect(list.data.workouts[0].kind).toBe('conditioning')
  })
})

describe('scheduled jobs', () => {
  const at = (time: string) => Date.parse(`2026-12-22T${time}:00Z`)
  it('share a trigger and run nothing for one nobody planned', () => {
    expect(jobFor(HOURLY_CRON, at('02:00'))).toBe('cleanup')
    expect(jobFor(HOURLY_CRON, at('15:00'))).toBe('goal-reminders')
    expect(jobFor(FOOD_REMINDER_CRON, at('17:30'))).toBe('food-reminders')
    expect(jobFor('0 5 * * *', at('02:00'))).toBe(null)
    expect(jobFor(HOURLY_CRON, at('09:00'))).toBe(null)
  })
})

describe('wrong passwords', () => {
  it('for someone’s email stop only the network they came from', async () => {
    const { createDb } = await import('@project180/db')
    const db = createDb(env.DB)
    const email = mail('Victim')
    for (let i = 0; i < EMAIL_LIMIT; i++) await recordFailure(db, { email, ip: '10.0.0.1' })
    expect(await minutesLocked(db, { email, ip: '10.0.0.1' })).toBeGreaterThan(0)
    expect(await minutesLocked(db, { email, ip: '10.0.0.2' })).toBe(0)
    // Guessing from many networks still stops.
    for (let i = EMAIL_LIMIT; i < EMAIL_ANYWHERE_LIMIT; i++)
      await recordFailure(db, { email, ip: `10.0.1.${i}` })
    expect(await minutesLocked(db, { email, ip: '10.0.0.2' })).toBeGreaterThan(0)
  })
})

describe('the short sign-in cache', () => {
  it('never keeps a deleted or blocked person signed in', async () => {
    const cached = { ...env, SESSION_CACHE_SECONDS: '60' }
    const ask = (path: string, init: RequestInit = {}) =>
      createApp().fetch(
        new Request(`http://localhost/api${path}`, {
          ...init,
          headers: {
            origin: 'http://localhost',
            'content-type': 'application/json',
            ...init.headers,
          },
        }),
        cached,
      )
    const cookieFor = async (email: string, password: string) => {
      const res = await ask('/auth/sign-in/email', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      expect(res.status).toBe(200)
      return (res.headers as unknown as { getSetCookie(): string[] })
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ')
    }
    await createAdmin()
    const owner = await signIn(ADMIN.email, ADMIN.password)
    await call('/admin/users', { method: 'POST', cookie: owner, body: MEMBER })
    await signIn(MEMBER.email, MEMBER.password)
    const cookie = await cookieFor(MEMBER.email, MEMBER.password)
    expect(cookie).toContain('session_data')
    expect((await ask('/me', { headers: { cookie } })).status).toBe(200)

    await env.DB.prepare('UPDATE users SET blocked_at = 1 WHERE email = ?').bind(MEMBER.email).run()
    expect((await ask('/me', { headers: { cookie } })).status).toBe(401)
    await env.DB.prepare('UPDATE users SET blocked_at = NULL WHERE email = ?')
      .bind(MEMBER.email)
      .run()

    const gone = await ask('/me/delete', {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({ password: MEMBER.password }),
    })
    expect(gone.status).toBe(204)
    // The device's own sign-in cookies are cleared with it.
    expect(gone.headers.get('set-cookie')).toMatch(/session_data=;/)
    expect((await ask('/me', { headers: { cookie } })).status).toBe(401)
  })
})
