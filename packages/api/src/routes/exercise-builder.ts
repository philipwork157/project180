import { exerciseBuildInput } from '@project180/shared'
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
import { buildExercises } from '../exercise-builder'
import { requireAdmin, requireUser } from '../middleware'
import { assertCanSend } from '../rate-limit'
import { assertClaudeBudget, claudeFeature } from '../settings'

/**
 * "Build with Claude" for exercises (staff only): describe exercises, get new private ones in
 * the business's library. This route can only create; editing stays in the exercise drawer. Its
 * own switch, model and daily limit are set by the platform admin; every call is saved with its
 * cost.
 */
export const exerciseBuilderRoutes = new Hono<AppEnv>()
  .use(requireUser, requireAdmin)
  /** Is the button shown? */
  .get('/', async (c) => {
    const f = await claudeFeature(c.var.db, c.env, 'exercise_builder')
    return c.json({ available: f.enabled && f.configured && f.limitPerDay > 0 })
  })
  .post('/', async (c) => {
    const { db, user } = c.var
    const f = await claudeFeature(db, c.env, 'exercise_builder')
    if (!f.configured)
      throw new HTTPException(503, { message: 'Build with Claude isn’t set up yet.' })
    if (!f.enabled)
      throw new HTTPException(403, {
        message: 'Building exercises with Claude is turned off at the moment.',
      })
    await assertCanSend(c.env.SEND_LIMIT, user.id)
    const { prompt } = await parseBody(c.req.raw, exerciseBuildInput)
    // The month's spend ceiling, then claim today's call before asking (a burst can't pass the limit).
    await assertClaudeBudget(db)
    const meter: ClaudeMeter = { model: f.model }
    await claimClaudeCall(db, user.id, 'exercise_builder', meter, f.limitPerDay)
    try {
      return c.json(await buildExercises(db, c.env, user, prompt, meter), 201)
    } finally {
      // A call that never reached Claude (a library problem first) cost nothing: give it back.
      if (meter.outcome || meter.usage || meter.failReason)
        await recordClaudeCall(db, user.id, 'exercise_builder', meter)
      else await releaseClaudeCall(db, meter)
    }
  })
