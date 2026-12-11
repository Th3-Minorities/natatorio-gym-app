import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { api, fakeLocation, frontDeskCheckOut, INSIDE } from '../e2e/flows/flow.ts'
import {
  countRequests, createMember, dropMarkedSlots, flushCache, resetSchedule, signInApi, type Member, type MemberOptions,
} from './setup.ts'
import {
  createWaiverlessVisitor, dropUser, endUserVisit, ensurePhotoFile, release, setOccupancy,
} from './setup-occupancy.ts'

// #152 path tests for flow 5, Gym ID and occupancy. One test per built path (GI-01 to GI-58).
// Occupancy is global: a test that needs an exact count makes it with setOccupancy() and gives the visits back in finally.

test.setTimeout(120_000)

test.beforeAll(() => {
  flushCache()
  resetSchedule()
})
test.afterAll(() => dropMarkedSlots())

const ABBREVIATION: Record<string, string> = { desktop: 'D', 'desktop-firefox': 'D', 'desktop-webkit': 'D', android: 'A', iphone: 'I' }
/** Limits a row to the devices listed (D desktop, A Android, I iPhone). */
function only(devices: string) {
  const device = ABBREVIATION[test.info().project.name]
  test.skip(!devices.includes(device), `this path runs on ${devices}`)
}

const HOLD = '.check-in-hold'
const READY = '¿Listo para entrenar?'
const POLL_WAIT = 40_000

const nav = (page: Page) => page.getByRole('navigation', { name: 'Navegación principal' })
const gymCount = (page: Page) => page.locator('.gym-occupancy__count strong')
const gymBadge = (page: Page) => page.locator('.gym-occupancy__badge')
const gymCaption = (page: Page) => page.locator('.gym-caption')
const duration = (page: Page) => page.locator('.check-in-duration__value')
const entry = (page: Page) => page.locator('.check-in-id__time').first()

/** Creates a member, fakes the location, signs in through the API. The page has not been opened yet. */
async function fresh(page: Page, baseURL: string | undefined, options: MemberOptions = {}) {
  const member = createMember(options)
  await fakeLocation(page, INSIDE)
  await signInApi(page.request, baseURL!, member)
  return member
}

/** A member who already has an open visit (Check In through the API). */
async function withVisit(page: Page, baseURL: string | undefined, options: MemberOptions = {}) {
  const member = await fresh(page, baseURL, options)
  await api(page.request, 'post', '/api/user/check-in', baseURL!, INSIDE)
  return member
}

async function openCard(page: Page) {
  await page.goto('/check-in')
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
}

async function openGym(page: Page) {
  await page.goto('/gym')
  await expect(page.getByRole('heading', { level: 1, name: 'Gimnasio' })).toBeVisible()
}

/** Presses the hold button with the pointer for `ms` milliseconds (the mouse path works on the three devices). */
async function hold(page: Page, ms = 1100) {
  const button = page.locator(HOLD)
  await button.scrollIntoViewIfNeeded()
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}

/** From a signed-in member with no visit: opens Check In and holds until the Gym ID shows. */
async function checkInByHold(page: Page) {
  await page.goto('/check-in')
  await expect(page.locator(HOLD)).toBeVisible()
  await hold(page)
  await expect(page.locator('.check-in-lead')).toHaveText('¡Tu entrada quedó registrada!')
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
}

async function secondPhone(browser: Browser, baseURL: string | undefined) {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = test.info().project.use
  const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })
  return { context, page: await context.newPage() }
}

/** An API-only client signed in as `member`, to act as someone else's phone or as the athlete who checks in. */
async function remote(playwright: { request: import('@playwright/test').APIRequest }, baseURL: string | undefined, member: Member) {
  const context = await playwright.request.newContext({ baseURL })
  await signInApi(context, baseURL!, member)
  return context
}
const apiCheckIn = (context: APIRequestContext, baseURL: string | undefined) => api(context, 'post', '/api/user/check-in', baseURL!, INSIDE)

const visibilityPoll = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
const seconds = (text: string) => text.split(':').reduce((total, part) => total * 60 + Number(part), 0)
/** Runs `body` with the occupancy set to exactly `n` and always gives the voided visits back. */
async function withOccupancy<T>(n: number, body: (visits: ReturnType<typeof setOccupancy>) => Promise<T>): Promise<T> {
  const state = setOccupancy(n)
  try { return await body(state) } finally { release(state) }
}

async function waitForServiceWorker(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
    }
  })
}

// ------------------------------------------------------------------------------------------------- the Gym ID

test('GI-01 a student member sees the full Gym ID after Check In', async ({ page, baseURL }) => {
  only('AI')
  const member = await fresh(page, baseURL)
  await checkInByHold(page)
  await expect(page.locator('.check-in-id__name')).toContainText(member.name)
  await expect(page.locator('.check-in-id__small').filter({ hasText: member.email })).toBeVisible()
  await expect(page.locator('.check-in-id__category')).toHaveText('Miembro')
  await expect(page.getByText('Estudiante', { exact: true })).toBeVisible()
  await expect(page.getByText('Entrada registrada', { exact: true })).toBeVisible()
  await expect(entry(page)).toHaveText(/\d{1,2}:\d{2}/)
  await expect(page.getByText('Duración', { exact: true })).toBeVisible()
  await expect(duration(page)).toHaveText(/^\d{2}:\d{2}:\d{2}$/)
  await expect(page.getByText('Muestra esta tarjeta al personal.', { exact: true })).toBeVisible()
  await expect(page.getByText('El personal registra tu salida.', { exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Autorización activa' })).toBeVisible()
})

test('GI-04 an account with no waiver name shows the email as the name and no authorization mark', async ({ page, baseURL }) => {
  only('AI')
  const visitor = createWaiverlessVisitor()
  try {
    await signInApi(page.request, baseURL!, visitor)
    await page.goto('/check-in')
    await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
    await expect(page.locator('.check-in-id__name')).toContainText(visitor.email)
    await expect(page.locator('.check-in-id__small').filter({ hasText: visitor.email })).toHaveCount(0)
    await expect(page.locator('.check-in-badge')).toHaveCount(0)
  } finally { dropUser(visitor.id) }
})

test('GI-05 the member photo is shown from /api/user/photo', async ({ page, baseURL }) => {
  only('AI')
  ensurePhotoFile()
  await withVisit(page, baseURL)
  const photo = page.waitForResponse((response) => response.url().endsWith('/api/user/photo'))
  await openCard(page)
  expect((await photo).status()).toBe(200)
  const image = page.locator('.check-in-photo--large img')
  await expect(image).toHaveAttribute('src', '/api/user/photo')
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
})

test('GI-06 a photo that fails to load is replaced by the person icon', async ({ page, baseURL }) => {
  only('AI')
  await withVisit(page, baseURL)
  await page.route('**/api/user/photo', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":"not_found"}}' }))
  await openCard(page)
  await expect(page.locator('.check-in-photo--large svg')).toBeVisible()
  await expect(page.locator('.check-in-photo--large img')).toHaveCount(0)
})

test('GI-07 the duration starts near zero and advances once per second', async ({ page, baseURL }) => {
  only('AI')
  await fresh(page, baseURL)
  await checkInByHold(page)
  await expect(duration(page)).toHaveText(/^00:00:0\d$/)
  const first = seconds((await duration(page).textContent())!)
  const seen = new Set<number>([first])
  await expect.poll(async () => {
    const value = seconds((await duration(page).textContent())!)
    seen.add(value)
    return value
  }, { timeout: 10_000, intervals: [250] }).toBeGreaterThanOrEqual(first + 3)
  const values = [...seen].sort((a, b) => a - b)
  for (let index = 1; index < values.length; index++) expect(values[index] - values[index - 1], `steps ${values}`).toBe(1)
})

test('GI-09 a reload keeps the entry time and the duration keeps counting', async ({ page, baseURL }) => {
  only('AI')
  await fresh(page, baseURL)
  await checkInByHold(page)
  const time = await entry(page).textContent()
  const before = seconds((await duration(page).textContent())!)
  await page.reload()
  await expect(page.locator('.check-in-lead')).toHaveText('Tu entrada está registrada')
  await expect(entry(page)).toHaveText(time!)
  await expect.poll(async () => seconds((await duration(page).textContent())!)).toBeGreaterThan(before)
})

test('GI-10 the card polls /api/user/check-in every 25 seconds and stays the same', async ({ page, baseURL }) => {
  only('AI')
  await withVisit(page, baseURL)
  const polls = countRequests(page, 'GET', '/api/user/check-in')
  await openCard(page)
  const time = await entry(page).textContent()
  const loaded = polls.length
  await expect.poll(() => polls.length, { timeout: POLL_WAIT }).toBe(loaded + 1)
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
  await expect(entry(page)).toHaveText(time!)
})

test.describe('GI-14 cold open offline', () => {
  // The base config blocks service workers; the offline shell needs the real one.
  test.use({ serviceWorkers: 'allow' })
  test('GI-14 opened offline, the app shows the connection screen and never a stored Gym ID', async ({ page, baseURL, context }) => {
    only('AI')
    await withVisit(page, baseURL)
    await openCard(page)
    await waitForServiceWorker(page)
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Check-in' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Necesitas conexión', exact: true })).toBeVisible()
    await expect(page.getByText('Conéctate a internet para verificar y registrar tu entrada.', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reintentar conexión', exact: true })).toBeVisible()
    await expect(page.getByText('Sesión activa', { exact: true })).toHaveCount(0)
  })
})

test('GI-15 a failed poll with the browser online marks the Gym ID stale', async ({ page, baseURL }) => {
  only('AI')
  await withVisit(page, baseURL)
  await openCard(page)
  await page.route('**/api/user/check-in', (route) => route.request().method() === 'GET' ? route.abort('connectionfailed') : route.fallback())
  await expect(page.getByText('No válida ahora', { exact: true })).toBeVisible({ timeout: POLL_WAIT })
  await expect(page.getByText('Duración · Sin actualizar', { exact: true })).toBeVisible()
})

test('GI-16 a 500 on the poll marks the card stale and a good answer makes it current', async ({ page, baseURL }) => {
  only('AI')
  await withVisit(page, baseURL)
  await openCard(page)
  const fail = (route: import('@playwright/test').Route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"server_error"}}' }) : route.fallback()
  await page.route('**/api/user/check-in', fail)
  await expect(page.getByText('No válida ahora', { exact: true })).toBeVisible({ timeout: POLL_WAIT })
  await page.unroute('**/api/user/check-in', fail)
  await visibilityPoll(page)
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
  await expect(page.getByText('No válida ahora', { exact: true })).toHaveCount(0)
})

test('GI-17 a replaced session goes to sign-in on the next poll of the Gym ID', async ({ page, baseURL, browser }) => {
  only('AI')
  const member = await withVisit(page, baseURL)
  await openCard(page)
  const second = await secondPhone(browser, baseURL)
  try {
    await signInApi(second.page.request, baseURL!, member)
    await visibilityPoll(page)
    await expect(page).toHaveURL(/\/sign-in/)
    await expect(page.getByText('Iniciaste sesión en otro dispositivo', { exact: true })).toBeVisible()
  } finally { await second.context.close() }
})

test('GI-21 Gimnasio and back keeps the entry time and the counting duration', async ({ page, baseURL }) => {
  only('AI')
  await withVisit(page, baseURL)
  await openCard(page)
  const time = await entry(page).textContent()
  const before = seconds((await duration(page).textContent())!)
  await nav(page).getByRole('link', { name: 'Gimnasio' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Gimnasio' })).toBeVisible()
  await nav(page).getByRole('link', { name: 'Check-in' }).click()
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
  await expect(entry(page)).toHaveText(time!)
  await expect.poll(async () => seconds((await duration(page).textContent())!)).toBeGreaterThan(before)
})

test('GI-22 Back from the Gym ID opens Gimnasio and Forward returns the card', async ({ page, baseURL }) => {
  only('AI')
  await withVisit(page, baseURL)
  await openGym(page)
  await nav(page).getByRole('link', { name: 'Check-in' }).click()
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
  const time = await entry(page).textContent()
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Gimnasio' })).toBeVisible()
  await page.goForward()
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
  await expect(entry(page)).toHaveText(time!)
})

test('GI-23 an English account sees the English Gym ID and Gimnasio', async ({ page, baseURL }) => {
  only('AI')
  await fresh(page, baseURL, { locale: 'en' })
  await page.goto('/check-in')
  await expect(page.getByRole('button', { name: 'Press and hold to enter' })).toBeVisible()
  await hold(page)
  await expect(page.locator('.check-in-lead')).toHaveText('Your entry is registered!')
  await expect(page.getByText('Active session', { exact: true })).toBeVisible()
  await expect(page.getByText('Entry registered', { exact: true })).toBeVisible()
  await expect(page.getByText('Duration', { exact: true })).toBeVisible()
  await expect(page.getByText('Show this card to the staff.', { exact: true })).toBeVisible()
  await expect(page.locator('.check-in-id__category')).toHaveText('Member')
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Gym' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Gym' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Estimated occupancy' })).toBeVisible()
  await expect(page.getByText(/^Updated at /)).toBeVisible()
})

test('GI-25 a voided visit disappears from the phone', async ({ page, baseURL }) => {
  only('AI')
  const member = await withVisit(page, baseURL)
  await openCard(page)
  endUserVisit(member.id, 'void')
  await page.reload()
  await expect(page.getByText(READY, { exact: true })).toBeVisible()
  await expect(page.getByText('Tu visita ha terminado', { exact: true })).toHaveCount(0)
})

// ----------------------------------------------------------------------------------------------------- Gimnasio

test('GI-27 Gimnasio before the visit shows the count and the level', async ({ page, baseURL }) => {
  only('AI')
  await withOccupancy(5, async () => {
    await fresh(page, baseURL)
    await openGym(page)
    await expect(page.getByText('Tu espacio para entrenar', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Ocupación estimada' })).toBeVisible()
    await expect(gymCount(page)).toHaveText('5')
    await expect(page.locator('.gym-occupancy__count').getByText('personas', { exact: true })).toBeVisible()
    await expect(gymBadge(page)).toHaveText('Baja')
    await expect(page.getByText(/^Actualizado a las \d{1,2}:\d{2}:\d{2}/)).toBeVisible()
  })
})

test('GI-28 the count rises by one after a Check In', async ({ page, baseURL }) => {
  only('AI')
  await withOccupancy(3, async () => {
    await fresh(page, baseURL)
    await checkInByHold(page)
    await nav(page).getByRole('link', { name: 'Gimnasio' }).click()
    await expect(gymCount(page)).toHaveText('4')
  })
})

test('GI-42 the count follows another phone Check In at the next poll', async ({ page, baseURL, playwright }) => {
  only('AI')
  await withOccupancy(2, async () => {
    await fresh(page, baseURL)
    await openGym(page)
    await expect(gymCount(page)).toHaveText('2')
    const stamp = await gymCaption(page).textContent()
    const athlete = await remote(playwright, baseURL, createMember({ kind: 'athlete' }))
    try {
      await apiCheckIn(athlete, baseURL)
      await expect(gymCount(page)).toHaveText('3', { timeout: POLL_WAIT })
      await expect(gymCaption(page)).not.toHaveText(stamp!)
    } finally { await athlete.dispose() }
  })
})

test('GI-50 a replaced session goes to sign-in on the next poll of Gimnasio', async ({ page, baseURL, browser }) => {
  only('AI')
  const member = await fresh(page, baseURL)
  await openGym(page)
  await expect(gymCount(page)).toBeVisible()
  const second = await secondPhone(browser, baseURL)
  try {
    await signInApi(second.page.request, baseURL!, member)
    await visibilityPoll(page)
    await expect(page).toHaveURL(/\/sign-in/)
    await expect(page.getByText('Iniciaste sesión en otro dispositivo', { exact: true })).toBeVisible()
  } finally { await second.context.close() }
})

test('GI-51 signed out, Gimnasio redirects to sign-in', async ({ page }) => {
  only('AI')
  await page.goto('/gym')
  await expect(page).toHaveURL(/\/sign-in/)
})

test('GI-54 the tab bar marks the current tab and focuses the h1 from Gimnasio', async ({ page, baseURL }) => {
  only('AI')
  await fresh(page, baseURL)
  await openGym(page)
  for (const [name, url] of [['Check-in', /\/check-in$/], ['Mi cuenta', /\/account$/], ['Gimnasio', /\/gym$/]] as const) {
    await nav(page).getByRole('link', { name }).click()
    await expect(page).toHaveURL(url)
    await expect(nav(page).getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('h1')).toBeFocused()
  }
})

test('GI-55 an English account sees the English Gimnasio at a count of 14', async ({ page, baseURL }) => {
  only('AI')
  await withOccupancy(14, async () => {
    await fresh(page, baseURL, { locale: 'en' })
    await page.goto('/gym')
    await expect(page.getByRole('heading', { level: 1, name: 'Gym' })).toBeVisible()
    await expect(page.getByText('Your space to train', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Estimated occupancy' })).toBeVisible()
    await expect(gymCount(page)).toHaveText('14')
    await expect(page.locator('.gym-occupancy__count').getByText('people', { exact: true })).toBeVisible()
    await expect(gymBadge(page)).toHaveText('Moderate')
    await expect(page.getByText(/^Updated at /)).toBeVisible()
  })
})

// -------------------------------------------------------------------------------------------------- cross device

test('GI-57 a Check In on one phone raises the count on another phone without a reload', async ({ page, baseURL, browser }) => {
  only('AI')
  await withOccupancy(2, async () => {
    await fresh(page, baseURL)
    const other = await secondPhone(browser, baseURL)
    try {
      await signInApi(other.page.request, baseURL!, createMember({ kind: 'athlete' }))
      await openGym(other.page)
      await expect(gymCount(other.page)).toHaveText('2')
      await checkInByHold(page)
      await expect(gymCount(other.page)).toHaveText('3', { timeout: POLL_WAIT })
    } finally { await other.context.close() }
  })
})

test('GI-58 a desk check-out ends the visit on one phone and lowers the count on the other', async ({ page, request, baseURL, browser }) => {
  only('AI')
  await withOccupancy(2, async () => {
    await withVisit(page, baseURL)
    await openCard(page)
    const other = await secondPhone(browser, baseURL)
    try {
      await signInApi(other.page.request, baseURL!, createMember({ kind: 'athlete' }))
      await openGym(other.page)
      await expect(gymCount(other.page)).toHaveText('3')
      const { body } = await api(page.request, 'get', '/api/user/check-in', baseURL!)
      await frontDeskCheckOut(request, baseURL!, body.session.id)
      await expect(page.getByText('Tu visita ha terminado', { exact: true })).toBeVisible({ timeout: POLL_WAIT })
      await expect(gymCount(other.page)).toHaveText('2', { timeout: POLL_WAIT })
    } finally { await other.context.close() }
  })
})
