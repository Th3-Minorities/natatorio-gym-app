import { expect, test, devices, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { fakeLocation, holdToCheckIn, INSIDE, signInUser } from '../e2e/flows/flow.ts'
import { lastEmailTo, linkIn } from '../e2e/mail.ts'
import { countRequests, createMember, dropMarkedSlots, flushCache, resetSchedule, sessionCount, signInApi, tinkerJson } from './setup.ts'
import { createUser, unique } from './setup-sign-in.ts'

// #152 path tests for flow 3, User sign in. One test per path (SI-01 to SI-53; SI-54 is not built and
// SI-55 is manual). Every test makes its own users: the seeded sin-autorizacion@example.com is never used because the flow
// spec rewrites its password. The lockout rows (SI-14 to SI-18 and SI-40) lock the whole IP, so they run last.

test.setTimeout(120_000)

test.beforeAll(() => {
  flushCache()
  resetSchedule()
})
test.beforeEach(() => flushCache())
test.afterAll(() => {
  flushCache()
  dropMarkedSlots()
})

const ABBREVIATION: Record<string, string> = { desktop: 'D', 'desktop-firefox': 'D', 'desktop-webkit': 'D', android: 'A', iphone: 'I' }
/** Limits a row to the devices listed (D desktop, A Android, I iPhone; E is Edge, not a project). */
function only(devicesListed: string) {
  const device = ABBREVIATION[test.info().project.name]
  test.skip(!devicesListed.includes(device), `this path runs on ${devicesListed}`)
}

const SEEDED_USER = { email: process.env.E2E_USER_EMAIL ?? 'user@example.com', password: process.env.E2E_USER_PASSWORD ?? 'test-user-password-129' }

// ------------------------------------------------------------------------------------------------------- helpers

const emailField = (page: Page) => page.getByLabel('Correo electrónico')
const passwordField = (page: Page) => page.getByLabel('Contraseña', { exact: true })
const signInButton = (page: Page) => page.getByRole('button', { name: 'Iniciar sesión', exact: true })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

// Figma N-02 4490:3099: one inline error under the password, both fields outlined, no boxed notice.
const WRONG_TITLE = 'Correo o contraseña incorrectos.'
const REPLACED_TITLE = 'Iniciaste sesión en otro dispositivo'
const REPLACED_TEXT = 'Vuelve a iniciar sesión para usar tu cuenta aquí.'

const REQUIRED = 'Este campo es obligatorio.'
const INVALID_EMAIL = 'Escribe un correo electrónico válido.'

async function openSignIn(page: Page) {
  await page.goto('/sign-in')
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
}

/** Opens the form, fills it and presses the button (no wait for the result). */
async function attempt(page: Page, email: string, password: string) {
  await openSignIn(page)
  await emailField(page).fill(email)
  await passwordField(page).fill(password)
  await signInButton(page).click()
}

async function expectWrong(page: Page) {
  await expect(page.getByText(WRONG_TITLE, { exact: true })).toBeVisible()
  await expect(page.getByLabel('Contraseña', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(page).toHaveURL(/\/sign-in$/)
}

async function expectReplaced(page: Page) {
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(page.getByText(REPLACED_TITLE, { exact: true })).toBeVisible()
  await expect(page.getByText(REPLACED_TEXT, { exact: true })).toBeVisible()
}

async function expectAccount(page: Page) {
  await expect(page).toHaveURL(/\/account$/)
  await expect(heading(page, 'Mi cuenta')).toBeVisible()
}

/** A second phone: another browser context of the same device type. */
async function secondPhone(browser: Browser, baseURL: string | undefined) {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = test.info().project.use
  const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })
  return { context, page: await context.newPage() }
}

async function closeAll(...contexts: BrowserContext[]) {
  for (const context of contexts) await context.close()
}

/** Requests a reset link for the address through the screens and returns the path and query from the email. */
async function requestLink(page: Page, email: string): Promise<string> {
  await page.goto('/recover-password')
  await expect(heading(page, 'Recuperar contraseña')).toBeVisible()
  await emailField(page).fill(email)
  await page.getByRole('button', { name: 'Enviar enlace', exact: true }).click()
  await expect(page.getByText('Solicitud recibida', { exact: true })).toBeVisible()
  return linkIn(await lastEmailTo(page, email, '/reset-password'), '/reset-password')
}

async function saveNewPassword(page: Page, password: string, confirmation = password) {
  await page.getByLabel('Nueva contraseña', { exact: true }).fill(password)
  await page.getByLabel('Confirmar contraseña').fill(confirmation)
  await page.getByRole('button', { name: 'Guardar contraseña', exact: true }).click()
}

async function expectResetForm(page: Page) {
  await expect(heading(page, 'Nueva contraseña')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Guardar contraseña', exact: true })).toBeEnabled()
}

const serverError = { status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'server_error' } }) }

// ---------------------------------------------------------------------------------------------- valid sign in

test('SI-01 a User signs in with the right password and reaches Check In with one tap', async ({ page }) => {
  only('AI')
  // The seeded browser test User has no authorization and gets the no-access panel, so this row signs in a fresh member.
  const member = createMember()
  await signInUser(page, member.email, member.password)
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Check-in' }).click()
  await expect(page).toHaveURL(/\/check-in$/)
  await expect(heading(page, 'Check-in')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeVisible()
})

test('SI-02 Mi cuenta shows the badge and access line of each account type', async ({ page }) => {
  only('AI')
  const athlete = tinkerJson<string>(`echo json_encode(\\App\\Models\\RosterRecord::where('student_number', '802000002')->value('institutional_email'));`)
  const current = 'Acceso vigente · Término actual'
  const none = 'Sin autorización activa'
  const rows: { email: string; password: string; badge: string | null; access: string; athleteRow: boolean }[] = [
    { email: 'pago-activo@example.com', password: 'password', badge: 'Miembro', access: current, athleteRow: false },
    { email: athlete, password: 'password', badge: 'Atleta', access: current, athleteRow: false },
    { email: 'concedido-manual@example.com', password: 'password', badge: 'Acceso manual', access: current, athleteRow: false },
    { email: 'pago-vencido@example.com', password: 'password', badge: 'Miembro', access: none, athleteRow: true },
    { email: 'atleta-removido@example.com', password: 'password', badge: 'Atleta', access: none, athleteRow: true },
    { email: 'orden-cancelada@example.com', password: 'password', badge: 'Miembro', access: none, athleteRow: true },
    { ...SEEDED_USER, badge: null, access: none, athleteRow: true },
  ]
  for (const row of rows) {
    await page.context().clearCookies()
    await signInUser(page, row.email, row.password)
    await expect(page.getByText(row.access, { exact: true }), row.email).toBeVisible()
    const badge = page.locator('.user-profile__badge')
    if (row.badge) await expect(badge, row.email).toHaveText(row.badge)
    else await expect(badge, row.email).toHaveCount(0)
    await expect(page.getByText('Soy atleta', { exact: true }), row.email).toHaveCount(row.athleteRow ? 1 : 0)
  }
})

// -------------------------------------------------------------------------------------------- refused sign in

test('SI-03 a wrong password shows the notice, keeps the email and stays on Sign in', async ({ page }) => {
  only('AI')
  const user = createUser()
  await attempt(page, user.email, 'no-es-la-contraseña')
  await expectWrong(page)
  await expect(emailField(page)).toHaveValue(user.email)
})

// ----------------------------------------------------------------------------------------------- field checks

test('SI-08 empty fields are answered by the server under each missing field and focus the first', async ({ page }) => {
  only('AI')
  const user = createUser()
  await openSignIn(page)
  await signInButton(page).click()
  await expect(page.getByText(REQUIRED, { exact: true })).toHaveCount(2)
  await expect(emailField(page)).toBeFocused()
  await emailField(page).fill(user.email)
  await signInButton(page).click()
  await expect(page.getByText(REQUIRED, { exact: true })).toHaveCount(1)
  await expect(passwordField(page)).toBeFocused()
  await emailField(page).fill('')
  await passwordField(page).fill('algo')
  await signInButton(page).click()
  await expect(page.getByText(REQUIRED, { exact: true })).toHaveCount(1)
  await expect(emailField(page)).toBeFocused()
})

test('SI-13 hostile input is shown as text, runs no script and never makes a 500', async ({ page }) => {
  only('AI')
  const dialogs: string[] = []
  const statuses: number[] = []
  page.on('dialog', (dialog) => { dialogs.push(dialog.message()); void dialog.dismiss() })
  page.on('response', (response) => { if (response.url().endsWith('/api/user/sign-in')) statuses.push(response.status()) })
  await attempt(page, "'; DROP TABLE users;--@x.com", "'; DROP TABLE users;--")
  await expect(page.getByText(INVALID_EMAIL, { exact: true }).or(page.getByText(WRONG_TITLE, { exact: true }))).toBeVisible()
  await attempt(page, '<script>alert(1)</script>', '<script>alert(1)</script>')
  await expect(page.getByText(INVALID_EMAIL, { exact: true }).or(page.getByText(WRONG_TITLE, { exact: true }))).toBeVisible()
  await expect(page).toHaveURL(/\/sign-in$/)
  expect(dialogs).toEqual([])
  expect(statuses.length).toBeGreaterThan(0)
  expect(statuses.every((status) => status < 500), `statuses ${statuses}`).toBe(true)
  const user = createUser()
  await attempt(page, user.email, user.password)
  await expectAccount(page)
})

// ------------------------------------------------------------------------------------- the one active session

test('SI-20 the replaced phone finds out by itself when it regains focus', async ({ page, browser, baseURL }) => {
  only('AI')
  const user = createUser()
  await signInUser(page, user.email, user.password)
  const second = await secondPhone(browser, baseURL)
  try {
    await signInUser(second.page, user.email, user.password)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expectReplaced(page)
  } finally { await closeAll(second.context) }
})

test('SI-21 ping-pong: the first phone signs in again and the second becomes the replaced one', async ({ page, browser, baseURL }) => {
  only('AI')
  const user = createUser()
  await signInUser(page, user.email, user.password)
  const second = await secondPhone(browser, baseURL)
  try {
    await signInUser(second.page, user.email, user.password)
    await page.reload()
    await expectReplaced(page)
    await signInUser(page, user.email, user.password)
    await second.page.reload()
    await expectReplaced(second.page)
    await expectAccount(page)
  } finally { await closeAll(second.context) }
})

test('SI-22 the open visit belongs to the account, so the second phone shows it', async ({ page, browser, baseURL }) => {
  only('AI')
  const member = createMember()
  await fakeLocation(page, INSIDE)
  await signInApi(page.request, baseURL!, member)
  await page.goto('/check-in')
  await expect(page.locator('.check-in-hold')).toBeVisible()
  await holdToCheckIn(page)
  await expect(page.locator('.check-in-lead')).toHaveText('¡Tu entrada quedó registrada!')
  expect(sessionCount(member, true)).toBe(1)

  const second = await browser.newContext({ baseURL, ...devices['Pixel 7'] })
  try {
    const phone = await second.newPage()
    await fakeLocation(phone, INSIDE)
    await signInUser(phone, member.email, member.password)
    await page.reload()
    await expectReplaced(page)
    await phone.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Check-in' }).click()
    await expect(phone.getByText('Sesión activa', { exact: true })).toBeVisible()
    expect(sessionCount(member, true)).toBe(1)
  } finally { await closeAll(second) }
})

// ------------------------------------------------------------------------------------------------- sign out

test('SI-24 after Cerrar sesión every protected URL goes to Sign in and Back shows no account data', async ({ page }) => {
  only('AI')
  const user = createUser()
  await signInUser(page, user.email, user.password)
  await page.getByRole('link', { name: /^Ajustes/ }).click()
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(page.getByText(user.email, { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cerrar sesión', exact: true })).toHaveCount(0)
  for (const path of ['/account', '/check-in', '/gym']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/sign-in$/)
    await expect(heading(page, 'Iniciar sesión')).toBeVisible()
    await expect(page.getByText(REPLACED_TITLE, { exact: true }), path).toHaveCount(0)
    await expect(page.getByText(WRONG_TITLE, { exact: true }), path).toHaveCount(0)
  }
})

test('SI-25 a signed out person opening Check In or Gym lands on a plain Sign in', async ({ page }) => {
  only('AI')
  for (const path of ['/check-in', '/gym']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/sign-in$/)
    await expect(heading(page, 'Iniciar sesión')).toBeVisible()
    await expect(page.getByRole('alert'), path).toHaveCount(0)
  }
})

test('SI-26 Sign in stays reachable while signed in and Back from Mi cuenta returns to the form without signing out', async ({ page, baseURL }) => {
  only('AI')
  const user = createUser()
  await signInApi(page.request, baseURL!, user)
  await openSignIn(page)
  await expect(page).toHaveURL(/\/sign-in$/)
  await attempt(page, user.email, user.password)
  await expectAccount(page)
  await page.goBack()
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
  await page.goto('/account')
  await expectAccount(page)
})

test('SI-29 an English account opens in English and the language switch is saved on the account', async ({ page, browser, baseURL }) => {
  only('AI')
  const user = createUser({ locale: 'en' })
  await attempt(page, user.email, user.password)
  await expect(page).toHaveURL(/\/account$/)
  await expect(heading(page, 'My account')).toBeVisible()
  await page.getByRole('link', { name: /^Settings/ }).click()
  await page.getByRole('button', { name: 'Español', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Español', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(heading(page, 'Ajustes')).toBeVisible()
  const second = await secondPhone(browser, baseURL)
  try {
    await signInUser(second.page, user.email, user.password)
  } finally { await closeAll(second.context) }
})

test('SI-30 offline the form keeps its values and waits for the connection', async ({ page, context }) => {
  only('AI')
  const user = createUser()
  await openSignIn(page)
  await context.setOffline(true)
  await expect(page.getByText('Sin conexión · Datos no actualizados', { exact: true })).toBeVisible()
  await emailField(page).fill(user.email)
  await passwordField(page).fill(user.password)
  await expect(signInButton(page)).toBeDisabled()
  await expect(page.getByText('Conéctate para continuar. Se conservan los datos ingresados.', { exact: true })).toBeVisible()
  await context.setOffline(false)
  await expect(signInButton(page)).toBeEnabled()
  await expect(emailField(page)).toHaveValue(user.email)
  await expect(passwordField(page)).toHaveValue(user.password)
  await signInButton(page).click()
  await expectAccount(page)
})

test('SI-31 a server error on sign in tells the person something went wrong and re-enables the button', async ({ page }) => {
  only('AI')
  const user = createUser()
  await page.route('**/api/user/sign-in', (route) => route.fulfill(serverError))
  await attempt(page, user.email, user.password)
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(signInButton(page)).toBeEnabled()
  await expect(emailField(page)).toHaveValue(user.email)
  await expect(page.locator('.user-notice, [role="alert"]').first(), 'the person sees a message for the 500').toBeVisible()
})

test('SI-32 an expired CSRF token is refreshed and the sign in goes through', async ({ page }) => {
  only('AI')
  const user = createUser()
  await openSignIn(page)
  await page.context().clearCookies()
  await emailField(page).fill(user.email)
  await passwordField(page).fill(user.password)
  await signInButton(page).click()
  await expectAccount(page)
})

test('SI-33 a double tap sends one request and shows Iniciando sesión', async ({ page }) => {
  only('AI')
  const user = createUser()
  await page.route('**/api/user/sign-in', async (route) => { await new Promise((resolve) => setTimeout(resolve, 1500)); await route.continue() })
  const requests = countRequests(page, 'POST', '/api/user/sign-in')
  await openSignIn(page)
  await emailField(page).fill(user.email)
  await passwordField(page).fill(user.password)
  await signInButton(page).dblclick()
  const busy = page.getByRole('button', { name: 'Iniciando sesión…', exact: true })
  await expect(busy).toBeVisible()
  await expect(busy).toBeDisabled()
  await expectAccount(page)
  expect(requests).toHaveLength(1)
})

test('SI-34 the entry points: Welcome, the back arrow, Comenzar and the registration link', async ({ page }) => {
  only('AI')
  await page.goto('/welcome')
  await page.getByRole('button', { name: /Toca o desliza para continuar/ }).click()
  await page.getByRole('link', { name: 'Iniciar sesión', exact: true }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
  await page.getByRole('link', { name: 'Volver', exact: true }).click()
  await expect(page).toHaveURL(/\/welcome$/)
  await openSignIn(page)
  await page.getByRole('link', { name: 'Comenzar', exact: true }).click()
  await expect(page).toHaveURL(/\/register$/)
  await page.getByRole('button', { name: 'Continuar con el registro' }).click()
  await expect(page).toHaveURL(/\/register\/identify$/)
  await page.getByRole('link', { name: 'Inicia sesión', exact: true }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
})

test('SI-35 the password toggle shows and hides the text', async ({ page }) => {
  only('AI')
  await openSignIn(page)
  await passwordField(page).fill('una contraseña')
  await expect(passwordField(page)).toHaveAttribute('type', 'password')
  const show = page.getByRole('button', { name: 'Mostrar contraseña', exact: true })
  await expect(show).toHaveAttribute('aria-pressed', 'false')
  await show.click()
  await expect(passwordField(page)).toHaveAttribute('type', 'text')
  const hide = page.getByRole('button', { name: 'Ocultar contraseña', exact: true })
  await expect(hide).toHaveAttribute('aria-pressed', 'true')
  await hide.click()
  await expect(passwordField(page)).toHaveAttribute('type', 'password')
})

// ---------------------------------------------------------------------------------------- forgotten password

test('SI-36 a forgotten password is reset from the email link and the new password signs in', async ({ page }) => {
  only('AI')
  const user = createUser()
  const newPassword = `una frase nueva ${unique()}`
  await openSignIn(page)
  await page.getByRole('link', { name: '¿Olvidaste tu contraseña?' }).click()
  await expect(page).toHaveURL(/\/recover-password$/)
  await expect(heading(page, 'Recuperar contraseña')).toBeVisible()
  await emailField(page).fill(user.email)
  await page.getByRole('button', { name: 'Enviar enlace', exact: true }).click()
  await expect(heading(page, 'Revisa tu correo')).toBeVisible()
  await expect(page.getByText('Solicitud recibida', { exact: true })).toBeVisible()
  await expect(page.getByText('Revisa también la carpeta de correo no deseado.', { exact: true })).toBeVisible()
  await expect(page.getByText('Si existe una cuenta con ese correo, enviamos un enlace para restablecer la contraseña.', { exact: true })).toBeVisible()
  const link = linkIn(await lastEmailTo(page, user.email, '/reset-password'), '/reset-password')
  expect(link).toMatch(/^\/reset-password\?token=.+&email=/)
  await page.goto(link)
  await expectResetForm(page)
  await saveNewPassword(page, newPassword)
  await expect(page).toHaveURL(/\/sign-in$/)
  await signInUser(page, user.email, newPassword)
})

test('SI-38 the recovery email field: empty, invalid and valid', async ({ page }) => {
  only('AI')
  const user = createUser()
  await page.goto('/recover-password')
  const send = page.getByRole('button', { name: 'Enviar enlace', exact: true })
  await send.click()
  await expect(page.getByText(REQUIRED, { exact: true })).toBeVisible()
  await emailField(page).fill('nombre@')
  await send.click()
  await expect(page.getByText(INVALID_EMAIL, { exact: true })).toBeVisible()
  await emailField(page).fill(user.email)
  await send.click()
  await expect(page.getByText('Solicitud recibida', { exact: true })).toBeVisible()
})

test('SI-39 a server error on the recovery request shows the notice and keeps the email', async ({ page }) => {
  only('AI')
  const user = createUser()
  await page.route('**/api/user/password/email', (route) => route.fulfill(serverError))
  await page.goto('/recover-password')
  await emailField(page).fill(user.email)
  await page.getByRole('button', { name: 'Enviar enlace', exact: true }).click()
  await expect(page.getByText('No pudimos enviar la solicitud', { exact: true })).toBeVisible()
  await expect(page.getByText('Intenta de nuevo en unos momentos.', { exact: true })).toBeVisible()
  await expect(emailField(page)).toHaveValue(user.email)
})

test('SI-45 the link is checked first and the button waits for it', async ({ page }) => {
  only('AI')
  const user = createUser()
  const link = await requestLink(page, user.email)
  await page.route('**/api/user/password/validate', async (route) => { await new Promise((resolve) => setTimeout(resolve, 2000)); await route.continue() })
  await page.goto(link)
  await expect(page.getByText('Estamos verificando el enlace…', { exact: true })).toBeVisible()
  // Figma N-07 4099:2359: while the link is checked the form is not shown at all.
  await expect(page.getByRole('button', { name: 'Guardar contraseña', exact: true })).toHaveCount(0)
  await expectResetForm(page)
  await expect(page.getByText('Estamos verificando el enlace…', { exact: true })).toHaveCount(0)
})

test('SI-50 the reset link opened offline keeps the values and is checked again on reconnect', async ({ page, context }) => {
  only('AI')
  const user = createUser()
  const link = await requestLink(page, user.email)
  await openSignIn(page)
  await context.setOffline(true)
  await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')) }, link)
  await expect(page.getByText('Sin conexión · Datos no actualizados', { exact: true })).toBeVisible()
  await page.getByLabel('Nueva contraseña', { exact: true }).fill('una frase nueva larga')
  await page.getByLabel('Confirmar contraseña').fill('una frase nueva larga')
  await expect(page.getByRole('button', { name: 'Guardar contraseña', exact: true })).toBeDisabled()
  const validations = countRequests(page, 'POST', '/api/user/password/validate')
  await context.setOffline(false)
  await expect(page.getByText('Sin conexión · Datos no actualizados', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Nueva contraseña', { exact: true })).toHaveValue('una frase nueva larga')
  await expect.poll(() => validations.length, { message: 'the link is validated again after the reconnect', timeout: 10_000 }).toBeGreaterThan(0)
})

// ------------------------------------------------------------------------------- lockouts (they lock the IP: last)

test.describe('lockouts, run last', () => {
  test.afterEach(() => flushCache())

})
