import { expect, type Locator, type Page, test } from '@playwright/test'
import {
  BASE_URL,
  expectLooksRight,
  freezeClock,
  readRun,
  startConditioningWorkout,
  VISUAL_STATE,
} from '../support'

// Every main screen of a client with a fresh program, on a phone and a laptop, light and dark.
// The four screenshot projects share this client, so these tests only look: anything they
// start (a workout) they undo before finishing.
test.use({ storageState: VISUAL_STATE })
test.beforeEach(({ page }) => freezeClock(page))

const TABS = [
  { name: 'today', path: '/' },
  { name: 'calendar', path: '/calendar' },
  { name: 'fuel', path: '/fuel' },
  { name: 'progress', path: '/progress' },
  { name: 'coach-chat', path: '/chat' },
  { name: 'profile', path: '/profile' },
  { name: 'recipes', path: '/recipes' },
  { name: 'notifications', path: '/notifications' },
]

/** A bottom sheet's panel, without the dimmed page behind it. */
const panel = (sheet: Locator) => sheet.locator(':scope > div').last()

async function open(page: Page, path: string) {
  await page.goto(path)
  // The first page after the dev server starts is slow to build.
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 })
}

for (const tab of TABS) {
  test(`${tab.name} @visual`, async ({ page }) => {
    await open(page, tab.path)
    // Fuel's strip is Monday to Sunday: which day is highlighted depends on today.
    const mask =
      tab.name === 'fuel'
        ? [page.locator('ol, ul').filter({ has: page.locator('[data-date]') })]
        : []
    await expectLooksRight(page, tab.name, { mask })
  })
}

test('fuel: the Add food sheet @visual', async ({ page }) => {
  await open(page, '/fuel')
  await page
    .getByRole('region', { name: 'Lunch' })
    .getByRole('button', { name: 'Add to Lunch' })
    .click()
  const sheet = page.getByRole('dialog', { name: 'Add food' })
  await expect(sheet).toBeVisible()
  // Just the sheet: the page behind it may sit at a different scroll each time.
  await expectLooksRight(page, 'fuel-add-food', { target: panel(sheet) })
})

test('today: the weigh-in sheet @visual', async ({ page }) => {
  await open(page, '/')
  await page
    .getByRole('region', { name: 'Weigh-in' })
    .getByRole('button', { name: 'Log my weight' })
    .click()
  const sheet = page.getByRole('dialog', { name: 'Log your weight' })
  await expect(sheet).toBeVisible()
  await expectLooksRight(page, 'today-weigh-in', { target: panel(sheet) })
})

test('the workout screen @visual', async ({ page }) => {
  const run = readRun()
  await open(page, '/')
  await page.getByRole('button', { name: 'Start workout' }).click()
  await expect(page).toHaveURL(/\/workout\/\d+$/)
  const id = page.url().split('/').pop()
  try {
    await expect(page.getByRole('heading', { level: 1, name: run.workout.name })).toBeVisible()
    await expectLooksRight(page, 'workout')
  } finally {
    // Leave the client as it was for the next screenshot project.
    const res = await page.request.post(`/api/sessions/${id}/cancel`, {
      headers: { origin: BASE_URL },
    })
    expect(res.ok(), await res.text()).toBe(true)
  }
})

test('AMRAP and for-time blocks, and the AMRAP timer @visual', async ({ browser }, info) => {
  const w = await startConditioningWorkout(info.project.name)
  const { viewport, colorScheme, deviceScaleFactor, isMobile, hasTouch, userAgent } =
    info.project.use
  const context = await browser.newContext({
    storageState: w.storageState,
    viewport,
    colorScheme,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    userAgent,
  })
  const page = await context.newPage()
  try {
    await freezeClock(page)
    await page.goto(`/workout/${w.sessionId}`)
    await expect(page.getByRole('heading', { level: 1, name: w.name })).toBeVisible()
    // The exercise names carry this project's tag: cover them so all four looks compare alike.
    const names = page.getByText(/^E2E /)
    await expectLooksRight(page, 'workout-conditioning', { mask: [names] })
    await page.getByRole('button', { name: 'Start timer' }).first().click()
    const timer = page.getByRole('dialog', { name: /AMRAP timer$/ })
    // The clock is frozen, so it stays on "Get ready 5".
    await expect(timer.getByText('Get ready')).toBeVisible()
    await expectLooksRight(page, 'workout-amrap-timer', {
      fullPage: false,
      mask: [timer.locator('li').filter({ hasText: 'E2E' }), timer.getByText(/· AMRAP$/)],
    })
  } finally {
    await context.close()
    await w.discard()
  }
})
