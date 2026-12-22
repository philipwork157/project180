// The Hyrox race: 8 × (1 km run + a station), always in the same order, with the weights each
// division uses. Coaches build simulations from it and the app shows the right load.
// Weights from the 2025/26 season (sled weights include the sled). Check the official rulebook
// each season: Hyrox changes a station now and then.

export const HYROX_DIVISIONS = ['open_women', 'open_men', 'pro_women', 'pro_men'] as const
export type HyroxDivision = (typeof HYROX_DIVISIONS)[number]
export const HYROX_DIVISION_LABELS: Record<HyroxDivision, string> = {
  open_women: 'Open women',
  open_men: 'Open men',
  pro_women: 'Pro women',
  pro_men: 'Pro men',
}

export interface HyroxStation {
  /** The exercise's name in the starter library. */
  exercise: string
  /** Metres, or reps for wall balls. */
  distanceM: number | null
  reps: number | null
  /** Load per division in kg (farmers carry: each hand); null = no weight. */
  kg: Record<HyroxDivision, number> | null
}

const load = (ow: number, om: number, pm: number): Record<HyroxDivision, number> => ({
  open_women: ow,
  // Open men and pro women carry the same loads.
  open_men: om,
  pro_women: om,
  pro_men: pm,
})

/** The eight stations, in race order. */
export const HYROX_STATIONS: readonly HyroxStation[] = [
  { exercise: 'Ski Erg', distanceM: 1000, reps: null, kg: null },
  { exercise: 'Sled Push', distanceM: 50, reps: null, kg: load(102, 152, 202) },
  { exercise: 'Sled Pull', distanceM: 50, reps: null, kg: load(78, 103, 153) },
  { exercise: 'Burpee Broad Jump', distanceM: 80, reps: null, kg: null },
  { exercise: 'Rowing Machine', distanceM: 1000, reps: null, kg: null },
  { exercise: "Farmer's Carry", distanceM: 200, reps: null, kg: load(16, 24, 32) },
  { exercise: 'Sandbag Lunges', distanceM: 100, reps: null, kg: load(10, 20, 30) },
  { exercise: 'Wall Ball', distanceM: null, reps: 100, kg: load(4, 6, 9) },
]

/** The run between stations. */
export const HYROX_RUN = { exercise: 'Compromised Run', distanceM: 1000 } as const

export interface HyroxLeg {
  exercise: string
  distanceM: number | null
  reps: number | null
  kg: number | null
}

/**
 * The race as legs, run first: run, SkiErg, run, sled push… `stations` picks a part (a half
 * simulation is the first or last four). Distances scale with `scale` (0.5 = half distances),
 * reps too; weights never do.
 */
export function hyroxRace(
  division: HyroxDivision,
  options: { stations?: readonly HyroxStation[]; scale?: number } = {},
): HyroxLeg[] {
  const scale = options.scale ?? 1
  const size = (n: number | null) => (n == null ? null : Math.max(1, Math.round(n * scale)))
  return (options.stations ?? HYROX_STATIONS).flatMap((s) => [
    { exercise: HYROX_RUN.exercise, distanceM: size(HYROX_RUN.distanceM), reps: null, kg: null },
    {
      exercise: s.exercise,
      distanceM: size(s.distanceM),
      reps: size(s.reps),
      kg: s.kg?.[division] ?? null,
    },
  ])
}

/** Total race distance in metres: 8 km of running plus the stations' metres. */
export function hyroxRaceMetres(legs: HyroxLeg[]): number {
  return legs.reduce((a, l) => a + (l.distanceM ?? 0), 0)
}
