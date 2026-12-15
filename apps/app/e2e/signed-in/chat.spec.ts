import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { coachApi, readRun } from '../support'

// The client and their coach talk in the Coach tab; the coach's side runs through the API here
// (apps/admin/e2e covers the dashboard).
test('the client messages their coach and sees the reply', async ({ page }) => {
  const { client } = readRun()
  await page.goto('/chat')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  const composer = page.getByRole('textbox', { name: 'Message E2E' })
  await composer.fill('Can I swap squats for lunges today?')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(composer).toHaveValue('')
  await expect(page.getByText('Can I swap squats for lunges today?')).toBeVisible()

  const coach = await coachApi()
  const res = await coach.post(`/api/admin/chat/${client.id}`, {
    data: { clientUuid: randomUUID(), body: 'Yes, 3 sets of 10 each leg.' },
  })
  expect(res.status(), await res.text()).toBe(201)
  await coach.dispose()

  await page.reload()
  await expect(page.getByText('Can I swap squats for lunges today?')).toBeVisible()
  await expect(page.getByText('Yes, 3 sets of 10 each leg.')).toBeVisible()
})
