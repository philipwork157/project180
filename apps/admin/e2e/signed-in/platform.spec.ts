import { expect, test } from '@playwright/test'
import { E2E_PLATFORM } from '@project180/api/e2e'
import { expectNoSidewaysScroll } from '../support'

// The developer's own pages. The platform admin signs in fresh (not as the e2e coach) and sees
// only the Platform pages; a coach can't reach them.
const PAGES = [
  { link: 'Overview', path: '/platform' },
  { link: 'Businesses', path: '/platform/businesses' },
  { link: 'Sign-ins', path: '/platform/sign-ins' },
  { link: 'Who did what', path: '/platform/activity' },
  { link: 'Claude', path: '/platform/claude' },
  { link: 'System', path: '/platform/system' },
]

test.describe('as the platform admin', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('every Platform page opens from the menu and fits the screen', async ({
    page,
    isMobile,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/login')
    await page.getByLabel('Email').fill(E2E_PLATFORM.email)
    await page.getByLabel('Password', { exact: true }).fill(E2E_PLATFORM.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/platform$/)

    for (const p of PAGES) {
      if (isMobile) await page.getByRole('button', { name: 'Open menu' }).click()
      await page
        .getByRole('navigation', { name: 'Dashboard' })
        .getByRole('link', { name: p.link, exact: true })
        .last()
        .click()
      await expect(page).toHaveURL(new RegExp(`${p.path}$`))
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await expectNoSidewaysScroll(page)
    }

    // No gym pages for the platform admin: they go back to Platform.
    await page.goto('/clients')
    await expect(page).toHaveURL(/\/platform$/)
    expect((await page.request.get('/api/admin/users')).status()).toBeGreaterThanOrEqual(400)
    expect(errors).toEqual([])
  })
})

test.describe('Claude monthly spend limit', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('the platform admin sets a monthly limit and takes it off again', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill(E2E_PLATFORM.email)
    await page.getByLabel('Password', { exact: true }).fill(E2E_PLATFORM.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/platform$/)
    await page.goto('/platform/claude')
    const card = page.getByRole('region', { name: 'Monthly spend limit' })
    await expect(card).toBeVisible()
    const limit = card.getByLabel('Limit in US dollars')
    await limit.fill('50')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Claude pauses at $50 a month')).toBeVisible()
    await expect(card.getByText(/of \$50\.00 this month/)).toBeVisible()
    await limit.fill('0')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('No monthly limit on Claude')).toBeVisible()
    await expectNoSidewaysScroll(page)
  })
})

test('a coach can’t open the Platform pages', async ({ page }) => {
  await page.goto('/platform')
  await expect(page).toHaveURL(/\/$/)
  expect((await page.request.get('/api/platform/sign-ins')).status()).toBe(404)
})
