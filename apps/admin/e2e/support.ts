import path from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { todayIn } from '@project180/shared'

export const BASE_URL = 'http://localhost:4181'
/** The phone app's dev server: its sign-in is separate from the dashboard's. */
export const APP_URL = 'http://localhost:4180'

const auth = path.join(import.meta.dirname, '.auth')
/** The e2e coach signed in to the dashboard, saved by global.setup.ts. */
export const COACH_STATE = path.join(auth, 'coach.json')
/** The client the setup adds for the screenshots (fixed name, on the E2E program). */
export const VISUAL_FILE = path.join(auth, 'visual.json')

/**
 * Fails the test when the page is wider than the screen (only chip rows and wide tables inside
 * their card may scroll sideways). Waits for transitions to settle first.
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
 * Fixes the browser's clock at 09:00 today (Johannesburg), so greetings ("Good morning") and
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
