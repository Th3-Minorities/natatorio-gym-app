import { expect, test, type APIRequest, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { ADMIN, STAFF } from '../e2e/flows/flow.ts'

import { countRequests, flushCache } from './setup.ts'
import { deskSignIn, type Desk } from './setup-end-of-visit.ts'
import { unique } from './setup-sign-in.ts'
import {
  audit, createStaff, inviteApi, inviteLink,
  resetLink, staffApi, staffCountByEmail, uniquePassword, waitForLink,
  type StaffPerson,
} from './setup-staff.ts'

// #152 path tests for flow 8, Staff accounts (the desktop dashboard). One test per built path (SA-01 to
// SA-94; SA-95 is a note). Every test makes its own staff accounts: the seeded admin@example.com and staff@example.com are only
// signed in with, never changed. The sign-in lock counters live in the cache and are shared by every staff test on the stack, so
// the cache is flushed before each test and the lockout rows (SA-13 to SA-16) run last.

test.setTimeout(150_000)

test.beforeAll(() => flushCache())
test.beforeEach(() => flushCache())
// oxlint-disable-next-line no-empty-pattern -- Playwright passes fixtures first; this hook only needs testInfo.
test.afterEach(({}, info) => {
  if (/^SA-(13|14|15|16|36|50|61) /.test(info.title)) flushCache()
})
test.afterAll(() => flushCache())

const ABBREVIATION: Record<string, string> = { desktop: 'D', 'desktop-firefox': 'D', 'desktop-webkit': 'D', android: 'A', iphone: 'I' }
/** Limits a row to the devices listed (D desktop, A Android, I iPhone). */
function only(devicesListed: string) {
  const device = ABBREVIATION[test.info().project.name]
  test.skip(!devicesListed.includes(device), `this path runs on ${devicesListed}`)
}

const SEEDED_STAFF = { email: STAFF.email, password: STAFF.password, name: 'Recepción de prueba' }

// ------------------------------------------------------------------------------------------------------- helpers

const emailField = (page: Page) => page.getByLabel('Correo electrónico')
const passwordField = (page: Page) => page.getByLabel('Contraseña', { exact: true })
const signInButton = (page: Page) => page.getByRole('button', { name: /^Iniciar(ndo)? sesión/ })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })
const signOutButton = (page: Page) => page.getByRole('button', { name: 'Cerrar sesión', exact: true })
const rowOf = (page: Page, email: string) => page.getByRole('row').filter({ hasText: email })
const teamLink = (page: Page) => page.getByRole('link', { name: 'Cuentas del staff', exact: true })

const WRONG_TITLE = 'No pudimos iniciar sesión'
const WRONG_TEXT = 'Verifica tu correo y contraseña e intenta de nuevo.'
const REQUIRED = 'Este campo es obligatorio.'

const SERVER_ERROR = 'Algo salió mal de nuestro lado. Intenta más tarde.'

type Credentials = { email: string; password: string }

async function openSignIn(page: Page, path = '/staff') {
  await page.goto(path)
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
}

async function fillSignIn(page: Page, email: string, password: string) {
  await emailField(page).fill(email)
  await passwordField(page).fill(password)
}

/** Opens the form, fills it and presses the button (no wait for the result). */
async function attempt(page: Page, email: string, password: string, path = '/staff') {
  await openSignIn(page, path)
  await fillSignIn(page, email, password)
  await signInButton(page).click()
}

/** Signs in through the screen and waits for the dashboard. */
async function signInUi(page: Page, who: Credentials, path = '/staff') {
  await attempt(page, who.email, who.password, path)
  await expect(signOutButton(page)).toBeVisible()
}

async function expectWrong(page: Page) {
  await expect(page.getByText(WRONG_TITLE, { exact: true })).toBeVisible()
  await expect(page.getByText(WRONG_TEXT, { exact: true })).toBeVisible()
}

async function expectHeader(page: Page, name: string, role: 'Staff' | 'Administrador') {
  await expect(page.getByText(`${name} · ${role}`, { exact: true })).toBeVisible()
}

async function openTeam(page: Page) {
  await teamLink(page).click()
  await expect(heading(page, 'Cuentas del staff')).toBeVisible()
  await expect(page.getByRole('table')).toBeVisible()
}

/** Signs an Administrator in and opens A-15. */
async function signInTeam(page: Page, who: Credentials) {
  await signInUi(page, who)
  await openTeam(page)
}

/** A second browser context of the same project (another computer). */
async function otherComputer(browser: Browser, baseURL: string | undefined) {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = test.info().project.use
  const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })
  return { context, page: await context.newPage() }
}

async function closeAll(...contexts: (BrowserContext | Desk)[]) {
  for (const item of contexts) await ('context' in item ? item.context.dispose() : item.close())
}

/** A request context signed in as a staff account. */
function desk(playwright: { request: APIRequest }, baseURL: string | undefined, who: Credentials) {
  return deskSignIn(playwright.request, baseURL, who)
}

async function setNewPassword(page: Page, button: string, password: string, confirmation = password) {
  await page.getByLabel('Nueva contraseña', { exact: true }).fill(password)
  await page.getByLabel('Confirmar contraseña', { exact: true }).fill(confirmation)
  await page.getByRole('button', { name: button, exact: true }).click()
}

async function savePassword(page: Page, button: string, password: string) {
  await setNewPassword(page, button, password)
  await expect(page.getByRole('alert')).toContainText('Contraseña guardada')
}

const resetForm = (page: Page) => heading(page, 'Restablecer contraseña')
const inviteForm = (page: Page) => heading(page, 'Crear tu contraseña')

/** Fails the first call to a path with a server error (after a short wait, so the checking state shows), then lets calls through. */
async function failFirstCall(page: Page, glob: string) {
  let first = true
  await page.route(glob, async (route) => {
    if (!first) return route.continue()
    first = false
    await new Promise((resolve) => setTimeout(resolve, 800))
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'server_error' } }) })
  })
}

async function noHorizontalScroll(page: Page) {
  const wide = await page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
  expect(wide, 'horizontal overflow in pixels').toBeLessThanOrEqual(0)
}

/** Fills the invite dialog and presses the send button. */
async function fillInvite(page: Page, name: string, email: string, role: 'Staff' | 'Administrador' = 'Staff') {
  await page.getByRole('button', { name: 'Invitar', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Invitar al equipo' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Nombre completo').fill(name)
  await dialog.getByLabel('Correo electrónico').fill(email)
  await dialog.getByRole('radio', { name: role, exact: true }).check()
  return dialog
}

async function invitePerson(page: Page, name: string, email: string, role: 'Staff' | 'Administrador' = 'Staff') {
  const dialog = await fillInvite(page, name, email, role)
  await dialog.getByRole('button', { name: 'Enviar invitación' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Invitación enviada' })).toBeVisible()
}

const BASE = (baseURL: string | undefined) => baseURL!

// ------------------------------------------------------------------------------------------ sign in (N-11)

test('SA-01 the Administrator signs in, the button shows the busy text and keeps focus', async ({ page }) => {
  only('D')
  await page.route('**/api/staff/sign-in', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue()
  })
  await openSignIn(page)
  await fillSignIn(page, ADMIN.email, ADMIN.password)
  await signInButton(page).click()
  const busy = page.getByRole('button', { name: 'Iniciando sesión…', exact: true })
  await expect(busy).toBeVisible()
  // WebKit outside the GTK and WPE ports (Safari on macOS and iOS) does not focus a button on click, because
  // HTMLFormControlElement::isMouseFocusable returns false there (https://bugs.webkit.org/show_bug.cgi?id=22261#c68,
  // cited by https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus), so there
  // is no focus for the button to keep. SA-20 checks the keyboard path, where it does have focus.
  if (test.info().project.name !== 'desktop-webkit') await expect(busy).toBeFocused()
  await expectHeader(page, ADMIN.name, 'Administrador')
  await expect(page.getByText('Administración', { exact: true })).toBeVisible()
})

test('SA-02 Staff sign in without the Administration items', async ({ page }) => {
  only('D')
  await signInUi(page, SEEDED_STAFF)
  await expectHeader(page, SEEDED_STAFF.name, 'Staff')
  await expect(page.getByRole('navigation', { name: 'Menú del dashboard' }).getByRole('link', { name: 'Sesiones activas', exact: true })).toBeVisible()
  await expect(page.getByText('Administración', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Registro de auditoría', { exact: true })).toHaveCount(0)
  await expect(teamLink(page)).toHaveCount(0)
})

test('SA-03 a wrong password shows the notice and keeps what was typed', async ({ page }) => {
  only('D')
  await attempt(page, ADMIN.email, 'wrong-password')
  await expectWrong(page)
  await expect(emailField(page)).toHaveValue(ADMIN.email)
  await expect(passwordField(page)).toHaveValue('wrong-password')
  await expect(signOutButton(page)).toHaveCount(0)
  await expect(signInButton(page)).not.toHaveAttribute('aria-disabled', 'true')
})

test('SA-07 empty fields are named, nothing is sent, focus goes to the first one with an error', async ({ page }) => {
  only('D')
  await openSignIn(page)
  const sent = countRequests(page, 'POST', '/api/staff/sign-in')
  await signInButton(page).click()
  await expect(page.getByText(REQUIRED, { exact: true })).toHaveCount(2)
  await expect(emailField(page)).toBeFocused()

  await emailField(page).fill('alguien@example.com')
  await signInButton(page).click()
  await expect(page.getByText(REQUIRED, { exact: true })).toHaveCount(1)
  await expect(passwordField(page)).toBeFocused()

  await emailField(page).fill('')
  await passwordField(page).fill('algo')
  await signInButton(page).click()
  await expect(page.getByText(REQUIRED, { exact: true })).toHaveCount(1)
  await expect(emailField(page)).toBeFocused()
  expect(sent).toHaveLength(0)
})

test('SA-17 without a connection the notice shows, the typed values stay and sign in works once online', async ({ page, context }) => {
  only('D')
  const staff = createStaff()
  await openSignIn(page)
  await fillSignIn(page, staff.email, staff.password)
  await context.setOffline(true)
  await signInButton(page).click()
  await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
  await expect(page.getByText('Conéctate a internet para iniciar sesión. Conservamos lo que escribiste.', { exact: true })).toBeVisible()
  await expect(emailField(page)).toHaveValue(staff.email)
  await expect(passwordField(page)).toHaveValue(staff.password)
  await expect(signInButton(page)).toHaveAttribute('aria-disabled', 'true')
  await context.setOffline(false)
  await expect(signInButton(page)).not.toHaveAttribute('aria-disabled', 'true')
  await signInButton(page).click()
  await expectHeader(page, staff.name, 'Staff')
})

test('SA-18 a server error and a proxy page leave the person able to try again', async ({ page }) => {
  only('D')
  const staff = createStaff()
  let calls = 0
  await page.route('**/api/staff/sign-in', async (route) => {
    calls += 1
    if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'server_error' } }) })
    if (calls === 2) return route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad Gateway</h1>' })
    return route.continue()
  })
  await attempt(page, staff.email, staff.password)
  await expect(page.getByText(WRONG_TITLE, { exact: true })).toBeVisible()
  await expect(page.getByText(SERVER_ERROR, { exact: true })).toBeVisible()
  await signInButton(page).click()
  await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
  await expect(signInButton(page)).not.toHaveAttribute('aria-disabled', 'true')
  await signInButton(page).click()
  await expectHeader(page, staff.name, 'Staff')
})

test('SA-19 a lost CSRF cookie does not stop the sign-in', async ({ page, context }) => {
  only('D')
  const staff = createStaff()
  await openSignIn(page)
  await context.clearCookies()
  await fillSignIn(page, staff.email, staff.password)
  await signInButton(page).click()
  await expectHeader(page, staff.name, 'Staff')
})

test('SA-20 the sign-in works with the keyboard alone and the busy button keeps focus', async ({ page }) => {
  only('D')
  const staff = createStaff()
  await page.route('**/api/staff/sign-in', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue()
  })
  await openSignIn(page)
  await emailField(page).focus()
  await page.keyboard.type(staff.email)
  await page.keyboard.press('Tab')
  await expect(passwordField(page)).toBeFocused()
  await page.keyboard.type(staff.password)
  await page.keyboard.press('Tab')
  await expect(signInButton(page)).toBeFocused()
  // WebKit's Tab skips links unless the browser's tabsToLinks setting is on ("Press Tab to highlight each item" in
  // Safari), and Playwright's WebKit runs with it off. Option+Tab reaches links only on Apple platforms
  // (eventInvertsTabsToLinksClientCallResult in https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/EventHandler.cpp),
  // so WebKit on this Windows runner cannot Tab to the link at all.
  if (test.info().project.name !== 'desktop-webkit') {
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: '¿Olvidaste tu contraseña?' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
  }
  await page.keyboard.press('Enter')
  const busy = page.getByRole('button', { name: 'Iniciando sesión…', exact: true })
  await expect(busy).toBeFocused()
  await expectHeader(page, staff.name, 'Staff')
})

test('SA-21 a reload keeps the sign-in, sign out ends it for Back and reload too', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  await signInUi(page, admin)
  await page.reload()
  await expectHeader(page, admin.name, 'Administrador')
  await openTeam(page)
  await signOutButton(page).click()
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.goBack()
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
  await expect(signOutButton(page)).toHaveCount(0)
  await page.reload()
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
  await expect(signOutButton(page)).toHaveCount(0)
})

test('SA-22 signing out without a connection says so and keeps the sign-in', async ({ page, context }) => {
  only('D')
  const staff = createStaff()
  await signInUi(page, staff)
  await context.setOffline(true)
  await signOutButton(page).click()
  await expect(page.getByText('No se pudo cerrar sesión', { exact: true })).toBeVisible()
  await expect(page.getByText('Revisa la conexión e intenta de nuevo.', { exact: true })).toBeVisible()
  await expectHeader(page, staff.name, 'Staff')
  await context.setOffline(false)
  await signOutButton(page).click()
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
})

test('SA-23 signing out in one tab sends the other tab to Iniciar sesión with no notice', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  await signInUi(page, admin)
  const tab = await page.context().newPage()
  await tab.goto('/staff')
  await expectHeader(tab, admin.name, 'Administrador')
  await signOutButton(page).click()
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
  await teamLink(tab).click()
  await expect(heading(tab, 'Iniciar sesión')).toBeVisible()
  await expect(tab.getByRole('alert')).toHaveCount(0)
})

test('SA-24 the same account stays signed in on two computers', async ({ page, browser, baseURL }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const other = await otherComputer(browser, baseURL)
  try {
    await signInUi(page, admin)
    await signInUi(other.page, admin)
    await signOutButton(other.page).click()
    await expect(heading(other.page, 'Iniciar sesión')).toBeVisible()
    await openTeam(page)
    await page.reload()
    await expect(heading(page, 'Cuentas del staff')).toBeVisible()
  } finally { await closeAll(other.context) }
})

test('SA-26 a deep link to the team screen asks for sign in first, then opens it at the same address', async ({ page }) => {
  only('D')
  await openSignIn(page, '/staff/equipo')
  await fillSignIn(page, ADMIN.email, ADMIN.password)
  await signInButton(page).click()
  await expect(heading(page, 'Cuentas del staff')).toBeVisible()
  await expect(page).toHaveURL(/\/staff\/equipo$/)
  await expect(teamLink(page)).toHaveAttribute('aria-current', 'page')
})

// ----------------------------------------------------------------------------- idle limits (session table rewrite)

// The server clock decides the idle end, so these rows rewrite staff_last_activity_at in the session table instead of waiting.
// The "just under" case leaves 15 s of margin for the seconds the test itself takes.

// ------------------------------------------------------------------------------------ forgotten password (N-11)

test('SA-31 the forgot link opens the recovery page and the secondary link goes back', async ({ page }) => {
  only('D')
  await openSignIn(page)
  await page.getByRole('link', { name: '¿Olvidaste tu contraseña?' }).click()
  await expect(page).toHaveURL(/\/staff\/recuperar$/)
  await expect(heading(page, 'Recuperar contraseña')).toBeVisible()
  await expect(page.getByText('Escribe el correo de tu cuenta del equipo.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Enviar enlace', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Volver a iniciar sesión' }).click()
  await expect(page).toHaveURL(/\/staff$/)
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
})

async function requestReset(page: Page, email: string) {
  await page.goto('/staff/recuperar')
  await expect(heading(page, 'Recuperar contraseña')).toBeVisible()
  await emailField(page).fill(email)
  await page.getByRole('button', { name: 'Enviar enlace', exact: true }).click()
}

async function expectCheckEmail(page: Page) {
  await expect(heading(page, 'Revisa tu correo')).toBeVisible()
  await expect(page.getByText('Si existe una cuenta del equipo con ese correo, recibirás un enlace para recuperar tu contraseña.', { exact: true })).toBeVisible()
  await expect(page.getByText('Revisa también la carpeta de correo no deseado.', { exact: true })).toBeVisible()
}

test('SA-47 after saving, the address has no token and Back does not reopen the link', async ({ page }) => {
  only('D')
  const staff = createStaff()
  await page.goto('/staff')
  await page.goto(resetLink(staff.email))
  await expect(resetForm(page)).toBeVisible()
  await setNewPassword(page, 'Guardar contraseña', uniquePassword())
  await expect(page.getByRole('alert')).toContainText('Contraseña guardada')
  await expect(page.getByRole('alert')).toContainText('Inicia sesión con tu nueva contraseña.')
  expect(new URL(page.url()).search).toBe('')
  await page.goBack()
  expect(page.url()).not.toContain('restablecer')
  expect(page.url()).not.toContain('token')
  await expect(resetForm(page)).toHaveCount(0)
})

test('SA-48 a link check that fails shows the error with a retry, for the reset and the invitation links', async ({ page }) => {
  only('D')
  const staff = createStaff()
  const invited = createStaff({ state: 'invited' })
  const cases = [
    { glob: '**/api/staff/password/validate', link: resetLink(staff.email), form: resetForm },
    { glob: '**/api/staff/invitation/validate', link: inviteLink(invited.id), form: inviteForm },
  ]
  for (const { glob, link, form } of cases) {
    await failFirstCall(page, glob)
    await page.goto(link)
    await expect(page.getByText('Revisando el enlace…').first()).toBeVisible()
    await expect(heading(page, 'Error al cargar')).toBeVisible()
    await expect(page.getByText('No pudimos cargar los datos. Inténtalo de nuevo.', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Volver a iniciar sesión' })).toBeVisible()
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click()
    await expect(form(page)).toBeVisible()
    await page.unroute(glob)
  }
})

test('SA-49 without a connection the new password is not saved, the values stay and a retry works', async ({ page, context }) => {
  only('D')
  const staff = createStaff()
  await page.goto(resetLink(staff.email))
  await expect(resetForm(page)).toBeVisible()
  const password = uniquePassword()
  await page.getByLabel('Nueva contraseña', { exact: true }).fill(password)
  await page.getByLabel('Confirmar contraseña', { exact: true }).fill(password)
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Guardar contraseña', exact: true }).click()
  await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
  await expect(page.getByText('Revisa la conexión e intenta de nuevo.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Nueva contraseña', { exact: true })).toHaveValue(password)
  await context.setOffline(false)
  await page.getByRole('button', { name: 'Guardar contraseña', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Contraseña guardada')
})

test('SA-52 the invitation and reset links work in a phone browser, then the desktop signs in', async ({ page, browser, baseURL, playwright }) => {
  only('A,I')
  test.setTimeout(240_000)
  const admin = createStaff({ role: 'admin' })
  const boss = await desk(playwright, baseURL, admin)
  const name = `Telefono ${unique()}`
  const email = `sa152-phone-${unique()}@example.com`
  try {
    await inviteApi(boss.context, BASE(baseURL), { name, email })
  } finally { await closeAll(boss) }
  const invitation = await waitForLink(page, email, '/staff/invitacion')
  await page.goto(invitation.link)
  await expect(inviteForm(page)).toBeVisible()
  await noHorizontalScroll(page)
  await savePassword(page, 'Crear contraseña', uniquePassword())
  await noHorizontalScroll(page)

  await requestReset(page, email)
  await expectCheckEmail(page)
  await noHorizontalScroll(page)
  const reset = await waitForLink(page, email, '/staff/restablecer')
  await page.goto(reset.link)
  await expect(resetForm(page)).toBeVisible()
  await noHorizontalScroll(page)
  const final = uniquePassword()
  await savePassword(page, 'Guardar contraseña', final)

  const computer = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } })
  try {
    const desktop = await computer.newPage()
    await signInUi(desktop, { email, password: final })
    await expectHeader(desktop, name, 'Staff')
  } finally { await closeAll(computer) }
})

// ------------------------------------------------------------------------------------------- A-15 team screen

test('SA-53 the list shows the title, summary, columns, chips and note, active first', async ({ page }) => {
  only('D')
  createStaff({ state: 'invited' })
  createStaff({ state: 'deactivated' })
  await signInTeam(page, ADMIN)
  await expect(page.getByText('Administra el acceso del equipo al gimnasio.', { exact: true })).toBeVisible()
  await expect(page.getByText(/^\d+ activas? · \d+ invitadas?$/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Equipo del gimnasio', exact: true })).toBeVisible()
  for (const column of ['Nombre', 'Correo electrónico', 'Rol', 'Estado', 'Acciones']) {
    await expect(page.getByRole('columnheader', { name: column, exact: true })).toBeVisible()
  }
  for (const chip of ['Activo', 'Invitado', 'Desactivado']) {
    await expect(page.locator('tbody .team-chip', { hasText: new RegExp(`^${chip}$`) }).first()).toBeVisible()
  }
  await expect(page.getByText('Las cuentas se conservan', { exact: true })).toBeVisible()
  await expect(page.getByText('Al desactivar una cuenta se retira su acceso. Su registro permanece en esta lista.', { exact: true })).toBeVisible()
  const rank: Record<string, number> = { Activo: 0, Invitado: 1, Desactivado: 2 }
  const chips = (await page.locator('tbody .team-chip').allTextContents()).map((text) => rank[text.trim()])
  expect(chips).toEqual([...chips].sort((a, b) => a - b))
})

test('SA-54 inviting a Staff person shows the banner, the Invitado row and the mail', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const token = unique()
  const name = `Ana ${token}`
  const email = `sa152-inv-${token}@example.com`
  await signInTeam(page, admin)
  await invitePerson(page, name, email)
  await expect(page.getByText('Ana aparecerá como invitado hasta que establezca su contraseña.', { exact: true })).toBeVisible()
  await expect(rowOf(page, email)).toContainText('Invitado')
  const mail = await waitForLink(page, email, '/staff/invitacion')
  expect(mail.subject).toBe('Invitación al equipo del gimnasio')
  expect(mail.link).toMatch(/^\/staff\/invitacion\?token=/)
  expect(mail.html).toContain('El enlace vence en 7 días y solo puede usarse una vez.')
})

test('SA-56 empty and malformed invite fields are named, the first one gets focus, the dialog stays open', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  await signInTeam(page, admin)
  await page.getByRole('button', { name: 'Invitar', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Invitar al equipo' })
  await dialog.getByRole('button', { name: 'Enviar invitación' }).click()
  await expect(dialog.getByText(REQUIRED, { exact: true })).toHaveCount(2)
  await expect(dialog.getByLabel('Nombre completo')).toBeFocused()
  await dialog.getByLabel('Nombre completo').fill('Solo Nombre')
  await dialog.getByRole('button', { name: 'Enviar invitación' }).click()
  await expect(dialog.getByText(REQUIRED, { exact: true })).toHaveCount(1)
  await expect(dialog.getByLabel('Correo electrónico')).toBeFocused()
  await dialog.getByLabel('Correo electrónico').fill('a@')
  await dialog.getByRole('button', { name: 'Enviar invitación' }).click()
  await expect(dialog.getByText('Escribe un correo electrónico válido.', { exact: true })).toBeVisible()
  await expect(dialog).toBeVisible()
})

test('SA-60 the invite dialog keeps focus inside, closes with Esc and gives focus back', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  await signInTeam(page, admin)
  const invite = page.getByRole('button', { name: 'Invitar', exact: true })
  await invite.click()
  const dialog = page.getByRole('dialog', { name: 'Invitar al equipo' })
  await expect(dialog).toBeVisible()
  for (let step = 0; step < 16; step += 1) {
    await page.keyboard.press('Tab')
    const outside = await page.evaluate(
      `(() => { const a = document.activeElement; return a !== null && a !== document.body && a.closest('dialog') === null })()`,
    )
    expect(outside, `Tab ${step + 1} left the dialog`).toBe(false)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(invite).toBeFocused()
})

// -------------------------------------------------------------------------------------- invitation link pages

test('SA-62 the invitation page shows who is invited and creates the password', async ({ page }) => {
  only('D')
  const invited = createStaff({ state: 'invited' })
  await page.goto(inviteLink(invited.id))
  await expect(inviteForm(page)).toBeVisible()
  await expect(page.getByText('Completa tu acceso al equipo del gimnasio.', { exact: true })).toBeVisible()
  await expect(page.getByText(invited.name, { exact: true })).toBeVisible()
  await expect(page.getByText(`Staff · ${invited.email}`, { exact: true })).toBeVisible()
  await expect(page.getByLabel('Nueva contraseña', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Confirmar contraseña', { exact: true })).toBeVisible()
  await expect(page.getByText('Usa al menos 10 caracteres. Puedes usar una frase larga. Evita contraseñas conocidas o filtradas. Ambas contraseñas deben coincidir.', { exact: true })).toBeVisible()
  const password = uniquePassword()
  await savePassword(page, 'Crear contraseña', password)
  await signInUi(page, { email: invited.email, password })
  await expectHeader(page, invited.name, 'Staff')
  await expect(page.getByText('Cuentas del staff', { exact: true })).toHaveCount(0)
})

// ---------------------------------------------------------------------------------------- roles and deactivation

test('SA-69 each kind of row offers its own actions, named with the person', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const active = createStaff()
  const invited = createStaff({ state: 'invited' })
  const gone = createStaff({ state: 'deactivated' })
  await signInTeam(page, admin)
  const names = async (person: StaffPerson) => rowOf(page, person.email).getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
  expect(await names(active)).toEqual([`Cambiar rol, ${active.name}`, `Desactivar, ${active.name}`])
  expect(await names(admin)).toEqual([`Cambiar rol, ${admin.name}`])
  expect(await names(invited)).toEqual([`Reenviar invitación, ${invited.name}`, `Desactivar, ${invited.name}`])
  expect(await names(gone)).toEqual([`Reactivar, ${gone.name}`])
})

test('SA-70 changing Staff to Administrador shows the dialog, the banner, the row and the audit entry', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const target = createStaff()
  await signInTeam(page, admin)
  await page.getByRole('button', { name: `Cambiar rol, ${target.name}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Cambiar rol' })
  await expect(dialog.getByText(target.name, { exact: true })).toBeVisible()
  await expect(dialog.getByText(target.email, { exact: true })).toBeVisible()
  await expect(dialog.getByText('Rol actual: Staff', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Nuevo rol', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'Administrador' })).toBeChecked()
  await expect(dialog.getByText('Este cambio quedará registrado en el registro de auditoría.', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText('Rol cambiado', { exact: true })).toBeVisible()
  await expect(page.getByText(`${target.name} ahora tiene el rol Administrador. El cambio se guardó en el registro de auditoría.`, { exact: true })).toBeVisible()
  await expect(rowOf(page, target.email)).toContainText('Administrador')
  const entry = audit('staff.role_change', target.id)
  expect(entry.count).toBe(1)
  expect(entry.before).toEqual({ role: 'staff' })
  expect(entry.after).toEqual({ role: 'admin' })
})

test('SA-74 a promotion shows on the other computer after a reload', async ({ page, baseURL, playwright }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const staff = createStaff()
  await signInUi(page, staff)
  await expect(page.getByText('Administración', { exact: true })).toHaveCount(0)
  const boss = await desk(playwright, baseURL, admin)
  try {
    const done = await staffApi(boss.context, 'patch', `/api/staff/accounts/${staff.id}/role`, BASE(baseURL), { role: 'admin' })
    expect(done.status).toBe(200)
  } finally { await closeAll(boss) }
  await page.reload()
  await expectHeader(page, staff.name, 'Administrador')
  await expect(page.getByText('Administración', { exact: true })).toBeVisible()
  await expect(teamLink(page)).toBeVisible()
})

test('SA-75 a demotion while on the team screen leaves the Administrator pages on the next action', async ({ page, baseURL, playwright }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const target = createStaff({ role: 'admin' })
  await signInTeam(page, target)
  const boss = await desk(playwright, baseURL, admin)
  try {
    const done = await staffApi(boss.context, 'patch', `/api/staff/accounts/${target.id}/role`, BASE(baseURL), { role: 'staff' })
    expect(done.status).toBe(200)
  } finally { await closeAll(boss) }
  const typed = `sa152-typed-${unique()}@example.com`
  const dialog = await fillInvite(page, 'Escrita', typed)
  const asked = countRequests(page, 'GET', '/api/staff/accounts')
  await dialog.getByRole('button', { name: 'Enviar invitación' }).click()
  await expectHeader(page, target.name, 'Staff')
  await expect(page.getByText('Administración', { exact: true })).toHaveCount(0)
  await expect(heading(page, 'Cuentas del staff')).toHaveCount(0)
  await page.waitForTimeout(2000)
  expect(asked.length, 'list requests after the 403').toBeLessThanOrEqual(1)
  expect(staffCountByEmail(typed)).toBe(0)
})

test('SA-79 deactivating asks first, then marks the row, tells the reader and writes the audit entry', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const target = createStaff()
  await signInTeam(page, admin)
  await page.getByRole('button', { name: `Desactivar, ${target.name}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `¿Desactivar a ${target.name}?` })
  await expect(dialog.getByText('No podrá iniciar sesión. La cuenta se conservará con estado desactivado. Sus sesiones abiertas terminan de inmediato.', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Desactivar cuenta' }).click()
  await expect(rowOf(page, target.email)).toContainText('Desactivado')
  await expect(rowOf(page, target.email).getByRole('button')).toHaveCount(1)
  await expect(rowOf(page, target.email).getByRole('button', { name: `Reactivar, ${target.name}`, exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: `${target.name} se desactivó.` })).toHaveCount(1)
  const entry = audit('staff.deactivate', target.id)
  expect(entry.count).toBe(1)
  expect(entry.before).toEqual({ status: 'active' })
  expect(entry.after).toEqual({ status: 'deactivated' })
})

test('SA-80 cancelling the deactivation, with the button and with Esc, changes nothing and returns focus', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const target = createStaff()
  await signInTeam(page, admin)
  const button = page.getByRole('button', { name: `Desactivar, ${target.name}`, exact: true })
  await button.click()
  const dialog = page.getByRole('dialog', { name: `¿Desactivar a ${target.name}?` })
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog).toBeHidden()
  await expect(button).toBeFocused()
  await button.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(button).toBeFocused()
  await expect(rowOf(page, target.email)).toContainText('Activo')
  expect(audit('staff.deactivate', target.id).count).toBe(0)
})

// ------------------------------------------------------------------------------------------------ states and errors

test('SA-89 the list shows loading, an error with a retry, and the offline state', async ({ page, context }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  await signInUi(page, admin)
  let first = true
  await page.route('**/api/staff/accounts', async (route) => {
    if (route.request().method() !== 'GET' || !first) return route.continue()
    first = false
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'server_error' } }) })
  })
  await teamLink(page).click()
  await expect(page.getByText('Cargando cuentas…', { exact: true })).toBeVisible()
  await expect(page.getByText('Espera un momento mientras se consulta el equipo.', { exact: true })).toBeVisible()
  await expect(page.getByText('Error al cargar', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click()
  await expect(page.getByRole('table')).toBeVisible()

  await context.setOffline(true)
  await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
  await expect(page.getByText('Las acciones estarán disponibles al recuperar la conexión.').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Invitar', exact: true })).toHaveAttribute('aria-disabled', 'true')
  await expect(rowOf(page, admin.email).getByRole('button').first()).toHaveAttribute('aria-disabled', 'true')
  await context.setOffline(false)
  await expect(page.getByRole('button', { name: 'Invitar', exact: true })).not.toHaveAttribute('aria-disabled', 'true')
  await expect(rowOf(page, admin.email).getByRole('button').first()).not.toHaveAttribute('aria-disabled', 'true')
})

test('SA-90 a server error on deactivate stays inside the dialog and a retry works', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin' })
  const target = createStaff()
  await signInTeam(page, admin)
  await page.route('**/api/staff/accounts/*/deactivate', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'server_error' } }) }))
  await page.getByRole('button', { name: `Desactivar, ${target.name}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `¿Desactivar a ${target.name}?` })
  await dialog.getByRole('button', { name: 'Desactivar cuenta' }).click()
  await expect(dialog.getByRole('alert')).toContainText(SERVER_ERROR)
  await expect(dialog).toBeVisible()
  await expect(rowOf(page, target.email)).toContainText('Activo')
  await page.unroute('**/api/staff/accounts/*/deactivate')
  await dialog.getByRole('button', { name: 'Desactivar cuenta' }).click()
  await expect(rowOf(page, target.email)).toContainText('Desactivado')
})

test('SA-91 the menu marks the team screen only there, Back and Forward move between screens, reload stays', async ({ page }) => {
  only('D')
  await signInUi(page, ADMIN)
  await expect(teamLink(page)).not.toHaveAttribute('aria-current', 'page')
  await teamLink(page).click()
  await expect(heading(page, 'Cuentas del staff')).toBeVisible()
  await expect(teamLink(page)).toHaveAttribute('aria-current', 'page')
  await page.goBack()
  await expect(page).toHaveURL(/\/staff$/)
  await expect(heading(page, 'Cuentas del staff')).toHaveCount(0)
  await expect(heading(page, 'Sesiones activas')).toBeVisible()
  await expect(teamLink(page)).not.toHaveAttribute('aria-current', 'page')
  await page.goForward()
  await expect(heading(page, 'Cuentas del staff')).toBeVisible()
  await page.reload()
  await expect(heading(page, 'Cuentas del staff')).toBeVisible()
  await expect(teamLink(page)).toHaveAttribute('aria-current', 'page')
})

test('SA-92 an account with English as its language sees the dashboard in English, N-11 stays Spanish', async ({ page }) => {
  only('D')
  const admin = createStaff({ role: 'admin', locale: 'en' })
  await attempt(page, admin.email, admin.password)
  await expect(page.getByText(`${admin.name} · Administrator`, { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Staff accounts', exact: true }).click()
  await expect(heading(page, 'Staff accounts')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Gym team', exact: true })).toBeVisible()
  await expect(page.locator('tbody .team-chip', { hasText: /^Active$/ }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(heading(page, 'Iniciar sesión')).toBeVisible()
})

// ------------------------------------------------------------------------------- sign-in lockouts (run last)

// These rows lock the whole IP (the counters are per email and per IP), so they sit at the end and flush the cache around each.

