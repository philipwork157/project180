// Daily habits: a short checklist for each day that someone ticks off instead of typing numbers.
// Water and steps come from their daily goals (users.water_goal_ml, users.step_goal) and count as
// done once the logs reach the goal; the rest are habits a coach (or someone on their own) adds:
// an activity ("Cycle 45 min", logged with its calories when ticked) or anything else
// ("8 hours sleep"). A habit is due every day or on chosen weekdays.
import { z } from 'zod'
import {
  ACTIVITY_KIND_LABELS,
  ACTIVITY_KINDS,
  type ActivityKind,
  MAX_ACTIVITY_MINUTES,
  MAX_STEPS,
} from './burn'
import { weekdayIndex } from './dates'
import { formatNumber } from './format'
import { isoDate } from './validators'
import { formatWater, MAX_WATER_LOG_ML } from './water'
import type { AppNotification } from './weigh-in'

/** Water to add for the goal, as drinks no bigger than one log may be: 3 000 ml → [2 000, 1 000]. */
export function waterFill(missingMl: number): number[] {
  const parts: number[] = []
  for (let left = Math.max(0, Math.round(missingMl)); left > 0; left -= MAX_WATER_LOG_ML)
    parts.push(Math.min(left, MAX_WATER_LOG_ML))
  return parts
}

export const HABIT_KINDS = ['activity', 'custom'] as const
export type HabitKind = (typeof HABIT_KINDS)[number]

/** Weekdays as bits, Monday first (Monday = 1 ... Sunday = 64). */
export const EVERY_DAY = 127
export const WEEKDAYS = 31
export const WEEKENDS = 96
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

/** The most habits one person can have (besides water and steps), so the list stays short. */
export const MAX_HABITS = 12
export const MAX_HABIT_LABEL = 60

export const STEP_GOAL_PRESETS = [6000, 8000, 10000, 12000, 15000] as const
export const MIN_STEP_GOAL = 1000
export const MAX_STEP_GOAL = 50000

export interface Habit {
  id: number
  kind: HabitKind
  /** custom: what to do; activity: an optional name of its own. */
  label: string | null
  activityKind: ActivityKind | null
  minutes: number | null
  days: number
  /** The day it was set up (their local day): earlier days don't count as missed. */
  since: string
  /** Someone else (their coach) added it. While they have a coach, only the coach changes it. */
  byCoach: boolean
}

/** One person's habits for a day, with what they've done. */
export interface HabitDay {
  date: string
  waterGoalMl: number | null
  waterMl: number
  /** Some of the day's water came from ticking the goal (so unticking can take it back). */
  waterFilled: boolean
  stepGoal: number | null
  steps: number | null
  /** The day's steps came from ticking the goal. */
  stepsFilled: boolean
  /** Every habit, due that day or not (the list to edit); the checklist keeps the due ones. */
  habits: Habit[]
  /** Habits ticked that day, with the minutes logged for an activity. */
  ticks: Array<{ habitId: number; minutes: number | null }>
  /** Their coach's name (null: on their own). */
  coachName: string | null
  /** Their coach set the water / step goal, so only the coach changes it. */
  waterGoalLocked: boolean
  stepGoalLocked: boolean
  /** The 17:00 reminder when the day's goals aren't all done (Profile). */
  reminders: boolean
}

export type ChecklistKind = 'water' | 'steps' | HabitKind

export interface ChecklistItem {
  key: string
  kind: ChecklistKind
  title: string
  /** A short line under the title: progress so far, or what was logged. */
  detail: string | null
  done: boolean
  /**
   * Can be unticked. Water and steps only when the tick added them: water or steps someone
   * logged themselves are never taken away (they change those on Fuel).
   */
  canUndo: boolean
  habit: Habit | null
}

/** Is a habit due on this day (by its weekdays)? */
export function isDueOn(days: number, date: string): boolean {
  return ((days >> weekdayIndex(date)) & 1) === 1
}

/** 127 → "Every day", 31 → "Weekdays", 21 → "Mon, Wed, Fri". */
export function daysLabel(days: number): string {
  if ((days & EVERY_DAY) === EVERY_DAY) return 'Every day'
  if (days === WEEKDAYS) return 'Weekdays'
  if (days === WEEKENDS) return 'Weekends'
  const picked = WEEKDAY_SHORT.filter((_, i) => ((days >> i) & 1) === 1)
  return picked.length === 0 ? 'No days' : picked.join(', ')
}

export const stepsLabel = (steps: number) => `${formatNumber(steps)} steps`

/** "Cycle 45 min", "Morning ride · 45 min", or a custom habit's own words. */
export function habitTitle(habit: Pick<Habit, 'kind' | 'label' | 'activityKind' | 'minutes'>) {
  if (habit.kind === 'custom') return habit.label ?? 'Habit'
  const what = habit.label || (habit.activityKind ? ACTIVITY_KIND_LABELS[habit.activityKind] : '')
  const minutes = habit.minutes ? `${habit.minutes} min` : ''
  return habit.label ? [what, minutes].filter(Boolean).join(' · ') : `${what} ${minutes}`.trim()
}

/** What's due on the day, in a fixed order: water, steps, then habits as they were added. */
export function habitChecklist(day: HabitDay): ChecklistItem[] {
  const items: ChecklistItem[] = []
  if (day.waterGoalMl !== null) {
    const done = day.waterMl >= day.waterGoalMl
    items.push({
      key: 'water',
      kind: 'water',
      title: `Drink ${formatWater(day.waterGoalMl)} water`,
      detail: day.waterMl > 0 ? `${formatWater(day.waterMl)}${done ? '' : ' so far'}` : null,
      done,
      canUndo: done && day.waterFilled,
      habit: null,
    })
  }
  if (day.stepGoal !== null) {
    const steps = day.steps ?? 0
    const done = steps >= day.stepGoal
    items.push({
      key: 'steps',
      kind: 'steps',
      title: `Walk ${stepsLabel(day.stepGoal)}`,
      detail: steps > 0 ? `${stepsLabel(steps)}${done ? '' : ' so far'}` : null,
      done,
      canUndo: done && day.stepsFilled,
      habit: null,
    })
  }
  const ticks = new Map(day.ticks.map((t) => [t.habitId, t]))
  for (const habit of day.habits) {
    if (!isDueOn(habit.days, day.date)) continue
    const tick = ticks.get(habit.id)
    const logged = tick?.minutes ?? null
    items.push({
      key: `habit-${habit.id}`,
      kind: habit.kind,
      title: habitTitle(habit),
      detail:
        logged !== null && logged !== habit.minutes
          ? `Did ${logged} min`
          : habit.days === EVERY_DAY
            ? null
            : daysLabel(habit.days),
      done: tick !== undefined,
      canUndo: tick !== undefined,
      habit,
    })
  }
  return items
}

/** How many of the day's items are done. */
export function checklistProgress(items: ChecklistItem[]) {
  return { done: items.filter((i) => i.done).length, total: items.length }
}

/** The goals reminder: one push at 17:00 (Johannesburg) when the day's goals aren't all done. */
export const GOAL_REMINDER_HOUR = 17

/** The day's goals and habits not done yet (0 when there are none). */
export function goalsLeft(day: HabitDay): number {
  const { done, total } = checklistProgress(habitChecklist(day))
  return total - done
}

/** The words of the reminder, pushed and in the bell. */
export function goalReminderText(left: number) {
  return {
    title: 'Have you updated your goals?',
    body:
      left === 1
        ? 'One goal is still open today. Tick it off when it’s done.'
        : `${left} goals are still open today. Tick them off when they’re done.`,
  }
}

/**
 * The bell's copy of the goals reminder: from 17:00 on the day, while it's on and something on
 * today's checklist isn't done. It clears itself once everything is ticked off.
 */
export function goalReminderNotification(input: {
  day: HabitDay
  today: string
  hour: number
}): AppNotification | null {
  const { day, today, hour } = input
  if (!day.reminders || day.date !== today || hour < GOAL_REMINDER_HOUR) return null
  const left = goalsLeft(day)
  if (left === 0) return null
  return { id: `goals:${today}`, kind: 'goals', ...goalReminderText(left) }
}

/** A person's habits over a run of days, for their coach. */
export interface HabitWeek {
  from: string
  to: string
  today: string
  waterGoalMl: number | null
  stepGoal: number | null
  habits: Habit[]
  /** Every day from `from` to `to`, oldest first. */
  days: Array<{ date: string; waterMl: number; steps: number | null; ticked: number[] }>
}

/** done; missed (due, not done, day over); open (due today, not done yet); off (not due). */
export type HabitDayStatus = 'done' | 'missed' | 'open' | 'off'

export interface HabitWeekRow {
  key: string
  kind: ChecklistKind
  title: string
  /** Which days it's due, e.g. "Every day" or "Mon, Wed, Fri". */
  schedule: string
  habit: Habit | null
  days: Array<{ date: string; status: HabitDayStatus }>
  /** Days it was due and over (or done today), and how many of them were done. */
  due: number
  done: number
}

function rowFrom(
  base: Omit<HabitWeekRow, 'days' | 'due' | 'done'>,
  week: HabitWeek,
  isDue: (date: string) => boolean,
  isDone: (day: HabitWeek['days'][number]) => boolean,
): HabitWeekRow {
  const days = week.days.map((day) => {
    const status: HabitDayStatus = !isDue(day.date)
      ? 'off'
      : isDone(day)
        ? 'done'
        : day.date >= week.today
          ? 'open'
          : 'missed'
    return { date: day.date, status }
  })
  return {
    ...base,
    days,
    due: days.filter((d) => d.status === 'done' || d.status === 'missed').length,
    done: days.filter((d) => d.status === 'done').length,
  }
}

/** One row per goal or habit, with each day's status: what the coach's card shows. */
export function habitWeekRows(week: HabitWeek): HabitWeekRow[] {
  const rows: HabitWeekRow[] = []
  const { waterGoalMl, stepGoal } = week
  if (waterGoalMl !== null)
    rows.push(
      rowFrom(
        {
          key: 'water',
          kind: 'water',
          title: `Drink ${formatWater(waterGoalMl)} water`,
          schedule: 'Every day',
          habit: null,
        },
        week,
        () => true,
        (d) => d.waterMl >= waterGoalMl,
      ),
    )
  if (stepGoal !== null)
    rows.push(
      rowFrom(
        {
          key: 'steps',
          kind: 'steps',
          title: `Walk ${stepsLabel(stepGoal)}`,
          schedule: 'Every day',
          habit: null,
        },
        week,
        () => true,
        (d) => (d.steps ?? 0) >= stepGoal,
      ),
    )
  for (const habit of week.habits)
    rows.push(
      rowFrom(
        {
          key: `habit-${habit.id}`,
          kind: habit.kind,
          title: habitTitle(habit),
          schedule: daysLabel(habit.days),
          habit,
        },
        week,
        (date) => date >= habit.since && isDueOn(habit.days, date),
        (d) => d.ticked.includes(habit.id),
      ),
    )
  return rows
}

const days = z.number().int().min(1).max(EVERY_DAY).default(EVERY_DAY)
const label = z.string().trim().max(MAX_HABIT_LABEL)

/** A habit to add or change: an activity (logged when ticked) or anything else. */
export const habitInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('activity'),
    activityKind: z.enum(ACTIVITY_KINDS),
    minutes: z.number().int().min(1).max(MAX_ACTIVITY_MINUTES),
    label: label.nullish().transform((v) => v || null),
    days,
  }),
  z.object({ kind: z.literal('custom'), label: label.min(1, 'Say what to do'), days }),
])
export type HabitInput = z.input<typeof habitInput>

/** A daily step goal, rounded to the nearest 100; null clears it. */
export const stepGoalInput = z.object({
  steps: z
    .number()
    .int()
    .min(MIN_STEP_GOAL)
    .max(MAX_STEP_GOAL)
    .transform((n) => Math.round(n / 100) * 100)
    .nullable(),
})

/** Ticking the water goal: tops the day up to the goal. */
export const waterTickInput = z.object({ date: isoDate, clientUuid: z.uuid() })

/** Ticking the step goal: the day's steps become the goal (or `steps`: "did more"). */
export const stepsTickInput = z.object({
  date: isoDate,
  steps: z.number().int().min(1).max(MAX_STEPS).optional(),
})

/** Ticking a habit. An activity habit logs its minutes (or the ones given: "did more"). */
export const habitTickInput = z.object({
  date: isoDate,
  clientUuid: z.uuid(),
  minutes: z.number().int().min(1).max(MAX_ACTIVITY_MINUTES).optional(),
})
