import { describe, expect, it } from 'vitest'
import { ADMIN, call, createAdmin, signIn } from './helpers'

type Json = Record<string, any>

describe('EMOM, AMRAP and for-time groups', () => {
  it('saves each kind with its timing and snapshots it when the workout starts', async () => {
    await createAdmin()
    const cookie = await signIn(ADMIN.email, ADMIN.password)
    const ex = async (name: string) =>
      (
        await call<Json>('/exercises', {
          method: 'POST',
          cookie,
          body: { name, muscleGroup: 'full_body', trackingType: 'reps' },
        })
      ).data.exercise.id as number
    const [burpee, wallBall, swing, lunge, thruster, row] = await Promise.all(
      ['Burpee X', 'Wall Ball X', 'Swing X', 'Lunge X', 'Thruster X', 'Pull-up X'].map(ex),
    )
    const w = await call<Json>('/workouts', {
      method: 'POST',
      cookie,
      body: {
        name: 'Conditioning',
        exercises: [
          { exerciseId: burpee, targetSets: 10, targetRepsMin: 10, supersetGroup: 1 },
          { exerciseId: wallBall, targetSets: 10, targetRepsMin: 15, supersetGroup: 1 },
          { exerciseId: swing, targetSets: 4, targetRepsMin: 20, supersetGroup: 2 },
          { exerciseId: lunge, targetSets: 4, targetRepsMin: 20, supersetGroup: 2 },
          { exerciseId: thruster, targetSets: 3, targetRepsMin: 21, supersetGroup: 3 },
          { exerciseId: row, targetSets: 3, targetRepsMin: 21, supersetGroup: 3 },
        ],
        groups: [
          { groupNumber: 1, kind: 'emom', rounds: 10, workSeconds: 60, restSeconds: null },
          { groupNumber: 2, kind: 'amrap', rounds: 4, workSeconds: 720, restSeconds: null },
          { groupNumber: 3, kind: 'for_time', rounds: 3, workSeconds: null, restSeconds: null },
        ],
      },
    })
    expect(w.status).toBe(201)
    expect(w.data.workout.groups).toEqual([
      expect.objectContaining({ groupNumber: 1, kind: 'emom', rounds: 10, workSeconds: 60 }),
      expect.objectContaining({ groupNumber: 2, kind: 'amrap', workSeconds: 720 }),
      expect.objectContaining({ groupNumber: 3, kind: 'for_time', rounds: 3, workSeconds: null }),
    ])

    const s = await call<Json>('/sessions', {
      method: 'POST',
      cookie,
      body: { clientUuid: crypto.randomUUID(), workoutId: w.data.workout.id },
    })
    expect(s.status).toBe(201)
    const kinds = Object.fromEntries(
      (s.data.session.groups as Json[]).map((g) => [g.groupNumber, [g.kind, g.workSeconds]]),
    )
    expect(kinds).toEqual({ 1: ['emom', 60], 2: ['amrap', 720], 3: ['for_time', null] })

    // An AMRAP can go past the planned rounds: a fifth round's sets save like any other.
    const fifth = await call<Json>(`/sessions/${s.data.session.id}/sets`, {
      method: 'PUT',
      cookie,
      body: { clientUuid: crypto.randomUUID(), exerciseId: swing, setNumber: 5, reps: 20 },
    })
    expect(fifth.status).toBeLessThan(300)
  })
})
