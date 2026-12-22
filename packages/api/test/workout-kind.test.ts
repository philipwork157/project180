import { describe, expect, it } from 'vitest'
import { ADMIN, call, createAdmin, signIn } from './helpers'

type Json = Record<string, any>

describe('workout kind badge', () => {
  it('the library says what kind of session each workout is', async () => {
    await createAdmin()
    const cookie = await signIn(ADMIN.email, ADMIN.password)
    const ex = async (name: string, muscleGroup: string, category = 'strength') =>
      (
        await call<Json>('/exercises', {
          method: 'POST',
          cookie,
          body: {
            name,
            muscleGroup,
            category,
            trackingType: category === 'cardio' ? 'distance_time' : 'weight_reps',
          },
        })
      ).data.exercise.id as number
    const ride = await ex('Kind Trainer Ride', 'cardio', 'cardio')
    const run = await ex('Kind Brick Run', 'cardio', 'cardio')
    const squat = await ex('Kind Back Squat', 'legs')
    const make = async (name: string, ids: number[]) =>
      call<Json>('/workouts', {
        method: 'POST',
        cookie,
        body: { name, exercises: ids.map((exerciseId) => ({ exerciseId, targetSets: 1 })) },
      })
    await make('Kind brick', [ride, run])
    await make('Kind legs', [squat])
    await make('Kind hybrid', [squat, run])
    await make('Kind run', [run])
    const list = await call<Json>('/workouts', { cookie })
    const kinds = Object.fromEntries(
      (list.data.workouts as Json[])
        .filter((w) => w.name.startsWith('Kind '))
        .map((w) => [w.name, w.kind]),
    )
    expect(kinds).toEqual({
      'Kind brick': 'brick',
      'Kind legs': 'strength',
      'Kind hybrid': 'hybrid',
      'Kind run': 'run',
    })
  })
})
