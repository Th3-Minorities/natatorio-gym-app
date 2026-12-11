import { expect, test, type Page } from '@playwright/test'
import { DENIED, fakeLocation, INSIDE, moveTo, OUTSIDE, signInUser } from '../e2e/flows/flow.ts'
import {
  addPeriod, countRequests, createMember, deleteSlot, dropMarkedSlots, endSlot, flushCache, resetSchedule, sessionCount, setPhotoPending, signInApi, type Member, type MemberOptions,
} from './setup.ts'

// #152 path tests for flow 4, Check In. One test per path (CI-01 to CI-83), each on its own fresh users.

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

const UNAVAILABLE = 2 as typeof DENIED
const TIMEOUT = 3 as typeof DENIED

const HOLD = '.check-in-hold'
const READY = '¿Listo para entrenar?'

/** Creates the member, signs in through the API and opens Check In ready to hold, with the faked location. */
async function begin(page: Page, baseURL: string | undefined, options: MemberOptions = {}, where: Parameters<typeof fakeLocation>[1] | null = INSIDE, waitForHold = true) {
  const member = createMember(options)
  await open(page, baseURL, member, where, waitForHold)
  return member
}

async function open(page: Page, baseURL: string | undefined, member: Member, where: Parameters<typeof fakeLocation>[1] | null = INSIDE, waitForHold = true) {
  if (where !== null) await fakeLocation(page, where)
  await signInApi(page.request, baseURL!, member)
  await page.goto('/check-in')
  if (waitForHold) await expect(page.locator(HOLD)).toBeVisible()
}

/** Presses the hold button with the pointer for `ms` milliseconds. */
async function hold(page: Page, ms = 1100) {
  const button = page.locator(HOLD)
  await button.scrollIntoViewIfNeeded()
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

async function expectGymId(page: Page) {
  await expect(page.locator('.check-in-lead')).toHaveText('¡Tu entrada quedó registrada!')
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
}

async function expectRefusal(page: Page, title: string, text?: string, action?: string) {
  await expect(heading(page, title)).toBeVisible()
  if (text) await expect(page.getByText(text, { exact: true })).toBeVisible()
  if (action) await expect(page.getByRole('button', { name: action, exact: true })).toBeVisible()
}

const entryTime = (page: Page) => page.locator('.check-in-id__time').first().textContent()

/** A second phone: another browser context of the same device type. */
async function secondPhone(browser: import('@playwright/test').Browser, baseURL: string | undefined) {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = test.info().project.use
  const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })
  return { context, page: await context.newPage() }
}

const visibilityPoll = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

// ------------------------------------------------------------------------------------------ valid check ins

test('CI-01 paid student inside the gym gets the Gym ID', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  await hold(page)
  await expectGymId(page)
  await expect(page.getByText('Estudiante', { exact: true })).toBeVisible()
  await expect(page.locator('.check-in-id__time').first()).toHaveText(/\d{1,2}:\d{2}/)
})

test('CI-02 athlete gets the Gym ID with the sport and no student line', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, { kind: 'athlete', sport: 'Voleibol' })
  await hold(page)
  await expectGymId(page)
  await expect(page.locator('.check-in-id__category')).toHaveText('Atleta')
  await expect(page.getByText('Voleibol', { exact: true })).toBeVisible()
  await expect(page.getByText('Estudiante', { exact: true })).toHaveCount(0)
})

// ------------------------------------------------------------------------------------ location permission

test('CI-16 denied location shows the permission screen and sends nothing', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, {}, DENIED)
  const posts = countRequests(page, 'POST', '/api/user/check-in')
  await hold(page)
  await expectRefusal(page, 'Activa el permiso de ubicación',
    'Activa el permiso de ubicación en los ajustes del navegador. Luego pulsa Reintentar para continuar con tu Check-in.')
  await expect(page.getByRole('button', { name: 'Reintentar', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ver cómo activar ubicación' })).toBeVisible()
  await expect(page.getByText('En la PWA, abre los ajustes del sitio desde el navegador.')).toBeVisible()
  expect(posts).toHaveLength(0)
})

test('CI-17 the real browser permission denial shows the same screen', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, {}, null)
  await hold(page)
  await expectRefusal(page, 'Activa el permiso de ubicación')
})

test('CI-20 an unanswered permission prompt keeps the locating state', async ({ page, baseURL }) => {
  only('AI')
  const member = createMember()
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition() { /* never answers */ } } })
  })
  await signInApi(page.request, baseURL!, member)
  await page.goto('/check-in')
  await hold(page)
  await expect(heading(page, 'Obteniendo ubicación')).toBeVisible()
  await expect(page.getByText('Estamos procesando tu Check-in', { exact: true })).toBeVisible()
  await expect(page.locator(HOLD)).toHaveText('Obteniendo ubicación…')
  await expect(page.getByText('Permite la ubicación si el navegador lo solicita.')).toBeVisible()
  await page.waitForTimeout(2000)
  await expect(heading(page, 'Obteniendo ubicación')).toBeVisible()
})

const unavailable = (page: Page) => expectRefusal(page, 'No pudimos obtener tu ubicación', 'Espera un momento y vuelve a intentarlo desde el gimnasio.', 'Intentar de nuevo')

test('CI-21 position unavailable (code 2) shows the unavailable screen', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, {}, UNAVAILABLE)
  await hold(page)
  await unavailable(page)
})

test('CI-22 position timeout (code 3) shows the unavailable screen', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, {}, TIMEOUT)
  await hold(page)
  await unavailable(page)
})

test('CI-23 a browser with no geolocation shows the unavailable screen', async ({ page, baseURL }) => {
  only('AI')
  const member = createMember()
  await page.addInitScript(() => { delete (Navigator.prototype as unknown as Record<string, unknown>).geolocation })
  await signInApi(page.request, baseURL!, member)
  await page.goto('/check-in')
  await expect(page.locator(HOLD)).toBeVisible()
  await hold(page)
  await unavailable(page)
})

test('CI-24 unavailable, then inside: Intentar de nuevo opens the Gym ID', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, {}, UNAVAILABLE)
  await hold(page)
  await unavailable(page)
  await moveTo(page, INSIDE)
  await page.getByRole('button', { name: 'Intentar de nuevo' }).click()
  await expectGymId(page)
})

// ------------------------------------------------------------------------------------------ hold gesture

test('CI-25 releasing at 900 ms cancels: no request, no refusal', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  const posts = countRequests(page, 'POST', '/api/user/check-in')
  // WebKit delivers the release 100 ms or more late, and more under parallel load, so the press is shortened there to keep it under one second at the page.
  await hold(page, test.info().project.name === 'iphone' ? 600 : 900)
  await page.waitForTimeout(1500)
  expect(posts).toHaveLength(0)
  await expect(page.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeVisible()
  await expect(page.locator('.check-in-message')).toHaveCount(0)
})

test('CI-26 holding 1100 ms sends one request and opens the Gym ID', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  const posts = countRequests(page, 'POST', '/api/user/check-in')
  await hold(page, 1100)
  await expectGymId(page)
  expect(posts).toHaveLength(1)
})

test('CI-27 moving focus away before one second cancels the hold', async ({ page, baseURL }) => {
  only('AI') // moved to phones 2026-11-09 (keyboard row, was desktop only)
  await begin(page, baseURL)
  const posts = countRequests(page, 'POST', '/api/user/check-in')
  await page.locator(HOLD).focus()
  await page.keyboard.down(' ')
  await page.waitForTimeout(300)
  await page.keyboard.press('Tab')
  await page.keyboard.up(' ')
  await page.waitForTimeout(1500)
  expect(posts).toHaveLength(0)
  await expect(page.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeVisible()
})

test('CI-28 holding Enter with auto-repeat sends one request', async ({ page, baseURL }) => {
  only('AI') // moved to phones 2026-11-09 (keyboard row, was desktop only)
  await begin(page, baseURL)
  const posts = countRequests(page, 'POST', '/api/user/check-in')
  await page.locator(HOLD).focus()
  for (let index = 0; index < 4; index++) {
    await page.keyboard.down('Enter')
    await page.waitForTimeout(300)
  }
  await page.keyboard.up('Enter')
  await expectGymId(page)
  expect(posts).toHaveLength(1)
})

test('CI-30 a touch long press registers and opens no context menu', async ({ page, baseURL }) => {
  only('AI')
  await page.addInitScript(() => {
    const state = globalThis as unknown as { menuOpened: boolean }
    state.menuOpened = false
    window.addEventListener('contextmenu', (event) => { if (!event.defaultPrevented) state.menuOpened = true })
  })
  await begin(page, baseURL)
  if (test.info().project.name === 'android') {
    const button = page.locator(HOLD)
    await button.scrollIntoViewIfNeeded()
    const box = (await button.boundingBox())!
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await page.waitForTimeout(1100)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else {
    // WebKit has no touch injection in Playwright: the press goes through the mouse path of the emulated iPhone.
    test.info().annotations.push({ type: 'note', description: 'iPhone long press sent as a mouse press (no touch injection in WebKit)' })
    await hold(page, 1100)
  }
  await expectGymId(page)
  expect(await page.evaluate(() => (globalThis as unknown as { menuOpened: boolean }).menuOpened)).toBe(false)
})

test('CI-31 pressing again while registering sends exactly one request', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  let posts = 0
  await page.route('**/api/user/check-in', async (route) => {
    if (route.request().method() !== 'POST') { await route.fallback(); return }
    posts++
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await route.continue()
  })
  await hold(page, 1100)
  await expect(page.getByRole('button', { name: 'Registrando entrada…' })).toHaveAttribute('aria-disabled', 'true')
  await hold(page, 1100)
  await expectGymId(page)
  expect(posts).toBe(1)
})

// ----------------------------------------------------------------------------------------- authorization

const authorizationRefusal = async (page: Page) => {
  await expectRefusal(page, 'Tu acceso no está vigente', 'No encontramos una autorización vigente para registrar tu entrada.')
  await expect(page.locator(HOLD)).toHaveCount(0)
}

test('CI-32 a paid member whose term ended is refused', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, { authorization: 'ended' }, INSIDE, false)
  await authorizationRefusal(page)
  await expect(page.getByRole('link', { name: 'Revisar mi acceso' })).toHaveAttribute('href', '/access')
  await expect(page.locator('.check-in-identity .check-in-badge')).toHaveCount(0)
})

test('CI-35 a removed athlete gets the athlete refusal with a text-only action', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, { kind: 'athlete', authorization: 'revoked' }, INSIDE, false)
  await expect(heading(page, 'Tu acceso de atleta no está vigente')).toBeVisible()
  await expect(page.locator(HOLD)).toHaveCount(0)
  await expect(page.getByText('No encontramos una autorización de atleta vigente. Consulta con el personal para revisar tu acceso.', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ver información de contacto' })).toHaveAttribute('href', '/gym/information')
})

// ---------------------------------------------------------------------------------------------------- photo

test('CI-42 after the pending photo is cleared, a reload and a new hold open the Gym ID', async ({ page, baseURL }) => {
  only('AI')
  const member = await begin(page, baseURL, { photoPending: true })
  await hold(page)
  await expect(heading(page, 'Tu foto necesita actualizarse')).toBeVisible()
  setPhotoPending(member, false)
  await page.reload()
  await expect(page.locator(HOLD)).toBeVisible()
  await hold(page)
  await expectGymId(page)
})

// --------------------------------------------------------------------------------------- athletes only

const exclusiveView = async (page: Page) => {
  await expect(heading(page, 'Ahora entrenan los atletas')).toBeVisible()
  await expect(page.getByText(/^Horario exclusivo · .+/)).toBeVisible()
  await expect(page.getByText('Podrás registrar tu entrada', { exact: true })).toBeVisible()
  await expect(page.getByText(/^A partir de las .+/)).toBeVisible()
  await expect(page.getByText('Tu membresía sigue vigente.', { exact: true })).toBeVisible()
  await expect(page.getByText('Ver horarios', { exact: true })).toBeVisible()
  await expect(page.getByText('Check-in disponible al terminar este periodo.', { exact: true })).toBeVisible()
}

test('CI-52 the exclusive view returns to the hold button when the period ends', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  const period = addPeriod(-10, 60)
  try {
    await hold(page)
    await exclusiveView(page)
    endSlot(period)
    await visibilityPoll(page)
    await expect(page.getByText(READY, { exact: true })).toBeVisible()
    await expect(page.locator(HOLD)).toBeVisible()
  } finally { deleteSlot(period) }
})

// ------------------------------------------------------------------------------------ repeated and several

test('CI-58 reloading at the Gym ID keeps the entry time', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  await hold(page)
  await expectGymId(page)
  const entry = await entryTime(page)
  await page.reload()
  await expect(page.locator('.check-in-lead')).toHaveText('Tu entrada está registrada')
  await expect(page.locator('.check-in-id__time').first()).toHaveText(entry!)
})

test('CI-60 a second phone on the same account shows the same Gym ID', async ({ page, baseURL, browser }) => {
  only('AI')
  const member = await begin(page, baseURL)
  await hold(page)
  await expectGymId(page)
  const entry = await entryTime(page)
  const second = await secondPhone(browser, baseURL)
  try {
    await signInApi(second.page.request, baseURL!, member)
    await second.page.goto('/check-in')
    await expect(second.page.locator('.check-in-lead')).toHaveText('Tu entrada está registrada')
    await expect(second.page.locator('.check-in-id__time').first()).toHaveText(entry!)
    expect(sessionCount(member)).toBe(1)
  } finally { await second.context.close() }
})

test('CI-62 Back after Check In shows Mi cuenta and Forward shows the same Gym ID', async ({ page, baseURL }) => {
  only('AI')
  const member = createMember()
  await fakeLocation(page, INSIDE)
  await signInApi(page.request, baseURL!, member)
  await page.goto('/account')
  await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Check-in' }).click()
  await expect(page).toHaveURL(/\/check-in$/)
  await hold(page)
  await expectGymId(page)
  const entry = await entryTime(page)
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible()
  await page.goForward()
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
  await expect(page.locator('.check-in-id__time').first()).toHaveText(entry!)
  expect(sessionCount(member)).toBe(1)
})

// ------------------------------------------------------------------------------------------------ network

const offlineScreen = (page: Page) => expectRefusal(page, 'Necesitas conexión', 'Conéctate a internet para verificar y registrar tu entrada.', 'Reintentar conexión')

test('CI-65 offline when pressing shows the connection screen and sends nothing', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  const posts = countRequests(page, 'POST', '/api/user/check-in')
  await page.context().setOffline(true)
  await hold(page)
  await offlineScreen(page)
  await expect(page.locator('.user-offline')).toBeVisible()
  expect(posts).toHaveLength(0)
})

test('CI-67 back online, the app recovers and a new hold opens the Gym ID after asking the API first', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  await page.context().setOffline(true)
  await hold(page)
  await offlineScreen(page)
  const calls: string[] = []
  page.on('request', (request) => { if (request.url().includes('/api/user/check-in')) calls.push(request.method()) })
  await page.context().setOffline(false)
  await expect(page.locator('.user-offline')).toBeHidden()
  const retry = page.getByRole('button', { name: 'Reintentar conexión' })
  const holdButton = page.locator(HOLD)
  await expect(retry.or(holdButton)).toBeVisible()
  if (await retry.isVisible()) await retry.click()
  await expect(holdButton).toBeVisible()
  await hold(page)
  await expectGymId(page)
  expect(calls.indexOf('GET')).toBeLessThan(calls.indexOf('POST'))
})

test('CI-68 an aborted request shows the connection screen', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  await page.route('**/api/user/check-in', (route) => route.request().method() === 'POST' ? route.abort('connectionfailed') : route.fallback())
  await hold(page)
  await offlineScreen(page)
})

test('CI-69 a lost response is recovered by the retry without a second visit', async ({ page, baseURL }) => {
  only('AI')
  const member = await begin(page, baseURL)
  let posts = 0
  await page.route('**/api/user/check-in', async (route) => {
    if (route.request().method() !== 'POST') { await route.fallback(); return }
    posts++
    await route.fetch()
    await route.abort('connectionfailed')
  })
  await hold(page)
  await offlineScreen(page)
  await page.getByRole('button', { name: 'Reintentar conexión' }).click()
  await expect(page.locator('.check-in-lead')).toHaveText('Tu entrada está registrada')
  await expect(page.getByText('Sesión activa', { exact: true })).toBeVisible()
  expect(posts).toBe(1)
  expect(sessionCount(member)).toBe(1)
})

test('CI-70 a server error shows the send error screen', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  await page.route('**/api/user/check-in', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'server_error' } }) }) : route.fallback())
  await hold(page)
  await expectRefusal(page, 'No pudimos enviar la solicitud', 'Algo salió mal de nuestro lado. Intenta más tarde.', 'Intentar de nuevo')
})

test('CI-71 an HTML proxy page (502) is treated as offline', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  await page.route('**/api/user/check-in', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>Bad gateway</body></html>' }) : route.fallback())
  await hold(page)
  await offlineScreen(page)
})

// ------------------------------------------------------------------------------------ sessions and access

test('CI-75 signed out, Check In redirects to sign-in and sign-in lands on Mi cuenta', async ({ page }) => {
  only('AI')
  const member = createMember()
  await page.goto('/check-in')
  await expect(page).toHaveURL(/\/sign-in/)
  await signInUser(page, member.email, member.password)
  await expect(page).toHaveURL(/\/account$/)
})

// ------------------------------------------------------------------------------------------ device and data

test('CI-79 an English account sees the English Check In texts', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL, { locale: 'en' }, OUTSIDE)
  await expect(page.getByRole('button', { name: 'Press and hold to enter' })).toBeVisible()
  await hold(page)
  await expect(heading(page, 'Get closer to the gym')).toBeVisible()
  await expect(page.getByText('You must be inside the gym area to register your entry.', { exact: true })).toBeVisible()
  await moveTo(page, INSIDE)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.check-in-lead')).toHaveText('Your entry is registered!')
})

test('CI-80 the tab bar opens each screen, marks the current tab and focuses the h1', async ({ page, baseURL }) => {
  only('AI')
  await begin(page, baseURL)
  const bar = page.getByRole('navigation', { name: 'Navegación principal' })
  for (const [name, url] of [['Gimnasio', /\/gym$/], ['Mi cuenta', /\/account$/], ['Check-in', /\/check-in$/]] as const) {
    await bar.getByRole('link', { name }).click()
    await expect(page).toHaveURL(url)
    await expect(bar.getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('h1')).toBeFocused()
  }
})
