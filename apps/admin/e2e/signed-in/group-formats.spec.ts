import { expect, type Page, test } from '@playwright/test'
import { E2E_PREFIX } from '@project180/api/e2e'

// A coach turns two exercises into an AMRAP, then an EMOM, and the workout keeps it.
const toast = (page: Page) =>
  page.getByRole('region', { name: 'Notifications' }).getByRole('status')

test('builds an AMRAP and an EMOM block', async ({ page }, info) => {
  const stamp = `${Date.now()}-${info.project.name}`
  await page.goto('/workouts/new')
  const search = page.getByRole('searchbox', { name: 'Search or type a new name' })
  for (const name of [`${E2E_PREFIX} Burpee ${stamp}`, `${E2E_PREFIX} Wall Ball ${stamp}`]) {
    await search.fill(name)
    await expect(page.getByRole('button', { name: `Create “${name}”` })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(
      page.getByRole('region', { name: 'Exercises in this workout' }).getByText(name),
    ).toBeVisible()
  }
  await page.getByRole('button', { name: 'Superset with next' }).first().click()

  const type = page.getByRole('combobox', { name: 'Group type' })
  await type.selectOption('amrap')
  await expect(page.getByText('As many rounds as you can in 12:00')).toBeVisible()
  await page.getByRole('combobox', { name: 'Time' }).selectOption('900')
  await expect(page.getByText('As many rounds as you can in 15:00')).toBeVisible()

  await page.getByRole('textbox', { name: 'Workout name' }).fill(`${E2E_PREFIX} Engine ${stamp}`)
  await page.getByRole('button', { name: 'Create workout' }).click()
  await expect(toast(page)).toContainText('Changes saved')
  await expect(page).toHaveURL(/\/workouts\/\d+$/)

  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Group type' })).toHaveValue('amrap')
  await expect(page.getByText('As many rounds as you can in 15:00')).toBeVisible()

  // EMOM: every minute, the next exercise, for 5 rounds by default.
  await page.getByRole('combobox', { name: 'Group type' }).selectOption('emom')
  await expect(page.getByText('Every minute, the next exercise · 5 rounds (10:00)')).toBeVisible()
  await page.getByRole('combobox', { name: 'Every' }).selectOption('90')
  await expect(page.getByText('Every 1:30, the next exercise · 5 rounds (15:00)')).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(toast(page)).toContainText('Changes saved')
})
