/**
 * Rebuilds the starter library from the seed folder: for a new or wiped database, or one where
 * exercises, recipes, workouts or programs went missing.
 *
 *   bun run db:restore -- --business "Name"         your LOCAL database
 *   bun run db:restore:dev -- --business "Name"     the Cloudflare DEV database
 *   bun run db:restore:live -- --business "Name"    the LIVE database
 *
 * 1. Puts back the snapshot (packages/db/seed/snapshots/library-<env>.json, made by
 *    `bun run db:snapshot`): your exercises with their edits and photos, recipes, library
 *    workouts, programs, swaps and site settings. `--from local|dev|live` picks another
 *    database's snapshot.
 * 2. Then runs the hand-written seeds (db:seed, db:recipes, db:starter) to fill anything the
 *    snapshot doesn't have. `--snapshot-only` skips this step.
 *
 * `--exercises-only` puts back only the snapshot's exercises (and their suggested swaps), with no
 * recipes, workouts, programs, settings or hand-written seeds: what `db:reset` keeps.
 *
 * Both only add what's missing (by name), so it never overwrites anything and is safe to run
 * again. The business picks up as the starter library if none is picked yet.
 *
 * From an empty database:
 *   bun run db:migrate                        (or db:migrate:dev / db:migrate:live)
 *   bun run admin:create                      once as platform admin, once as a business admin
 *                                             or coach of the library business, e.g. "Philip"
 *   bun run db:restore -- --business "Philip"
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { d1Target, q, query, root, runScript, runSql } from './d1'
import { type LibrarySnapshot, restoreSql } from './snapshot-sql'

const argv = process.argv.slice(2)
const t = d1Target(argv)
const name = argv.includes('--business') ? argv[argv.indexOf('--business') + 1]?.trim() : undefined
if (!name) {
  console.error(
    'Name the business to fill: --business "Name" (it must already have a business admin or coach; bun run admin:create makes one).',
  )
  process.exit(1)
}
const from = argv.includes('--from') ? argv[argv.indexOf('--from') + 1] : t.env
if (!['local', 'dev', 'live'].includes(from ?? '')) throw new Error('--from is local, dev or live')
const exercisesOnly = argv.includes('--exercises-only')

const business = query<{ id: number; staff: number }>(
  t,
  `SELECT b.id, (SELECT count(*) FROM users u WHERE u.business_id = b.id AND u.role IN ('business_admin', 'coach')) AS staff
   FROM businesses b WHERE b.name = ${q(name)} ORDER BY b.id LIMIT 1`,
)[0]
if (!business || business.staff === 0) {
  console.error(
    `${business ? `"${name}" has no business admin or coach` : `No business is called "${name}"`} in ${t.label}. Run bun run admin:create${t.env === 'local' ? '' : `:${t.env}`} and give that business name first.`,
  )
  process.exit(1)
}

const file = path.join(root, `packages/db/seed/snapshots/library-${from}.json`)
if (existsSync(file)) {
  const whole = JSON.parse(readFileSync(file, 'utf8')) as LibrarySnapshot
  const snapshot: LibrarySnapshot = exercisesOnly
    ? {
        ...whole,
        recipes: [],
        workouts: [],
        workoutGroups: [],
        workoutExercises: [],
        programs: [],
        programDays: [],
        settings: [],
      }
    : whole
  console.log(
    `Restoring ${exercisesOnly ? `only the ${snapshot.exercises.length} exercises from ` : ''}the snapshot of "${snapshot.business}" (${snapshot.from}, ${snapshot.takenAt}) into "${name}" in ${t.label}…`,
  )
  runSql(t, restoreSql(snapshot, business.id), 'restore-library.sql')
} else if (exercisesOnly) {
  console.error(
    `No snapshot at ${path.relative(root, file)}, so there are no exercises to put back.`,
  )
  process.exit(1)
} else {
  console.log(`No snapshot at ${path.relative(root, file)}; only the hand-written seeds will run.`)
}

if (!argv.includes('--snapshot-only') && !exercisesOnly) {
  console.log('\nFilling anything else from the hand-written seeds…')
  runScript(t, 'seed-library.ts', ['--business', name])
  runScript(t, 'seed-recipes.ts', ['--business', name])
  runScript(t, 'seed-starter-programs.ts', ['--business', name])
}

const n = query<Record<string, number>>(
  t,
  `SELECT (SELECT count(*) FROM exercises WHERE business_id = ${business.id}) AS exercises,
          (SELECT count(*) FROM recipes WHERE business_id = ${business.id}) AS recipes`,
)[0]
console.log(
  `\nDone: "${name}" now has ${n?.exercises ?? 0} exercises and ${n?.recipes ?? 0} recipes.`,
)
