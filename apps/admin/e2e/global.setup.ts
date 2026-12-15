import { writeFileSync } from 'node:fs'
import { expect, test as setup } from '@playwright/test'
import {
  addE2eClient,
  E2E_COACH,
  E2E_DOMAIN,
  ensureE2eCoach,
  makeE2eProgram,
  sweepE2eData,
} from '@project180/api/e2e'
import { todayIn } from '@project180/shared'
import { BASE_URL, COACH_STATE, VISUAL_FILE } from './support'

// The e2e coach (an owner, made with the `admin:create` SQL) signs in to the dashboard once;
// the signed-in tests reuse that sign-in. Then it adds the screenshots' client.
setup('the coach signs in to the dashboard', async ({ page }) => {
  await ensureE2eCoach()
  // Anything a crashed earlier run left behind.
  await sweepE2eData(BASE_URL)

  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email').fill(E2E_COACH.email)
  await page.getByLabel('Password', { exact: true }).fill(E2E_COACH.password)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page).toHaveURL(`${BASE_URL}/`)
  await expect(page.getByRole('heading', { level: 1, name: 'Hi, E2E' })).toBeVisible()
  await page.context().storageState({ path: COACH_STATE })

  // Something to look at in the screenshots: a workout, a program, and a client on it (fixed
  // names, so the pictures match every run).
  const { program } = await makeE2eProgram(BASE_URL)
  const id = await addE2eClient(
    BASE_URL,
    program.id,
    { name: 'Thandi Mokoena', email: `e2e-visual@${E2E_DOMAIN}`, password: 'temporary-password-1' },
    todayIn('Africa/Johannesburg'),
  )
  writeFileSync(VISUAL_FILE, JSON.stringify({ clientId: id, programId: program.id }))
})
