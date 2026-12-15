import { expect, type Page, test } from '@playwright/test'
import { E2E_DOMAIN } from '@project180/api/e2e'
import { turnstileOn } from '../support'

// Someone new, on their own (no coach): signs up, confirms their email, forgets their password
// and resets it, gets through the welcome, then deletes their account. On a local site the
// "check your email" screens show the link itself, so no inbox is needed.
test.use({ storageState: { cookies: [], origins: [] } })
test.describe.configure({ mode: 'serial' })

// With a real Turnstile site key in apps/app/.env.development, sign-up and "forgot password"
// wait for Cloudflare's check, which an automated browser must not get around. To run these,
// use Cloudflare's test keys locally (always pass): VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
// and TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA in apps/app/.dev.vars, or no keys.
test.beforeAll(async ({ request }) => {
  test.skip(
    await turnstileOn(request),
    'Turnstile is on locally with real keys (see the note above)',
  )
})

const person = {
  name: 'Lerato Dlamini',
  email: `e2e-signup-${Date.now()}@${E2E_DOMAIN}`,
  password: 'first-password-1',
  newPassword: 'second-password-2',
}

async function signIn(page: Page, password: string) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(person.email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('signs up and can’t sign in until the email is confirmed', async ({ page }) => {
  await page.goto('/login')
  await page.getByRole('link', { name: /create an account|sign up/i }).click()
  await expect(page).toHaveURL(/\/signup$/)

  await page.getByLabel('Your name').fill(person.name)
  await page.getByLabel('Email').fill(person.email)
  await page.getByLabel('Password', { exact: true }).fill(person.password)
  await page.getByLabel('Type it again').fill(person.password)
  // The terms tick is required.
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toContainText('terms')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Check your email')).toBeVisible()
  const link = await page
    .getByRole('link', { name: 'Test site: open the link' })
    .getAttribute('href')

  // Not confirmed yet: sign-in says so.
  await signIn(page, person.password)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)

  await page.goto(link ?? '')
  await expect(page.getByText('Your email is confirmed. Sign in to get started.')).toBeVisible()
})

test('forgets the password and chooses a new one from the link', async ({ page }) => {
  await page.goto('/login')
  await page.getByRole('link', { name: /forgot/i }).click()
  await expect(page).toHaveURL(/\/forgot$/)
  await page.getByLabel('Email').fill(person.email)
  await page.getByRole('button', { name: /send/i }).click()
  await expect(page.getByText('Check your email')).toBeVisible()
  const link = await page
    .getByRole('link', { name: 'Test site: open the link' })
    .getAttribute('href')

  await page.goto(link ?? '')
  await expect(page.getByText('Choose a new password')).toBeVisible()
  await page.getByLabel('New password').fill(person.newPassword)
  await page.getByLabel('Type it again').fill(person.newPassword)
  await page.getByRole('button', { name: /save|choose|set/i }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()

  // The old password no longer works; the new one does.
  await signIn(page, person.password)
  await expect(page.getByRole('alert')).toBeVisible()
  await signIn(page, person.newPassword)
  await expect(page).not.toHaveURL(/\/login$/)
})

test('skips the welcome, sees their own Today, then deletes the account', async ({ page }) => {
  await signIn(page, person.newPassword)
  // Only people who sign up themselves get the welcome wizard.
  await expect(page).toHaveURL(/\/welcome$/)
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: /Lerato/ })).toBeVisible()
  // On their own: no Coach tab.
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.getByRole('link', { name: 'Coach' })).toHaveCount(0)

  await nav.getByRole('link', { name: 'Profile' }).click()
  await page.getByRole('button', { name: 'Delete my account' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account for good?' })
  await confirm.getByLabel('Your password').fill(person.newPassword)
  await confirm.getByRole('button', { name: 'Delete everything' }).click()
  await expect(page).toHaveURL(/\/login$/)

  await signIn(page, person.newPassword)
  await expect(page.getByRole('alert')).toBeVisible()
})
