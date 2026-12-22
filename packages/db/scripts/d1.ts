// Which D1 database a maintenance script talks to, and small helpers to read from it, run a SQL
// file on it and export it. Used by reset.ts, snapshot-library.ts and restore-library.ts.
//
//   (no flag)      your LOCAL database (bun run dev)
//   --env dev      the Cloudflare DEV database (dev.project180.co.za)
//   --live         the LIVE database (project180.co.za)
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const root = path.resolve(import.meta.dirname, '../../..')
const appDir = path.join(root, 'apps/app')

export type Env = 'local' | 'dev' | 'live'

export interface D1Target {
  env: Env
  db: string
  flags: string[]
  label: string
}

export function d1Target(argv: string[]): D1Target {
  const dev = argv.includes('--env') && argv[argv.indexOf('--env') + 1] === 'dev'
  const live = argv.includes('--live') || argv.includes('--remote')
  if (dev && live) throw new Error('Pick one: --env dev or --live')
  if (dev)
    return {
      env: 'dev',
      db: 'project180-db-dev',
      flags: ['--remote', '--env', 'dev'],
      label: 'the Cloudflare DEV database (dev.project180.co.za)',
    }
  if (live)
    return {
      env: 'live',
      db: 'project180-db',
      flags: ['--remote'],
      label: 'the LIVE database (project180.co.za)',
    }
  return {
    env: 'local',
    db: 'project180-db',
    flags: ['--local', '--persist-to', path.join(root, '.wrangler/state')],
    label: 'your LOCAL database',
  }
}

/** Runs one read-only query and returns its rows. */
export function query<T>(t: D1Target, sql: string): T[] {
  const result = spawnSync(
    'bunx',
    ['wrangler', 'd1', 'execute', t.db, ...t.flags, '--command', sql, '--json'],
    { cwd: appDir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
  if (result.status !== 0)
    throw new Error(result.stderr || result.stdout || 'Could not read the database')
  const parsed = JSON.parse(result.stdout) as Array<{ results?: T[] }>
  return parsed[0]?.results ?? []
}

/** Runs a SQL file (written to a temp folder) and stops the script if it fails. */
export function runSql(t: D1Target, sql: string, name: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'p180-'))
  const file = path.join(dir, name)
  writeFileSync(file, sql)
  const result = spawnSync(
    'bunx',
    ['wrangler', 'd1', 'execute', t.db, ...t.flags, '--file', file, '--yes'],
    { cwd: appDir, stdio: 'inherit' },
  )
  if (result.status !== 0) {
    console.error(`\nThat failed. The SQL it ran is kept at ${file}`)
    process.exit(result.status ?? 1)
  }
}

/** Runs one of the other bun scripts in this folder with the same database flags. */
export function runScript(t: D1Target, script: string, extra: string[] = []) {
  const flags = t.env === 'dev' ? ['--env', 'dev'] : t.env === 'live' ? ['--remote'] : []
  const result = spawnSync('bun', [path.join(import.meta.dirname, script), ...flags, ...extra], {
    cwd: root,
    stdio: 'inherit',
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

/**
 * A full backup into backups/. Returns where it went. Remote: a SQL dump (schema and data).
 * Local: a copy of the local D1 files, because `wrangler d1 export` can't take --persist-to
 * (the local database lives in the repo's .wrangler/state, not apps/app's). To put a local
 * backup back, stop `bun run dev` and copy the folder over .wrangler/state/v3/d1.
 */
export function exportDb(t: D1Target, label: string): string {
  const stamp = new Date().toISOString().replaceAll(':', '-').slice(0, 19)
  if (t.env === 'local') {
    const dir = path.join(root, 'backups', `local-${label}-${stamp}`)
    cpSync(path.join(root, '.wrangler/state/v3/d1'), dir, { recursive: true })
    return dir
  }
  const file = path.join(root, 'backups', `${t.env}-${label}-${stamp}.sql`)
  const result = spawnSync(
    'bunx',
    ['wrangler', 'd1', 'export', t.db, ...t.flags, '--output', file],
    { cwd: appDir, stdio: 'inherit' },
  )
  if (result.status !== 0) throw new Error('The backup failed, so nothing was changed.')
  return file
}

/** SQL literal. */
export const q = (v: string | number | boolean | null | undefined) =>
  v === null || v === undefined
    ? 'NULL'
    : typeof v === 'boolean'
      ? v
        ? '1'
        : '0'
      : typeof v === 'number'
        ? String(v)
        : `'${v.replaceAll("'", "''")}'`
