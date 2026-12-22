// The shared exercise library: the starter business's exercises, read live by every business.
// Only the platform admin (and the starter business's own staff) change them; a business adds
// private exercises of its own, customises a shared one into its own copy, or hides one.
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { shareLibrarySql } from '../../db/scripts/share-sql'
import { call, createAdmin, signIn, signInPlatform } from './helpers'

type Json = Record<string, any>

const LIB = { name: 'Lib', email: 'lib@example.com', password: 'starter-password-1' }
const OWNER_A = { name: 'Anna', email: 'anna@gym-a.example', password: 'owner-a-password-1' }
const OWNER_B = { name: 'Ben', email: 'ben@gym-b.example', password: 'owner-b-password-1' }

const exercise = (cookie: string, name: string, asAdminApp = false) =>
  call<Json>('/exercises', {
    method: 'POST',
    cookie,
    asAdminApp,
    body: { name, muscleGroup: 'legs', equipment: 'dumbbell' },
  })

async function businessId(name: string) {
  return (
    await env.DB.prepare('SELECT id FROM businesses WHERE name = ?')
      .bind(name)
      .first<{ id: number }>()
  )?.id as number
}

/** The starter library with one exercise, picked on the Platform page, and two gyms. */
async function setUp() {
  await createAdmin(LIB, 'business_admin', 'Starter library')
  const lib = await signIn(LIB.email, LIB.password)
  const squat = await exercise(lib, 'Goblet Squat')
  expect(squat.status).toBe(201)
  const platform = await signInPlatform()
  const picked = await call('/platform/starter', {
    method: 'PUT',
    cookie: platform,
    asAdminApp: true,
    body: { businessId: await businessId('Starter library') },
  })
  expect(picked.status).toBe(200)
  await createAdmin(OWNER_A, 'business_admin', 'Gym A')
  await createAdmin(OWNER_B, 'business_admin', 'Gym B')
  return {
    platform,
    lib,
    a: await signIn(OWNER_A.email, OWNER_A.password),
    b: await signIn(OWNER_B.email, OWNER_B.password),
    squatId: squat.data.exercise.id as number,
  }
}

const names = async (cookie: string) =>
  ((await call<Json>('/exercises', { cookie })).data.exercises as Json[]).map((e) => e.name)

describe('the shared exercise library', () => {
  it('reaches every business at once; only the platform admin changes it', async () => {
    const { platform, a, b, squatId } = await setUp()
    // A shared exercise the platform admin adds later shows up for both gyms straight away.
    const lunge = await exercise(platform, 'Walking Lunge', true)
    expect(lunge.status, JSON.stringify(lunge.data)).toBe(201)
    expect(lunge.data.exercise).toMatchObject({ shared: true, canEdit: true })
    expect(await names(a)).toEqual(['Goblet Squat', 'Walking Lunge'])
    expect(await names(b)).toEqual(['Goblet Squat', 'Walking Lunge'])
    // Gyms can't change, archive, delete or re-photo it.
    const tries = [
      call(`/exercises/${squatId}`, { method: 'PATCH', cookie: a, body: { name: 'Mine' } }),
      call(`/exercises/${squatId}`, { method: 'DELETE', cookie: a }),
      call(`/exercises/${squatId}/permanent`, { method: 'DELETE', cookie: a }),
      call(`/exercises/${squatId}/photos`, { method: 'DELETE', cookie: a }),
      call(`/exercises/${squatId}/alternatives`, {
        method: 'PUT',
        cookie: a,
        body: { alternativeIds: [lunge.data.exercise.id] },
      }),
    ]
    for (const res of await Promise.all(tries)) expect(res.status).toBe(403)
    // The platform admin can.
    const renamed = await call<Json>(`/exercises/${squatId}`, {
      method: 'PATCH',
      cookie: platform,
      asAdminApp: true,
      body: { name: 'Goblet Squat (heels raised)' },
    })
    expect(renamed.status).toBe(200)
    expect(await names(b)).toContain('Goblet Squat (heels raised)')
  })

  it('keeps each business’s own exercises private, and its usage out of other gyms', async () => {
    const { platform, a, b, squatId } = await setUp()
    const mine = await exercise(a, 'Gym A Sled Push')
    expect(mine.data.exercise).toMatchObject({ shared: false, canEdit: true })
    expect(await names(a)).toContain('Gym A Sled Push')
    expect(await names(b)).not.toContain('Gym A Sled Push')
    expect(
      (await call<Json>('/exercises', { cookie: platform, asAdminApp: true })).data.exercises.map(
        (e: Json) => e.name,
      ),
    ).toEqual(['Goblet Squat'])
    expect((await call(`/exercises/${mine.data.exercise.id}`, { cookie: b })).status).toBe(404)
    // A shared exercise can't suggest a gym's private one to everyone.
    const leak = await call(`/exercises/${squatId}/alternatives`, {
      method: 'PUT',
      cookie: platform,
      asAdminApp: true,
      body: { alternativeIds: [mine.data.exercise.id] },
    })
    expect(leak.status).toBe(404)

    // Gym A uses the shared squat; Gym B's "where is it used" shows nothing of that.
    const workout = await call<Json>('/workouts', {
      method: 'POST',
      cookie: a,
      body: { name: 'Gym A legs', exercises: [{ exerciseId: squatId, targetSets: 3 }] },
    })
    expect(workout.status).toBe(201)
    const seenByB = await call<Json>(`/exercises/${squatId}/usage`, { cookie: b })
    expect(seenByB.data.usage).toEqual({ workouts: [], loggedSets: 0, pastWorkouts: 0 })
    const seenByA = await call<Json>(`/exercises/${squatId}/usage`, { cookie: a })
    expect(seenByA.data.usage.workouts.map((w: Json) => w.name)).toEqual(['Gym A legs'])
    // And the platform admin can't delete it for good while a gym uses it, nor see whose.
    const gone = await call<Json>(`/exercises/${squatId}/permanent`, {
      method: 'DELETE',
      cookie: platform,
      asAdminApp: true,
    })
    expect(gone.status).toBe(409)
    expect(JSON.stringify(gone.data)).not.toContain('Gym A legs')
  })

  it('customises a shared exercise into the gym’s own copy, and hides one', async () => {
    const { a, b, squatId } = await setUp()
    const copy = await call<Json>(`/exercises/${squatId}/customise`, { method: 'POST', cookie: a })
    expect(copy.status).toBe(201)
    expect(copy.data.exercise).toMatchObject({ name: 'Goblet Squat', shared: false, canEdit: true })
    const edited = await call(`/exercises/${copy.data.exercise.id}`, {
      method: 'PATCH',
      cookie: a,
      body: { instructions: 'Our cue' },
    })
    expect(edited.status).toBe(200)
    // The shared one is hidden for Gym A only.
    const listA = (await call<Json>('/exercises', { cookie: a })).data.exercises as Json[]
    expect(listA.find((e) => e.id === squatId)).toMatchObject({ hidden: true })
    const listB = (await call<Json>('/exercises', { cookie: b })).data.exercises as Json[]
    expect(listB).toEqual([expect.objectContaining({ id: squatId, hidden: false })])
    // Their own can't be hidden (archive it instead); a shared one shows again.
    expect(
      (await call(`/exercises/${copy.data.exercise.id}/hide`, { method: 'POST', cookie: a }))
        .status,
    ).toBe(409)
    const shown = await call<Json>(`/exercises/${squatId}/hide`, { method: 'DELETE', cookie: a })
    expect(shown.data.exercise.hidden).toBe(false)
    expect((await call(`/exercises/${squatId}/hide`, { method: 'POST', cookie: b })).status).toBe(
      200,
    )
    expect(
      ((await call<Json>('/exercises', { cookie: a })).data.exercises as Json[]).find(
        (e) => e.id === squatId,
      )?.hidden,
    ).toBe(false)
  })
})

describe('picking the shared library', () => {
  it('refuses a business with clients, and switching once gyms build on it', async () => {
    const { platform, a, squatId } = await setUp()
    const pick = async (name: string | null) =>
      call<Json>('/platform/starter', {
        method: 'PUT',
        cookie: platform,
        asAdminApp: true,
        body: { businessId: name === null ? null : await businessId(name) },
      })
    const client = { name: 'Ayla', email: 'ayla@example.com', password: 'client-a-password-1' }
    expect((await call('/admin/users', { method: 'POST', cookie: a, body: client })).status).toBe(
      201,
    )
    expect((await pick('Gym A')).status).toBe(409)
    // Gym B has no clients, but Gym A builds with the current shared exercises.
    expect((await pick('Gym B')).status).toBe(200)
    expect((await pick('Starter library')).status).toBe(200)
    await call('/workouts', {
      method: 'POST',
      cookie: a,
      body: { name: 'Legs', exercises: [{ exerciseId: squatId, targetSets: 3 }] },
    })
    expect((await pick('Gym B')).status).toBe(409)
    expect((await pick(null)).status).toBe(409)
  })
})

describe('moving businesses onto the shared library (db:share-library)', () => {
  it('folds untouched copies onto the shared exercise and keeps edited ones', async () => {
    const { a, squatId } = await setUp()
    const gymA = await businessId('Gym A')
    const owner = (
      await env.DB.prepare('SELECT id FROM users WHERE email = ?')
        .bind(OWNER_A.email)
        .first<{ id: number }>()
    )?.id as number
    // Two old sign-up copies: one never touched, one the coach changed.
    const now = Date.now()
    const insert = (name: string, updated: number, instructions: string | null) =>
      env.DB.prepare(
        `INSERT INTO exercises (name, muscle_group, category, equipment, tracking_type, instructions, created_by, business_id, created_at, updated_at)
         VALUES (?, 'legs', 'strength', 'dumbbell', 'weight_reps', ?, ?, ?, ?, ?) RETURNING id`,
      )
        .bind(name, instructions, owner, gymA, now, updated)
        .first<{ id: number }>()
    const untouched = (await insert('Goblet Squat', now, null))?.id as number
    const workout = await call<Json>('/workouts', {
      method: 'POST',
      cookie: a,
      body: { name: 'Old legs', exercises: [{ exerciseId: untouched, targetSets: 3 }] },
    })
    expect(workout.status).toBe(201)
    await exercise((await signIn(LIB.email, LIB.password)) as string, 'Wall Sit')
    const edited = (await insert('Wall Sit', now + 5000, 'Our own cue'))?.id as number

    const statements = shareLibrarySql()
      .split(';\n')
      .map((q) => q.replace(/^--.*\n/gm, '').trim())
      .filter(Boolean)
    for (const q of statements) await env.DB.prepare(q).run()

    const left = await env.DB.prepare('SELECT id FROM exercises WHERE business_id = ?')
      .bind(gymA)
      .all<{ id: number }>()
    expect(left.results.map((r) => r.id)).toEqual([edited])
    const detail = await call<Json>(`/workouts/${workout.data.workout.id}`, { cookie: a })
    expect(detail.data.workout.exercises.map((e: Json) => e.exerciseId)).toEqual([squatId])
  })
})
