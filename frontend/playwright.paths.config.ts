import { defineConfig, devices } from '@playwright/test'

if (!process.env.TEST_PROJECT) throw new Error('TEST_PROJECT is not set: select a local test stack')

// In GitHub Actions (#187) a failed row gets one retry, so a row that passes only on the retry shows up as flaky in the run
// summary instead of hiding. Videos and traces are kept only for failures.
const ci = !!process.env.CI

export default defineConfig({
  testDir: './e2e-paths',
  // Path tests change shared term dates, schedules and rate limiters on this stack.
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  retries: ci ? 1 : 0,
  expect: { timeout: 30_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ...(ci ? [['json', { outputFile: 'paths-results.json' }] as const] : []),
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${process.env.APP_PORT ?? '8096'}`,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    video: ci ? 'retain-on-failure' : 'off',
  },
  // desktop (Chrome) and android run every path. Edge, Firefox, Safari and iPhone run only the main flows, the rows
  // tagged @main (E-191). The device guards in e2e-paths/devices.ts read these project names.
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // A fake camera, so "Tomar foto" shows on a CI runner with no camera the same as on a laptop (AR-36, PR-34).
    { name: 'android', use: { ...devices['Pixel 7'], launchOptions: { args: ['--use-fake-device-for-media-stream'] } } },
    { name: 'desktop-edge', use: { ...devices['Desktop Edge'], channel: 'msedge' }, grep: /@main/ },
    { name: 'desktop-firefox', use: { ...devices['Desktop Firefox'] }, grep: /@main/ },
    { name: 'desktop-webkit', use: { ...devices['Desktop Safari'] }, grep: /@main/ },
    { name: 'iphone', use: { ...devices['iPhone 13'] }, grep: /@main/ },
  ],
})
