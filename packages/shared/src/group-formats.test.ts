import { describe, expect, test } from 'vitest'
import {
  groupResultLabel,
  groupSeconds,
  groupSummary,
  switchGroupKind,
  tidyGroup,
  usesTimer,
} from './group-formats'

const superset = { kind: 'superset' as const, rounds: 3, workSeconds: null, restSeconds: 90 }

describe('group formats', () => {
  test('timer kinds', () => {
    expect(usesTimer('interval')).toBe(true)
    expect(usesTimer('emom')).toBe(true)
    expect(usesTimer('amrap')).toBe(true)
    expect(usesTimer('for_time')).toBe(true)
    expect(usesTimer('superset')).toBe(false)
    expect(usesTimer('circuit')).toBe(false)
  })

  test('switching starts from each kind’s usual numbers', () => {
    expect(switchGroupKind(superset, 'interval')).toEqual({
      kind: 'interval',
      rounds: 8,
      workSeconds: 20,
      restSeconds: 10,
    })
    expect(switchGroupKind(superset, 'emom')).toEqual({
      kind: 'emom',
      rounds: 5,
      workSeconds: 60,
      restSeconds: null,
    })
    expect(switchGroupKind(superset, 'amrap')).toMatchObject({
      workSeconds: 720,
      restSeconds: null,
    })
    expect(switchGroupKind(superset, 'for_time')).toMatchObject({ rounds: 3, workSeconds: 1200 })
    // Back from a timer kind: a normal rest again, no work time.
    expect(switchGroupKind({ ...superset, kind: 'emom', workSeconds: 60 }, 'circuit')).toEqual({
      kind: 'circuit',
      rounds: 3,
      workSeconds: null,
      restSeconds: 90,
    })
  })

  test('tidy keeps numbers in range and clears what a kind does not use', () => {
    expect(tidyGroup({ kind: 'emom', rounds: 0, workSeconds: 5, restSeconds: 30 })).toEqual({
      kind: 'emom',
      rounds: 1,
      workSeconds: 15,
      restSeconds: null,
    })
    expect(tidyGroup({ kind: 'for_time', rounds: 5, workSeconds: null, restSeconds: 60 })).toEqual({
      kind: 'for_time',
      rounds: 5,
      workSeconds: null,
      restSeconds: null,
    })
    expect(tidyGroup({ ...superset, workSeconds: 40 }).workSeconds).toBeNull()
  })

  test('summary lines', () => {
    expect(groupSummary(superset)).toBe('Back to back, then rest 1:30')
    expect(groupSummary({ kind: 'emom', rounds: 5, workSeconds: 60, restSeconds: null }, 2)).toBe(
      'Every minute, the next exercise · 5 rounds (10:00)',
    )
    expect(groupSummary({ kind: 'emom', rounds: 10, workSeconds: 60, restSeconds: null }, 1)).toBe(
      'Every minute on the minute · 10:00',
    )
    expect(groupSummary({ kind: 'amrap', rounds: 4, workSeconds: 720, restSeconds: null })).toBe(
      'As many rounds as you can in 12:00',
    )
    expect(
      groupSummary({ kind: 'for_time', rounds: 3, workSeconds: 1200, restSeconds: null }),
    ).toBe('3 rounds as fast as you can · cap 20:00')
  })

  test('time estimates', () => {
    expect(groupSeconds(superset, [40, 40])).toBe(3 * (80 + 90))
    expect(
      groupSeconds({ kind: 'interval', rounds: 8, workSeconds: 20, restSeconds: 10 }, [0]),
    ).toBe(240)
    expect(
      groupSeconds({ kind: 'emom', rounds: 5, workSeconds: 60, restSeconds: null }, [0, 0]),
    ).toBe(600)
    expect(
      groupSeconds({ kind: 'amrap', rounds: 3, workSeconds: 900, restSeconds: null }, [40]),
    ).toBe(900)
    expect(
      groupSeconds({ kind: 'for_time', rounds: 3, workSeconds: null, restSeconds: null }, [60, 60]),
    ).toBe(360)
  })

  test('result labels', () => {
    expect(groupResultLabel({ kind: 'amrap', workSeconds: 720 }, { rounds: 5, seconds: 720 })).toBe(
      'AMRAP 12:00: 5 rounds',
    )
    expect(
      groupResultLabel({ kind: 'for_time', workSeconds: 1200 }, { rounds: 3, seconds: 872 }),
    ).toBe('For time: 14:32 (3 rounds)')
    expect(
      groupResultLabel(
        { kind: 'for_time', workSeconds: 1200 },
        { rounds: 2, seconds: 1200, capped: true },
      ),
    ).toBe('For time: capped at 20:00, 2 rounds')
  })
})
