import {
  type Exercise,
  type GroupKind,
  groupSeconds,
  type MuscleGroup,
  type TrackingType,
  tidyGroup,
  type WorkoutDetail,
  type WorkoutInput,
  type WorkoutSection,
} from '@project180/shared'

export interface Row {
  key: string
  exerciseId: number
  exerciseName: string
  muscleGroup: MuscleGroup
  trackingType: TrackingType
  targetSets: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  /** Reps for each set (12, 10, 10, 8), or null to use the min–max range. */
  repsPerSet: Array<number | null> | null
  /** Bodyweight in this workout: no weight to log. */
  bodyweight: boolean
  targetSeconds: number | null
  restSeconds: number
  notes: string
  showNotes: boolean
  /** Rows sharing a number are done together (see Draft.groups). */
  group: number | null
  section: WorkoutSection
  /** Endurance targets: km, seconds per km, heart-rate zone 1–5. */
  targetDistanceKm: number | null
  targetPaceSeconds: number | null
  targetHrZone: number | null
  /** Percent of FTP, cadence, effort 1–10, climb in metres. */
  targetPowerPct: number | null
  targetCadence: number | null
  targetRpe: number | null
  targetElevationM: number | null
}

const SECTION_ORDER: Record<WorkoutSection, number> = { warm_up: 0, main: 1, cool_down: 2 }

/** Warm-up first, cool-down last; order within each part is kept. */
export function sortBySection(rows: Row[]): Row[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => SECTION_ORDER[a.r.section] - SECTION_ORDER[b.r.section] || a.i - b.i)
    .map((x) => x.r)
}

/** "5:30" → 330 seconds per km. */
export function parsePace(v: string): number | null {
  const m = v.trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2] ?? 0)
}
export const showPace = (s: number | null) =>
  s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** How a group of linked exercises is done. */
export interface GroupSettings {
  kind: GroupKind
  rounds: number
  /** Intervals: seconds of work per exercise. */
  workSeconds: number | null
  /** Superset/circuit: rest after each round. Intervals: rest after each exercise. */
  restSeconds: number | null
}

export interface Draft {
  name: string
  description: string
  estimatedMinutes: number | null
  rows: Row[]
  groups: Record<number, GroupSettings>
}

export const GROUP_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Groups only exist while 2+ rows share them; renumbers 1, 2, 3… in order of appearance. */
export function normalizeGroups(d: Draft): Draft {
  const counts = new Map<number, number>()
  for (const r of d.rows) if (r.group !== null) counts.set(r.group, (counts.get(r.group) ?? 0) + 1)
  const renumber = new Map<number, number>()
  for (const r of d.rows) {
    if (r.group !== null && (counts.get(r.group) ?? 0) >= 2 && !renumber.has(r.group))
      renumber.set(r.group, renumber.size + 1)
  }
  const groups: Record<number, GroupSettings> = {}
  for (const [from, to] of renumber)
    groups[to] = d.groups[from] ?? {
      kind: 'superset',
      rounds: 3,
      workSeconds: null,
      restSeconds: 90,
    }
  return {
    ...d,
    rows: d.rows.map((r) => ({
      ...r,
      group: r.group !== null ? (renumber.get(r.group) ?? null) : null,
    })),
    groups,
  }
}

export function newRow(
  e: Pick<Exercise, 'id' | 'name' | 'muscleGroup' | 'trackingType'>,
  section: WorkoutSection = 'main',
): Row {
  const timed = e.trackingType === 'time' || e.trackingType === 'distance_time'
  // Cardio is usually one continuous block: 1 set of 10 minutes, no rest.
  const cardio = timed && e.muscleGroup === 'cardio'
  const carry = e.trackingType === 'weight_distance'
  return {
    key: crypto.randomUUID(),
    exerciseId: e.id,
    exerciseName: e.name,
    muscleGroup: e.muscleGroup,
    trackingType: e.trackingType,
    targetSets: cardio ? 1 : 3,
    targetRepsMin: timed || carry ? null : 8,
    targetRepsMax: timed || carry ? null : 12,
    repsPerSet: null,
    bodyweight: false,
    targetSeconds: cardio ? 600 : timed ? 60 : null,
    restSeconds: cardio ? 0 : 90,
    notes: '',
    showNotes: false,
    group: null,
    section,
    targetDistanceKm: carry ? 0.025 : null,
    targetPaceSeconds: null,
    targetHrZone: null,
    targetPowerPct: null,
    targetCadence: null,
    targetRpe: null,
    targetElevationM: null,
  }
}

export function fromWorkout(w: WorkoutDetail): Draft {
  return {
    name: w.name,
    description: w.description ?? '',
    estimatedMinutes: w.estimatedMinutes,
    rows: w.exercises.map((e) => ({
      key: crypto.randomUUID(),
      exerciseId: e.exerciseId,
      exerciseName: e.exerciseName,
      muscleGroup: e.muscleGroup,
      trackingType: e.trackingType,
      targetSets: e.targetSets,
      targetRepsMin: e.targetRepsMin,
      targetRepsMax: e.targetRepsMax,
      repsPerSet: e.targetRepsPerSet,
      bodyweight: e.bodyweight,
      targetSeconds: e.targetSeconds,
      restSeconds: e.restSeconds,
      notes: e.notes ?? '',
      showNotes: Boolean(e.notes),
      group: e.supersetGroup,
      section: e.section,
      targetDistanceKm: e.targetDistanceM != null ? e.targetDistanceM / 1000 : null,
      targetPaceSeconds: e.targetPaceSeconds,
      targetHrZone: e.targetHrZone,
      targetPowerPct: e.targetPowerPct ?? null,
      targetCadence: e.targetCadence ?? null,
      targetRpe: e.targetRpe ?? null,
      targetElevationM: e.targetElevationM ?? null,
    })),
    groups: Object.fromEntries(
      w.groups.map((g) => [
        g.groupNumber,
        { kind: g.kind, rounds: g.rounds, workSeconds: g.workSeconds, restSeconds: g.restSeconds },
      ]),
    ),
  }
}

export const EMPTY: Draft = {
  name: '',
  description: '',
  estimatedMinutes: null,
  rows: [],
  groups: {},
}

/** Roughly 40 seconds of work per set, plus rest. Groups: rounds × (each exercise + the group's rest). */
export function estimateMinutes(rows: Row[], groups: Record<number, GroupSettings> = {}) {
  let seconds = 0
  const counted = new Set<number>()
  for (const r of rows) {
    const g = r.group !== null ? groups[r.group] : undefined
    if (!g || r.group === null) {
      seconds += (r.targetSets ?? 0) * ((r.targetSeconds ?? 40) + r.restSeconds)
      continue
    }
    if (counted.has(r.group)) continue
    counted.add(r.group)
    const members = rows.filter((x) => x.group === r.group)
    seconds += groupSeconds(
      g,
      members.map((x) => x.targetSeconds ?? 40),
    )
  }
  return Math.max(0, Math.round(seconds / 60))
}

/** Per-set reps at exactly `count` sets: blanks take the set before (or 10), extra sets copy the last. */
export function fillReps(reps: Array<number | null>, count: number): number[] {
  const out: number[] = []
  for (let i = 0; i < count; i++) out.push(reps[i] || out[i - 1] || 10)
  return out
}

export function toInput(d: Draft): WorkoutInput {
  return {
    name: d.name.trim(),
    description: d.description.trim() || null,
    estimatedMinutes:
      d.estimatedMinutes ?? (d.rows.length ? estimateMinutes(d.rows, d.groups) : null),
    exercises: d.rows.map((r) => {
      const g = r.group !== null ? d.groups[r.group] : undefined
      return {
        exerciseId: r.exerciseId,
        // In a group, every exercise is done once per round.
        targetSets: g ? g.rounds : (r.targetSets ?? 1),
        targetRepsMin: r.targetRepsMin,
        targetRepsMax: r.targetRepsMax,
        targetRepsPerSet: r.repsPerSet
          ? fillReps(r.repsPerSet, g ? g.rounds : (r.targetSets ?? 1))
          : null,
        bodyweight: r.bodyweight && r.trackingType === 'weight_reps',
        targetSeconds:
          g?.kind === 'interval' ? (g.workSeconds ?? r.targetSeconds) : r.targetSeconds,
        restSeconds: r.restSeconds,
        supersetGroup: g ? r.group : null,
        section: r.section,
        targetDistanceM: r.targetDistanceKm != null ? Math.round(r.targetDistanceKm * 1000) : null,
        targetPaceSeconds: r.targetPaceSeconds,
        targetHrZone: r.targetHrZone,
        targetPowerPct: r.targetPowerPct,
        targetCadence: r.targetCadence,
        targetRpe: r.targetRpe,
        targetElevationM: r.targetElevationM,
        notes: r.notes.trim() || null,
      }
    }),
    groups: Object.entries(d.groups).map(([n, g]) => ({
      groupNumber: Number(n),
      kind: g.kind,
      rounds: g.rounds,
      workSeconds: tidyGroup(g).workSeconds,
      restSeconds: tidyGroup(g).restSeconds,
    })),
  }
}

export interface RowGroup {
  number: number
  letter: string
  settings: GroupSettings
  first: boolean
  last: boolean
  size: number
}
