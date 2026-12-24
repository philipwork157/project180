import {
  type Bindings,
  createApp,
  jobFor,
  recordError,
  runDailyCleanup,
  runFoodReminders,
  runGoalReminders,
  type ScheduledJob,
} from '@project180/api'

const app = createApp()

const JOBS: Record<ScheduledJob, (env: Bindings) => Promise<unknown>> = {
  cleanup: runDailyCleanup,
  'goal-reminders': runGoalReminders,
  'food-reminders': runFoodReminders,
}

// One Worker: /api/* goes to Hono (see run_worker_first in wrangler.jsonc);
// everything else is the built React app, served as static assets.
// Scheduled jobs (triggers.crons in wrangler.jsonc, told apart by `jobFor`), only in this Worker
// (the admin Worker shares the same database): at 02:00 UTC clear expired sign-ins and close
// forgotten workouts; at 15:00 UTC (17:00 in Johannesburg) remind people whose goals for today
// aren't all done; at 17:30 UTC (19:30) remind people who turned it on to log their food.
export default {
  fetch: app.fetch,
  async scheduled(controller, env, ctx) {
    const job = jobFor(controller.cron, controller.scheduledTime)
    if (!job) {
      ctx.waitUntil(recordError(env, 'cron', 'unknown job', `No job for "${controller.cron}"`))
      return
    }
    ctx.waitUntil(
      JOBS[job](env)
        .then((done) => console.log(`[${job}]`, JSON.stringify(done)))
        .catch((err) => recordError(env, 'cron', job.replace('-', ' '), String(err))),
    )
  },
} satisfies ExportedHandler<Bindings>
