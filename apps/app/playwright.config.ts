import { defineConfig, devices, type Project } from '@playwright/test'

// Screenshot comparison (e2e/visual): every screen on a phone and a laptop, light and dark.
// `bun run e2e:visual` compares with the saved screenshots; `bun run e2e:visual:update` saves
// new ones after a change you meant. The saved ones are made on a Mac: fonts render slightly
// differently on Linux, so compare on the same kind of computer that saved them.
const SIZES = {
  phone: { ...devices['Pixel 7'], viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 },
  desktop: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
}
const visual: Project[] = Object.entries(SIZES).flatMap(([size, device]) =>
  (['light', 'dark'] as const).map((colorScheme) => ({
    name: `visual-${size}-${colorScheme}`,
    testMatch: /visual\/.*\.visual\.ts/,
    dependencies: ['setup'],
    use: { ...device, colorScheme },
  })),
)

// End-to-end tests run against the real dev server (app + Worker + local D1).
// `setup` makes a client with a program (as the e2e coach) and signs them in on the phone; the
// signed-in tests reuse that sign-in; `teardown` removes everything the run made.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    actionTimeout: 10_000,
    screenshot: 'only-on-failure',
  },
  snapshotPathTemplate: '{testDir}/visual/__screenshots__/{projectName}/{arg}{ext}',
  expect: {
    // A little room for anti-aliasing; a real change (a moved button, a new colour) is far more.
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, threshold: 0.2 },
  },
  projects: [
    { name: 'smoke', testMatch: /smoke\.spec\.ts/, use: { ...devices['Pixel 7'] } },
    {
      name: 'setup',
      testMatch: /global\.setup\.ts/,
      teardown: 'teardown',
      use: { ...devices['Pixel 7'] },
    },
    { name: 'teardown', testMatch: /global\.teardown\.ts/ },
    {
      name: 'phone',
      testMatch: /signed-in\/.*\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Pixel 7'], storageState: 'e2e/.auth/client.json' },
    },
    ...visual,
  ],
  webServer: {
    command: 'bun run dev',
    url: 'http://localhost:5173/api/health',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
