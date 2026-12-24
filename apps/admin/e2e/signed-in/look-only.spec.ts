import { expect, request, test } from '@playwright/test'
import { E2E_DOMAIN, E2E_PREFIX } from '@project180/api/e2e'
import { showFixedExercises } from '../library'
import { BASE_URL, COACH_STATE, expectNoSidewaysScroll } from '../support'

// An owner opens a client another coach looks after: everything shows, nothing can be changed.
// A coach's own page shows their account, never their training or food.
test('an owner looks at another coach’s client without changing anything', async ({ page }) => {
  const stamp = Date.now()
  const api = await request.newContext({
    baseURL: BASE_URL,
    storageState: COACH_STATE,
    extraHTTPHeaders: { origin: BASE_URL },
  })
  const add = async (name: string, extra: object) => {
    const res = await api.post('/api/admin/users', {
      data: {
        name: `${E2E_PREFIX} ${name} ${stamp}`,
        email: `e2e-${name.toLowerCase()}-${stamp}@${E2E_DOMAIN}`,
        password: 'temporary-password-1',
        ...extra,
      },
    })
    expect(res.status(), await res.text()).toBe(201)
    return ((await res.json()) as { user: { id: number } }).user.id
  }
  const coachId = await add('Carl', { role: 'coach' })
  const clientId = await add('Mia', { coachId })
  try {
    for (const size of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(size)
      await page.goto(`/clients/${clientId}`)
      await expect(page.getByText(/You can look at everything here/)).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Daily habits' })).toBeVisible()
      await expect(page.getByRole('button', { name: /Assign/ })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Add habit' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Set goal' })).toHaveCount(0)
      await expectNoSidewaysScroll(page)

      await page.getByRole('link', { name: 'Food', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Daily targets' })).toBeVisible()
      await expect(page.getByRole('button', { name: /Set targets|Set goal|Change/ })).toHaveCount(0)

      await page.getByRole('link', { name: 'Check-ins' }).click()
      await expect(page.getByText('No check-in set')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Set a check-in' })).toHaveCount(0)

      // Their account is still the owner's to manage.
      await page.getByRole('link', { name: 'Profile & access' }).click()
      await expect(page.getByRole('button', { name: /^Block / })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0)

      await page.goto(`/clients/${coachId}?tab=food`)
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Carl')
      const tabs = page.getByRole('navigation', { name: /pages$/ }).getByRole('link')
      await expect(tabs).toHaveText(['Overview', 'Profile & access'])
    }
  } finally {
    await api.delete(`/api/admin/users/${clientId}`)
    await api.delete(`/api/admin/users/${coachId}`)
    await api.dispose()
  }
})

test('a long exercise list comes in pages', async ({ page }) => {
  await showFixedExercises(page, 120)
  await page.goto('/exercises')
  await expect(page.getByText('Library move 001')).toBeVisible()
  await expect(page.getByText('Library move 051')).toHaveCount(0)
  const pager = page.getByRole('navigation', { name: 'Pages of exercises' })
  await expect(pager.getByText('1–50 of 120 exercises')).toBeVisible()
  await pager.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Library move 051')).toBeVisible()
  // A search looks through all of them and starts at the first page.
  await page.getByPlaceholder('Search exercises').fill('move 119')
  await expect(page.getByText('Library move 119')).toBeVisible()
  await expect(pager).toHaveCount(0)
})
