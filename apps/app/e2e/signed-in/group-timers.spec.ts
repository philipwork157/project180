import { expect, test } from '@playwright/test'
import { expectNoSidewaysScroll, startConditioningWorkout } from '../support'

// AMRAP and for-time blocks: the workout screen explains each one and runs its timer; the
// rounds done are ticked as sets and the score is offered as the workout's note.
for (const size of [
  { name: 'phone', width: 375, height: 812 },
  { name: 'laptop', width: 1440, height: 900 },
]) {
  test(`AMRAP and for-time timers log the rounds (${size.name})`, async ({ browser }) => {
    test.setTimeout(60_000)
    const w = await startConditioningWorkout(size.name)
    const context = await browser.newContext({
      storageState: w.storageState,
      viewport: { width: size.width, height: size.height },
    })
    const page = await context.newPage()
    try {
      await page.goto(`/workout/${w.sessionId}`)
      await expect(page.getByRole('heading', { level: 1, name: w.name })).toBeVisible()
      await expect(page.getByText('As many rounds as you can in 1:00')).toBeVisible()
      await expect(page.getByText('2 rounds as fast as you can · cap 10:00')).toBeVisible()
      await expectNoSidewaysScroll(page)

      const timers = page.getByRole('button', { name: 'Start timer' })
      await expect(timers).toHaveCount(2)

      // AMRAP: four rounds, one more than the three planned sets, then stop.
      await timers.first().click()
      const amrap = page.getByRole('dialog', { name: /AMRAP timer$/ })
      await expect(amrap.getByText('As many rounds as you can in 1:00')).toBeVisible()
      const roundDone = amrap.getByRole('button', { name: 'Round done' })
      await expect(roundDone).toBeEnabled({ timeout: 8_000 })
      for (let i = 0; i < 4; i++) await roundDone.click()
      await expect(amrap.getByText('4 rounds')).toBeVisible()
      await amrap.getByRole('button', { name: 'Stop the timer' }).click()
      await expect(amrap).toBeHidden()
      await expect(page.getByText('AMRAP 1:00: 4 rounds')).toBeVisible()
      // Three planned sets plus one extra round: four ticked sets for each exercise.
      const first = page
        .getByRole('main')
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: w.exercises[0] }) })
        .last()
      await expect(first.getByRole('button', { name: 'Undo set 4' })).toBeVisible()

      // The score is kept on the phone: closing and opening the app doesn't lose it.
      await page.reload()
      await expect(page.getByText('AMRAP 1:00: 4 rounds')).toBeVisible()

      // For time: two rounds finishes it with the time.
      await timers.last().click()
      const forTime = page.getByRole('dialog', { name: /For time timer$/ })
      const done = forTime.getByRole('button', { name: 'Round done' })
      await expect(done).toBeEnabled({ timeout: 8_000 })
      await done.click()
      await done.click()
      await expect(forTime.getByText(/^0:\d\d for 2 rounds$/)).toBeVisible()
      await forTime.getByRole('button', { name: 'Logged. Back to the workout' }).click()
      await expect(page.getByText(/^For time: 0:\d\d \(2 rounds\)$/)).toBeVisible()

      // The scores are offered as the workout's note.
      await page.getByRole('button', { name: 'Finish workout' }).last().click()
      const finish = page.getByRole('dialog', { name: 'Finish workout' })
      await expect(finish.getByRole('textbox')).toHaveValue(/AMRAP 1:00: 4 rounds\nFor time: /)
    } finally {
      await context.close()
      await w.discard()
    }
  })
}
