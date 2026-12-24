// The goals reminder: at 17:00 in Johannesburg, everyone who has goals or habits on today's
// checklist that aren't all done gets one push ("Have you updated your goals?"). It's on unless
// they turn it off in Profile. The bell shows the same (goalReminderNotification), as every push
// must, because many phones never turn push on.

import { createDb, type Db, habits, habitTicks, stepLogs, users, waterLogs } from '@project180/db'
import { goalReminderText, goalsLeft, type HabitDay, todayIn } from '@project180/shared'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { inChunks } from './batch'
import type { Bindings } from './env'
import { sendPush } from './push'

/** Sends the reminder to everyone it's due for. A fixed number of queries per 80 people. */
export async function sendGoalReminders(env: Bindings, db: Db, now = new Date()) {
  const people = await db
    .select({
      id: users.id,
      timezone: users.timezone,
      waterGoalMl: users.waterGoalMl,
      stepGoal: users.stepGoal,
    })
    .from(users)
    .where(and(eq(users.goalReminders, true), isNull(users.blockedAt)))
  if (people.length === 0) return { due: 0, sent: 0 }
  const ids = people.map((p) => p.id)
  const dayOf = new Map(people.map((p) => [p.id, todayIn(p.timezone, now)]))
  const days = [...new Set(dayOf.values())]
  const size = 80 - days.length

  const list = await inChunks(
    ids,
    (slice) =>
      db
        .select({
          id: habits.id,
          userId: habits.userId,
          kind: habits.kind,
          label: habits.label,
          activityKind: habits.activityKind,
          minutes: habits.minutes,
          days: habits.days,
        })
        .from(habits)
        .where(inArray(habits.userId, slice)),
    size,
  )
  // Only people with something on a checklist are read any further.
  const withHabits = new Set(list.map((h) => h.userId))
  const candidates = people.filter(
    (p) => p.waterGoalMl !== null || p.stepGoal !== null || withHabits.has(p.id),
  )
  const candidateIds = candidates.map((p) => p.id)
  const [water, steps, ticks] = await Promise.all([
    inChunks(
      candidateIds,
      (slice) =>
        db
          .select({
            userId: waterLogs.userId,
            date: waterLogs.date,
            ml: sql<number>`coalesce(sum(${waterLogs.ml}), 0)`,
          })
          .from(waterLogs)
          .where(and(inArray(waterLogs.userId, slice), inArray(waterLogs.date, days)))
          .groupBy(waterLogs.userId, waterLogs.date),
      size,
    ),
    inChunks(
      candidateIds,
      (slice) =>
        db
          .select({ userId: stepLogs.userId, date: stepLogs.date, steps: stepLogs.steps })
          .from(stepLogs)
          .where(and(inArray(stepLogs.userId, slice), inArray(stepLogs.date, days))),
      size,
    ),
    inChunks(
      candidateIds,
      (slice) =>
        db
          .select({ userId: habits.userId, habitId: habitTicks.habitId, date: habitTicks.date })
          .from(habitTicks)
          .innerJoin(habits, eq(habits.id, habitTicks.habitId))
          .where(and(inArray(habits.userId, slice), inArray(habitTicks.date, days))),
      size,
    ),
  ])

  // Looked up by person and day, so a big list stays quick.
  const key = (r: { userId: number; date: string }) => `${r.userId}:${r.date}`
  const waterOf = new Map(water.map((w) => [key(w), Number(w.ml)]))
  const stepsOf = new Map(steps.map((s) => [key(s), s.steps]))
  const habitsOf = new Map<number, HabitDay['habits']>()
  const ticksOf = new Map<string, HabitDay['ticks']>()

  // People by how many goals they have left, so each push says how many ("3 goals…").
  const byLeft = new Map<number, number[]>()
  for (const { userId, ...h } of list) {
    const mine = habitsOf.get(userId) ?? []
    mine.push({ ...h, since: dayOf.get(userId) ?? '', byCoach: false })
    habitsOf.set(userId, mine)
  }
  for (const t of ticks) {
    const mine = ticksOf.get(key(t)) ?? []
    mine.push({ habitId: t.habitId, minutes: null })
    ticksOf.set(key(t), mine)
  }
  for (const p of candidates) {
    const date = dayOf.get(p.id) ?? ''
    const day: HabitDay = {
      date,
      waterGoalMl: p.waterGoalMl,
      waterMl: waterOf.get(`${p.id}:${date}`) ?? 0,
      waterFilled: false,
      stepGoal: p.stepGoal,
      steps: stepsOf.get(`${p.id}:${date}`) ?? null,
      stepsFilled: false,
      habits: habitsOf.get(p.id) ?? [],
      ticks: ticksOf.get(`${p.id}:${date}`) ?? [],
      coachName: null,
      waterGoalLocked: false,
      stepGoalLocked: false,
      reminders: true,
    }
    const left = goalsLeft(day)
    if (left > 0) byLeft.set(left, [...(byLeft.get(left) ?? []), p.id])
  }
  const results = await Promise.all(
    [...byLeft].map(([left, userIds]) =>
      sendPush(env, db, userIds, { ...goalReminderText(left), url: '/', tag: 'goal-reminder' }),
    ),
  )
  const due = [...byLeft.values()].reduce((n, userIds) => n + userIds.length, 0)
  return { due, sent: results.reduce((n, r) => n + r.sent, 0) }
}

export async function runGoalReminders(env: Bindings) {
  return sendGoalReminders(env, createDb(env.DB))
}
