import { expect, test, type APIRequest, type Browser, type Page } from '@playwright/test'
import { api, fakeLocation, INSIDE, signInUser } from '../e2e/flows/flow.ts'
import {
  addClosure, backdateOpenVisit, createMember, deleteSlot, dropMarkedSlots, flushCache, resetSchedule, sessionCount, signInApi,
  type MemberOptions,
} from './setup.ts'
import { ageVisit, release, setOccupancy } from './setup-occupancy.ts'
import {
  checkInApi, checkOutRaw, deskCheckOut, deskSignIn, minutesOfDay,
  moveVisitToPastTermEnd,
} from './setup-end-of-visit.ts'

// #152 path tests for flow 6, End of a visit. One test per built path (EV-01 to EV-47). The staff screen is
// not built, so the desk is the API. The closure rows end other users' visits and sit at the end of the file.

test.setTimeout(150_000)

test.beforeAll(() => {
  flushCache()
  resetSchedule()
})
test.afterAll(() => dropMarkedSlots())

const ABBREVIATION: Record<string, string> = { desktop: 'D', 'desktop-firefox': 'D', 'desktop-webkit': 'D', android: 'A', iphone: 'I' }
/** Limits a row to the devices listed (D desktop, A Android, I iPhone). API rows run once, on desktop. */
function only(devices: string) {
  const device = ABBREVIATION[test.info().project.name]
  test.skip(!devices.includes(device), `this path runs on ${devices}`)
}

const HOLD = '.check-in-hold'
const READY = '¿Listo para entrenar?'
const POLL_WAIT = 40_000
const DESK_REASON = 'Tu salida fue registrada por el personal.'
const AUTO_REASON = 'La sesión se cerró automáticamente.'
const CLOSED_REASON = 'La sesión terminó por cierre del gimnasio.'
const PHONE_TIME = /^\d{1,2}:\d{2} [ap]\. m\.$/

const lead = (page: Page) => page.locator('.check-in-lead')
const times = (page: Page) => page.locator('.check-in-id__time')
const duration = (page: Page) => page.locator('.check-in-duration__value')
const nav = (page: Page) => page.getByRole('navigation', { name: 'Navegación principal' })
const gymCount = (page: Page) => page.locator('.gym-occupancy__count strong')
const active = (page: Page) => page.getByText('Sesión activa', { exact: true })
const continuar = (page: Page) => page.getByRole('button', { name: 'Continuar' })

// ------------------------------------------------------------------------------------------------------ helpers

/** The ended view of a visit ("Tu visita ha terminado"). */
async function expectEnded(page: Page, { reason = DESK_REASON, athlete = false }: { reason?: string; athlete?: boolean } = {}) {
  await expect(page.getByRole('heading', { level: 1, name: 'Check-in' })).toBeVisible()
  await expect(lead(page)).toHaveText('Tu visita ha terminado')
  await expect(page.getByText('Sesión finalizada', { exact: true })).toBeVisible()
  await expect(page.getByText('Entrada', { exact: true })).toBeVisible()
  await expect(page.getByText('Salida', { exact: true })).toBeVisible()
  await expect(times(page)).toHaveCount(2)
  await expect(times(page).nth(0)).toHaveText(PHONE_TIME)
  await expect(times(page).nth(1)).toHaveText(PHONE_TIME)
  await expect(page.getByText('Duración total', { exact: true })).toBeVisible()
  await expect(duration(page)).toHaveText(/^\d{2}:\d{2}:\d{2}$/)
  await expect(page.locator('.check-in-caption')).toHaveText(reason)
  await expect(continuar(page)).toBeVisible()
  await expect(page.locator('.check-in-id__category')).toHaveText(athlete ? 'Atleta' : 'Miembro')
  await expect(active(page)).toHaveCount(0)
}

async function expectReady(page: Page) {
  await expect(lead(page)).toHaveText(READY)
  await expect(page.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeVisible()
}

async function expectGymId(page: Page) {
  await expect(lead(page)).toHaveText('¡Tu entrada quedó registrada!')
  await expect(active(page)).toBeVisible()
}

/** Presses the hold button with the pointer for `ms` milliseconds (the mouse path works on the three devices). */
async function hold(page: Page, ms = 1100) {
  const button = page.locator(HOLD)
  await expect(button).toBeVisible()
  await button.scrollIntoViewIfNeeded()
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}

/** A new member whose phone (the page) is signed in with a faked location inside the gym and an open visit. */
async function startVisit(page: Page, baseURL: string | undefined, options: MemberOptions = {}) {
  const member = createMember(options)
  await fakeLocation(page, INSIDE)
  await signInApi(page.request, baseURL!, member)
  const id = await checkInApi(page.request, baseURL)
  return { member, id }
}

async function openCard(page: Page) {
  await page.goto('/check-in')
  await expect(active(page)).toBeVisible()
}

/** Visit open, desk check-out, phone reloaded on the ended view. */
async function endedByDesk(page: Page, baseURL: string | undefined, request: APIRequest, options: MemberOptions = {}) {
  const visit = await startVisit(page, baseURL, options)
  await page.goto('/check-in')
  await expect(active(page)).toBeVisible()
  await deskCheckOut(request, baseURL, visit.id)
  await page.reload()
  await expectEnded(page, { athlete: options.kind === 'athlete' })
  return visit
}

/** A second phone: another browser context of the same device type. */
async function secondPhone(browser: Browser, baseURL: string | undefined) {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = test.info().project.use
  const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })
  return { context, page: await context.newPage() }
}

const visibilityPoll = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

/** Runs `body` with the occupancy set to exactly `n` and always gives the voided visits back. */
async function withOccupancy<T>(n: number, body: () => Promise<T>): Promise<T> {
  const state = setOccupancy(n)
  try { return await body() } finally { release(state) }
}

/** The open visit of the signed-in member, as the API reports it. */
async function openVisitId(page: Page, baseURL: string | undefined): Promise<number | null> {
  const { body } = await api(page.request, 'get', '/api/user/check-in', baseURL!)
  return body.session?.id ?? null
}

// ------------------------------------------------------------------------------- desk check-out reaches the phone

test('EV-01 a desk check-out ends the visit on the phone after a reload', async ({ page, baseURL, playwright }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL)
  await openCard(page)
  const entry = (await times(page).first().textContent())!
  await deskCheckOut(playwright.request, baseURL, id)
  await page.reload()
  await expectEnded(page)
  await expect(times(page).first()).toHaveText(entry)
  await expect(duration(page)).toHaveText(/^00:0\d:\d{2}$/)
})

test('EV-02 the open card turns into the ended view on its own, with no tap', async ({ page, baseURL, playwright }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL)
  await openCard(page)
  await deskCheckOut(playwright.request, baseURL, id)
  await expect(lead(page)).toHaveText('Tu visita ha terminado', { timeout: POLL_WAIT })
  await expectEnded(page)
})

test('EV-03 a tab that becomes visible shows the ended view at once', async ({ page, baseURL, playwright }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL)
  await openCard(page)
  const setHidden = (hidden: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await setHidden(true)
  await deskCheckOut(playwright.request, baseURL, id)
  await page.waitForTimeout(1000)
  await expect(active(page)).toBeVisible()
  await setHidden(false)
  await expect(lead(page)).toHaveText('Tu visita ha terminado', { timeout: 5000 })
  await expectEnded(page)
})

test('EV-04 a check-out during an offline phone shows the ended view after reconnecting, never an active card', async ({ page, baseURL, playwright, context }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL)
  await openCard(page)
  await context.setOffline(true)
  await expect(page.getByText('No válida ahora', { exact: true })).toBeVisible()
  await deskCheckOut(playwright.request, baseURL, id)
  await context.setOffline(false)
  await expect(lead(page)).toHaveText('Tu visita ha terminado')
  await expectEnded(page)
  await expect(page.getByText('No válida ahora', { exact: true })).toHaveCount(0)
})

test('EV-05 on Gimnasio the count falls after a check-out and the Check-in tab shows the ended view', async ({ page, baseURL, playwright }) => {
  only('AI')
  await withOccupancy(2, async () => {
    const { id } = await startVisit(page, baseURL)
    await page.goto('/gym')
    await expect(gymCount(page)).toHaveText('3')
    await deskCheckOut(playwright.request, baseURL, id)
    await expect(gymCount(page)).toHaveText('2', { timeout: POLL_WAIT })
    await nav(page).getByRole('link', { name: 'Check-in' }).click()
    await expectEnded(page)
  })
})

test('EV-06 a visit that ends while the person is on Mi cuenta shows as ended from the Check-in tab', async ({ page, baseURL, playwright }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL)
  await page.goto('/account')
  await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible()
  await deskCheckOut(playwright.request, baseURL, id)
  await nav(page).getByRole('link', { name: 'Check-in' }).click()
  await expectEnded(page)
})

test('EV-07 a phone that was closed and reopened shows the ended view', async ({ page, baseURL, playwright, context }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL)
  await openCard(page)
  await page.close()
  await deskCheckOut(playwright.request, baseURL, id)
  const reopened = await context.newPage()
  await reopened.goto('/check-in')
  await expectEnded(reopened)
})

// ------------------------------------------------------------------------------------------------ Continuar

test('EV-10 Continuar returns to the ready screen with the hold button', async ({ page, baseURL, playwright }) => {
  only('AI')
  await endedByDesk(page, baseURL, playwright.request)
  await continuar(page).click()
  await expectReady(page)
})

test('EV-11 after Continuar a reload still shows the ready screen', async ({ page, baseURL, playwright }) => {
  only('AI')
  await endedByDesk(page, baseURL, playwright.request)
  await continuar(page).click()
  await expectReady(page)
  await page.reload()
  await expectReady(page)
  await expect(page.getByText('Tu visita ha terminado', { exact: true })).toHaveCount(0)
})

test('EV-12 another browser of the same person still shows the ended view', async ({ page, baseURL, playwright, browser }) => {
  only('AI')
  const { member } = await endedByDesk(page, baseURL, playwright.request)
  await continuar(page).click()
  await expectReady(page)
  const other = await secondPhone(browser, baseURL)
  try {
    await signInApi(other.page.request, baseURL!, member)
    await other.page.goto('/check-in')
    await expectEnded(other.page)
  } finally { await other.context.close() }
})

test('EV-13 with storage blocked Continuar works but the ended view returns after a reload', async ({ page, baseURL, playwright }) => {
  only('AI')
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError') } })
  })
  await endedByDesk(page, baseURL, playwright.request)
  await continuar(page).click()
  await expectReady(page)
  await page.reload()
  await expectEnded(page)
})

test('EV-14 offline, Continuar is disabled and the offline banner shows', async ({ page, baseURL, playwright, context }) => {
  only('AI')
  await endedByDesk(page, baseURL, playwright.request)
  await context.setOffline(true)
  await expect(page.locator('.user-offline')).toBeVisible()
  await expect(continuar(page)).toBeDisabled()
  await expect(lead(page)).toHaveText('Tu visita ha terminado')
})

test('EV-15 Continuar after a Check In on another phone sends the first phone to sign in', async ({ page, baseURL, playwright, browser }) => {
  only('AI')
  const { member } = await endedByDesk(page, baseURL, playwright.request)
  const other = await secondPhone(browser, baseURL)
  try {
    await signInApi(other.page.request, baseURL!, member)
    await checkInApi(other.page.request, baseURL)
    await continuar(page).click()
    await expect(page).toHaveURL(/\/sign-in/)
    await expect(page.getByText('Iniciaste sesión en otro dispositivo', { exact: true })).toBeVisible()
  } finally { await other.context.close() }
})

test('EV-16 after Continuar a new hold starts a second visit and the count rises again', async ({ page, baseURL, playwright }) => {
  only('AI')
  await withOccupancy(2, async () => {
    const { member, id } = await endedByDesk(page, baseURL, playwright.request)
    await continuar(page).click()
    await expectReady(page)
    await hold(page)
    await expectGymId(page)
    const next = await openVisitId(page, baseURL)
    expect(next).not.toBeNull()
    expect(next).not.toBe(id)
    expect(sessionCount(member)).toBe(2)
    await nav(page).getByRole('link', { name: 'Gimnasio' }).click()
    await expect(gymCount(page)).toHaveText('3')
  })
})

test('EV-17 a visit checked out in the same second shows a duration of at most two seconds', async ({ page, baseURL, playwright }) => {
  only('AI')
  const desk = await deskSignIn(playwright.request, baseURL)
  try {
    const { id } = await startVisit(page, baseURL)
    const answer = await checkOutRaw(desk, id)
    expect(answer.status, JSON.stringify(answer.body)).toBe(200)
    await page.goto('/check-in')
    await expectEnded(page)
    await expect(duration(page)).toHaveText(/^00:00:0[0-2]$/)
    const entry = minutesOfDay((await times(page).nth(0).textContent())!)
    const exit = minutesOfDay((await times(page).nth(1).textContent())!)
    expect(exit).toBeGreaterThanOrEqual(entry)
  } finally { await desk.context.dispose() }
})

// --------------------------------------------------------------------------------------- the 2-hour close

test('EV-28 a card open at 1:59:40 becomes the ended view within one poll after the two hours', async ({ page, baseURL }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL)
  ageVisit(id, '1 hour 59 minutes 40 seconds')
  await openCard(page)
  await expect(duration(page)).toHaveText(/^01:59:\d{2}$/)
  await expect(lead(page)).toHaveText('Tu visita ha terminado', { timeout: 60_000 })
  await expectEnded(page, { reason: AUTO_REASON })
  await expect(duration(page)).toHaveText('02:00:00')
})

// ------------------------------------------------------------------------------------------------- end of term

test('EV-36 an athlete whose visit ended with the term sees the athlete view and can still Check In', async ({ page, baseURL }) => {
  only('AI')
  const { id } = await startVisit(page, baseURL, { kind: 'athlete', sport: 'Voleibol' })
  moveVisitToPastTermEnd(id)
  await page.goto('/check-in')
  await expectEnded(page, { reason: CLOSED_REASON, athlete: true })
  await expect(page.getByText('Voleibol', { exact: true })).toBeVisible()
  await continuar(page).click()
  await expectReady(page)
  await hold(page)
  await expectGymId(page)
})

// ----------------------------------------------------------------------------------------------- other effects

test('EV-40 signing out and in again keeps the visit open and the desk can still end it', async ({ page, baseURL, playwright }) => {
  only('AI')
  const { member, id } = await startVisit(page, baseURL)
  await openCard(page)
  const entry = await times(page).first().textContent()
  await page.goto('/account')
  await page.getByRole('link', { name: /^Ajustes/ }).click()
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
  await signInUser(page, member.email, member.password)
  await page.goto('/check-in')
  await expect(active(page)).toBeVisible()
  await expect(times(page).first()).toHaveText(entry!)
  await deskCheckOut(playwright.request, baseURL, id)
})

test('EV-41 with a second phone, the desk check-out ends the visit on the new phone and signs the old one out', async ({ page, baseURL, playwright, browser }) => {
  only('AI')
  const { member, id } = await startVisit(page, baseURL)
  await openCard(page)
  const other = await secondPhone(browser, baseURL)
  try {
    await signInApi(other.page.request, baseURL!, member)
    await other.page.goto('/check-in')
    await expect(active(other.page)).toBeVisible()
    await deskCheckOut(playwright.request, baseURL, id)
    await other.page.reload()
    await expectEnded(other.page)
    await visibilityPoll(page)
    await expect(page).toHaveURL(/\/sign-in/)
    await expect(page.getByText('Iniciaste sesión en otro dispositivo', { exact: true })).toBeVisible()
  } finally { await other.context.close() }
})

test('EV-44 a failed refresh on Continuar keeps the ended view and shows the offline state', async ({ page, baseURL, playwright }) => {
  only('AI')
  await endedByDesk(page, baseURL, playwright.request)
  await page.route('**/api/user/check-in', (route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"server_error"}}' }) : route.fallback())
  await continuar(page).click()
  await expect(page.locator('.user-offline')).toBeVisible()
  await expect(lead(page)).toHaveText('Tu visita ha terminado')
  expect(await page.evaluate(() => localStorage.getItem('checkIn.dismissedSession'))).toBeNull()
})

test('EV-46 the tab bar leads away and back and the ended view returns until Continuar', async ({ page, baseURL, playwright }) => {
  only('AI')
  await endedByDesk(page, baseURL, playwright.request)
  await nav(page).getByRole('link', { name: 'Gimnasio' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Gimnasio' })).toBeVisible()
  await nav(page).getByRole('link', { name: 'Check-in' }).click()
  await expectEnded(page)
  await continuar(page).click()
  await expectReady(page)
})

// ------------------------------------------------------------------------------------------------------------
// Closure rows come last: a running closure ends every other open visit that began before it.

test.describe('closures', () => {

  test('EV-45 an English account sees the three end reasons in English', async ({ page, baseURL, playwright }) => {
    only('AI')
    const english = async (reason: string) => {
      await expect(lead(page)).toHaveText('Your visit has ended')
      await expect(page.getByText('Session ended', { exact: true })).toBeVisible()
      await expect(page.getByText('Entry', { exact: true })).toBeVisible()
      await expect(page.getByText('Exit', { exact: true })).toBeVisible()
      await expect(page.getByText('Total duration', { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible()
      await expect(page.locator('.check-in-caption')).toHaveText(reason)
    }
    const first = await startVisit(page, baseURL, { locale: 'en' })
    await deskCheckOut(playwright.request, baseURL, first.id)
    await page.goto('/check-in')
    await english('Your exit was registered by the staff.')

    const second = await startVisit(page, baseURL, { locale: 'en' })
    ageVisit(second.id, '2 hours 5 minutes')
    await page.goto('/check-in')
    await english('The session closed automatically.')

    const third = await startVisit(page, baseURL, { locale: 'en' })
    backdateOpenVisit(third.member, 10)
    const closure = addClosure()
    try {
      await page.goto('/check-in')
      await english('The session ended because the gym closed.')
    } finally { deleteSlot(closure) }
  })
})
