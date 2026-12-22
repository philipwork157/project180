// What a library snapshot holds and how it's turned back into SQL. Kept free of imports so it can
// be read (and tested) on its own. Used by snapshot-library.ts (reads a database into
// packages/db/seed/snapshots/) and restore-library.ts (puts it back).
//
// Rows are copied column by column as the database had them, minus ids and who/when columns,
// so new columns are picked up without changing this file. Links between rows (a workout's
// exercises, a program's days) are kept by name, like the hand-written seeds.

type Value = string | number | null
export type Row = Record<string, Value>

export interface LibrarySnapshot {
  takenAt: string
  from: string
  business: string
  exercises: Row[]
  recipes: Row[]
  workouts: Row[]
  /** Each with `workout` (name). */
  workoutGroups: Row[]
  /** Each with `workout` and `exercise` (names). */
  workoutExercises: Row[]
  programs: Row[]
  /** Each with `program` and `workout` (names; workout null = rest day). */
  programDays: Row[]
  /** `exercise`, `alternative` (names) and `position`. */
  alternatives: Row[]
  /** Site settings (app_settings), except the ones tied to ids or times. */
  settings: Row[]
}

/** Columns never copied: ids, owners and timestamps are set fresh on restore. */
export const SKIP = new Set([
  'id',
  'created_by',
  'business_id',
  'client_id',
  'source_workout_id',
  'source_program_id',
  'synced_at',
  'created_at',
  'updated_at',
  'updated_by',
  'workout_id',
  'exercise_id',
  'program_id',
])

/** Settings that only make sense in the database they came from. */
export const LOCAL_SETTINGS = new Set(['starter_business_id', 'error_alert_at'])

export const strip = (row: Row, extra: string[] = []): Row =>
  Object.fromEntries(Object.entries(row).filter(([k]) => !SKIP.has(k) && !extra.includes(k)))

const q = (v: Value | undefined) =>
  v === null || v === undefined
    ? 'NULL'
    : typeof v === 'number'
      ? String(v)
      : `'${String(v).replaceAll("'", "''")}'`

const NAME = /^[a-z_][a-z0-9_]*$/
const cols = (row: Row) => {
  const keys = Object.keys(row)
  for (const k of keys) if (!NAME.test(k)) throw new Error(`Odd column name in snapshot: ${k}`)
  return keys
}

/**
 * SQL that adds a snapshot's library to one business. Anything that already exists there by
 * name is left alone (so it's safe to run again, and never overwrites your edits); a workout's
 * exercises and a program's days are only added when this run created it.
 */
export function restoreSql(s: LibrarySnapshot, businessId: number, now = Date.now()): string {
  if (!Number.isInteger(businessId)) throw new Error('businessId must be a number')
  const biz = String(businessId)
  const staff = `SELECT id FROM users WHERE role IN ('business_admin', 'coach') AND business_id = ${biz}`
  const owner = `(SELECT id FROM users WHERE role IN ('business_admin', 'coach') AND business_id = ${biz} ORDER BY role = 'business_admin' DESC, id LIMIT 1)`
  const hasOwner = `EXISTS (${staff})`
  const exerciseId = (name: Value) =>
    `(SELECT id FROM exercises WHERE lower(name) = lower(${q(name)}) AND business_id = ${biz} ORDER BY archived_at IS NOT NULL, id LIMIT 1)`
  const libraryWorkout = `client_id IS NULL AND quick = 0 AND created_by IN (${staff})`
  const workoutId = (name: Value) =>
    `(SELECT id FROM workouts WHERE name = ${q(name)} AND ${libraryWorkout} ORDER BY archived_at IS NOT NULL, id LIMIT 1)`
  const libraryProgram = `client_id IS NULL AND created_by IN (${staff})`
  const programId = (name: Value) =>
    `(SELECT id FROM programs WHERE name = ${q(name)} AND ${libraryProgram} ORDER BY archived_at IS NOT NULL, id LIMIT 1)`

  const out: string[] = [
    `-- Library snapshot of "${s.business}" from ${s.from}, taken ${s.takenAt}. Safe to run again.`,
  ]

  for (const r of s.exercises) {
    const c = cols(r)
    out.push(
      `INSERT INTO exercises (${c.join(', ')}, created_by, business_id, created_at, updated_at)
SELECT ${c.map((k) => q(r[k])).join(', ')}, ${owner}, ${biz}, ${now}, ${now}
WHERE ${hasOwner} AND NOT EXISTS (SELECT 1 FROM exercises WHERE lower(name) = lower(${q(r.name)}) AND business_id = ${biz});`,
    )
  }

  for (const r of s.recipes) {
    const c = cols(r)
    out.push(
      `INSERT INTO recipes (${c.join(', ')}, created_by, business_id, created_at, updated_at)
SELECT ${c.map((k) => q(r[k])).join(', ')}, ${owner}, ${biz}, ${now}, ${now}
WHERE ${hasOwner} AND NOT EXISTS (SELECT 1 FROM recipes WHERE lower(title) = lower(${q(r.title)}) AND business_id = ${biz});`,
    )
  }

  const madeNow = (table: string, name: Value, where: string) =>
    `EXISTS (SELECT 1 FROM ${table} WHERE name = ${q(name)} AND created_at = ${now} AND ${where})`

  for (const r of s.workouts) {
    const c = cols(r)
    out.push(
      `INSERT INTO workouts (${c.join(', ')}, created_by, created_at, updated_at)
SELECT ${c.map((k) => q(r[k])).join(', ')}, ${owner}, ${now}, ${now}
WHERE ${hasOwner} AND NOT EXISTS (SELECT 1 FROM workouts WHERE name = ${q(r.name)} AND ${libraryWorkout});`,
    )
  }
  for (const g of s.workoutGroups) {
    const r = strip(g, ['workout'])
    const c = cols(r)
    out.push(
      `INSERT INTO workout_groups (workout_id, ${c.join(', ')})
SELECT ${workoutId(g.workout)}, ${c.map((k) => q(r[k])).join(', ')}
WHERE ${madeNow('workouts', g.workout, libraryWorkout)};`,
    )
  }
  for (const e of s.workoutExercises) {
    const r = strip(e, ['workout', 'exercise'])
    const c = cols(r)
    out.push(
      `INSERT INTO workout_exercises (workout_id, exercise_id, ${c.join(', ')})
SELECT ${workoutId(e.workout)}, ${exerciseId(e.exercise)}, ${c.map((k) => q(r[k])).join(', ')}
WHERE ${madeNow('workouts', e.workout, libraryWorkout)} AND ${exerciseId(e.exercise)} IS NOT NULL;`,
    )
  }

  for (const r of s.programs) {
    const c = cols(r)
    out.push(
      `INSERT INTO programs (${c.join(', ')}, created_by, created_at, updated_at)
SELECT ${c.map((k) => q(r[k])).join(', ')}, ${owner}, ${now}, ${now}
WHERE ${hasOwner} AND NOT EXISTS (SELECT 1 FROM programs WHERE name = ${q(r.name)} AND ${libraryProgram});`,
    )
  }
  for (const d of s.programDays) {
    const r = strip(d, ['program', 'workout'])
    const c = cols(r)
    out.push(
      `INSERT INTO program_days (program_id, workout_id, ${c.join(', ')})
SELECT ${programId(d.program)}, ${d.workout === null ? 'NULL' : workoutId(d.workout)}, ${c.map((k) => q(r[k])).join(', ')}
WHERE ${madeNow('programs', d.program, libraryProgram)};`,
    )
  }

  for (const a of s.alternatives) {
    out.push(
      `INSERT OR IGNORE INTO exercise_alternatives (exercise_id, alternative_id, position, created_by)
SELECT ${exerciseId(a.exercise)}, ${exerciseId(a.alternative)}, ${q(a.position)}, ${owner}
WHERE ${hasOwner} AND ${exerciseId(a.exercise)} IS NOT NULL AND ${exerciseId(a.alternative)} IS NOT NULL;`,
    )
  }

  for (const r of s.settings) {
    if (LOCAL_SETTINGS.has(String(r.key))) continue
    out.push(
      `INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (${q(r.key)}, ${q(r.value)}, ${now});`,
    )
  }
  // The restored business becomes the starter library if none is picked yet.
  out.push(
    `INSERT OR IGNORE INTO app_settings (key, value, updated_at) SELECT 'starter_business_id', ${q(biz)}, ${now} WHERE ${hasOwner};`,
  )

  return `${out.join('\n\n')}\n`
}
