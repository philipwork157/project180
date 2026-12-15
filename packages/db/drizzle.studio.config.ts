import { defineConfig } from 'drizzle-kit'

// Used by `bun run db:studio` (scripts/studio.ts), which finds the local database file and
// passes it in LOCAL_DB_FILE. Run that instead of drizzle-kit directly.
const url = process.env.LOCAL_DB_FILE
if (!url) throw new Error('Run `bun run db:studio` from the repo root.')

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/schema/index.ts',
  dbCredentials: { url },
})
