import { expect, test, devices, type BrowserContext, type Page, type TestInfo } from '@playwright/test'

import { flushCache } from './setup.ts'
import { signWaiver } from './setup-registration.ts'

import {
  athleteLink, createAthlete, createLink, linkRows, linkToken, mailsTo, usersWith, waitForMails, type Athlete, type AthleteOptions, type LinkOptions,
} from './setup-athlete.ts'

// #152 path tests for athlete registration (ids AR-xx). Each row makes its own roster
// record with tinker on the test stack (TEST_PROJECT), because a student number gets one link per 300 s and 5 a day. Rows that
// only need a link page make the link in the database; AR-01 to AR-03, AR-12 to AR-16, AR-18 to AR-20, AR-25 and AR-27 use the
// real email. Failed lookups count against the IP (10 per 15 minutes): rows that fail on purpose flush the limiter first.
// Not run: AR-51 and AR-52 (not built), AR-53 (real phones). Edge (E) is not a project of the path test config.

test.setTimeout(240_000)

const A = 'android'
const I = 'iphone'
const PASSWORD = 'una frase larga para el registro de prueba'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const photo = (name = 'foto.png', buffer = PNG, mimeType = 'image/png') => ({ name, mimeType, buffer })

function onlyOn(info: TestInfo, ...list: string[]) {
  test.skip(!list.includes(info.project.name), `Row is for ${list.join(', ')}`)
}

const next = (page: Page) => page.getByRole('button', { name: 'Continuar', exact: true })
const create = (page: Page) => page.getByRole('button', { name: 'Crear cuenta' })
const numberField = (page: Page) => page.getByLabel(/Número de (estudiante o autorización|estudiante|autorización)/)
const previewImage = (page: Page) => page.getByRole('img', { name: 'Vista previa de la foto elegida' })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

// ------------------------------------------------------------------------------------------------------- number step

async function openIdentify(page: Page) {
  await page.goto('/register')
  await expect(heading(page, 'Antes de comenzar')).toBeVisible()
  await page.getByRole('button', { name: 'Continuar con el registro' }).click()
  await expect(page).toHaveURL(/\/register\/identify$/)
  await expect(numberField(page)).toBeVisible()
}

async function lookup(page: Page, number: string) {
  await numberField(page).fill(number)
  await next(page).click()
}

/** Looks the number up and returns the link of the email that arrives. */
async function requestLink(page: Page, athlete: Athlete) {
  await openIdentify(page)
  await lookup(page, athlete.number)
  await expect(heading(page, 'Revisa tu correo')).toBeVisible()
  const mails = await waitForMails(page.request, athlete.email)
  return athleteLink(mails[0])
}

async function goOffline(page: Page) {
  await page.context().setOffline(true)
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
}

async function goOnline(page: Page) {
  await page.context().setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
}

async function apiGet(page: Page, path: string, baseURL: string) {
  return page.request.get(path, { headers: { Accept: 'application/json', Referer: `${baseURL}/` } })
}

// ------------------------------------------------------------------------------------------------------------- link page

type Linked = { athlete: Athlete; token: string; path: string }

/** A roster record with a link made in the database; the path is what the email would hold. */
function freshLink(options: AthleteOptions & LinkOptions = {}): Linked {
  const athlete = createAthlete(options)
  const token = linkToken()
  createLink(athlete, token, options)
  return { athlete, token, path: `/register/athlete?token=${token}` }
}

const LINK_SCREENS = {
  expired: ['Tu enlace venció', 'Pide un enlace nuevo para continuar.'],
  invalid: ['Este enlace ya no es válido', 'Pide un enlace nuevo para continuar.'],
  used: ['Este enlace ya se usó', 'Si completaste tu registro, inicia sesión con tu cuenta.'],
  replaced: ['Usa tu enlace más reciente', 'Pediste otro enlace y este dejó de funcionar.'],
  claimed: ['No pudimos vincular este registro', 'El registro de atleta ya fue reclamado.'],
  offline: ['Verifica tu enlace', 'Conéctate para verificar el enlace que recibiste por correo.'],
  error: ['No pudimos verificar tu enlace', 'Ocurrió un problema al consultar tu registro.'],
} as const

async function expectLinkScreen(page: Page, kind: keyof typeof LINK_SCREENS) {
  const [title, intro] = LINK_SCREENS[kind]
  await expect(heading(page, title)).toBeVisible()
  await expect(page.getByText(intro, { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/register\/athlete/)
}

async function acceptPrivacy(page: Page) {
  await expect(heading(page, 'Antes de comenzar')).toBeVisible()
  await page.getByRole('button', { name: 'Continuar con el registro' }).click()
  await expect(page).toHaveURL(/\/register\/password$/)
  await expect(heading(page, 'Crea una contraseña')).toBeVisible()
}

/**
 * A browser that already visited the app has a session cookie. The very first visit through an emailed link does not: the link
 * page asks for the privacy notice and a CSRF cookie at the same time, each starts its own session, and the privacy
 * acceptance can fail (AR-20 opens the link with no warm-up). Every other row warms the session up first.
 */
async function warmUp(page: Page) {
  await page.goto('/register')
  await expect(heading(page, 'Antes de comenzar')).toBeVisible()
}

async function openLink(page: Page, path: string) {
  await warmUp(page)
  await page.goto(path)
  await acceptPrivacy(page)
}

async function setPassword(page: Page, password = PASSWORD, confirmation = password) {
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByLabel('Confirmar contraseña', { exact: true }).fill(confirmation)
  await next(page).click()
}

async function toPhoto(page: Page, path: string, password = PASSWORD) {
  await openLink(page, path)
  await setPassword(page, password)
  await expect(page).toHaveURL(/\/register\/photo$/)
  await expect(heading(page, 'Tu foto de identificación')).toBeVisible()
}

async function choosePhoto(page: Page, file = photo()) {
  await page.getByTestId('camera-input').setInputFiles(file)
  await expect(previewImage(page)).toBeVisible()
}

async function toContact(page: Page, path: string, options: { password?: string; file?: ReturnType<typeof photo> } = {}) {
  await toPhoto(page, path, options.password)
  await choosePhoto(page, options.file)
  await next(page).click()
  await expect(page).toHaveURL(/\/register\/contact$/)
  await expect(page.getByRole('button', { name: 'Leer relevo completo' })).toBeEnabled()
}

async function fillContact(page: Page, name = 'Contacto de Prueba', phone = '787-555-0100') {
  await expect(page.getByRole('button', { name: 'Leer relevo completo' })).toBeEnabled()
  await page.getByLabel('He leído y acepto el relevo de responsabilidad.').check()
  await signWaiver(page)
  await page.getByLabel('Nombre completo').fill(name)
  await page.getByLabel('Teléfono').fill(phone)
}

/** From the emailed (or made) link to the filled contact step. */
async function filledForm(page: Page, path: string, options: { password?: string; file?: ReturnType<typeof photo> } = {}) {
  await toContact(page, path, options)
  await fillContact(page)
}

// ------------------------------------------------------------------------------------------------------------- the paths

test.describe('athlete registration paths', () => {
  test('AR-01 an athlete on the roster registers from Welcome through the emailed link and reaches Check In', { tag: '@main' }, async ({ page }, info) => {
    onlyOn(info, A, I)
    const athlete = createAthlete()
    await page.goto('/welcome')
    await page.getByRole('button', { name: 'Toca o desliza para continuar' }).click()
    await page.getByRole('link', { name: 'Comenzar' }).click()
    await expect(page).toHaveURL(/\/register$/)
    await page.getByRole('button', { name: 'Continuar con el registro' }).click()
    await lookup(page, athlete.number)
    await expect(heading(page, 'Revisa tu correo')).toBeVisible()
    const link = athleteLink((await waitForMails(page.request, athlete.email))[0])

    await page.goto(link)
    await acceptPrivacy(page)
    await expect(page.getByText(`¡Hola, ${athlete.name}!`)).toBeVisible()
    await setPassword(page)
    await choosePhoto(page)
    await next(page).click()
    await fillContact(page)
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
    await expect(heading(page, 'Instala la app')).toBeVisible()
    await page.getByRole('link', { name: /^(Continuar|Ahora no)$/ }).click()
    await expect(page).toHaveURL(/\/check-in$/)
    await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Mi cuenta' }).click()
    await expect(page).toHaveURL(/\/account$/)
    await expect(page.getByRole('heading', { level: 2, name: athlete.name })).toBeVisible()
    await expect(page.getByText(athlete.email, { exact: true })).toBeVisible()
    await expect(page.getByText('Atleta', { exact: true })).toBeVisible()
    await expect(page.getByText('Acceso vigente · Primer semestre 2026-2027')).toBeVisible()
  })

  test('AR-04 a number not on the roster asks the person to check it and sends no email', { tag: '@main' }, async ({ page }, info) => {
    onlyOn(info, A, I)
    flushCache()
    await openIdentify(page)
    await lookup(page, '900000000')
    await expect(heading(page, 'Revisa tu número')).toBeVisible()
    await expect(page.getByLabel('Número de estudiante')).toHaveAccessibleDescription(
      'No apareces en la lista de atletas. Consulta al Departamento de Actividades Atléticas: 787-265-3866.')
    await expect(page.getByText('Si pagaste una membresía, usa el número de autorización de tu recibo.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Ver ejemplo del recibo' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Corregir número' })).toBeVisible()
    expect(await mailsTo(page.request, 'ar900000000@upr.edu')).toHaveLength(0)
  })

  test('AR-15 tapping Continuar twice sends one lookup and one email', async ({ page }, info) => {
    onlyOn(info, A, I)
    const athlete = createAthlete()
    let lookups = 0
    page.on('request', (request) => { if (request.url().endsWith('/registration/lookup')) lookups += 1 })
    await openIdentify(page)
    await numberField(page).fill(athlete.number)
    await next(page).dblclick()
    await expect(heading(page, 'Revisa tu correo')).toBeVisible()
    expect(lookups).toBe(1)
    expect(await waitForMails(page.request, athlete.email)).toHaveLength(1)
  })

  test('AR-16 offline the number step shows the banner and keeps the number, and it works again online', async ({ page }, info) => {
    onlyOn(info, A, I)
    const athlete = createAthlete()
    await openIdentify(page)
    await numberField(page).fill(athlete.number)
    await goOffline(page)
    await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
    await expect(next(page)).toBeDisabled()
    // Back online, the page reloads the privacy notice and clears the offline state when it answers; wait for it, or it
    // can land after the failed lookup below and hide the offline texts.
    const reloaded = page.waitForResponse((response) => response.url().includes('/api/user/registration/privacy'))
    await goOnline(page)
    await reloaded
    await expect(next(page)).toBeEnabled()
    await page.route('**/api/user/registration/lookup', (route) => route.abort('internetdisconnected'), { times: 1 })
    await next(page).click()
    await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
    await expect(page.locator('.registration-intro')).toContainText('Conéctate para consultar tu número.')
    await expect(page.locator('.registration-intro')).toContainText('Lo que escribiste se conserva mientras esta página siga abierta.')
    await expect(page.locator('.field__error')).toHaveCount(0)
    await expect(numberField(page)).toHaveValue(athlete.number)
    await goOnline(page)
    await next(page).click()
    await expect(heading(page, 'Revisa tu correo')).toBeVisible()
  })

  test('AR-19 the emailed link shows Verificando tu enlace, then the privacy notice and the password step with the roster name', async ({ page }, info) => {
    onlyOn(info, A, I)
    const athlete = createAthlete()
    const link = await requestLink(page, athlete)
    await page.route('**/api/user/registration/athlete/validate', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000))
      await route.continue()
    })
    await page.goto(link)
    await expect(heading(page, 'Verificando tu enlace')).toBeVisible()
    await expect(page.getByText('Espera mientras confirmamos tu registro de atleta.', { exact: true })).toBeVisible()
    await expect(page.getByText('Verificación en curso', { exact: true })).toBeVisible()
    await expect(page.getByText('Todavía no se ha creado una cuenta ni vinculado tu registro.', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Verificando…' })).toBeDisabled()
    await acceptPrivacy(page)
    await expect(page.getByText(`¡Hola, ${athlete.name}!`)).toBeVisible()
    await expect(page.getByLabel('Número de estudiante o autorización')).toHaveCount(0)
  })

  test('AR-20 a link requested on the desktop opens on a phone that never saw the number step', async ({ page, browser, baseURL }, info) => {
    onlyOn(info, A, I) // moved to phones 2026-11-09: the first device is now a phone too
    const athlete = createAthlete()
    const link = await requestLink(page, athlete)
    const phone: BrowserContext = await browser.newContext({ ...devices['Pixel 7'], baseURL, serviceWorkers: 'block' })
    try {
      const mobile = await phone.newPage()
      await mobile.goto(link)
      await acceptPrivacy(mobile)
      await expect(mobile.getByText(`¡Hola, ${athlete.name}!`)).toBeVisible()
    } finally { await phone.close() }
    await expect(heading(page, 'Revisa tu correo')).toBeVisible()
  })

  test('AR-31 offline the link page asks to connect, keeps Reintentar off, and checks again online', async ({ page }, info) => {
    onlyOn(info, A, I)
    const { athlete, path } = freshLink()
    await warmUp(page)
    await page.route('**/api/user/registration/athlete/validate', (route) => route.abort('internetdisconnected'), { times: 1 })
    await page.goto(path)
    await expectLinkScreen(page, 'offline')
    await expect(page.getByText('Tu registro no ha cambiado', { exact: true })).toBeVisible()
    await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeDisabled()
    await goOnline(page)
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeEnabled()
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await acceptPrivacy(page)
    await expect(page.getByText(`¡Hola, ${athlete.name}!`)).toBeVisible()
  })

  test('AR-32 a server error on the link check shows No pudimos verificar tu enlace and Reintentar checks again', async ({ page }, info) => {
    onlyOn(info, A, I)
    const { path } = freshLink()
    await warmUp(page)
    await page.route('**/api/user/registration/athlete/validate', (route) => route.fulfill({ status: 500, json: { error: { code: 'server_error' } } }))
    await page.goto(path)
    await expectLinkScreen(page, 'error')
    await expect(page.getByText('Intenta de nuevo', { exact: true })).toBeVisible()
    await expect(page.getByText('No hemos podido comprobar si el enlace sigue vigente.', { exact: true })).toBeVisible()
    await page.unroute('**/api/user/registration/athlete/validate')
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await acceptPrivacy(page)
  })

  test('AR-34 reloading the password step asks for the link again and Back from it leaves the link page without Verificando', async ({ page }, info) => {
    onlyOn(info, A, I)
    const { path } = freshLink()
    await openLink(page, path)
    await page.reload()
    await expect(heading(page, 'Antes de comenzar')).toBeVisible()
    expect(page.url()).not.toContain('token=')

    await openLink(page, path)
    await expect(page).toHaveURL(/\/register\/password$/)
    await page.goBack()
    await expect(page).toHaveURL(/\/register$/)
    await expect(heading(page, 'Verificando tu enlace')).toHaveCount(0, { timeout: 10_000 })
    await expect(page.getByRole('button', { name: 'Verificando…' })).toHaveCount(0)

    await openLink(page, path)
  })

  test('AR-36 photo rows: a taken or uploaded photo shows a preview and a photo error does not use up the link', async ({ page, baseURL }, info) => {
    onlyOn(info, A, I)
    const { athlete, path } = freshLink()
    await toPhoto(page, path)
    await expect(page.getByText('Aún no has elegido una foto')).toBeVisible()
    await expect(next(page)).toBeDisabled()
    if (info.project.name === A) {
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Tomar foto' }).click()
      await (await chooser).setFiles(photo('selfie.png'))
    } else await choosePhoto(page, photo('selfie.png'))
    await expect(previewImage(page)).toBeVisible()
    const first = await previewImage(page).getAttribute('src')
    await page.getByTestId('upload-input').setInputFiles(photo('segunda.png', Buffer.concat([PNG, Buffer.alloc(4)])))
    await expect.poll(() => previewImage(page).getAttribute('src')).not.toBe(first)
    await expect(next(page)).toBeEnabled()
    if (info.project.name !== A) return // moved to phones 2026-11-09 (was desktop only)

    await page.getByTestId('upload-input').setInputFiles(photo('limite.jpg', Buffer.alloc(10485760), 'image/jpeg'))
    await expect(next(page)).toBeEnabled()
    await page.getByTestId('upload-input').setInputFiles(photo('grande.jpg', Buffer.alloc(10485761), 'image/jpeg'))
    await expect(page.getByText('La foto supera 10 MB')).toBeVisible()
    await expect(next(page)).toBeDisabled()

    const wrong = [
      photo('a.jpg', Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64'), 'image/jpeg'),
      photo('b.jpg', Buffer.from('%PDF-1.4 1 0 obj << /Type /Catalog >> endobj trailer << /Root 1 0 R >> %%EOF'), 'image/jpeg'),
      photo('c.jpg', Buffer.from('esto es solo texto'), 'image/jpeg'),
    ]
    await choosePhoto(page, wrong[0])
    await next(page).click()
    await fillContact(page)
    for (const [index, file] of wrong.entries()) {
      const answered = page.waitForResponse((response) => response.url().endsWith('/athlete/complete'))
      if (index === 0) await create(page).click()
      else {
        await page.getByTestId('upload-input').setInputFiles(file)
        await page.getByRole('button', { name: 'Reintentar' }).click()
      }
      expect((await answered).status(), file.name).toBe(422)
      await expect(heading(page, 'Revisa tu foto')).toBeVisible()
      await expect(page.getByRole('alert')).toContainText('Formato no permitido')
    }
    const corrupt = Buffer.concat([PNG.subarray(0, 33), Buffer.from('garbage-after-the-header-'.repeat(8))])
    await page.getByTestId('upload-input').setInputFiles(photo('rota.png', corrupt))
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByRole('alert')).toContainText('Tu foto no se pudo procesar')
    expect(linkRows(athlete).used).toBe(false)
    expect(usersWith(athlete.email)).toBe(0)
    await page.getByTestId('upload-input').setInputFiles(photo('buena.png'))
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
    expect(linkRows(athlete).used).toBe(true)
    expect((await apiGet(page, '/api/user/me', baseURL ?? '')).status()).toBe(200)
  })

  test('AR-37 with the camera denied or missing only Subir foto is offered', async ({ page }, info) => {
    onlyOn(info, A, I)
    await page.addInitScript(() => {
      const devicesList = (async () => [{ kind: 'videoinput', deviceId: 'cam', label: '', groupId: 'g' }]) as never
      if (navigator.mediaDevices) navigator.mediaDevices.enumerateDevices = devicesList
      else Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: devicesList } })
      const query = async () => ({ state: 'denied' })
      if (navigator.permissions) navigator.permissions.query = query as never
      else Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query } })
    })
    const { path } = freshLink()
    await toPhoto(page, path)
    await expect(page.getByText('No tenemos permiso para usar tu cámara. Puedes subir una foto de tu dispositivo.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tomar foto' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Subir foto' })).toBeVisible()
    await page.getByTestId('upload-input').setInputFiles(photo())
    await expect(previewImage(page)).toBeVisible()
  })

  test('AR-39 a save error returns to the photo with the data kept and the second try creates the account', async ({ page }, info) => {
    onlyOn(info, A, I)
    const { athlete, path } = freshLink()
    await filledForm(page, path)
    await page.route('**/api/user/registration/athlete/complete', (route) => route.fulfill({ status: 500, json: { error: { code: 'server_error' } } }), { times: 1 })
    await create(page).click()
    await expect(heading(page, 'No pudimos crear tu cuenta')).toBeVisible()
    await expect(page.getByText('El registro no se completó')).toBeVisible()
    expect(linkRows(athlete).used).toBe(false)
    await page.getByRole('button', { name: 'Volver a mi foto' }).click()
    await expect(previewImage(page)).toBeVisible()
    await next(page).click()
    await expect(page.getByLabel('Nombre completo')).toHaveValue('Contacto de Prueba')
    await expect(page.getByLabel('He leído y acepto el relevo de responsabilidad.')).toBeChecked()
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
    expect(linkRows(athlete).used).toBe(true)
  })

  test('AR-40 a connection that drops during the save shows the save error and the link is not used until the retry works', async ({ page }, info) => {
    onlyOn(info, A, I)
    const { athlete, path } = freshLink()
    await filledForm(page, path)
    await page.route('**/api/user/registration/athlete/complete', (route) => route.abort('internetdisconnected'), { times: 1 })
    await create(page).click()
    await expect(heading(page, 'No pudimos crear tu cuenta')).toBeVisible()
    expect(linkRows(athlete).used).toBe(false)
    await page.getByRole('button', { name: 'Volver a mi foto' }).click()
    await next(page).click()
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
    expect(linkRows(athlete).used).toBe(true)
  })

})
