import { expect, test } from '@playwright/test'
import { expectLooksRight, freezeClock, turnstileOn } from '../support'

// What someone sees before signing in. Runs on a phone and a laptop, light and dark.
test.use({ storageState: { cookies: [], origins: [] } })
test.beforeEach(({ page }) => freezeClock(page))

const SCREENS = [
  { name: 'login', path: '/login' },
  { name: 'signup', path: '/signup' },
  { name: 'forgot-password', path: '/forgot' },
  { name: 'terms', path: '/terms' },
  { name: 'privacy', path: '/privacy' },
]

for (const screen of SCREENS) {
  test(`${screen.name} @visual`, async ({ page, request }) => {
    // The saved sign-up and forgot-password screens show Cloudflare's check, as set up locally.
    if (screen.name === 'signup' || screen.name === 'forgot-password')
      test.skip(!(await turnstileOn(request)), 'Saved with Turnstile on; it is off locally')
    await page.goto(screen.path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await expectLooksRight(page, screen.name)
  })
}

test('login with a wrong password @visual', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill('nobody@project180.test')
  await page.getByLabel('Password', { exact: true }).fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expectLooksRight(page, 'login-error')
})
