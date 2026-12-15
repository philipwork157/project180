import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { expectLooksRight, freezeClock, VISUAL_FILE } from '../support'

// Every dashboard page, on a phone and a laptop, light and dark, as the e2e coach with one
// client (Thandi Mokoena) on the E2E program. These tests only look, never change anything.
test.beforeEach(({ page }) => freezeClock(page))

const visual = () =>
  JSON.parse(readFileSync(VISUAL_FILE, 'utf8')) as { clientId: number; programId: number }

async function open(page: Page, path: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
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
    await open(page, p.path)
    await expectLooksRight(page, p.name)
  })
}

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
