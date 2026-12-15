// Daily habits: what a coach (or someone on their own) asks for every day or on set days, ticked
// off in the app ("Cycle 45 min", "8 hours sleep"). Water and steps are not habits here: their
// goals are users.water_goal_ml and users.step_goal, and "done" is worked out from the logs.
import { ACTIVITY_KINDS, HABIT_KINDS } from '@project180/shared'
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { users } from './auth'
import { createdAt, id } from './columns'
import { activityLogs } from './nutrition'

/** One habit someone should do. An activity habit logs that activity when ticked. */
export const habits = sqliteTable(
  'habits',
  {
    id: id(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: HABIT_KINDS }).notNull(),
    // custom: what to do ("8 hours sleep"); activity: an optional name of its own.
    label: text('label'),
    // activity only: which activity and for how long.
    activityKind: text('activity_kind', { enum: ACTIVITY_KINDS }),
    minutes: integer('minutes'),
    // The days it's due, one bit per weekday (Monday = 1 ... Sunday = 64); 127 = every day.
    days: integer('days').notNull().default(127),
    // Who set it up (a coach, or the person themselves). Kept if that account goes.
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('habits_user_idx').on(t.userId), index('habits_created_by_idx').on(t.createdBy)],
)

/**
 * A habit done on a day (their local day). Ticking an activity habit also logs the activity
 * (activity_log_id), so its calories count; removing that activity on Fuel removes the tick.
 */
export const habitTicks = sqliteTable(
  'habit_ticks',
  {
    id: id(),
    habitId: integer('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    activityLogId: integer('activity_log_id').references(() => activityLogs.id, {
      onDelete: 'cascade',
    }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('habit_ticks_habit_date_uq').on(t.habitId, t.date),
    index('habit_ticks_activity_log_idx').on(t.activityLogId),
  ],
)
