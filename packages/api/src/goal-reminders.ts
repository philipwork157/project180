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

  // People by how many goals they have left, so each push says how many ("3 goals…").
  const byLeft = new Map<number, number[]>()
  for (const p of candidates) {
    const date = dayOf.get(p.id) ?? ''
    const day: HabitDay = {
      date,
      waterGoalMl: p.waterGoalMl,
      waterMl: Number(water.find((w) => w.userId === p.id && w.date === date)?.ml ?? 0),
      waterFilled: false,
      stepGoal: p.stepGoal,
      steps: steps.find((s) => s.userId === p.id && s.date === date)?.steps ?? null,
      stepsFilled: false,
      habits: list
        .filter((h) => h.userId === p.id)
        .map(({ userId: _, ...h }) => ({ ...h, since: date, byCoach: false })),
      ticks: ticks
        .filter((t) => t.userId === p.id && t.date === date)
        .map((t) => ({ habitId: t.habitId, minutes: null })),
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
