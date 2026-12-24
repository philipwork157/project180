import { readFileSync } from 'node:fs'
import path from 'node:path'
import { type APIRequestContext, expect, type Locator, type Page, request } from '@playwright/test'
import { E2E_COACH } from '@project180/api/e2e'
import { todayIn } from '@project180/shared'

export const BASE_URL = 'http://localhost:4180'

const auth = path.join(import.meta.dirname, '.auth')
/** The signed-in client (cookies and the phone's local storage), saved by global.setup.ts. */
export const CLIENT_STATE = path.join(auth, 'client.json')
/** A second client, untouched by the other tests, for the screenshots (visual/). */
export const VISUAL_STATE = path.join(auth, 'visual.json')
/** What the setup made this run, for the tests and for global.teardown.ts. */
export const RUN_FILE = path.join(auth, 'run.json')

export interface Run {
  client: { id: number; name: string; email: string; password: string }
  visual: { id: number; name: string; email: string; password: string }
  workout: { id: number; name: string; exercises: string[] }
  programId: number
}

export function readRun(): Run {
  return JSON.parse(readFileSync(RUN_FILE, 'utf8')) as Run
}

/** An API client signed in as the e2e coach, as the phone app's Worker sees it. */
export async function coachApi(): Promise<APIRequestContext> {
  // The API refuses cross-site writes, so say where we come from, as the browser does.
  const ctx = await request.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { origin: BASE_URL },
  })
  const res = await ctx.post('/api/auth/sign-in/email', {
    data: { email: E2E_COACH.email, password: E2E_COACH.password },
  })
  expect(res.status(), await res.text()).toBe(200)
  return ctx
}

/**
 * Fails the test when the page is wider than the screen (only chip rows may scroll sideways).
 * Waits for screen transitions to settle: a screen sliding in is briefly wider.
 */
export async function expectNoSidewaysScroll(page: Page) {
  await expect
    .poll(
      // Runs in the page (as text: this file is type-checked without the browser's types).
      () =>
        page.evaluate<number>(
          'document.documentElement.scrollWidth - document.documentElement.clientWidth',
        ),
      { message: 'the page scrolls sideways' },
    )
    .toBeLessThanOrEqual(0)
}

/**
 * Fixes the phone's clock at 09:00 today (Johannesburg), so greetings ("Good morning") and
 * timers look the same whenever the screenshots run. Today stays today, so the server agrees.
 */
export async function freezeClock(page: Page) {
  await page.clock.setFixedTime(new Date(`${todayIn('Africa/Johannesburg')}T09:00:00+02:00`))
}

/**
 * Compares the page (or one part of it) with its saved screenshot in e2e/visual/__screenshots__.
 * Waits for fonts and the network, freezes animations and the caret, and covers anything that
 * changes by itself (dates, "x minutes ago") so only real design changes show up.
 * A whole page is shot by making the window as tall as the page, so the tab bar and other fixed
 * bars sit at the bottom where a person sees them, not across the middle.
 * Save new screenshots with `bun run e2e:visual:update` after a change you meant.
 */
export async function expectLooksRight(
  page: Page,
  name: string,
  options: { mask?: Locator[]; fullPage?: boolean; target?: Locator } = {},
) {
  // Settle loading data, but don't wait forever on a screen that keeps a request open.
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {})
  await page.evaluate('document.fonts.ready')
  await page.evaluate(SAME_DATES)
  const shot = {
    animations: 'disabled' as const,
    caret: 'hide' as const,
    // Only what's inside the part being shot: a mask is painted on top of everything, so a
    // date behind an open sheet would otherwise show through it.
    mask: [...volatile(options.target ?? page), ...(options.mask ?? [])],
    maskColor: '#ff00ff',
  }
  if (options.target) {
    await expect(options.target).toHaveScreenshot(`${name}.png`, shot)
    return
  }
  const size = page.viewportSize()
  const height = await page.evaluate<number>('document.documentElement.scrollHeight')
  const grow = (options.fullPage ?? true) && size && height > size.height
  if (grow) await page.setViewportSize({ width: size.width, height })
  try {
    await expect(page).toHaveScreenshot(`${name}.png`, shot)
  } finally {
    if (grow) await page.setViewportSize(size)
  }
}

/**
 * Runs in the page: writes every date as the same one (Monday 22 December), so the masks over
 * them are equally wide whatever day the screenshots run.
 */
const SAME_DATES = `(() => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.parentElement?.closest('[data-date]') && /^\\d{1,2}$/.test(node.data.trim())
      ? '22'
      : node.data
          .replace(/\\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\\b/g, 'Monday')
          .replace(/\\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\\b/g, 'Mon')
          .replace(/\\b\\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December)\\b/g, '22 December')
          .replace(/\\b\\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\\b/g, '22 Dec')
    if (text !== node.data) node.data = text
  }
})()`

/** Things that change with the date: day numbers (marked data-date), day and month names. */
function volatile(page: Page | Locator): Locator[] {
  const day = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\b/
  const month = /\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/
  return [
    page.locator('time, [data-date]'),
    page.getByText(day),
    page.getByText(month),
    page.getByText(/\b(ago|just now)\b/),
  ]
}

/**
 * Whether the local API asks for Cloudflare's "are you a person" check (real Turnstile keys in
 * apps/app/.dev.vars and .env.development). Sign-up and "forgot password" can't be automated
 * then, and their screens show the check.
 */
export async function turnstileOn(api: APIRequestContext): Promise<boolean> {
  const res = await api.post('/api/account/forgot', {
    headers: { origin: BASE_URL },
    data: { email: 'e2e-nobody@project180.test' },
  })
  return !res.ok()
}

/**
 * A conditioning workout the e2e coach starts on their own phone (staff may train in the app):
 * an AMRAP of two exercises (1-minute cap) and a 2-round for-time pair. Returns the browser
 * sign-in to open it with, and `discard` to cancel the session afterwards (the teardown deletes
 * the E2E exercises and workout, and the session with them).
 */
export async function startConditioningWorkout(tag: string) {
  const api = await coachApi()
  const post = async <T>(url: string, data: unknown): Promise<T> => {
    const res = await api.post(`/api${url}`, { data })
    expect(res.status(), await res.text()).toBeLessThan(300)
    return (await res.json()) as T
  }
  // Only one workout in progress at a time: cancel one an earlier, failed run left behind.
  const active = await api.get('/api/me/plan')
  const plan = (await active.json()) as { activeSession?: { id: number } | null }
  if (plan.activeSession) await api.post(`/api/sessions/${plan.activeSession.id}/cancel`)
  const names = ['Burpees', 'Wall Balls', 'Thrusters', 'Pull-ups'].map((n) => `E2E ${n} ${tag}`)
  const ids: number[] = []
  for (const name of names) {
    const { exercise } = await post<{ exercise: { id: number } }>('/exercises', {
      name,
      muscleGroup: 'full_body',
      trackingType: 'reps',
    })
    ids.push(exercise.id)
  }
  const [a = 0, b = 0, c = 0, d = 0] = ids
  const name = `E2E Conditioning ${tag}`
  const { workout } = await post<{ workout: { id: number } }>('/workouts', {
    name,
    exercises: [
      { exerciseId: a, targetSets: 3, targetRepsMin: 10, supersetGroup: 1 },
      { exerciseId: b, targetSets: 3, targetRepsMin: 15, supersetGroup: 1 },
      { exerciseId: c, targetSets: 2, targetRepsMin: 21, supersetGroup: 2 },
      { exerciseId: d, targetSets: 2, targetRepsMin: 21, supersetGroup: 2 },
    ],
    groups: [
      { groupNumber: 1, kind: 'amrap', rounds: 3, workSeconds: 60, restSeconds: null },
      { groupNumber: 2, kind: 'for_time', rounds: 2, workSeconds: 600, restSeconds: null },
    ],
  })
  const { session } = await post<{ session: { id: number } }>('/sessions', {
    clientUuid: crypto.randomUUID(),
    workoutId: workout.id,
  })
  return {
    name,
    exercises: names,
    sessionId: session.id,
    storageState: await api.storageState(),
    discard: async () => {
      await api.post(`/api/sessions/${session.id}/cancel`)
      await api.dispose()
    },
  }
}
