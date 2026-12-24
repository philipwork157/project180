// Every call to Claude is saved with its tokens and cost (claude_calls), for the platform admin's
// Platform page and the hard daily limits. Never the photo, the note or the prompt.
import { claudeCalls, type Db } from '@project180/db'
import {
  CLAUDE_FEATURE_LABELS,
  type ClaudeFeature,
  type ClaudeOutcome,
  type ClaudeUsage,
  claudeCostMicros,
  todayIn,
} from '@project180/shared'
import { and, count, eq, gte, sql, sum } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'

/**
 * Filled in while a call runs, then saved, whether it worked or not. The feature code sets
 * what it learns (usage from Claude's answer, why it failed, what it found).
 */
export interface ClaudeMeter {
  model: string
  /** The claude_calls row claimed before the call (`claimClaudeCall`); saving fills it in. */
  callId?: number
  usage?: ClaudeUsage
  requestId?: string | null
  durationMs?: number
  outcome?: ClaudeOutcome
  failReason?: string
  /** We stopped waiting: Claude may still charge for it. */
  timedOut?: boolean
  kind?: string
  items?: number
  hadNote?: boolean
}

/** Saves one call. A failure here is logged and never breaks the answer to the person. */
export async function recordClaudeCall(
  db: Db,
  userId: number,
  feature: ClaudeFeature,
  meter: ClaudeMeter,
) {
  const usage = meter.usage ?? {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  }
  const values = {
    model: meter.model,
    outcome: meter.outcome ?? 'failed',
    failReason:
      meter.outcome === 'failed' || !meter.outcome ? (meter.failReason ?? 'unknown') : null,
    ...usage,
    costMicros: claudeCostMicros(meter.model, usage),
    durationMs: meter.durationMs ?? null,
    kind: meter.kind ?? null,
    items: meter.items ?? null,
    hadNote: meter.hadNote ?? null,
    requestId: meter.requestId ?? null,
  }
  try {
    if (meter.callId !== undefined)
      await db.update(claudeCalls).set(values).where(eq(claudeCalls.id, meter.callId))
    else await db.insert(claudeCalls).values({ userId, feature, ...values })
  } catch (err) {
    console.error('[claude-calls] could not save a call', err)
  }
}

/**
 * Midnight today in Johannesburg (the only time zone we use, UTC+2 all year), as a Date, so
 * the daily limits reset at the person's own midnight.
 */
export function startOfToday(now = new Date()): Date {
  return new Date(`${todayIn('Africa/Johannesburg', now)}T00:00:00+02:00`)
}

/** How many calls this person made to a feature today. Uses claude_calls_user_feature_created_idx. */
export async function claudeCallsToday(db: Db, userId: number, feature: ClaudeFeature) {
  const [row] = await db
    .select({ n: count() })
    .from(claudeCalls)
    .where(
      and(
        eq(claudeCalls.userId, userId),
        eq(claudeCalls.feature, feature),
        gte(claudeCalls.createdAt, startOfToday()),
      ),
    )
  return row?.n ?? 0
}

/**
 * Before a builder calls Claude: claims one of today's calls for this person in the same
 * statement that checks the hard limit, so a burst of requests can't slip past it (the way
 * `claimPhoto` does for food). The row starts as a failure ("didn't finish") and
 * `recordClaudeCall` fills it in. Answers 429 at the limit.
 */
export async function claimClaudeCall(
  db: Db,
  userId: number,
  feature: ClaudeFeature,
  meter: ClaudeMeter,
  limitPerDay: number,
) {
  const since = startOfToday().getTime()
  const rows = await db.all<{ id: number }>(sql`
    insert into claude_calls (user_id, feature, model, outcome, fail_reason, created_at)
    select ${userId}, ${feature}, ${meter.model}, 'failed', 'didn’t finish', ${Date.now()}
    where (
      select count(*) from claude_calls
      where user_id = ${userId} and feature = ${feature} and created_at >= ${since}
    ) < ${limitPerDay}
    returning id`)
  const id = rows[0]?.id
  if (id === undefined) limitReached(feature, limitPerDay)
  meter.callId = id
}

/**
 * A claimed call that never reached Claude (a problem found first, such as an empty library)
 * gives its place back: it cost nothing, so it shouldn't count against today's limit.
 */
export async function releaseClaudeCall(db: Db, meter: ClaudeMeter) {
  if (meter.callId === undefined || meter.outcome || meter.usage || meter.failReason) return
  await db.delete(claudeCalls).where(eq(claudeCalls.id, meter.callId))
}

function limitReached(feature: ClaudeFeature, limitPerDay: number): never {
  throw new HTTPException(429, {
    message:
      limitPerDay === 0
        ? `${CLAUDE_FEATURE_LABELS[feature]} is switched off at the moment.`
        : `You’ve reached today’s limit for the ${CLAUDE_FEATURE_LABELS[feature].toLowerCase()} (${limitPerDay} a day). Try again tomorrow.`,
  })
}

/** The 1st of this month at midnight in Johannesburg, for the monthly spend cap. */
export function startOfMonth(now = new Date()): Date {
  return new Date(`${todayIn('Africa/Johannesburg', now).slice(0, 7)}-01T00:00:00+02:00`)
}

/** What every Claude call this month cost, in millionths of a dollar. */
export async function claudeSpendThisMonth(db: Db): Promise<number> {
  const [row] = await db
    .select({ micros: sum(claudeCalls.costMicros) })
    .from(claudeCalls)
    .where(gte(claudeCalls.createdAt, startOfMonth()))
  return Number(row?.micros ?? 0)
}

/**
 * The platform-wide ceiling: once this month's Claude spend reaches the platform admin's cap,
 * every Claude feature pauses for everyone until the 1st (or until the cap is raised).
 * `capMicros` 0 means no cap.
 */
export async function assertWithinSpendCap(db: Db, capMicros: number) {
  if (capMicros <= 0) return
  if ((await claudeSpendThisMonth(db)) < capMicros) return
  throw new HTTPException(403, {
    message: 'Claude features are paused for the rest of the month. Try again later.',
  })
}
