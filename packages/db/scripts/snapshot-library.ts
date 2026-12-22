/**
 * Saves the starter library, exactly as it is in the database, into the seed folder, so it can be
 * rebuilt from scratch even if the database is lost (`bun run db:restore`).
 *
 *   bun run db:snapshot            from your LOCAL database
 *   bun run db:snapshot:dev        from the Cloudflare DEV database
 *   bun run db:snapshot:live       from the LIVE database (read only)
 *
 * Writes packages/db/seed/snapshots/library-<local|dev|live>.json: every exercise (with your edits,
 * photos, search words, videos, archived ones too), recipe, library workout (with its exercises
 * and groups), library program (with its days), coaches' suggested swaps and site settings.
 * No people, no training, no food. Commit the file: it is the backup of what you've built in the
 * admin that isn't in the hand-written seed files.
 *
 * Reads the business picked as the starter library on the Platform page, or `--business "Name"`.
 * Only reads; never changes the database. reset.ts runs this before it deletes anything.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { d1Target, q, query, root } from './d1'
import { type LibrarySnapshot, type Row, strip } from './snapshot-sql'

const argv = process.argv.slice(2)
const t = d1Target(argv)
const name = argv.includes('--business') ? argv[argv.indexOf('--business') + 1]?.trim() : undefined
if (argv.includes('--business') && !name) throw new Error('--business needs a name')

const business = name
  ? query<{ id: number; name: string }>(
      t,
      `SELECT id, name FROM businesses WHERE name = ${q(name)} ORDER BY id LIMIT 1`,
    )[0]
  : query<{ id: number; name: string }>(
      t,
      `SELECT b.id, b.name FROM businesses b JOIN app_settings s ON s.key = 'starter_business_id' AND CAST(s.value AS INTEGER) = b.id`,
    )[0]
if (!business) {
  console.error(
    name
      ? `No business is called "${name}".`
      : 'No starter library is picked on the Platform page; name one with --business "Name".',
  )
  process.exit(1)
}

const b = business.id
const staff = `SELECT id FROM users WHERE role IN ('business_admin', 'coach') AND business_id = ${b}`
const libraryWorkouts = `SELECT id FROM workouts WHERE client_id IS NULL AND quick = 0 AND created_by IN (${staff})`
const libraryPrograms = `SELECT id FROM programs WHERE client_id IS NULL AND created_by IN (${staff})`

const rows = (sql: string, extra: string[] = []) => query<Row>(t, sql).map((r) => strip(r, extra))

const snapshot: LibrarySnapshot = {
  takenAt: new Date().toISOString(),
  from: t.env,
  business: business.name,
  exercises: rows(`SELECT * FROM exercises WHERE business_id = ${b} ORDER BY id`),
  recipes: rows(`SELECT * FROM recipes WHERE business_id = ${b} ORDER BY id`),
  workouts: rows(`SELECT * FROM workouts WHERE id IN (${libraryWorkouts}) ORDER BY id`),
  workoutGroups: rows(
    `SELECT g.*, w.name AS workout FROM workout_groups g JOIN workouts w ON w.id = g.workout_id
     WHERE g.workout_id IN (${libraryWorkouts}) ORDER BY g.workout_id, g.group_number`,
  ),
  workoutExercises: rows(
    `SELECT we.*, w.name AS workout, e.name AS exercise FROM workout_exercises we
     JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
     WHERE we.workout_id IN (${libraryWorkouts}) ORDER BY we.workout_id, we.position`,
  ),
  programs: rows(`SELECT * FROM programs WHERE id IN (${libraryPrograms}) ORDER BY id`),
  programDays: rows(
    `SELECT d.*, p.name AS program, w.name AS workout FROM program_days d
     JOIN programs p ON p.id = d.program_id LEFT JOIN workouts w ON w.id = d.workout_id
     WHERE d.program_id IN (${libraryPrograms}) ORDER BY d.program_id, d.week_number, d.day_number`,
  ),
  alternatives: query<Row>(
    t,
    `SELECT e.name AS exercise, x.name AS alternative, a.position FROM exercise_alternatives a
     JOIN exercises e ON e.id = a.exercise_id JOIN exercises x ON x.id = a.alternative_id
     WHERE e.business_id = ${b} ORDER BY a.exercise_id, a.position`,
  ),
  settings: query<Row>(t, 'SELECT key, value FROM app_settings ORDER BY key'),
}

// Names link rows on restore, so a name used twice can't be told apart.
for (const [kind, list, key] of [
  ['workout', snapshot.workouts, 'name'],
  ['program', snapshot.programs, 'name'],
] as const) {
  const seen = new Set<string>()
  for (const r of list) {
    const n = String(r[key])
    if (seen.has(n))
      console.warn(`Warning: two library ${kind}s are called "${n}"; a restore keeps the first.`)
    seen.add(n)
  }
}

const dir = path.join(root, 'packages/db/seed/snapshots')
mkdirSync(dir, { recursive: true })
const file = path.join(dir, `library-${t.env}.json`)
writeFileSync(file, `${JSON.stringify(snapshot, null, 2)}\n`)
console.log(
  `Snapshot of "${business.name}" from ${t.label}: ${snapshot.exercises.length} exercises, ${snapshot.recipes.length} recipes, ${snapshot.workouts.length} workouts, ${snapshot.programs.length} programs → ${path.relative(root, file)}`,
)
