import { describe, expect, it } from 'vitest'
import {
  daysLabel,
  EVERY_DAY,
  goalReminderNotification,
  goalsLeft,
  type Habit,
  type HabitDay,
  habitChecklist,
  habitInput,
  habitTitle,
  habitWeekRows,
  isDueOn,
  stepGoalInput,
  WEEKDAYS,
  WEEKENDS,
  waterFill,
} from './habits'

// 2026-12-07 is a Monday.
const MONDAY = '2026-12-07'
const SATURDAY = '2026-12-12'

const cycle: Habit = {
  id: 1,
  kind: 'activity',
  label: null,
  activityKind: 'cycle',
  minutes: 45,
  days: 0b0010101, // Mon, Wed, Fri
  since: '2026-12-01',
  byCoach: true,
}
const sleep: Habit = {
  id: 2,
  kind: 'custom',
  label: '8 hours sleep',
  activityKind: null,
  minutes: null,
  days: EVERY_DAY,
  since: '2026-12-01',
  byCoach: true,
}

const day = (over: Partial<HabitDay> = {}): HabitDay => ({
  date: MONDAY,
  waterGoalMl: 3000,
  waterMl: 0,
  waterFilled: false,
  stepGoal: 10000,
  steps: null,
  stepsFilled: false,
  habits: [cycle, sleep],
  ticks: [],
  coachName: 'Coach Anna',
  waterGoalLocked: true,
  stepGoalLocked: true,
  reminders: true,
  ...over,
})

describe('habit days', () => {
  it('knows which weekdays a habit is due', () => {
    expect(isDueOn(cycle.days, MONDAY)).toBe(true)
    expect(isDueOn(cycle.days, '2026-12-08')).toBe(false)
    expect(isDueOn(WEEKENDS, SATURDAY)).toBe(true)
    expect(isDueOn(WEEKDAYS, SATURDAY)).toBe(false)
  })

  it('names the days plainly', () => {
    expect(daysLabel(EVERY_DAY)).toBe('Every day')
    expect(daysLabel(WEEKDAYS)).toBe('Weekdays')
    expect(daysLabel(WEEKENDS)).toBe('Weekends')
    expect(daysLabel(cycle.days)).toBe('Mon, Wed, Fri')
  })

  it('titles activities by what and how long', () => {
    expect(habitTitle(cycle)).toBe('Cycle 45 min')
    expect(habitTitle({ ...cycle, label: 'Morning ride' })).toBe('Morning ride · 45 min')
    expect(habitTitle(sleep)).toBe('8 hours sleep')
  })
})

describe('habitChecklist', () => {
  it('lists water and steps first, then the habits due that day', () => {
    const items = habitChecklist(day())
    expect(items.map((i) => i.key)).toEqual(['water', 'steps', 'habit-1', 'habit-2'])
    expect(items.every((i) => !i.done)).toBe(true)
    // Tuesday: no cycling.
    expect(habitChecklist(day({ date: '2026-12-08' })).map((i) => i.key)).toEqual([
      'water',
      'steps',
      'habit-2',
    ])
  })

  it('counts water and steps done once the logs reach the goal', () => {
    const [water, steps] = habitChecklist(day({ waterMl: 2500, steps: 10400 }))
    expect(water).toMatchObject({ done: false, detail: '2.5 L so far' })
    expect(steps).toMatchObject({ done: true })
    expect(habitChecklist(day({ waterMl: 3000 }))[0]?.done).toBe(true)
  })

  it('only lets a tick take back the water or steps it added', () => {
    const logged = habitChecklist(day({ waterMl: 3000, steps: 12000 }))
    expect(logged.slice(0, 2).map((i) => [i.done, i.canUndo])).toEqual([
      [true, false],
      [true, false],
    ])
    const ticked = habitChecklist(
      day({ waterMl: 3000, waterFilled: true, steps: 10000, stepsFilled: true }),
    )
    expect(ticked.slice(0, 2).every((i) => i.canUndo)).toBe(true)
    // Filled, but they've since removed some: not done, nothing to take back from the tick.
    expect(habitChecklist(day({ waterMl: 2000, waterFilled: true }))[0]?.canUndo).toBe(false)
  })

  it('splits the water to add into drinks one log may hold', () => {
    expect(waterFill(3000)).toEqual([2000, 1000])
    expect(waterFill(1500)).toEqual([1500])
    expect(waterFill(0)).toEqual([])
    expect(waterFill(-200)).toEqual([])
  })

  it('leaves out goals that aren’t set', () => {
    const items = habitChecklist(day({ waterGoalMl: null, stepGoal: null }))
    expect(items.map((i) => i.kind)).toEqual(['activity', 'custom'])
  })

  it('marks ticked habits done and shows extra minutes', () => {
    const items = habitChecklist(
      day({
        ticks: [
          { habitId: 1, minutes: 60 },
          { habitId: 2, minutes: null },
        ],
      }),
    )
    expect(items[2]).toMatchObject({ done: true, detail: 'Did 60 min' })
    expect(items[3]).toMatchObject({ done: true, detail: null })
  })
})

describe('goals reminder', () => {
  const all = {
    ticks: [
      { habitId: 1, minutes: 45 },
      { habitId: 2, minutes: null },
    ],
  }
  it('counts what’s still open today', () => {
    expect(goalsLeft(day())).toBe(4)
    expect(goalsLeft(day({ waterMl: 3200, steps: 10000, ...all }))).toBe(0)
    expect(goalsLeft(day({ waterGoalMl: null, stepGoal: null, habits: [] }))).toBe(0)
  })

  it('shows in the bell from 17:00 until everything is done', () => {
    const at = (hour: number, over: Partial<HabitDay> = {}) =>
      goalReminderNotification({ day: day(over), today: MONDAY, hour })
    expect(at(17)).toMatchObject({ id: `goals:${MONDAY}`, kind: 'goals' })
    expect(at(17)?.body).toContain('4 goals')
    expect(at(16)).toBeNull()
    expect(at(18, { reminders: false })).toBeNull()
    expect(at(18, { waterMl: 3000, steps: 12000, ...all })).toBeNull()
    expect(at(18, { waterMl: 3000, steps: 12000, ticks: all.ticks.slice(0, 1) })?.body).toContain(
      'One goal',
    )
    expect(goalReminderNotification({ day: day(), today: '2026-12-08', hour: 20 })).toBeNull()
  })
})

describe('habitWeekRows', () => {
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = `2026-12-${String(7 + i).padStart(2, '0')}`
    return { date, waterMl: i < 3 ? 3000 : 1000, steps: i === 0 ? 12000 : null, ticked: [] }
  })

  it('gives each goal and habit a status per day, with today still open', () => {
    const rows = habitWeekRows({
      from: MONDAY,
      to: '2026-12-13',
      today: '2026-12-11', // Friday
      waterGoalMl: 3000,
      stepGoal: 10000,
      habits: [cycle],
      days: days.map((d) => (d.date === MONDAY ? { ...d, ticked: [1] } : d)),
    })
    const [water, steps, ride] = rows
    expect(water?.days.map((d) => d.status)).toEqual([
      'done',
      'done',
      'done',
      'missed',
      'open',
      'open',
      'open',
    ])
    expect(water).toMatchObject({ due: 4, done: 3 })
    expect(steps).toMatchObject({ due: 4, done: 1 })
    // Mon done, Wed missed, Fri still open; the other days aren't due.
    expect(ride?.days.map((d) => d.status)).toEqual([
      'done',
      'off',
      'missed',
      'off',
      'open',
      'off',
      'off',
    ])
    expect(ride).toMatchObject({ due: 2, done: 1, schedule: 'Mon, Wed, Fri' })
  })

  it('doesn’t count days before a habit was set up as missed', () => {
    const [row] = habitWeekRows({
      from: MONDAY,
      to: '2026-12-13',
      today: '2026-12-13',
      waterGoalMl: null,
      stepGoal: null,
      habits: [{ ...sleep, since: '2026-12-10' }],
      days,
    })
    expect(row?.days.slice(0, 3).every((d) => d.status === 'off')).toBe(true)
    expect(row?.due).toBe(3)
  })
})

describe('validation', () => {
  it('needs words for a custom habit and minutes for an activity', () => {
    expect(habitInput.safeParse({ kind: 'custom', label: '  ' }).success).toBe(false)
    expect(habitInput.safeParse({ kind: 'activity', activityKind: 'cycle' }).success).toBe(false)
    const ok = habitInput.parse({ kind: 'activity', activityKind: 'cycle', minutes: 45, label: '' })
    expect(ok).toMatchObject({ label: null, days: EVERY_DAY })
    expect(habitInput.safeParse({ kind: 'custom', label: 'Stretch', days: 0 }).success).toBe(false)
  })

  it('rounds step goals and refuses silly ones', () => {
    expect(stepGoalInput.parse({ steps: 10049 }).steps).toBe(10000)
    expect(stepGoalInput.parse({ steps: null }).steps).toBe(null)
    expect(stepGoalInput.safeParse({ steps: 50 }).success).toBe(false)
  })
})
