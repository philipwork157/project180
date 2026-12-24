import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import type { PersonActivity } from '@project180/shared'
import { showFixedExercises, showFixedList } from '../library'
import { expectLooksRight, freezeClock, VISUAL_FILE } from '../support'

// Every dashboard page, on a phone and a laptop, light and dark, as the e2e coach with one
// client (Thandi Mokoena) on the E2E program. These tests only look, never change anything.
test.beforeEach(({ page }) => freezeClock(page))

const visual = () =>
  JSON.parse(readFileSync(VISUAL_FILE, 'utf8')) as { clientId: number; programId: number }

async function open(page: Page, path: string) {
  await page.goto(path)
  // The first page after the dev server starts is slow to build.
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 })
}

const PAGES = [
  { name: 'today', path: '/' },
  { name: 'clients', path: '/clients' },
  { name: 'programs', path: '/programs' },
  { name: 'workouts', path: '/workouts' },
  { name: 'exercises', path: '/exercises' },
  { name: 'recipes', path: '/recipes' },
  { name: 'settings', path: '/settings' },
  { name: 'my-training', path: '/my-training' },
]

for (const p of PAGES) {
  test(`${p.name} @visual`, async ({ page }) => {
    // Never the library this computer happens to have.
    if (p.name === 'exercises') await showFixedExercises(page, 60)
    if (p.name === 'workouts' || p.name === 'programs') await showFixedList(page, p.name)
    // Time in the app grows as the tests run: show none.
    if (p.name === 'settings')
      await page.route(/\/activity$/, async (route) => {
        const response = await route.fetch()
        const { activity } = (await response.json()) as { activity: PersonActivity }
        const days = activity.days.map((d) => ({ ...d, seconds: 0 }))
        await route.fulfill({ response, json: { activity: { ...activity, days } } })
      })
    await open(page, p.path)
    await expectLooksRight(page, p.name)
  })
}

test('client page as an owner who only looks @visual', async ({ page }) => {
  const { clientId } = visual()
  // The same client, as if another coach looked after them.
  await page.route(/\/api\/admin\/users$/, async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { users: Array<Record<string, unknown>> }
    const users = body.users.map((u) =>
      u.id === clientId ? { ...u, coachId: 1, coachName: 'Carl Botha' } : u,
    )
    await route.fulfill({ response: res, json: { users } })
  })
  await open(page, `/clients/${clientId}`)
  await expect(page.getByText(/You can look at everything here/)).toBeVisible()
  await expectLooksRight(page, 'client-look-only')
})

for (const tab of ['overview', 'checkins', 'program', 'progress', 'food', 'chat', 'account']) {
  test(`client page: ${tab} @visual`, async ({ page }) => {
    const { clientId } = visual()
    await open(page, `/clients/${clientId}${tab === 'overview' ? '' : `?tab=${tab}`}`)
    await expect(page.getByRole('heading', { level: 1, name: /Thandi Mokoena/ })).toBeVisible()
    await expectLooksRight(page, `client-${tab}`)
  })
}

test('program editor @visual', async ({ page }) => {
  // The editor's title is its big name field, not a heading.
  await page.goto(`/programs/${visual().programId}`)
  await expect(page.getByRole('textbox', { name: 'Program name' })).toHaveValue('E2E Strength Base')
  await expectLooksRight(page, 'program-editor')
})

test('add a person: the first step @visual', async ({ page }) => {
  await open(page, '/clients')
  await page.getByRole('button', { name: 'Add person' }).click()
  const drawer = page.getByRole('dialog', { name: 'Add a person' })
  await expect(drawer.getByText('Step 1 of 4: Who')).toBeVisible()
  await expectLooksRight(page, 'add-person', { fullPage: false })
})

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  for (const p of [
    { name: 'login', path: '/login' },
    { name: 'signup', path: '/signup' },
    { name: 'forgot-password', path: '/forgot' },
  ]) {
    test(`${p.name} @visual`, async ({ page }) => {
      await open(page, p.path)
      await expectLooksRight(page, p.name)
    })
  }
})
