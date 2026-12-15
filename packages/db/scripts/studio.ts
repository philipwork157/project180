/**
 * Opens Drizzle Studio on the local database (the one `bun run dev` uses).
 *
 *   bun run db:studio
 *
 * The local D1 database is a SQLite file under .wrangler/state with a hashed name that changes
 * if the state is wiped, so this picks the newest one. Local only: it never touches the dev or
 * live databases on Cloudflare. Browsing is fine while the dev server runs; stop it before big
 * edits so the file isn't locked.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../../..')
const dir = path.join(root, '.wrangler/state/v3/d1/miniflare-D1DatabaseObject')

const files = existsSync(dir)
  ? readdirSync(dir)
      .filter((name) => name.endsWith('.sqlite') && name !== 'metadata.sqlite')
      .map((name) => path.join(dir, name))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  : []
const file = files[0]
if (!file) {
  console.error('No local database yet. Run `bun run db:migrate` (or `bun run dev`) first.')
  process.exit(1)
}

console.log(`Local database: ${path.relative(root, file)}`)
const result = spawnSync(
  'bunx',
  ['drizzle-kit', 'studio', '--config', 'drizzle.studio.config.ts'],
  {
    cwd: path.join(root, 'packages/db'),
    stdio: 'inherit',
    env: { ...process.env, LOCAL_DB_FILE: file },
  },
)
process.exit(result.status ?? 1)
