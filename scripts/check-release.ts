// Runs before `bun run deploy` (live): refuses to ship anything that isn't committed, so what
// goes live is always a commit someone can find, review and go back to.
// Usage: bun scripts/check-release.ts

import { spawnSync } from 'node:child_process'

const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' })
if (status.status !== 0) {
  console.error('not ready: couldn’t read `git status`.')
  process.exit(1)
}
const changes = status.stdout.split('\n').filter(Boolean)
if (changes.length > 0) {
  console.error(
    `not ready: ${changes.length} uncommitted ${changes.length === 1 ? 'change' : 'changes'}. Commit (or stash) first, so live is always a known commit:`,
  )
  for (const line of changes.slice(0, 20)) console.error(`  ${line}`)
  if (changes.length > 20) console.error(`  …and ${changes.length - 20} more`)
  console.error('\nThe live site was not deployed.')
  process.exit(1)
}
const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' })
console.log(`Releasing commit ${head.stdout.trim()}.`)
