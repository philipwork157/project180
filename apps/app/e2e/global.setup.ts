import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { devices, expect, type Page, test as setup } from '@playwright/test'
import {
  addE2eClient,
  E2E_DOMAIN,
  E2E_PREFIX,
  ensureE2eCoach,
  makeE2eProgram,
  sweepE2eData,
} from '@project180/api/e2e'
import { todayIn } from '@project180/shared'
import { BASE_URL, CLIENT_STATE, RUN_FILE, type Run, VISUAL_STATE } from './support'

// Two clients on a program that starts today, set up the way a coach would: through the API.
// One is for the tests that change things (they log, train, sign out); the other only for the
// screenshots, so those always show a fresh client. Each signs in on a phone for the first time
// and chooses a password.
setup('a coach sets up clients, who sign in and choose a password', async ({ page, browser }) => {
  await ensureE2eCoach()
  // Anything an earlier run left behind.
  await sweepE2eData(BASE_URL)
  const { workout, program } = await makeE2eProgram(BASE_URL)

  // Fixed names and addresses (no timestamps), so the screenshots look the same every run.
  const today = todayIn('Africa/Johannesburg')
  const add = async (name: string, email: string) => {
    const who = { name, email, password: 'temporary-password-1' }
    const id = await addE2eClient(BASE_URL, program.id, who, today)
    return { ...who, id, password: 'my-own-password-1' }
  }
  const client = await add(`${E2E_PREFIX} Client`, `e2e-client@${E2E_DOMAIN}`)
  const visual = await add('Thandi Mokoena', `e2e-visual@${E2E_DOMAIN}`)

  const run: Run = { client, visual, workout, programId: program.id }
  mkdirSync(path.dirname(RUN_FILE), { recursive: true })
  writeFileSync(RUN_FILE, JSON.stringify(run, null, 2))

  await firstSignIn(page, client, CLIENT_STATE)
  await expect(page.getByText(program.name)).toBeVisible()
  // The screenshots' client signs in on a phone of their own.
  const other = await browser.newContext({ ...devices['Pixel 7'] })
  await firstSignIn(await other.newPage(), visual, VISUAL_STATE)
  await other.close()
})

/** First sign-in on the phone with the coach's temporary password, then their own one. */
async function firstSignIn(page: Page, client: Run['client'], statePath: string) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(client.email)
  await page.getByLabel('Password', { exact: true }).fill('temporary-password-1')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page).toHaveURL(/\/choose-password$/)
  await expect(page.getByRole('heading', { name: 'Choose your password' })).toBeVisible()
  await page.getByLabel('New password').fill(client.password)
  await page.getByLabel('Type it again').fill(client.password)
  await page.getByRole('button', { name: 'Save and continue' }).click()

  // In: Today, with the program the coach assigned.
  await expect(page).toHaveURL(`${BASE_URL}/`)
  await page.context().storageState({ path: statePath })
}
