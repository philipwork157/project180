import { describe, expect, it } from 'vitest'
import { HYROX_STATIONS, hyroxRace, hyroxRaceMetres } from './hyrox'

describe('hyrox', () => {
  it('runs first, then each station in race order', () => {
    const legs = hyroxRace('open_women')
    expect(legs).toHaveLength(16)
    expect(legs.filter((_, i) => i % 2 === 0).every((l) => l.exercise === 'Compromised Run')).toBe(
      true,
    )
    expect(legs.filter((_, i) => i % 2 === 1).map((l) => l.exercise)).toEqual([
      'Ski Erg',
      'Sled Push',
      'Sled Pull',
      'Burpee Broad Jump',
      'Rowing Machine',
      "Farmer's Carry",
      'Sandbag Lunges',
      'Wall Ball',
    ])
  })

  it('uses each division’s weights', () => {
    const push = (d: Parameters<typeof hyroxRace>[0]) => hyroxRace(d)[3]?.kg
    expect(push('open_women')).toBe(102)
    expect(push('open_men')).toBe(152)
    expect(push('pro_women')).toBe(152)
    expect(push('pro_men')).toBe(202)
    expect(hyroxRace('pro_men')[15]).toMatchObject({ exercise: 'Wall Ball', reps: 100, kg: 9 })
  })

  it('a half simulation halves distances and reps, never weights', () => {
    const half = hyroxRace('open_men', { stations: HYROX_STATIONS.slice(0, 4), scale: 0.5 })
    expect(half).toHaveLength(8)
    expect(half[0]).toMatchObject({ distanceM: 500 })
    expect(half[3]).toMatchObject({ exercise: 'Sled Push', distanceM: 25, kg: 152 })
    expect(hyroxRaceMetres(hyroxRace('open_men'))).toBe(
      8000 + 1000 + 50 + 50 + 80 + 1000 + 200 + 100,
    )
  })
})
