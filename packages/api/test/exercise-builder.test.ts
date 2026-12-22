import { env } from 'cloudflare:test'
import { createDb } from '@project180/db'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildExercises, nameKey, toExerciseInputs } from '../src/exercise-builder'
import { ADMIN, call, createAdmin, setupHousehold, signIn } from './helpers'

type Json = Record<string, any>

afterEach(() => {
  vi.restoreAllMocks()
})

const keyed = { ...env, ANTHROPIC_API_KEY: 'test-key' }
const OTHER = { name: 'Ben', email: 'ben@gym-b.example', password: 'owner-b-password-1' }

const suggestion = (name: string, over: Json = {}) => ({
  name,
  muscle_group: 'glutes',
  category: 'strength',
  equipment: 'kettlebell',
  tracking_type: 'weight_reps',
  instructions: 'Hinge at the hips.\nSnap the hips through.',
  keywords: 'glutes, hip hinge',
  ...over,
})

const claudeAnswers = (body: Json) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify(body) }],
    }),
  )

const snapshot = async () => ({
  exercises: (await env.DB.prepare('SELECT * FROM exercises ORDER BY id').all()).results,
  workouts: (await env.DB.prepare('SELECT * FROM workouts ORDER BY id').all()).results,
  programs: (await env.DB.prepare('SELECT * FROM programs ORDER BY id').all()).results,
})

describe('Build exercises with Claude', () => {
  it('matches names loosely', () => {
    expect(nameKey('Push-up')).toBe(nameKey('push up'))
    const { inputs, skipped } = toExerciseInputs(
      {
        exercises: [
          suggestion('Kettlebell Swing'),
          suggestion('kettlebell swing'),
          suggestion('Goblet Squat'),
        ],
        note: null,
      } as any,
      ['Goblet squat'],
    )
    expect(inputs.map((i) => i.name)).toEqual(['Kettlebell Swing'])
    expect(skipped).toEqual(['kettlebell swing', 'Goblet Squat'])
  })

  it('adds only new private exercises, skipping names the library has, changing nothing else', async () => {
    await createAdmin()
    const owner = await signIn(ADMIN.email, ADMIN.password)
    await call('/exercises', {
      method: 'POST',
      cookie: owner,
      body: { name: 'Goblet Squat', muscleGroup: 'legs', equipment: 'dumbbell' },
    })
    await call('/workouts', { method: 'POST', cookie: owner, body: { name: 'Leg Day' } })
    const before = await snapshot()

    const spy = claudeAnswers({
      exercises: [
        suggestion('Kettlebell Swing'),
        suggestion('Goblet squat'),
        suggestion('Copenhagen Plank', {
          muscle_group: 'core',
          equipment: 'bodyweight',
          tracking_type: 'time',
        }),
      ],
      note: null,
    })
    const me = (await call<Json>('/me', { cookie: owner })).data.user
    const result = await buildExercises(createDb(env.DB), keyed, me, '2 glute exercises', {
      model: 'claude-sonnet-5-5',
    })

    expect(result.created.map((e) => [e.name, e.trackingType, e.shared, e.canEdit])).toEqual([
      ['Kettlebell Swing', 'weight_reps', false, true],
      ['Copenhagen Plank', 'time', false, true],
    ])
    expect(result.skipped).toEqual(['Goblet squat'])
    const after = await snapshot()
    expect(after.exercises.slice(0, before.exercises.length)).toEqual(before.exercises)
    expect(after.exercises).toHaveLength(before.exercises.length + 2)
    expect(after.workouts).toEqual(before.workouts)
    expect(after.programs).toEqual(before.programs)
    // New rows belong to the coach's business.
    for (const row of after.exercises.slice(before.exercises.length) as Json[])
      expect(row.business_id).toBe(me.businessId)

    // Claude was shown the names already there.
    const body = JSON.parse(String(spy.mock.calls[0]?.[1]?.body))
    expect(body.messages[0].content[0].text).toContain('Goblet Squat')
    expect(body.messages[0].content[1].text).toContain('2 glute exercises')

    // Another business never sees them.
    await createAdmin(OTHER, 'business_admin', 'Gym B')
    const other = await signIn(OTHER.email, OTHER.password)
    const theirs = (await call<Json>('/exercises', { cookie: other })).data.exercises as Json[]
    expect(theirs.map((e) => e.name)).not.toContain('Kettlebell Swing')
    const id = result.created[0]?.id
    expect((await call(`/exercises/${id}`, { cookie: other })).status).toBe(404)
  })

  it('is staff only and needs the key', async () => {
    const { admin, member } = await setupHousehold()
    const body = { prompt: 'Nordic curl' }
    expect((await call('/exercise-builder', { method: 'POST', cookie: member, body })).status).toBe(
      403,
    )
    expect((await call<Json>('/exercise-builder', { cookie: admin })).data).toEqual({
      available: false,
    })
    expect((await call('/exercise-builder', { method: 'POST', cookie: admin, body })).status).toBe(
      503,
    )
  })
})
