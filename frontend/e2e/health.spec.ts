import { expect, test } from '@playwright/test'

test('the bare address opens the welcome screen', async ({ page }) => {
  await page.goto('/')

  await expect(page).toHaveURL(/\/welcome$/)
  await expect(page.getByRole('heading', { name: 'Bienvenido' })).toBeVisible()
})

test('dot-files answer 404 instead of the app page, without the nginx version', async ({ request }, testInfo) => {
  // Server headers only, the same in every browser: one project checks them.
  test.skip(testInfo.project.name !== 'android', 'Runs on android only')
  for (const path of ['/.env', '/.git/config', '/assets/.hidden']) {
    const response = await request.get(path)

    expect(response.status(), path).toBe(404)
    expect(response.headers()['server'] ?? '', path).not.toMatch(/\d/)
  }
})
