import { expect, request, test } from '@playwright/test'
import { E2E_DOMAIN, E2E_PREFIX } from '@project180/api/e2e'
import { APP_URL, BASE_URL, COACH_STATE } from '../support'

// Blocking: a blocked client can't sign in to the phone app, even with the right password;
// unblocking lets them back in. Their data stays.
test('the coach blocks a client and lets them back in', async ({ page, browser }) => {
  const stamp = Date.now()
  const client = {
    name: `${E2E_PREFIX} Blocked ${stamp}`,
    email: `e2e-blocked-${stamp}@${E2E_DOMAIN}`,
    password: 'temporary-password-1',
  }
  const coach = await request.newContext({
    baseURL: BASE_URL,
    storageState: COACH_STATE,
    extraHTTPHeaders: { origin: BASE_URL },
  })
  const res = await coach.post('/api/admin/users', { data: client })
  expect(res.status(), await res.text()).toBe(201)
  const { user } = (await res.json()) as { user: { id: number } }
  await coach.dispose()

  const phone = await browser.newContext()
  const app = await phone.newPage()
  const signIn = async () => {
    await app.goto(`${APP_URL}/login`)
    await app.getByLabel('Email').fill(client.email)
    await app.getByLabel('Password', { exact: true }).fill(client.password)
    await app.getByRole('button', { name: 'Sign in' }).click()
  }

  await page.goto(`/clients/${user.id}?tab=account`)
  await page.getByRole('button', { name: `Block ${client.name}` }).click()
  const confirm = page.getByRole('alertdialog', { name: `Block ${client.name}?` })
  await confirm.getByRole('button', { name: 'Block', exact: true }).click()
  await expect(page.getByRole('button', { name: `Unblock ${client.name}` })).toBeVisible()

  await signIn()
  await expect(app.getByRole('alert')).toBeVisible()
  await expect(app).toHaveURL(/\/login$/)

  await page.getByRole('button', { name: `Unblock ${client.name}` }).click()
  await page
    .getByRole('alertdialog', { name: `Let ${client.name} back in?` })
    .getByRole('button', { name: 'Unblock', exact: true })
    .click()
  await expect(page.getByRole('button', { name: `Block ${client.name}` })).toBeVisible()

  // In again: straight to choosing their own password.
  await signIn()
  await expect(app).toHaveURL(/\/choose-password$/)
  await phone.close()
})
