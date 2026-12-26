/// <reference lib="dom" />
import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

// Runs against the built app through the proxy: the service worker only exists in the production build.

test('manifest and launcher icons are linked and served (REQ-F-66)', async ({ page }, testInfo) => {
  // Server headers only, the same in every browser: one project checks them.
  test.skip(testInfo.project.name !== 'android', 'Runs on android only')
  await page.goto('/install')
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!
    return await (await fetch(link.href)).json() as { name: string; display: string; start_url: string; icons: { sizes: string; src: string }[] }
  })
  expect(manifest).toMatchObject({ name: 'Gym RUM', display: 'standalone', start_url: '/account' })
  expect(manifest.icons.map((icon) => icon.sizes).sort()).toEqual(['192x192', '192x192', '512x512', '512x512'])
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toBe('/icon-180.png')
  for (const path of ['/icon-180.png', '/icon-192.png', '/icon-512.png']) {
    expect((await page.request.get(path)).headers()['content-type']).toBe('image/png')
  }
  expect((await page.request.get('/sw.js')).headers()['cache-control']).toBe('no-cache')
  // The main page too, at every address the app answers, so an installed app never reuses an old one (#175).
  for (const path of ['/', '/index.html', '/account', '/staff']) {
    const headers = (await page.request.get(path)).headers()
    expect(headers['cache-control'], path).toBe('no-cache')
    // The new location must keep the server's security headers.
    expect(headers['x-frame-options'], path).toBe('DENY')
    expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'")
  }
  // Every security header the proxy sets (#210), on a page and on an API answer.
  for (const path of ['/', '/api/health']) {
    const headers = (await page.request.get(path)).headers()
    expect(headers['x-content-type-options'], path).toBe('nosniff')
    expect(headers['x-frame-options'], path).toBe('DENY')
    expect(headers['referrer-policy'], path).toBe('same-origin')
    expect(headers['permissions-policy'], path).toBe('camera=(self), geolocation=(self), microphone=(), payment=(), usb=()')
    expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'")
  }
})

test('built files come compressed and cached for a year, with the security headers', async ({ page }, testInfo) => {
  // Server headers only, the same in every browser: one project checks them.
  test.skip(testInfo.project.name !== 'android', 'Runs on android only')
  await page.goto('/install')
  const script = await page.locator('script[type="module"][src^="/assets/"]').getAttribute('src')
  const headers = (await page.request.get(script!, { headers: { 'Accept-Encoding': 'gzip' } })).headers()
  expect(headers['content-encoding']).toBe('gzip')
  // Each name carries a hash of the file, so a name never gets other content.
  expect(headers['cache-control']).toBe('public, max-age=31536000, immutable')
  expect(headers['x-frame-options']).toBe('DENY')
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
})

test('the staff dashboard does not link the User app manifest, so the browser offers no install (#175)', async ({ page, browserName }) => {
  await page.goto('/staff')
  await expect(page.locator('#root')).not.toBeEmpty()
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0)
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    // Chrome's own view of the page: an empty manifest address means there is nothing to install.
    expect((await cdp.send('Page.getAppManifest')).url).toBe('')
  }
})

test('the service worker precaches the app, never the API, and N-09 opens without connection', async ({ page, context, browserName }) => {
  const precache: Promise<string | undefined>[] = []
  context.on('request', (request) => {
    if (request.serviceWorker() && new URL(request.url()).pathname === '/index.html') precache.push(request.allHeaders().then((headers) => headers['cache-control']))
  })
  await page.goto('/welcome')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
    }
  })
  await page.evaluate(() => fetch('/api/health'))
  const cached = await page.evaluate(async () => {
    const paths: string[] = []
    for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) paths.push(new URL(request.url).pathname)
    return paths
  })
  expect(cached).toContain('/index.html')
  // Chromium reports the worker's own requests: the precache skips the HTTP cache, so it never stores an old page (#175).
  if (browserName === 'chromium') expect(await Promise.all(precache)).toEqual(['no-cache'])
  expect(cached.some((path) => path === '/api' || path.startsWith('/api/'))).toBe(false)
  await context.setOffline(true)
  try {
    await page.goto('/install')
    await expect(page.getByRole('heading', { level: 1, name: 'Instalar app' })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})
