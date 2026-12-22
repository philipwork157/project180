import { defineConfig, devices, type Project } from '@playwright/test'

// End-to-end tests for the dashboard. The admin dev server proxies /api to the phone app's
// Worker, so both run, with the local D1 database.
// `setup` signs the e2e coach in; `teardown` removes everything the run made.
const signedIn = { storageState: 'e2e/.auth/coach.json' }

// Screenshot comparison (e2e/visual): every page on a phone and a laptop, light and dark.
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
    use: { ...device, ...signedIn, colorScheme },
  })),
)

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4181',
    trace: 'on-first-retry',
    actionTimeout: 10_000,
    screenshot: 'only-on-failure',
  },
  // The dashboard is used on laptops and on phones: check both. The coaching flows (which
  // make clients, workouts and programs) run once, on a laptop.
  snapshotPathTemplate: '{testDir}/visual/__screenshots__/{projectName}/{arg}{ext}',
  expect: {
    // A little room for anti-aliasing; a real change (a moved button, a new colour) is far more.
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, threshold: 0.2 },
  },
  projects: [
    {
      name: 'setup',
      testMatch: /global\.setup\.ts/,
      teardown: 'teardown',
      use: { ...devices['Desktop Chrome'] },
    },
    { name: 'teardown', testMatch: /global\.teardown\.ts/ },
    {
      name: 'desktop',
      testMatch: /(smoke|signed-in\/.*)\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], ...signedIn },
    },
    {
      name: 'phone',
      testMatch: /(smoke|signed-in\/(pages|group-formats))\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Pixel 7'], ...signedIn },
    },
    ...visual,
  ],
  // Both dev servers, each started (and stopped) by Playwright itself: the phone app's runs the
  // API and the database; the dashboard's proxies /api to it.
  webServer: [
    {
      command: 'bun run dev',
      cwd: '../app',
      url: 'http://localhost:4180/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'bun run dev',
      url: 'http://localhost:4181/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
