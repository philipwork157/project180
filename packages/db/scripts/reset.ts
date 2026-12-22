/**
 * Starts over: wipes everything except the exercises (and the platform admin, unless you say so).
 * Run it by hand, rarely. Always on LOCAL first, then dev, then live.
 *
 *   bun run db:reset -- --confirm-reset              your LOCAL database
 *   bun run db:reset:dev -- --confirm-reset          the Cloudflare DEV database
 *   bun run db:reset:live -- --confirm-reset         the LIVE database (asks twice)
 *   ... --delete-platform-admin                      deletes your platform admin account too
 *
 * DELETES: every account (business admins, coaches, members, with their sign-ins, passwords and
 * profiles), every business, everyone's training (plans, logged workouts and sets, check-ins),
 * food, water, steps, habits, chats and notifications, invitations, the whole library (workouts,
 * programs, recipes and, until you restore them, exercises), the Claude call log, the barcode,
 * food and video caches, and the audit, sign-in and error logs. Photos in R2 storage are never
 * touched.
 *
 * KEEPS: the platform admin (unless --delete-platform-admin) and site settings. The exercises
 * (with photos, search words and edits) are saved to the library snapshot first
 * (packages/db/seed/snapshots/library-<env>.json) and put back once you've made the new library
 * business:
 *
 *   1. bun run admin:create        (the platform admin, if you deleted it; then yourself as the
 *                                   business admin of the library business, e.g. "Project 180")
 *   2. bun run db:restore -- --business "Project 180" --exercises-only
 *      (that business becomes the starter library; new businesses copy its exercises)
 *   3. Everyone else signs up again: business admins on the admin sign-up page, who add their
 *      coaches, who add their clients; users on their own in the app.
 *
 * Safety: it does nothing without --confirm-reset, shows what is kept and the row counts, asks
 * you to type the database's name, then saves a full backup (backups/, a SQL file you can load
 * back with `wrangler d1 execute --file`) and the library snapshot before deleting, and refuses
 * unless every exercise made it into the snapshot. Child tables go first, so if a run stops
 * halfway, run it again and it finishes.
 *
 * Options: `--business "Name"` takes the exercises from that business instead of the starter
 * library picked on the Platform page.
 *
 * The old, partial reset is still there with `--keep-library`: it keeps the platform admin, the
 * starter library business with its staff and everything in it (recipes, library workouts,
 * starter programs), Claude spend and the caches, and deletes everyone else and their data.
 * `--keep someone@example.com` (as often as you like) keeps another account in that mode.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { type D1Target, d1Target, exportDb, q, query, root, runScript, runSql } from './d1'
import { COUNTED_TABLES, countSql, fullResetSql, resetSql } from './reset-sql'
import type { LibrarySnapshot } from './snapshot-sql'

const argv = process.argv.slice(2)
const t = d1Target(argv)

if (!argv.includes('--confirm-reset')) {
  console.error(
    `This deletes everything but the exercises in ${t.label}. Nothing was done.\nRun it again with --confirm-reset (see packages/db/scripts/reset.ts for what is kept).`,
  )
  process.exit(1)
}

const keepEmails: string[] = []
argv.forEach((a, i) => {
  if (a === '--keep') {
    const email = (argv[i + 1] ?? '').trim().toLowerCase()
    if (!email.includes('@')) throw new Error('--keep needs an email')
    keepEmails.push(email)
  }
})
const businessName = argv.includes('--business')
  ? argv[argv.indexOf('--business') + 1]?.trim()
  : undefined
if (argv.includes('--business') && !businessName) throw new Error('--business needs a name')
const full = !argv.includes('--keep-library')
const deletePlatformAdmin = argv.includes('--delete-platform-admin')
if (deletePlatformAdmin && !full)
  throw new Error('--delete-platform-admin does not go with --keep-library')
if (full && keepEmails.length)
  throw new Error(
    '--keep only goes with --keep-library: a full reset deletes every business, so nobody but the platform admin can stay',
  )
const suffix = t.env === 'local' ? '' : `:${t.env}`

interface Person {
  id: number
  name: string
  email: string
  role: string
  business_id: number | null
}

function counts(target: D1Target): Record<string, number> {
  return query<Record<string, number>>(target, countSql())[0] ?? {}
}

// 1. The library business to keep (a full reset: whose exercises to save).
type Named = { id: number; name: string }
const library: Named | undefined = businessName
  ? query<Named>(
      t,
      `SELECT id, name FROM businesses WHERE name = ${q(businessName)} ORDER BY id LIMIT 1`,
    )[0]
  : (query<Named>(
      t,
      `SELECT b.id, b.name FROM businesses b JOIN app_settings s ON s.key = 'starter_business_id' AND CAST(s.value AS INTEGER) = b.id`,
    )[0] ??
    // A full reset deletes every business anyway: take the one with the most exercises.
    (full
      ? query<Named>(
          t,
          'SELECT b.id, b.name FROM businesses b JOIN exercises e ON e.business_id = b.id GROUP BY b.id ORDER BY count(*) DESC, b.id LIMIT 1',
        )[0]
      : undefined))
if (!library) {
  const names = query<{ name: string }>(t, 'SELECT name FROM businesses ORDER BY id').map(
    (b) => `"${b.name}"`,
  )
  console.error(
    !names.length
      ? `There are no businesses in ${t.label}, so there's nothing to reset (it may already be done). To carry on: bun run admin:create${suffix}, then bun run db:restore${suffix} -- --business "Name" --exercises-only. Nothing was done.`
      : businessName
        ? `No business is called "${businessName}". The businesses are: ${names.join(', ')}. Nothing was done.`
        : `No starter library is picked on the Platform page. Name the business to keep with --business "Name": ${names.join(', ')}. Nothing was done.`,
  )
  process.exit(1)
}

// 2. The accounts to keep. A full reset keeps only the platform admin, or nobody.
const keepWhere = full
  ? deletePlatformAdmin
    ? '0'
    : `role = 'platform_admin'`
  : [
      `role = 'platform_admin'`,
      `(role IN ('business_admin', 'coach') AND business_id = ${library.id})`,
      ...(keepEmails.length ? [`email IN (${keepEmails.map(q).join(', ')})`] : []),
    ].join(' OR ')
const kept = query<Person>(
  t,
  `SELECT id, name, email, role, business_id FROM users WHERE ${keepWhere} ORDER BY id`,
)

for (const email of keepEmails)
  if (!kept.some((p) => p.email === email)) {
    console.error(`No account has the email ${email}. Nothing was done.`)
    process.exit(1)
  }
if (!full && !kept.some((p) => p.role === 'platform_admin')) {
  console.error('There is no platform admin, so the reset would lock you out. Nothing was done.')
  process.exit(1)
}
if (!full && !kept.some((p) => p.business_id === library.id && p.role !== 'member')) {
  console.error(
    `"${library.name}" has no business admin or coach to own its library. Nothing was done.`,
  )
  process.exit(1)
}

const keepUsers = kept.map((p) => p.id)
const keepBusinesses = [
  ...new Set([library.id, ...kept.flatMap((p) => (p.business_id ? [p.business_id] : []))]),
]
const sql = full ? fullResetSql(keepUsers) : resetSql({ keepUsers, keepBusinesses })
const libraryExercises =
  query<{ n: number }>(
    t,
    `SELECT count(*) AS n FROM exercises WHERE business_id = ${library.id}`,
  )[0]?.n ?? 0

// 3. Show the plan.
const before = counts(t)
console.log(`\n${full ? 'FULL reset of' : 'Reset'} ${t.label}\n`)
if (full) {
  console.log(
    `Deletes EVERYTHING except site settings: every business, the whole library (workouts,\nprograms, recipes, exercises), all training, food, chats, logs and the Claude call log.\nThe ${libraryExercises} exercises of "${library.name}" are saved to the snapshot first and come back with db:restore --exercises-only.`,
  )
  if (!kept.length) console.log('Accounts kept: none (the platform admin is deleted too)')
} else {
  console.log(
    `Library kept: "${library.name}" (its exercises, recipes, library workouts and programs)`,
  )
}
if (kept.length) console.log('Accounts kept:')
for (const p of kept) console.log(`  ${p.name} <${p.email}>  ${p.role}`)
console.log(`Accounts deleted: ${(before.users ?? 0) - kept.length}`)
console.log('\nRows now:')
for (const table of COUNTED_TABLES) console.log(`  ${table.padEnd(18)} ${before[table] ?? 0}`)

// 4. Make them type it.
const rl = createInterface({ input: process.stdin, output: process.stdout })
// One word to type: project180-db-local, project180-db-dev (already its name) or project180-db-live.
const expected = t.env === 'dev' ? t.db : `${t.db}-${t.env}`
const typed = await rl.question(`\nTo go ahead, type ${expected} and press Enter: `)
if (typed.trim() !== expected) {
  rl.close()
  console.log("That doesn't match. Nothing was done.")
  process.exit(1)
}
if (t.env === 'live') {
  const again = await rl.question('This is the LIVE site. Type "delete live data" to go ahead: ')
  if (again.trim() !== 'delete live data') {
    rl.close()
    console.log('Nothing was done.')
    process.exit(1)
  }
}
rl.close()

// 5. Back up, then snapshot the library into the seed folder.
if (argv.includes('--skip-backup')) {
  console.log('\nNo backup (--skip-backup).')
} else {
  console.log('\nSaving a full backup first…')
  const file = exportDb(t, 'before-reset')
  console.log(`Backup: ${file}`)
}
runScript(t, 'snapshot-library.ts', ['--business', library.name])
if (full) {
  // The exercises only survive in the snapshot, so make sure they're all there before deleting.
  const file = path.join(root, `packages/db/seed/snapshots/library-${t.env}.json`)
  const saved = (JSON.parse(readFileSync(file, 'utf8')) as LibrarySnapshot).exercises.length
  if (saved !== libraryExercises || saved === 0) {
    console.error(
      `The snapshot has ${saved} exercises but "${library.name}" has ${libraryExercises}. Nothing was deleted.`,
    )
    process.exit(1)
  }
  console.log(`All ${saved} exercises are in ${path.relative(root, file)}.`)
}

// 6. Delete.
console.log('\nDeleting…')
runSql(t, sql, 'reset.sql')

// 7. Check.
const after = counts(t)
console.log('\nRows before → after:')
for (const table of COUNTED_TABLES)
  console.log(
    `  ${table.padEnd(18)} ${String(before[table] ?? 0).padStart(6)} → ${after[table] ?? 0}`,
  )
const broken = query<Record<string, unknown>>(t, 'PRAGMA foreign_key_check')
if (broken.length) {
  console.error(`\n${broken.length} rows point at something that's gone:`, broken.slice(0, 10))
  process.exit(1)
}
console.log('\nDone. Everyone else will be signed out within a minute (SESSION_CACHE_SECONDS).')
if (full)
  console.log(`
Next, to start over:
  1. bun run admin:create${suffix}
     ${kept.length ? 'Make' : 'Make the platform admin first (pick that role), then'} the business admin of your business, e.g. "Project 180".
  2. bun run db:restore${suffix} -- --business "Project 180" --exercises-only
     Puts the ${libraryExercises} exercises back into that business, which becomes the starter library.
Then sign in to the admin and add your coaches and members.`)
