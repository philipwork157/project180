// Daily habits. meHabitRoutes is mounted inside meRoutes (/me/habits) and adminHabitRoutes inside
// adminUserRoutes (/admin/users/:id/habits…), so each runs behind its parent's sign-in checks.
// A coach's habits and goals are theirs: the client ticks them off but can't change them. Anyone
// can add habits of their own next to them. Water and steps aren't stored here: their goals live
// on users (goals.ts), "done" comes from the logs.
import {
  activityLogs,
  type Db,
  habits,
  habitTicks,
  stepLogs,
  users,
  waterLogs,
} from '@project180/db'
import {
  activityKcal,
  addDays,
  type Habit,
  type HabitDay,
  type HabitWeek,
  habitInput,
  habitTickInput,
  isoDate,
  MAX_HABITS,
  stepGoalInput,
  stepsTickInput,
  todayIn,
  waterFill,
  waterTickInput,
} from '@project180/shared'
import { and, asc, count, eq, gte, lte, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { coachedPerson } from '../access'
import { weightOn } from '../burn'
import type { AppEnv } from '../env'
import { conflict, forbidden, notFound, parseBody, parseId, parseQuery } from '../errors'
import { saveGoal } from '../goals'

/** The coach's card shows the last week. */
const WEEK_DAYS = 7

type Who = { id: number; timezone: string }

const dayQuery = z.object({ date: isoDate.optional() })

const habitColumns = {
  id: habits.id,
  kind: habits.kind,
  label: habits.label,
  activityKind: habits.activityKind,
  minutes: habits.minutes,
  days: habits.days,
  createdBy: habits.createdBy,
  createdAt: habits.createdAt,
}

async function loadHabits(db: Db, who: Who): Promise<Habit[]> {
  const rows = await db
    .select(habitColumns)
    .from(habits)
    .where(eq(habits.userId, who.id))
    .orderBy(asc(habits.id))
  return rows.map(({ createdAt, createdBy, ...h }) => ({
    ...h,
    since: todayIn(who.timezone, createdAt),
    byCoach: createdBy !== who.id,
  }))
}

/** One person's habits for a day: goals, what they logged and what they ticked. */
export async function loadHabitDay(db: Db, who: Who, date: string): Promise<HabitDay> {
  const coach = alias(users, 'habit_coach')
  const [[account], [water], [steps], list, ticks] = await Promise.all([
    db
      .select({
        waterGoalMl: users.waterGoalMl,
        waterGoalByCoach: users.waterGoalByCoach,
        stepGoal: users.stepGoal,
        stepGoalByCoach: users.stepGoalByCoach,
        reminders: users.goalReminders,
        coachId: users.coachId,
        coachName: coach.name,
      })
      .from(users)
      .leftJoin(coach, eq(coach.id, users.coachId))
      .where(eq(users.id, who.id)),
    db
      .select({
        ml: sql<number>`coalesce(sum(${waterLogs.ml}), 0)`,
        filled: sql<number>`coalesce(max(${waterLogs.habitFill}), 0)`,
      })
      .from(waterLogs)
      .where(and(eq(waterLogs.userId, who.id), eq(waterLogs.date, date))),
    db
      .select({ steps: stepLogs.steps, filled: stepLogs.habitFill })
      .from(stepLogs)
      .where(and(eq(stepLogs.userId, who.id), eq(stepLogs.date, date))),
    loadHabits(db, who),
    db
      .select({ habitId: habitTicks.habitId, minutes: activityLogs.minutes })
      .from(habitTicks)
      .innerJoin(habits, eq(habits.id, habitTicks.habitId))
      .leftJoin(activityLogs, eq(activityLogs.id, habitTicks.activityLogId))
      .where(and(eq(habits.userId, who.id), eq(habitTicks.date, date))),
  ])
  const coached = (account?.coachId ?? null) !== null
  return {
    date,
    waterGoalMl: account?.waterGoalMl ?? null,
    waterMl: Number(water?.ml ?? 0),
    waterFilled: Number(water?.filled ?? 0) === 1,
    stepGoal: account?.stepGoal ?? null,
    steps: steps?.steps ?? null,
    stepsFilled: steps?.filled ?? false,
    habits: list,
    ticks: ticks.map((t) => ({ habitId: t.habitId, minutes: t.minutes ?? null })),
    coachName: coached ? (account?.coachName ?? null) : null,
    waterGoalLocked: coached && (account?.waterGoalByCoach ?? false),
    stepGoalLocked: coached && (account?.stepGoalByCoach ?? false),
    reminders: account?.reminders ?? true,
  }
}

/** The last week of someone's habits, for their coach. A fixed number of queries. */
export async function loadHabitWeek(db: Db, who: Who): Promise<HabitWeek> {
  const today = todayIn(who.timezone)
  const from = addDays(today, -(WEEK_DAYS - 1))
  const [[account], water, steps, list, ticks] = await Promise.all([
    db
      .select({ waterGoalMl: users.waterGoalMl, stepGoal: users.stepGoal })
      .from(users)
      .where(eq(users.id, who.id)),
    db
      .select({ date: waterLogs.date, ml: sql<number>`coalesce(sum(${waterLogs.ml}), 0)` })
      .from(waterLogs)
      .where(
        and(eq(waterLogs.userId, who.id), gte(waterLogs.date, from), lte(waterLogs.date, today)),
      )
      .groupBy(waterLogs.date),
    db
      .select({ date: stepLogs.date, steps: stepLogs.steps })
      .from(stepLogs)
      .where(and(eq(stepLogs.userId, who.id), gte(stepLogs.date, from), lte(stepLogs.date, today))),
    loadHabits(db, who),
    db
      .select({ habitId: habitTicks.habitId, date: habitTicks.date })
      .from(habitTicks)
      .innerJoin(habits, eq(habits.id, habitTicks.habitId))
      .where(
        and(eq(habits.userId, who.id), gte(habitTicks.date, from), lte(habitTicks.date, today)),
      ),
  ])
  const waterBy = new Map(water.map((w) => [w.date, Number(w.ml)]))
  const stepsBy = new Map(steps.map((s) => [s.date, s.steps]))
  return {
    from,
    to: today,
    today,
    waterGoalMl: account?.waterGoalMl ?? null,
    stepGoal: account?.stepGoal ?? null,
    habits: list,
    days: Array.from({ length: WEEK_DAYS }, (_, i) => {
      const date = addDays(from, i)
      return {
        date,
        waterMl: waterBy.get(date) ?? 0,
        steps: stepsBy.get(date) ?? null,
        ticked: ticks.filter((t) => t.date === date).map((t) => t.habitId),
      }
    }),
  }
}

type HabitValues = z.output<typeof habitInput>

const valuesFor = (input: HabitValues) =>
  input.kind === 'activity'
    ? {
        kind: input.kind,
        label: input.label,
        activityKind: input.activityKind,
        minutes: input.minutes,
        days: input.days,
      }
    : {
        kind: input.kind,
        label: input.label,
        activityKind: null,
        minutes: null,
        days: input.days,
      }

async function addHabit(db: Db, userId: number, createdBy: number, input: HabitValues) {
  const [row] = await db.select({ n: count() }).from(habits).where(eq(habits.userId, userId))
  if ((row?.n ?? 0) >= MAX_HABITS) conflict(`Keep it to ${MAX_HABITS} habits. Remove one first.`)
  await db.insert(habits).values({ userId, createdBy, ...valuesFor(input) })
}

async function changeHabit(db: Db, userId: number, habitId: number, input: HabitValues) {
  const [row] = await db
    .update(habits)
    .set(valuesFor(input))
    .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
    .returning({ id: habits.id })
  if (!row) notFound('Habit not found')
}

/** Removes a habit and its ticks. Activities it logged stay on the food log (they happened). */
async function removeHabit(db: Db, userId: number, habitId: number) {
  const [row] = await db
    .delete(habits)
    .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
    .returning({ id: habits.id })
  if (!row) notFound('Habit not found')
}

/** A habit their coach added stays as the coach set it (they can still tick it off, of course). */
async function assertOwnHabit(db: Db, userId: number, habitId: number) {
  const [row] = await db
    .select({ createdBy: habits.createdBy, coachId: users.coachId })
    .from(habits)
    .innerJoin(users, eq(users.id, habits.userId))
    .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
  if (!row) notFound('Habit not found')
  if (row.coachId !== null && row.createdBy !== userId) forbidden('Your coach set this habit.')
}

function notInFuture(date: string, timezone: string) {
  if (date > todayIn(timezone))
    throw new HTTPException(400, { message: 'That day hasn’t happened yet.' })
}

async function ownHabit(db: Db, userId: number, habitId: number) {
  const [habit] = await db
    .select({
      id: habits.id,
      kind: habits.kind,
      activityKind: habits.activityKind,
      minutes: habits.minutes,
    })
    .from(habits)
    .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
  if (!habit) notFound('Habit not found')
  return habit
}

/** The signed-in person's own habits. Only ever their own rows (c.var.user.id). */
export const meHabitRoutes = new Hono<AppEnv>()
  /** One day's checklist (today when no ?date) and the whole list. */
  .get('/', async (c) => {
    const { db, user } = c.var
    const { date } = parseQuery(dayQuery, { date: c.req.query('date') })
    return c.json({ day: await loadHabitDay(db, user, date ?? todayIn(user.timezone)) })
  })
  .post('/', async (c) => {
    const { db, user } = c.var
    await addHabit(db, user.id, user.id, await parseBody(c.req.raw, habitInput))
    return c.json({ day: await loadHabitDay(db, user, todayIn(user.timezone)) }, 201)
  })
  /** Your own daily step goal (null clears it); refused while your coach's goal stands. */
  .put('/step-goal', async (c) => {
    const { db, user } = c.var
    const { steps } = await parseBody(c.req.raw, stepGoalInput)
    await saveGoal(db, user.id, 'steps', steps, false)
    return c.json({ steps })
  })
  /** The 17:00 reminder when today's goals aren't all done: on or off (Profile). */
  .put('/reminders', async (c) => {
    const { db, user } = c.var
    const { on } = await parseBody(c.req.raw, z.object({ on: z.boolean() }))
    await db.update(users).set({ goalReminders: on }).where(eq(users.id, user.id))
    return c.json({ on })
  })
  /**
   * Ticked the water goal: tops the day up to it, as drinks marked as from the tick (no bigger
   * than one log may be). A retry with the same clientUuid adds nothing.
   */
  .post('/water/tick', async (c) => {
    const { db, user } = c.var
    const input = await parseBody(c.req.raw, waterTickInput)
    notInFuture(input.date, user.timezone)
    const [used] = await db
      .select({ userId: waterLogs.userId })
      .from(waterLogs)
      .where(eq(waterLogs.clientUuid, input.clientUuid))
    if (used && used.userId !== user.id) conflict('Water id in use')
    if (!used) {
      const day = await loadHabitDay(db, user, input.date)
      if (day.waterGoalMl === null) conflict('There’s no water goal to tick off.')
      const rows = waterFill(day.waterGoalMl - day.waterMl).map((ml, i) => ({
        clientUuid: i === 0 ? input.clientUuid : `${input.clientUuid}:${i}`,
        userId: user.id,
        date: input.date,
        ml,
        habitFill: true,
      }))
      if (rows.length > 0) await db.insert(waterLogs).values(rows).onConflictDoNothing()
    }
    return c.json({ day: await loadHabitDay(db, user, input.date) }, 201)
  })
  /** Not done after all: takes back only the water the tick added. */
  .delete('/water/tick', async (c) => {
    const { db, user } = c.var
    const { date } = parseQuery(z.object({ date: isoDate }), { date: c.req.query('date') })
    await db
      .delete(waterLogs)
      .where(
        and(eq(waterLogs.userId, user.id), eq(waterLogs.date, date), eq(waterLogs.habitFill, true)),
      )
    return c.json({ day: await loadHabitDay(db, user, date) })
  })
  /** Ticked the step goal (or typed steps on the checklist): remembers the steps before it. */
  .post('/steps/tick', async (c) => {
    const { db, user } = c.var
    const input = await parseBody(c.req.raw, stepsTickInput)
    notInFuture(input.date, user.timezone)
    const [[account], [row]] = await Promise.all([
      db.select({ stepGoal: users.stepGoal }).from(users).where(eq(users.id, user.id)),
      db
        .select({
          steps: stepLogs.steps,
          filled: stepLogs.habitFill,
          before: stepLogs.stepsBefore,
        })
        .from(stepLogs)
        .where(and(eq(stepLogs.userId, user.id), eq(stepLogs.date, input.date))),
    ])
    const steps = input.steps ?? account?.stepGoal ?? null
    if (steps === null) conflict('There’s no step goal to tick off.')
    const stepsBefore = row ? (row.filled ? row.before : row.steps) : null
    await db
      .insert(stepLogs)
      .values({ userId: user.id, date: input.date, steps, habitFill: true, stepsBefore })
      .onConflictDoUpdate({
        target: [stepLogs.userId, stepLogs.date],
        set: { steps, habitFill: true, stepsBefore, updatedAt: new Date() },
      })
    return c.json({ day: await loadHabitDay(db, user, input.date) }, 201)
  })
  /** Not done after all: the steps go back to what they were before the tick. */
  .delete('/steps/tick', async (c) => {
    const { db, user } = c.var
    const { date } = parseQuery(z.object({ date: isoDate }), { date: c.req.query('date') })
    const mine = and(eq(stepLogs.userId, user.id), eq(stepLogs.date, date))
    const [row] = await db
      .select({ filled: stepLogs.habitFill, before: stepLogs.stepsBefore })
      .from(stepLogs)
      .where(mine)
    if (row?.filled) {
      if (!row.before) await db.delete(stepLogs).where(mine)
      else
        await db
          .update(stepLogs)
          .set({ steps: row.before, habitFill: false, stepsBefore: null })
          .where(mine)
    }
    return c.json({ day: await loadHabitDay(db, user, date) })
  })
  .put('/:habitId', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('habitId'))
    await assertOwnHabit(db, user.id, id)
    await changeHabit(db, user.id, id, await parseBody(c.req.raw, habitInput))
    return c.json({ day: await loadHabitDay(db, user, todayIn(user.timezone)) })
  })
  .delete('/:habitId', async (c) => {
    const { db, user } = c.var
    const id = parseId(c.req.param('habitId'))
    await assertOwnHabit(db, user.id, id)
    await removeHabit(db, user.id, id)
    return c.json({ day: await loadHabitDay(db, user, todayIn(user.timezone)) })
  })
  /**
   * Did it. An activity habit logs the activity with its calories (from their weight), so it
   * counts on Fuel like one added by hand; `minutes` changes what was logged ("did more").
   * A retry with the same clientUuid changes nothing.
   */
  .post('/:habitId/tick', async (c) => {
    const { db, user } = c.var
    const habit = await ownHabit(db, user.id, parseId(c.req.param('habitId')))
    const input = await parseBody(c.req.raw, habitTickInput)
    notInFuture(input.date, user.timezone)
    const [tick] = await db
      .select({ id: habitTicks.id, activityLogId: habitTicks.activityLogId })
      .from(habitTicks)
      .where(and(eq(habitTicks.habitId, habit.id), eq(habitTicks.date, input.date)))

    if (habit.kind === 'custom' || !habit.activityKind) {
      if (!tick) await db.insert(habitTicks).values({ habitId: habit.id, date: input.date })
      return c.json({ day: await loadHabitDay(db, user, input.date) }, 201)
    }

    const [used] = await db
      .select({ userId: activityLogs.userId })
      .from(activityLogs)
      .where(eq(activityLogs.clientUuid, input.clientUuid))
    if (used && used.userId !== user.id) conflict('That activity id is taken.')
    if (used) return c.json({ day: await loadHabitDay(db, user, input.date) }, 201)

    const minutes = input.minutes ?? habit.minutes ?? 30
    const kg = (await weightOn(db, user.id, input.date))(input.date)
    // No weigh-in yet: tick it anyway; there's just nothing to work calories out from.
    const [log] =
      kg === null
        ? []
        : await db
            .insert(activityLogs)
            .values({
              clientUuid: input.clientUuid,
              userId: user.id,
              date: input.date,
              kind: habit.activityKind,
              minutes,
              kcal: activityKcal(habit.activityKind, minutes, kg),
            })
            .returning({ id: activityLogs.id })
    await db
      .insert(habitTicks)
      .values({ habitId: habit.id, date: input.date, activityLogId: log?.id ?? null })
      .onConflictDoUpdate({
        target: [habitTicks.habitId, habitTicks.date],
        set: { activityLogId: log?.id ?? null },
      })
    // "Did more": the earlier log for this tick is replaced, never counted twice.
    if (tick?.activityLogId && tick.activityLogId !== log?.id)
      await db.delete(activityLogs).where(eq(activityLogs.id, tick.activityLogId))
    return c.json({ day: await loadHabitDay(db, user, input.date) }, 201)
  })
  /** Not done after all: removes the tick and the activity it logged. */
  .delete('/:habitId/tick', async (c) => {
    const { db, user } = c.var
    const habit = await ownHabit(db, user.id, parseId(c.req.param('habitId')))
    const { date } = parseQuery(z.object({ date: isoDate }), { date: c.req.query('date') })
    const [tick] = await db
      .select({ id: habitTicks.id, activityLogId: habitTicks.activityLogId })
      .from(habitTicks)
      .where(and(eq(habitTicks.habitId, habit.id), eq(habitTicks.date, date)))
    if (tick) {
      await db.delete(habitTicks).where(eq(habitTicks.id, tick.id))
      if (tick.activityLogId)
        await db
          .delete(activityLogs)
          .where(and(eq(activityLogs.id, tick.activityLogId), eq(activityLogs.userId, user.id)))
    }
    return c.json({ day: await loadHabitDay(db, user, date) })
  })

/** A client's habits and goals, for their coach and (to look) the owners of their
 * business; 404 for anyone else, and staff's own stays theirs. */
export const adminHabitRoutes = new Hono<AppEnv>()
  .get('/:id/habits', async (c) => {
    const { db } = c.var
    const person = await coachedPerson(db, c.var.user, parseId(c.req.param('id')))
    return c.json({ week: await loadHabitWeek(db, person) })
  })
  .post('/:id/habits', async (c) => {
    const { db, user } = c.var
    const person = await coachedPerson(db, user, parseId(c.req.param('id')), { change: true })
    await addHabit(db, person.id, user.id, await parseBody(c.req.raw, habitInput))
    return c.json({ week: await loadHabitWeek(db, person) }, 201)
  })
  .put('/:id/habits/step-goal', async (c) => {
    const { db } = c.var
    const person = await coachedPerson(db, c.var.user, parseId(c.req.param('id')), { change: true })
    const { steps } = await parseBody(c.req.raw, stepGoalInput)
    await saveGoal(db, person.id, 'steps', steps, person.id !== c.var.user.id)
    return c.json({ week: await loadHabitWeek(db, person) })
  })
  .put('/:id/habits/:habitId', async (c) => {
    const { db } = c.var
    const person = await coachedPerson(db, c.var.user, parseId(c.req.param('id')), { change: true })
    const id = parseId(c.req.param('habitId'))
    await changeHabit(db, person.id, id, await parseBody(c.req.raw, habitInput))
    return c.json({ week: await loadHabitWeek(db, person) })
  })
  .delete('/:id/habits/:habitId', async (c) => {
    const { db } = c.var
    const person = await coachedPerson(db, c.var.user, parseId(c.req.param('id')), { change: true })
    await removeHabit(db, person.id, parseId(c.req.param('habitId')))
    return c.json({ week: await loadHabitWeek(db, person) })
  })
