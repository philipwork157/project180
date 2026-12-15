// Daily habits: the coach sets water, steps and habits; the client ticks them off. Ticking an
// activity logs it on Fuel; people on their own keep their own list. Nobody reaches anyone else's.
import { todayIn } from '@project180/shared'
import { describe, expect, it } from 'vitest'
import { ADMIN, call, createAdmin, MEMBER, setupHousehold, signIn } from './helpers'

type Json = Record<string, any>

const today = () => todayIn('Africa/Johannesburg')
const COACH = { name: 'Coach Kim', email: 'kim@example.com', password: 'coach-password-1' }
const SOLO = { name: 'Sam Solo', email: 'sam@example.com', password: 'solo-password-1' }

const CYCLE = { kind: 'activity', activityKind: 'cycle', minutes: 45 }
const SLEEP = { kind: 'custom', label: '8 hours sleep' }

async function memberId(cookie: string): Promise<number> {
  return (await call<Json>('/me', { cookie })).data.user.id
}

async function weighIn(cookie: string, weightKg: number) {
  const res = await call('/me/checkins', {
    method: 'PUT',
    cookie,
    body: { clientUuid: crypto.randomUUID(), date: today(), weightKg },
  })
  expect(res.status).toBeLessThan(300)
}

const habitDay = async (cookie: string) =>
  (await call<Json>(`/me/habits?date=${today()}`, { cookie })).data.day

const tick = (cookie: string, habitId: number, extra: Json = {}) =>
  call<Json>(`/me/habits/${habitId}/tick`, {
    method: 'POST',
    cookie,
    body: { date: today(), clientUuid: crypto.randomUUID(), ...extra },
  })

async function soloUser() {
  const res = await call<Json>('/account/signup', {
    method: 'POST',
    body: { ...SOLO, acceptTerms: true },
  })
  const token = new URL(res.data.link).searchParams.get('token')
  await call('/account/verify', { method: 'POST', body: { token } })
  return signIn(SOLO.email, SOLO.password)
}

describe('daily habits', () => {
  it('the coach sets goals and habits, and the client sees them on the day', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    await call(`/admin/users/${id}/water/goal`, {
      method: 'PUT',
      cookie: admin,
      body: { goalMl: 3000 },
    })
    const steps = await call<Json>(`/admin/users/${id}/habits/step-goal`, {
      method: 'PUT',
      cookie: admin,
      body: { steps: 10_040 },
    })
    expect(steps.data.week.stepGoal).toBe(10_000)
    expect(
      (await call(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: CYCLE }))
        .status,
    ).toBe(201)
    const added = await call<Json>(`/admin/users/${id}/habits`, {
      method: 'POST',
      cookie: admin,
      body: SLEEP,
    })
    expect(added.data.week.habits).toHaveLength(2)
    expect(added.data.week.days).toHaveLength(7)

    const day = await habitDay(member)
    expect(day).toMatchObject({ waterGoalMl: 3000, stepGoal: 10_000, canEdit: false, ticks: [] })
    expect(day.habits.map((h: Json) => h.kind)).toEqual(['activity', 'custom'])
  })

  it('ticks the water goal on and off, taking back only what the tick added', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    await call(`/admin/users/${id}/water/goal`, {
      method: 'PUT',
      cookie: admin,
      body: { goalMl: 3000 },
    })
    // Nothing drunk yet: 3 L is more than one drink may be, so it's added as 2 L + 1 L.
    const uuid = crypto.randomUUID()
    const body = { date: today(), clientUuid: uuid }
    const ticked = await call<Json>('/me/habits/water/tick', {
      method: 'POST',
      cookie: member,
      body,
    })
    expect(ticked.status).toBe(201)
    expect(ticked.data.day).toMatchObject({ waterMl: 3000, waterFilled: true })
    await call('/me/habits/water/tick', { method: 'POST', cookie: member, body }) // retried
    expect((await habitDay(member)).waterMl).toBe(3000)

    const off = await call<Json>(`/me/habits/water/tick?date=${today()}`, {
      method: 'DELETE',
      cookie: member,
    })
    expect(off.data.day).toMatchObject({ waterMl: 0, waterFilled: false })

    // Water they logged themselves stays when the tick is taken back.
    await call('/me/water', {
      method: 'POST',
      cookie: member,
      body: { clientUuid: crypto.randomUUID(), date: today(), ml: 500 },
    })
    await call('/me/habits/water/tick', {
      method: 'POST',
      cookie: member,
      body: { date: today(), clientUuid: crypto.randomUUID() },
    })
    expect((await habitDay(member)).waterMl).toBe(3000)
    await call(`/me/habits/water/tick?date=${today()}`, { method: 'DELETE', cookie: member })
    expect((await habitDay(member)).waterMl).toBe(500)
  })

  it('ticks the step goal on and off, putting back the steps from before', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    await call(`/admin/users/${id}/habits/step-goal`, {
      method: 'PUT',
      cookie: admin,
      body: { steps: 10000 },
    })
    const tickSteps = (steps?: number) =>
      call<Json>('/me/habits/steps/tick', {
        method: 'POST',
        cookie: member,
        body: { date: today(), steps },
      })
    const untick = () =>
      call<Json>(`/me/habits/steps/tick?date=${today()}`, { method: 'DELETE', cookie: member })

    expect((await tickSteps()).data.day).toMatchObject({ steps: 10000, stepsFilled: true })
    expect((await untick()).data.day).toMatchObject({ steps: null, stepsFilled: false })

    await call('/me/food/steps', {
      method: 'PUT',
      cookie: member,
      body: { date: today(), steps: 6200 },
    })
    await tickSteps()
    expect((await tickSteps(12500)).data.day.steps).toBe(12500) // "did more"
    expect((await untick()).data.day).toMatchObject({ steps: 6200, stepsFilled: false })

    // Steps typed on Fuel are theirs: unticking leaves them alone.
    await call('/me/food/steps', {
      method: 'PUT',
      cookie: member,
      body: { date: today(), steps: 11000 },
    })
    expect((await untick()).data.day.steps).toBe(11000)
  })

  it('ticking an activity logs it with its calories, "did more" replaces it, untick removes it', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    const week = (
      await call<Json>(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: CYCLE })
    ).data.week
    const habitId = week.habits[0].id
    await weighIn(member, 70)

    const uuid = crypto.randomUUID()
    expect((await tick(member, habitId, { clientUuid: uuid })).status).toBe(201)
    await tick(member, habitId, { clientUuid: uuid }) // the phone retried
    let food = (await call<Json>(`/me/food?date=${today()}`, { cookie: member })).data.day
    expect(food.burned.activities).toEqual([
      expect.objectContaining({ kind: 'cycle', minutes: 45 }),
    ])

    const more = await tick(member, habitId, { minutes: 60 })
    expect(more.data.day.ticks).toEqual([{ habitId, minutes: 60 }])
    food = (await call<Json>(`/me/food?date=${today()}`, { cookie: member })).data.day
    expect(food.burned.activities).toHaveLength(1)
    expect(food.burned.activities[0].minutes).toBe(60)

    const undone = await call<Json>(`/me/habits/${habitId}/tick?date=${today()}`, {
      method: 'DELETE',
      cookie: member,
    })
    expect(undone.data.day.ticks).toEqual([])
    food = (await call<Json>(`/me/food?date=${today()}`, { cookie: member })).data.day
    expect(food.burned.activities).toEqual([])
  })

  it('removing the activity on Fuel unticks the habit; custom habits just tick', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    await call(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: CYCLE })
    const week = (
      await call<Json>(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: SLEEP })
    ).data.week
    const [ride, sleep] = week.habits
    await weighIn(member, 70)
    await tick(member, ride.id)
    await tick(member, sleep.id)
    await tick(member, sleep.id) // twice is still once

    const food = (await call<Json>(`/me/food?date=${today()}`, { cookie: member })).data.day
    await call(`/me/food/activities/${food.burned.activities[0].id}`, {
      method: 'DELETE',
      cookie: member,
    })
    expect((await habitDay(member)).ticks).toEqual([{ habitId: sleep.id, minutes: null }])

    const seen = await call<Json>(`/admin/users/${id}/habits`, { cookie: admin })
    expect(seen.data.week.days.at(-1).ticked).toEqual([sleep.id])
  })

  it('ticks an activity without a weigh-in, just without calories', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    const week = (
      await call<Json>(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: CYCLE })
    ).data.week
    const res = await tick(member, week.habits[0].id)
    expect(res.status).toBe(201)
    expect(res.data.day.ticks).toEqual([{ habitId: week.habits[0].id, minutes: null }])
  })

  it('with a coach, only the coach changes the list; on your own, you do', async () => {
    const { member } = await setupHousehold()
    expect((await call('/me/habits', { method: 'POST', cookie: member, body: SLEEP })).status).toBe(
      403,
    )

    const solo = await soloUser()
    const made = await call<Json>('/me/habits', { method: 'POST', cookie: solo, body: SLEEP })
    expect(made.status).toBe(201)
    expect(made.data.day.canEdit).toBe(true)
    const habitId = made.data.day.habits[0].id
    const changed = await call<Json>(`/me/habits/${habitId}`, {
      method: 'PUT',
      cookie: solo,
      body: { ...CYCLE, days: 21 },
    })
    expect(changed.data.day.habits[0]).toMatchObject({ kind: 'activity', minutes: 45, days: 21 })
    await call('/me/habits/step-goal', { method: 'PUT', cookie: solo, body: { steps: 8000 } })
    expect((await habitDay(solo)).stepGoal).toBe(8000)
    const removed = await call<Json>(`/me/habits/${habitId}`, { method: 'DELETE', cookie: solo })
    expect(removed.data.day.habits).toEqual([])
  })

  it('refuses ticking a day that hasn’t happened, and silly habits', async () => {
    const solo = await soloUser()
    const made = await call<Json>('/me/habits', { method: 'POST', cookie: solo, body: SLEEP })
    const habitId = made.data.day.habits[0].id
    const later = await call(`/me/habits/${habitId}/tick`, {
      method: 'POST',
      cookie: solo,
      body: { date: '2999-01-01', clientUuid: crypto.randomUUID() },
    })
    expect(later.status).toBe(400)
    const empty = await call('/me/habits', {
      method: 'POST',
      cookie: solo,
      body: { kind: 'custom', label: ' ' },
    })
    expect(empty.status).toBe(400)
  })

  it('only ever shows and ticks your own habits', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    const week = (
      await call<Json>(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: SLEEP })
    ).data.week
    const habitId = week.habits[0].id
    const solo = await soloUser()
    // Someone else's habit: not found, never ticked for the wrong person.
    expect((await tick(solo, habitId)).status).toBe(404)
    expect(
      (await call(`/me/habits/${habitId}/tick?date=${today()}`, { method: 'DELETE', cookie: solo }))
        .status,
    ).toBe(404)
    expect((await call(`/me/habits/${habitId}`, { method: 'DELETE', cookie: solo })).status).toBe(
      404,
    )
    expect((await habitDay(solo)).habits).toEqual([])
    expect((await habitDay(member)).ticks).toEqual([])
    // An activity id from someone else's phone is refused.
    await weighIn(member, 70)
    const ride = (
      await call<Json>(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: CYCLE })
    ).data.week.habits[1].id
    const uuid = crypto.randomUUID()
    await tick(member, ride, { clientUuid: uuid })
    const soloRide = (await call<Json>('/me/habits', { method: 'POST', cookie: solo, body: CYCLE }))
      .data.day.habits[0].id
    expect((await tick(solo, soloRide, { clientUuid: uuid })).status).toBe(409)
  })

  it('lets only the staff who manage a client see or change their habits', async () => {
    await createAdmin()
    const owner = await signIn(ADMIN.email, ADMIN.password)
    await call('/admin/users', { method: 'POST', cookie: owner, body: { ...COACH, role: 'coach' } })
    const created = await call<Json>('/admin/users', {
      method: 'POST',
      cookie: owner,
      body: MEMBER,
    })
    const clientId = created.data.user.id
    const client = await signIn(MEMBER.email, MEMBER.password)
    const coach = await signIn(COACH.email, COACH.password)
    const added = await call<Json>(`/admin/users/${clientId}/habits`, {
      method: 'POST',
      cookie: owner,
      body: SLEEP,
    })
    const habitId = added.data.week.habits[0].id

    expect((await call(`/admin/users/${clientId}/habits`, { cookie: coach })).status).toBe(404)
    for (const [method, path, body] of [
      ['POST', `/admin/users/${clientId}/habits`, SLEEP],
      ['PUT', `/admin/users/${clientId}/habits/${habitId}`, SLEEP],
      ['DELETE', `/admin/users/${clientId}/habits/${habitId}`, undefined],
      ['PUT', `/admin/users/${clientId}/habits/step-goal`, { steps: 9000 }],
    ] as const) {
      expect((await call(path, { method, cookie: coach, body })).status).toBe(404)
      // A client can't reach the admin routes at all, not even for themselves.
      expect((await call(path, { method, cookie: client, body })).status).toBe(403)
    }
    // A habit id from another person, through a client you do manage: not found.
    const ownerId = await memberId(owner)
    expect(
      (
        await call(`/admin/users/${ownerId}/habits/${habitId}`, {
          method: 'DELETE',
          cookie: owner,
        })
      ).status,
    ).toBe(404)
    expect((await habitDay(client)).habits).toHaveLength(1)
  })

  it('is part of "Download my data"', async () => {
    const { admin, member } = await setupHousehold()
    const id = await memberId(member)
    const week = (
      await call<Json>(`/admin/users/${id}/habits`, { method: 'POST', cookie: admin, body: SLEEP })
    ).data.week
    await tick(member, week.habits[0].id)
    const data = (await call<Json>('/me/export', { cookie: member })).data
    expect(data.dailyHabits).toEqual([
      expect.objectContaining({ kind: 'custom', label: '8 hours sleep', daysDone: [today()] }),
    ])
  })
})
