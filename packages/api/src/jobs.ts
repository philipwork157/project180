// Which scheduled job a cron tick is for. The times are in apps/app/wrangler.jsonc ("triggers"),
// in UTC. Cloudflare's free plan allows five triggers for the whole account, live and dev
// together, so the jobs on the hour share one trigger and are told apart by the time.

export const HOURLY_CRON = '0 2,15 * * *'
export const FOOD_REMINDER_CRON = '30 17 * * *'

export type ScheduledJob = 'cleanup' | 'goal-reminders' | 'food-reminders'

/** The job to run, or null for a trigger nobody planned (never a guess). */
export function jobFor(cron: string, scheduledTime: number): ScheduledJob | null {
  if (cron === FOOD_REMINDER_CRON) return 'food-reminders'
  if (cron !== HOURLY_CRON) return null
  const hour = new Date(scheduledTime).getUTCHours()
  if (hour === 2) return 'cleanup'
  if (hour === 15) return 'goal-reminders'
  return null
}
