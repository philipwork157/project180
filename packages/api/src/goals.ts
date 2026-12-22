// Daily water and step goals (users.water_goal_ml, users.step_goal). A goal the person's coach set
// is the coach's: while they have that coach, only staff change it. A goal they set themselves, or
// one left by a coach they no longer have, is theirs to change.
import { type Db, users } from '@project180/db'
import { eq } from 'drizzle-orm'
import { forbidden } from './errors'

export type GoalKind = 'water' | 'steps'

/** Which goals the person can't change themselves (their coach set them). */
export async function goalLocks(db: Db, userId: number) {
  const [row] = await db
    .select({
      coachId: users.coachId,
      water: users.waterGoalByCoach,
      steps: users.stepGoalByCoach,
    })
    .from(users)
    .where(eq(users.id, userId))
  const coached = (row?.coachId ?? null) !== null
  return { water: coached && (row?.water ?? false), steps: coached && (row?.steps ?? false) }
}

/**
 * Saves a goal (null clears it). `byCoach`: staff set it for someone else, which locks it for
 * them. Someone changing their own goal is refused while their coach's goal stands.
 */
export async function saveGoal(
  db: Db,
  userId: number,
  kind: GoalKind,
  value: number | null,
  byCoach: boolean,
) {
  if (!byCoach && (await goalLocks(db, userId))[kind])
    forbidden(`Your coach set your ${kind === 'water' ? 'water' : 'step'} goal.`)
  const locked = byCoach && value !== null
  await db
    .update(users)
    .set(
      kind === 'water'
        ? { waterGoalMl: value, waterGoalByCoach: locked }
        : { stepGoal: value, stepGoalByCoach: locked },
    )
    .where(eq(users.id, userId))
}
