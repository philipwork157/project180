import { workoutBuildInput } from '@project180/shared'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  type ClaudeMeter,
  claimClaudeCall,
  recordClaudeCall,
  releaseClaudeCall,
} from '../claude-calls'
import type { AppEnv } from '../env'
import { parseBody } from '../errors'
import { requireAdmin, requireUser } from '../middleware'
import { assertCanSend } from '../rate-limit'
import { assertClaudeBudget, claudeFeature } from '../settings'
import { buildWorkout } from '../workout-builder'

/**
 * "Build with Claude" for staff: describe a workout, get a new one in the library. This route
 * can only create; editing stays in the normal workout editor. The platform admin switches it
 * on or off, picks the model and sets the daily limit; every call is saved with its cost.
 */
export const workoutBuilderRoutes = new Hono<AppEnv>()
  .use(requireUser, requireAdmin)
  /** Is the button shown? Needs the Claude key and the platform admin's switch on. */
  .get('/', async (c) => {
    const f = await claudeFeature(c.var.db, c.env, 'workout_builder')
    return c.json({ available: f.enabled && f.configured && f.limitPerDay > 0 })
  })
  .post('/', async (c) => {
    const { db, user } = c.var
    const f = await claudeFeature(db, c.env, 'workout_builder')
    if (!f.configured)
      throw new HTTPException(503, { message: 'Build with Claude isn’t set up yet.' })
    if (!f.enabled)
      throw new HTTPException(403, { message: 'Build with Claude is turned off at the moment.' })
    // A few builds a minute at most (shares the chat send limit), and the hard daily limit.
    await assertCanSend(c.env.SEND_LIMIT, user.id)
    const { prompt } = await parseBody(c.req.raw, workoutBuildInput)
    // The month's spend ceiling, then claim today's call before asking (a burst can't pass the limit).
    await assertClaudeBudget(db)
    const meter: ClaudeMeter = { model: f.model }
    await claimClaudeCall(db, user.id, 'workout_builder', meter, f.limitPerDay)
    try {
      return c.json(await buildWorkout(db, c.env, user, prompt, meter), 201)
    } finally {
      // A call that never reached Claude (a library problem first) cost nothing: give it back.
      if (meter.outcome || meter.usage || meter.failReason)
        await recordClaudeCall(db, user.id, 'workout_builder', meter)
      else await releaseClaudeCall(db, meter)
    }
  })
