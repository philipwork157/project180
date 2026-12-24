// What kind of session a workout is (Run, Bike, Swim, Brick, Hyrox, Hybrid, Strength…), worked
// out from its exercises every time it's shown, never stored: one fact, one place. Shown as a
// small badge on the calendar, Today and the library so a week of mixed training reads at a glance.
import type { ExerciseCategory, GroupKind, MuscleGroup, WorkoutSection } from './enums'

export const WORKOUT_KINDS = [
  'run',
  'bike',
  'swim',
  'row',
  'brick',
  'endurance',
  'hyrox',
  'hybrid',
  'conditioning',
  'strength',
  'mobility',
] as const
export type WorkoutKind = (typeof WORKOUT_KINDS)[number]
export const WORKOUT_KIND_LABELS: Record<WorkoutKind, string> = {
  run: 'Run',
  bike: 'Bike',
  swim: 'Swim',
  row: 'Row & ski',
  brick: 'Brick',
  endurance: 'Cardio',
  hyrox: 'Hyrox',
  hybrid: 'Hybrid',
  conditioning: 'Conditioning',
  strength: 'Strength',
  mobility: 'Mobility',
}

/** One sport per cardio exercise, from its name (same idea as `cardioMet`). */
export type Sport = 'run' | 'bike' | 'swim' | 'row' | 'other'
export function sportOf(name: string): Sport {
  const n = name.toLowerCase()
  const has = (...words: string[]) => words.some((w) => n.includes(w))
  if (has('swim', 'pool', 'open-water', 'open water', 'pull buoy', 'css')) return 'swim'
  if (has('run', 'jog', 'stride', 'fartlek', 'track', 'tempo', '5 km', 'hik', 'treadmill'))
    return 'run'
  if (has('bike', 'cycl', 'ride', 'spin', 'ftp', 'cadence', 'trainer', 'watt')) return 'bike'
  if (has('row', 'skierg', 'ski erg', 'ski ')) return 'row'
  return 'other'
}

/** Names of Hyrox stations (and the race itself). */
const HYROX_WORDS = [
  'hyrox',
  'sled',
  'wall ball',
  'burpee broad',
  'sandbag lunge',
  'skierg',
  'ski erg',
]
const isHyroxName = (name: string) => HYROX_WORDS.some((w) => name.toLowerCase().includes(w))

export interface KindExercise {
  name: string
  category?: ExerciseCategory
  muscleGroup: MuscleGroup
  section?: WorkoutSection
}

/**
 * The workout's kind. Warm-ups and cool-downs don't decide it; a workout of only those does.
 * null = nothing in it yet.
 */
export function workoutKind(
  exercises: KindExercise[],
  options: { name?: string; groupKinds?: GroupKind[] } = {},
): WorkoutKind | null {
  if (exercises.length === 0) return null
  const main = exercises.filter((e) => (e.section ?? 'main') === 'main')
  const list = main.length ? main : exercises
  const isCardio = (e: KindExercise) => e.category === 'cardio' || e.muscleGroup === 'cardio'
  const cardio = list.filter(isCardio)
  const strength = list.filter(
    (e) => !isCardio(e) && e.category !== 'mobility' && !isHyroxName(e.name),
  )
  const stations = exercises.filter((e) => isHyroxName(e.name)).length
  if ((options.name && isHyroxName(options.name)) || stations >= 2) return 'hyrox'
  if (list.every((e) => e.category === 'mobility')) return 'mobility'
  const sports = new Set(cardio.map((e) => sportOf(e.name)))
  const timed = (options.groupKinds ?? []).some((k) => k !== 'superset')
  if (cardio.length && strength.length) {
    // A cardio finisher after the lifting is still a strength day; real work on both is hybrid.
    return cardio.length >= 2 || strength.length <= 2 ? 'hybrid' : 'strength'
  }
  if (cardio.length) {
    sports.delete('other')
    const multi = (a: Sport, b: Sport) => sports.has(a) && sports.has(b)
    if (multi('bike', 'run') || multi('swim', 'bike') || multi('swim', 'run')) return 'brick'
    if (sports.size >= 2) return 'endurance'
    const [only] = [...sports] as Array<Exclude<Sport, 'other'>>
    return only ?? (timed ? 'conditioning' : 'endurance')
  }
  if (timed && list.some((e) => e.muscleGroup === 'full_body')) return 'conditioning'
  return 'strength'
}

/** A workout row (as the API and the editors hold it) in the shape `workoutKind` reads. */
export const kindInput = (e: {
  exerciseName: string
  category?: ExerciseCategory
  muscleGroup: MuscleGroup
  section?: WorkoutSection
}): KindExercise => ({
  name: e.exerciseName,
  category: e.category,
  muscleGroup: e.muscleGroup,
  section: e.section,
})
