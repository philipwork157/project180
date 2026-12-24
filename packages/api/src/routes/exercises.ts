import {
  type Db,
  type ExerciseRow,
  exerciseAlternatives,
  exerciseHides,
  exercises,
  sessionExercises,
  setLogs,
  users,
  workoutExercises,
  workoutSessions,
  workouts,
} from '@project180/db'
import {
  type Exercise,
  exerciseAlternativesInput,
  exerciseInput,
  exerciseUpdate,
  isPlatformAdmin,
  isStaff,
  type Me,
} from '@project180/shared'
import {
  and,
  asc,
  count,
  countDistinct,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  or,
} from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { coachedUsers } from '../access'
import { insertMany, runAll } from '../batch'
import type { AppEnv, Bindings } from '../env'
import { notFound, parseBody, parseId } from '../errors'
import { assertCanEditExercise, canEditExercise, exerciseScope, visibleTo } from '../library'
import { deletePhotos, savePhotos } from '../media'
import { requireUser } from '../middleware'
import { starterBusinessId } from '../starter'

/** What the person asking may do with each exercise, worked out once per request. */
interface View {
  user: Me
  starterId: number | null
  hidden: Set<number>
}

async function viewFor(db: Db, user: Me, ids?: number[]): Promise<View> {
  const [starterId, hides] = await Promise.all([
    starterBusinessId(db),
    user.businessId === null || ids?.length === 0
      ? []
      : db
          .select({ id: exerciseHides.exerciseId })
          .from(exerciseHides)
          .where(
            and(
              eq(exerciseHides.businessId, user.businessId),
              ids ? inArray(exerciseHides.exerciseId, ids) : undefined,
            ),
          ),
  ])
  return { user, starterId, hidden: new Set(hides.map((h) => h.id)) }
}

function toExercise(r: ExerciseRow, view: View): Exercise {
  const shared = r.businessId !== null && r.businessId === view.starterId
  return {
    id: r.id,
    name: r.name,
    muscleGroup: r.muscleGroup,
    category: r.category,
    equipment: r.equipment,
    trackingType: r.trackingType,
    instructions: r.instructions,
    keywords: r.keywords,
    imageKey: r.imageKey,
    videoUrl: r.videoUrl,
    createdBy: r.createdBy,
    shared,
    hidden: view.hidden.has(r.id),
    canEdit: canEditExercise(view.user, r, view.starterId),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

/** One exercise as the person asking sees it (shared, hidden, canEdit filled in). */
export async function exerciseFor(db: Db, user: Me, row: ExerciseRow) {
  return toExercise(row, await viewFor(db, user, [row.id]))
}

/** The other rows still using an uploaded photo (a Customise copy shares the file). */
async function deleteUnusedPhotos(db: Db, env: Bindings, row: ExerciseRow) {
  if (!row.imageKey?.startsWith('uploads/')) return
  const [other] = await db
    .select({ id: exercises.id })
    .from(exercises)
    .where(and(eq(exercises.imageKey, row.imageKey), ne(exercises.id, row.id)))
    .limit(1)
  if (!other) await deletePhotos(env, row.imageKey)
}

async function findVisible(
  db: Db,
  user: Me,
  id: number,
  archived: boolean | 'any' = false,
): Promise<ExerciseRow> {
  const [row] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, id), visibleTo(exercises, user, archived)))
    .limit(1)
  // A private exercise you can't see answers 404, not 403, so ids reveal nothing.
  if (!row) notFound('Exercise not found')
  return row
}

/**
 * Where an exercise is used, as far as this person may see: their own workouts and their clients'
 * copies, and the sets and past workouts of themselves and the clients they coach. A shared
 * exercise is used by other businesses too; that never shows here (see usedAnywhere).
 */
async function usageOf(db: Db, user: Me, id: number) {
  const theirSessions = db
    .select({ id: workoutSessions.id })
    .from(workoutSessions)
    .where(
      inArray(
        workoutSessions.userId,
        db.select({ id: users.id }).from(users).where(coachedUsers(user)),
      ),
    )
  const [inWorkouts, [logged], [history]] = await Promise.all([
    db
      .selectDistinct({ id: workouts.id, name: workouts.name, archived: workouts.archivedAt })
      .from(workoutExercises)
      .innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
      .where(and(eq(workoutExercises.exerciseId, id), visibleTo(workouts, user, 'any'))),
    db
      .select({ n: count() })
      .from(setLogs)
      .where(and(eq(setLogs.exerciseId, id), inArray(setLogs.sessionId, theirSessions))),
    // In workouts done before (as prescribed, or swapped from), even with nothing logged.
    db
      .select({ n: countDistinct(sessionExercises.sessionId) })
      .from(sessionExercises)
      .where(
        and(
          or(eq(sessionExercises.exerciseId, id), eq(sessionExercises.originalExerciseId, id)),
          inArray(sessionExercises.sessionId, theirSessions),
        ),
      ),
  ])
  return {
    workouts: inWorkouts.map((w) => ({ id: w.id, name: w.name, archived: w.archived !== null })),
    loggedSets: logged?.n ?? 0,
    pastWorkouts: history?.n ?? 0,
  }
}

/** Whether anything at all uses it, in any business (counts only, nothing shown). */
async function usedAnywhere(db: Db, id: number) {
  const [[a], [b], [c]] = await Promise.all([
    db
      .select({ id: workoutExercises.id })
      .from(workoutExercises)
      .where(eq(workoutExercises.exerciseId, id))
      .limit(1),
    db.select({ id: setLogs.id }).from(setLogs).where(eq(setLogs.exerciseId, id)).limit(1),
    db
      .select({ id: sessionExercises.id })
      .from(sessionExercises)
      .where(or(eq(sessionExercises.exerciseId, id), eq(sessionExercises.originalExerciseId, id)))
      .limit(1),
  ])
  return Boolean(a || b || c)
}

async function alternativesOf(db: Db, user: Me, id: number) {
  const rows = await db
    .select({ id: exerciseAlternatives.alternativeId })
    .from(exerciseAlternatives)
    .innerJoin(exercises, eq(exercises.id, exerciseAlternatives.alternativeId))
    .where(
      and(
        eq(exerciseAlternatives.exerciseId, id),
        isNull(exercises.archivedAt),
        exerciseScope(exercises.businessId, user),
      ),
    )
    .orderBy(asc(exerciseAlternatives.position))
  return rows.map((r) => r.id)
}

export const exerciseRoutes = new Hono<AppEnv>()
  // Staff, and the platform admin, who looks after the shared library.
  .use(requireUser, async (c, next) => {
    if (!isStaff(c.var.user.role) && !isPlatformAdmin(c.var.user.role))
      return c.json({ error: 'Admins only' }, 403)
    await next()
  })
  /** The shared library plus this business's own, each marked shared / hidden / canEdit. */
  .get('/', async (c) => {
    const { db, user } = c.var
    const archived = c.req.query('archived') === '1'
    const [rows, view] = await Promise.all([
      db
        .select()
        .from(exercises)
        .where(visibleTo(exercises, user, archived))
        .orderBy(asc(exercises.name)),
      viewFor(db, user),
    ])
    return c.json({ exercises: rows.map((r) => toExercise(r, view)) })
  })
  .get('/:id', async (c) => {
    const row = await findVisible(c.var.db, c.var.user, parseId(c.req.param('id')), 'any')
    return c.json({ exercise: await exerciseFor(c.var.db, c.var.user, row) })
  })
  /** Staff add a private exercise to their business; the platform admin adds a shared one. */
  .post('/', async (c) => {
    const { db, user } = c.var
    const input = await parseBody(c.req.raw, exerciseInput)
    const businessId = isPlatformAdmin(user.role) ? await starterBusinessId(db) : user.businessId
    if (businessId === null)
      throw new HTTPException(409, {
        message: 'Pick the shared library business on the Businesses page first.',
      })
    const [row] = await db
      .insert(exercises)
      .values({ ...input, createdBy: user.id, businessId })
      .returning()
    if (!row) throw new Error('Insert returned no row')
    return c.json({ exercise: await exerciseFor(db, user, row) }, 201)
  })
  .patch('/:id', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('id'))
    const existing = await findVisible(db, user, id, 'any')
    await assertCanEditExercise(db, user, existing)
    const input = await parseBody(c.req.raw, exerciseUpdate)
    if (Object.keys(input).length === 0)
      return c.json({ exercise: await exerciseFor(db, user, existing) })
    const [row] = await db.update(exercises).set(input).where(eq(exercises.id, id)).returning()
    return c.json({ exercise: await exerciseFor(db, user, row ?? existing) })
  })
  /**
   * Customise a shared exercise: the business gets its own private copy (photos, video and
   * suggested swaps come along) to change as it likes, and the shared one is hidden from its
   * lists. Workouts already built keep the shared one.
   */
  .post('/:id/customise', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('id'))
    const source = await findVisible(db, user, id)
    const starterId = await starterBusinessId(db)
    if (
      user.businessId === null ||
      user.businessId === starterId ||
      source.businessId !== starterId
    )
      throw new HTTPException(409, { message: 'Only shared exercises can be customised.' })
    // A double tap: the shared one is hidden and a copy with its name is already here, so answer
    // that one instead of making a second.
    const [already] = await db
      .select(getTableColumns(exercises))
      .from(exercises)
      .innerJoin(
        exerciseHides,
        and(eq(exerciseHides.exerciseId, id), eq(exerciseHides.businessId, user.businessId)),
      )
      .where(
        and(
          eq(exercises.businessId, user.businessId),
          eq(exercises.name, source.name),
          isNull(exercises.archivedAt),
        ),
      )
      .limit(1)
    if (already) return c.json({ exercise: await exerciseFor(db, user, already) })
    const { id: _id, createdAt: _c, updatedAt: _u, ...fields } = source
    const [copy] = await db
      .insert(exercises)
      .values({ ...fields, createdBy: user.id, businessId: user.businessId })
      .returning()
    if (!copy) throw new Error('Insert returned no row')
    // Two taps at the very same moment both get here: the first copy wins.
    const [first] = await db
      .select()
      .from(exercises)
      .where(
        and(
          eq(exercises.businessId, user.businessId),
          eq(exercises.createdBy, user.id),
          eq(exercises.name, source.name),
          isNull(exercises.archivedAt),
          lt(exercises.id, copy.id),
          gt(exercises.createdAt, new Date(Date.now() - 60_000)),
        ),
      )
      .orderBy(asc(exercises.id))
      .limit(1)
    if (first) {
      await db.delete(exercises).where(eq(exercises.id, copy.id))
      return c.json({ exercise: await exerciseFor(db, user, first) })
    }
    const alternatives = await alternativesOf(db, user, id)
    await runAll(db, [
      ...insertMany(
        db,
        exerciseAlternatives,
        alternatives.map((alternativeId, position) => ({
          exerciseId: copy.id,
          alternativeId,
          position,
          createdBy: user.id,
        })),
      ),
      db
        .insert(exerciseHides)
        .values({ businessId: user.businessId, exerciseId: id })
        .onConflictDoNothing(),
    ])
    return c.json({ exercise: await exerciseFor(db, user, copy) }, 201)
  })
  /** Hide a shared exercise from this business's lists and pickers (nothing is deleted). */
  .post('/:id/hide', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('id'))
    const row = await findVisible(db, user, id, 'any')
    if (user.businessId === null || row.businessId === user.businessId)
      throw new HTTPException(409, {
        message: 'Only shared exercises can be hidden. Archive your own instead.',
      })
    await db
      .insert(exerciseHides)
      .values({ businessId: user.businessId, exerciseId: id })
      .onConflictDoNothing()
    return c.json({ exercise: await exerciseFor(db, user, row) })
  })
  .delete('/:id/hide', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('id'))
    const row = await findVisible(db, user, id, 'any')
    if (user.businessId !== null)
      await db
        .delete(exerciseHides)
        .where(and(eq(exerciseHides.businessId, user.businessId), eq(exerciseHides.exerciseId, id)))
    return c.json({ exercise: await exerciseFor(db, user, row) })
  })
  .delete('/:id', async (c) => {
    const id = parseId(c.req.param('id'))
    const existing = await findVisible(c.var.db, c.var.user, id)
    await assertCanEditExercise(c.var.db, c.var.user, existing)
    // Archive, never delete: past workouts still point at it.
    await c.var.db.update(exercises).set({ archivedAt: new Date() }).where(eq(exercises.id, id))
    return c.body(null, 204)
  })
  .get('/:id/usage', async (c) => {
    const id = parseId(c.req.param('id'))
    await findVisible(c.var.db, c.var.user, id, 'any')
    return c.json({ usage: await usageOf(c.var.db, c.var.user, id) })
  })
  /** The coach's suggested swaps for this exercise, in order (archived ones left out). */
  .get('/:id/alternatives', async (c) => {
    const id = parseId(c.req.param('id'))
    await findVisible(c.var.db, c.var.user, id, 'any')
    return c.json({ alternativeIds: await alternativesOf(c.var.db, c.var.user, id) })
  })
  /**
   * Set them. On a business's own exercise any of its coaches can: they're suggestions shared by
   * the whole team. On a shared exercise only whoever may edit it, and only other shared
   * exercises, because every business sees them. Replaces the whole list.
   */
  .put('/:id/alternatives', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('id'))
    const existing = await findVisible(db, user, id, 'any')
    const starterId = await starterBusinessId(db)
    const shared = existing.businessId === starterId
    if (shared) await assertCanEditExercise(db, user, existing)
    const { alternativeIds } = await parseBody(c.req.raw, exerciseAlternativesInput)
    const ids = alternativeIds.filter((a) => a !== id)
    const found = ids.length
      ? await db
          .select({ id: exercises.id, businessId: exercises.businessId })
          .from(exercises)
          .where(and(inArray(exercises.id, ids), visibleTo(exercises, user)))
      : []
    if (found.length !== ids.length) notFound('Exercise not found')
    if (shared && found.some((f) => f.businessId !== starterId))
      throw new HTTPException(400, {
        message: 'A shared exercise can only suggest other shared exercises.',
      })
    await runAll(db, [
      db.delete(exerciseAlternatives).where(eq(exerciseAlternatives.exerciseId, id)),
      ...insertMany(
        db,
        exerciseAlternatives,
        ids.map((alternativeId, position) => ({
          exerciseId: id,
          alternativeId,
          position,
          createdBy: user.id,
        })),
      ),
    ])
    return c.json({ alternativeIds: await alternativesOf(db, user, id) })
  })
  /** Delete for good, only when nothing uses it. */
  .delete('/:id/permanent', async (c) => {
    const id = parseId(c.req.param('id'))
    const existing = await findVisible(c.var.db, c.var.user, id, 'any')
    await assertCanEditExercise(c.var.db, c.var.user, existing)
    const usage = await usageOf(c.var.db, c.var.user, id)
    if (!usage.workouts.length && !usage.loggedSets && !usage.pastWorkouts) {
      if (await usedAnywhere(c.var.db, id))
        throw new HTTPException(409, {
          // Never says who: it may be a colleague's private workout or another business.
          message: 'It’s used in workouts you can’t see. Archive it instead.',
        })
    }
    if (!usage.workouts.length && !usage.loggedSets && usage.pastWorkouts)
      throw new HTTPException(409, { message: 'It’s in past workouts. Archive it instead.' })
    if (usage.workouts.length || usage.loggedSets) {
      const parts = [
        usage.workouts.length
          ? `${usage.workouts.length} workout${usage.workouts.length === 1 ? '' : 's'}`
          : null,
        usage.loggedSets
          ? `${usage.loggedSets} logged set${usage.loggedSets === 1 ? '' : 's'}`
          : null,
      ].filter(Boolean)
      throw new HTTPException(409, {
        message: `It's used in ${parts.join(' and ')}. Archive it instead.`,
      })
    }
    await c.var.db.delete(exercises).where(eq(exercises.id, id))
    await deleteUnusedPhotos(c.var.db, c.env, existing)
    return c.body(null, 204)
  })
  /** Upload the start (and optionally finish) photo; replaces any earlier upload or stock photo. */
  .post('/:id/photos', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('id'))
    const existing = await findVisible(db, user, id, 'any')
    await assertCanEditExercise(db, user, existing)
    const body = await c.req.parseBody()
    const files = [body.start, body.finish].filter(
      (f): f is File => f instanceof File && f.size > 0,
    )
    if (!(body.start instanceof File))
      throw new HTTPException(400, { message: 'Choose a start photo' })
    const imageKey = await savePhotos(c.env, id, files)
    const [row] = await db
      .update(exercises)
      .set({ imageKey })
      .where(eq(exercises.id, id))
      .returning()
    await deleteUnusedPhotos(db, c.env, existing)
    return c.json({ exercise: await exerciseFor(db, user, row ?? existing) })
  })
  /** Remove the photos. `none` (not empty) so the seed never adds a stock photo back. */
  .delete('/:id/photos', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('id'))
    const existing = await findVisible(db, user, id, 'any')
    await assertCanEditExercise(db, user, existing)
    const [row] = await db
      .update(exercises)
      .set({ imageKey: 'none' })
      .where(eq(exercises.id, id))
      .returning()
    await deleteUnusedPhotos(db, c.env, existing)
    return c.json({ exercise: await exerciseFor(db, user, row ?? existing) })
  })
  .post('/:id/restore', async (c) => {
    const id = parseId(c.req.param('id'))
    const existing = await findVisible(c.var.db, c.var.user, id, true)
    await assertCanEditExercise(c.var.db, c.var.user, existing)
    const [row] = await c.var.db
      .update(exercises)
      .set({ archivedAt: null })
      .where(eq(exercises.id, id))
      .returning()
    return c.json({ exercise: await exerciseFor(c.var.db, c.var.user, row ?? existing) })
  })
