// The one Claude client: every feature (food estimates, workout, program and exercise builders)
// calls `askClaude`, so the timeout, error handling, usage metering and logging live in one
// place. A plain fetch with structured outputs (no SDK in the Worker).
import { readClaudeUsage } from '@project180/shared'
import { HTTPException } from 'hono/http-exception'
import type { z } from 'zod'
import type { ClaudeMeter } from './claude-calls'
import { isTestSite } from './email'
import type { Bindings } from './env'

const API_URL = 'https://api.anthropic.com/v1/messages'

/** What a feature asks Claude for. */
export interface ClaudeRequest<T> {
  /** For the logs and error messages: 'workout-builder', 'food-photo'. */
  tag: string
  /** Shown to the person when it fails: 'Claude couldn’t build that workout. …' */
  failMessage: string
  /** Shown when this site has no Claude key. */
  notSetUpMessage?: string
  system: string
  /** The user turn as text blocks (builders) … */
  texts?: string[]
  /** … or as ready-made content blocks (a photo and a note). */
  content?: unknown[]
  /**
   * How many of the first `texts` stay the same between calls (the library). They're cached with
   * the instructions, so a second call within a few minutes pays about a tenth for them. Without
   * it, only the instructions are cached.
   */
  cachedTexts?: number
  /** The JSON shape Claude must answer in (structured outputs). */
  schema: object
  /** Checks (and tidies) the answer with a schema … */
  check?: z.ZodType<T>
  /** … or with a function that answers null when the shape is wrong. */
  parse?: (text: string) => T | null
  maxTokens: number
  timeoutMs: number
  /** For the log line: how big the answer was. */
  size: (reply: T) => string
}

/** Logs why a call failed and answers a friendly 502 (with the reason on local and dev sites). */
function failed(env: Bindings, tag: string, message: string, reason: string, detail?: unknown) {
  console.error(`[${tag}] ${reason}`, detail ?? '')
  return new HTTPException(502, { message: isTestSite(env) ? `${message} (${reason})` : message })
}

/**
 * Whether Claude answered this call (and so charged for it). Used to decide whether a failed
 * call gives its daily allowance back: only when Claude never worked on it (no connection, or an
 * error status). An answer that was cut off or the wrong shape was still paid for, so it counts;
 * so does a time-out: Claude was already working on it when we stopped waiting and may charge
 * for it, so it must never be a way around the daily limit.
 */
export const claudeAnswered = (meter: ClaudeMeter) =>
  meter.usage !== undefined || meter.timedOut === true

function messageContent<T>(req: ClaudeRequest<T>): unknown[] {
  if (req.content) return req.content
  return (req.texts ?? []).map((text, i) => ({
    type: 'text',
    text,
    // The cache covers everything up to and including this block.
    ...(req.cachedTexts && i === req.cachedTexts - 1
      ? { cache_control: { type: 'ephemeral' } }
      : {}),
  }))
}

/**
 * Asks Claude for a JSON answer. Returns it checked; throws a friendly error otherwise. `meter`
 * carries the model to use and is filled in (tokens, time, outcome) so the call is saved either way.
 */
export async function askClaude<T>(
  env: Bindings,
  req: ClaudeRequest<T>,
  meter: ClaudeMeter,
): Promise<T> {
  const key = env.ANTHROPIC_API_KEY
  if (!key)
    throw new HTTPException(503, {
      message: req.notSetUpMessage ?? 'Build with Claude isn’t set up yet.',
    })
  const { model } = meter
  const started = Date.now()
  const fail = (reason: string, detail?: unknown) => {
    meter.durationMs = Date.now() - started
    meter.outcome = 'failed'
    meter.failReason = reason.slice(0, 300)
    return failed(env, req.tag, req.failMessage, reason, detail)
  }
  let res: Response
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: req.maxTokens,
        system: [
          {
            type: 'text',
            text: req.system,
            ...(req.cachedTexts ? {} : { cache_control: { type: 'ephemeral' } }),
          },
        ],
        messages: [{ role: 'user', content: messageContent(req) }],
        output_config: { format: { type: 'json_schema', schema: req.schema } },
      }),
      signal: AbortSignal.timeout(req.timeoutMs),
    })
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError'
    meter.timedOut = timedOut
    throw fail(
      timedOut ? `Claude took longer than ${req.timeoutMs / 1000}s` : 'could not reach Claude',
      err,
    )
  }
  meter.requestId = res.headers.get('request-id')
  if (!res.ok) {
    // Claude's own error text says what's wrong (bad key, no credit, unknown model …).
    const body = (await res.json().catch(() => null)) as {
      error?: { type?: string; message?: string }
    } | null
    throw fail(
      `Claude answered ${res.status} ${body?.error?.type ?? ''}: ${body?.error?.message ?? res.statusText}`,
      { model, requestId: meter.requestId },
    )
  }
  const data = (await res.json().catch(() => null)) as {
    stop_reason?: string
    content?: Array<{ type: string; text?: string }>
    usage?: unknown
  } | null
  meter.usage = readClaudeUsage(data?.usage)
  const text = data?.content?.find((b) => b.type === 'text')?.text
  if (!text)
    throw fail(`no answer from Claude (stop: ${data?.stop_reason ?? 'none'})`, {
      model,
      blocks: data?.content?.map((b) => b.type),
    })
  if (data?.stop_reason === 'max_tokens') throw fail('Claude’s answer was cut off')
  // Only on local and dev sites: the start of what came back, to see what went wrong.
  const sample = isTestSite(env) ? text.slice(0, 500) : undefined
  let reply: T | null
  if (req.parse) reply = req.parse(text)
  else {
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      throw fail('Claude’s answer wasn’t JSON', sample)
    }
    const parsed = req.check?.safeParse(json)
    if (parsed && !parsed.success)
      throw fail('Claude’s answer wasn’t in the expected shape', parsed.error.issues[0])
    reply = parsed ? parsed.data : (json as T)
  }
  if (reply === null) throw fail('Claude’s answer wasn’t in the expected shape', sample)
  meter.durationMs = Date.now() - started
  meter.outcome = 'ok'
  console.log(
    `[${req.tag}] ${req.size(reply)} with ${model} in ${Date.now() - started} ms`,
    data?.usage ?? '',
  )
  return reply
}
