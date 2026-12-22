/**
 * Moves every business onto the one shared exercise library (once, after the shared-library
 * change). Until then each new business got its own copy of the starter exercises at sign-up;
 * this folds each copy a coach never changed back onto the shared exercise, so new exercises and
 * photos reach everyone. Copies a coach changed stay as that business's own private exercises.
 *
 *   bun run db:share-library                        your LOCAL database
 *   bun run db:share-library:dev -- --confirm       the Cloudflare DEV database
 *   bun run db:share-library:live -- --confirm      the LIVE database
 *
 * It shows how many copies fold in each business first, and on dev or live does nothing without
 * --confirm. A remote run makes a backup into backups/ first. Safe to run again.
 */
import { d1Target, exportDb, query, runSql } from './d1'
import { foldedSql, STARTER_SQL, shareLibrarySql } from './share-sql'

const argv = process.argv.slice(2)
const t = d1Target(argv)

const [starter] = query<{ id: number | null; name: string | null }>(
  t,
  `SELECT b.id, b.name FROM businesses b WHERE b.id = ${STARTER_SQL}`,
)
if (!starter?.id) {
  console.error(
    `No starter library is picked in ${t.label}. Pick it on the Platform > Businesses page first.`,
  )
  process.exit(1)
}

const plan = query<{ name: string; folded: number; kept: number }>(
  t,
  `SELECT b.name,
     (SELECT count(*) FROM exercises e WHERE e.business_id = b.id AND e.id IN (${foldedSql(STARTER_SQL)})) AS folded,
     (SELECT count(*) FROM exercises e WHERE e.business_id = b.id AND e.id NOT IN (${foldedSql(STARTER_SQL)})) AS kept
   FROM businesses b WHERE b.id <> ${starter.id} ORDER BY b.name`,
)
console.log(`Shared library: "${starter.name}" in ${t.label}.`)
for (const p of plan)
  console.log(`  ${p.name}: ${p.folded} copies fold onto shared ones, ${p.kept} stay their own`)
const total = plan.reduce((n, p) => n + p.folded, 0)
if (total === 0) {
  console.log('Nothing to fold. Done.')
  process.exit(0)
}
if (t.env !== 'local' && !argv.includes('--confirm')) {
  console.error(`\nNothing was changed. Run it again with --confirm to fold ${total} copies.`)
  process.exit(1)
}
if (t.env !== 'local') console.log(`Backup: ${exportDb(t, 'before-share-library')}`)
runSql(t, shareLibrarySql(), 'share-library.sql')
console.log(`Folded ${total} copies onto the shared library.`)
