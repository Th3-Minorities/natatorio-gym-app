
import { expect, test, type Page, type TestInfo } from '@playwright/test'

import { createOrder, flushLimiter, signWaiver, type OrderOptions } from './setup-registration.ts'

// #152 path tests for paid member registration (ids PR-xx). Each test creates its own
// orders with tinker on the test stack (TEST_PROJECT), so rows are independent and can run in any order, on every device.
// Failed lookups count against the IP (10 per 15 minutes): every row that fails on purpose flushes the limiter first.

test.setTimeout(180_000)

const A = 'android'
const I = 'iphone'
const PASSWORD = 'una frase larga para el registro de prueba'
const UNAVAILABLE = 'No pudimos validar este número. Revisa tu recibo o llama al 265-3866.'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const photo = (name = 'foto.png', buffer = PNG, mimeType = 'image/png') => ({ name, mimeType, buffer })

function onlyOn(info: TestInfo, ...devices: string[]) {
  test.skip(!devices.includes(info.project.name), `Row is for ${devices.join(', ')}`)
}

const next = (page: Page) => page.getByRole('button', { name: 'Continuar', exact: true })
const create = (page: Page) => page.getByRole('button', { name: 'Crear cuenta' })
const numberField = (page: Page) => page.getByLabel(/Número de (estudiante o autorización|autorización)/)
const previewImage = (page: Page) => page.getByRole('img', { name: 'Vista previa de la foto elegida' })

async function openPrivacy(page: Page) {
  await page.goto('/register')
  await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' })).toBeVisible()
}

async function openIdentify(page: Page) {
  await openPrivacy(page)
  await page.getByRole('button', { name: 'Continuar con el registro' }).click()
  await expect(page).toHaveURL(/\/register\/identify$/)
  await expect(numberField(page)).toBeVisible()
}

async function lookup(page: Page, number: string) {
  await numberField(page).fill(number)
  await next(page).click()
}

async function expectUnavailable(page: Page) {
  await expect(numberField(page)).toHaveAccessibleDescription(UNAVAILABLE)
  await expect(page.getByRole('link', { name: 'Ayuda: 265-3866' })).toBeVisible()
}

async function toPassword(page: Page, number: string) {
  await openIdentify(page)
  await lookup(page, number)
  await expect(page).toHaveURL(/\/register\/password$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Crea una contraseña' })).toBeVisible()
}

async function setPassword(page: Page, password = PASSWORD, confirmation = password) {
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByLabel('Confirmar contraseña', { exact: true }).fill(confirmation)
  await next(page).click()
}

async function toPhoto(page: Page, number: string, password = PASSWORD) {
  await toPassword(page, number)
  await setPassword(page, password)
  await expect(page).toHaveURL(/\/register\/photo$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Tu foto de identificación' })).toBeVisible()
}

async function choosePhoto(page: Page, file = photo()) {
  await page.getByTestId('camera-input').setInputFiles(file)
  await expect(previewImage(page)).toBeVisible()
}

async function toContact(page: Page, number: string, options: { password?: string; file?: ReturnType<typeof photo> } = {}) {
  await toPhoto(page, number, options.password)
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

/** Welcome to the install help, with a fresh order. Returns the order. */
async function register(page: Page, options: { order?: OrderOptions; password?: string; file?: ReturnType<typeof photo>; name?: string; phone?: string; prefix?: string } = {}) {
  const order = createOrder(options.prefix ?? 'PR', options.order)
  await toContact(page, order.number, options)
  await fillContact(page, options.name, options.phone)
  await create(page).click()
  await expect(page).toHaveURL(/\/install\?registered$/)
  return { ...order, password: options.password ?? PASSWORD }
}

async function goOffline(page: Page) {
  await page.context().setOffline(true)
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
}

async function goOnline(page: Page) {
  await page.context().setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
}

/** Failed lookups sent straight to the API from the page's own session, to spend the IP's allowance. */
async function spendFailures(page: Page, count: number, baseURL: string) {
  for (let index = 0; index < count; index += 1) {
    const token = (await page.request.storageState()).cookies.find((cookie) => cookie.name === 'XSRF-TOKEN')?.value ?? ''
    const response = await page.request.post('/api/user/registration/lookup', {
      headers: { Accept: 'application/json', Referer: `${baseURL}/`, 'X-XSRF-TOKEN': decodeURIComponent(token) },
      data: { authorization_number: `ZZ${Date.now().toString(36)}${index}`.slice(0, 20).toUpperCase(), locale: 'es' },
    })
    expect([422, 429]).toContain(response.status())
  }
}

/** A GET from the page's own session, with the Referer Sanctum needs to treat it as the app's own call. */
async function apiGet(page: Page, path: string, baseURL: string) {
  return page.request.get(path, { headers: { Accept: 'application/json', Referer: `${baseURL}/` } })
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

test.describe('paid member registration paths', () => {
  test('PR-01 a paid member registers from Welcome and reaches Check In', { tag: '@main' }, async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await page.goto('/welcome')
    await expect(page.getByRole('heading', { name: 'Bienvenido', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Toca o desliza para continuar' }).click()
    await expect(page.getByRole('heading', { name: 'Bienvenido al gimnasio' })).toBeVisible()
    await page.getByRole('link', { name: 'Comenzar' }).click()
    await expect(page).toHaveURL(/\/register$/)
    await page.getByRole('button', { name: 'Continuar con el registro' }).click()
    await lookup(page, order.number)
    await expect(page.getByText(`¡Hola, ${order.name}!`)).toBeVisible()
    await setPassword(page)
    await choosePhoto(page)
    await next(page).click()
    await fillContact(page)
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Instala la app' })).toBeVisible()
    await page.getByRole('link', { name: /^(Continuar|Ahora no)$/ }).click()
    await expect(page).toHaveURL(/\/check-in$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Check-in' })).toBeVisible()
    await expect(page.getByText('Miembro', { exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Autorización activa' })).toBeVisible()
  })

  test('PR-02 the Welcome sheet opens with a tap or a swipe of 30 px, not with a short drag', async ({ page }, info) => {
    onlyOn(info, A, I)
    const collapsed = page.getByRole('heading', { name: 'Bienvenido', exact: true })
    const hint = page.getByText('Toca o desliza para continuar')
    const swipe = (distance: number) => page.locator('main.user-welcome__sheet').evaluate((sheet, up) => {
      const send = (type: string, y: number) => sheet.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 41, pointerType: 'touch', clientX: 100, clientY: y }))
      send('pointerdown', 600)
      send('pointermove', 600 - up)
      send('pointerup', 600 - up)
    }, distance)

    await page.goto('/welcome')
    await page.getByRole('button', { name: 'Toca o desliza para continuar' }).tap()
    await expect(page.getByRole('heading', { name: 'Bienvenido al gimnasio' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Comenzar' })).toBeVisible()

    await page.reload()
    await expect(hint).toBeVisible()
    await swipe(40)
    await expect(page.getByRole('heading', { name: 'Bienvenido al gimnasio' })).toBeVisible()

    await page.reload()
    await expect(hint).toBeVisible()
    await swipe(20)
    await expect(collapsed).toBeVisible()
    await expect(hint).toBeVisible()
  })

  test('PR-03 the sign in and Welcome entry points lead to registration and sign in', async ({ page }, info) => {
    onlyOn(info, A, I)
    await page.goto('/sign-in')
    await page.getByRole('link', { name: 'Comenzar' }).click()
    await expect(page).toHaveURL(/\/register$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' })).toBeVisible()

    await page.goto('/welcome')
    await page.getByRole('button', { name: 'Toca o desliza para continuar' }).click()
    await page.getByRole('link', { name: 'Iniciar sesión' }).click()
    await expect(page).toHaveURL(/\/sign-in$/)
  })

  test('PR-04 the privacy gate leads to the number step and shows the draft badge', async ({ page }, info) => {
    onlyOn(info, A, I)
    await openPrivacy(page)
    // Figma N-08 (4078:334) draws only the BORRADOR badge in the notice card; the longer draft line is for the compact view.
    await expect(page.getByText('BORRADOR', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Continuar con el registro' }).click()
    await expect(page).toHaveURL(/\/register\/identify$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Registro', exact: true })).toBeVisible()
  })

  test('PR-05 the privacy notice that fails to load can be retried', async ({ page }, info) => {
    onlyOn(info, A, I)
    await page.route('**/api/user/registration/privacy', (route) => route.request().method() === 'GET' ? route.fulfill({ status: 500, json: { error: { code: 'server_error' } } }) : route.continue())
    await page.goto('/register')
    await expect(page.getByText('No pudimos mostrar el aviso', { exact: true })).toBeVisible()
    await expect(page.getByText('Intenta de nuevo antes de continuar con el registro.')).toBeVisible()
    await page.unroute('**/api/user/registration/privacy')
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' })).toBeVisible()
  })

  test('PR-06 the privacy notice is available offline and reloads when the connection returns', async ({ page }, info) => {
    onlyOn(info, A, I)
    await openPrivacy(page)
    await goOffline(page)
    await expect(page.getByText('El aviso está disponible sin conexión.')).toBeVisible()
    await goOnline(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' })).toBeVisible()
    await goOffline(page)
    await expect(page.getByText('El aviso está disponible sin conexión.')).toBeVisible()
    await page.getByRole('button', { name: 'Volver' }).click()
    await expect(page).toHaveURL(/\/welcome$/)
  })

  test('PR-07 a direct URL to a later step shows the privacy notice', async ({ page }, info) => {
    onlyOn(info, A, I)
    for (const step of ['identify', 'password', 'photo', 'contact', 'waiver']) {
      await page.goto(`/register/${step}`)
      await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' }), `/register/${step}`).toBeVisible()
      await expect(page.getByRole('heading', { level: 1, name: 'Crea una contraseña' })).toHaveCount(0)
    }
  })

  test('PR-08 reloading any step loses the data and starts again at the privacy notice', async ({ page, baseURL }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toPassword(page, order.number)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' })).toBeVisible()

    await toPhoto(page, order.number)
    await choosePhoto(page)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' })).toBeVisible()

    await toContact(page, order.number)
    await fillContact(page)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Antes de comenzar' })).toBeVisible()
    expect((await apiGet(page, '/api/user/me', baseURL ?? '')).status()).toBe(401)
  })

  test('PR-09 browser Back and the header arrow walk the steps backwards and keep the data', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toContact(page, order.number)
    await fillContact(page)

    await page.goBack()
    await expect(page).toHaveURL(/\/register\/photo$/)
    await expect(previewImage(page)).toBeVisible()
    await next(page).click()
    await expect(page.getByLabel('Nombre completo')).toHaveValue('Contacto de Prueba')
    await expect(page.getByLabel('Teléfono')).toHaveValue('787-555-0100')
    await page.goBack()
    await page.goBack()
    await expect(page).toHaveURL(/\/register\/password$/)
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue(PASSWORD)
    await page.goBack()
    await expect(page).toHaveURL(/\/register\/identify$/)
    await expect(numberField(page)).toHaveValue(order.number)

    await lookup(page, order.number)
    await expect(page).toHaveURL(/\/register\/password$/)
    await setPassword(page)
    await next(page).click()
    await expect(page).toHaveURL(/\/register\/contact$/)
    await page.getByRole('link', { name: 'Volver' }).click()
    await expect(page).toHaveURL(/\/register\/photo$/)
    await expect(previewImage(page)).toBeVisible()
    await page.getByRole('link', { name: 'Volver' }).click()
    await expect(page).toHaveURL(/\/register\/password$/)
    await page.getByRole('link', { name: 'Volver' }).click()
    await expect(page).toHaveURL(/\/register\/identify$/)
    await expect(numberField(page)).toHaveValue(order.number)
    await page.getByRole('link', { name: 'Volver' }).click()
    await expect(page).toHaveURL(/\/register$/)
    await page.getByRole('link', { name: 'Volver' }).click()
    await expect(page).toHaveURL(/\/welcome$/)
  })

  test('PR-13 an unknown number gets the same answer', { tag: '@main' }, async ({ page }, info) => {
    onlyOn(info, A, I)
    flushLimiter()
    await openIdentify(page)
    await lookup(page, 'ZZZZZZ')
    await expectUnavailable(page)
  })

  test('PR-20 an empty field sends nothing and hostile input is shown as text', async ({ page }, info) => {
    onlyOn(info, A, I)
    flushLimiter()
    const requests: string[] = []
    const dialogs: string[] = []
    page.on('request', (request) => { if (request.url().endsWith('/registration/lookup')) requests.push(request.url()) })
    page.on('dialog', (dialog) => { dialogs.push(dialog.message()); void dialog.dismiss() })
    await openIdentify(page)
    await next(page).click()
    expect(await numberField(page).evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true)
    expect(requests).toHaveLength(0)

    await lookup(page, '<script>x()</script>')
    await expectUnavailable(page)
    await lookup(page, "' OR 1=1 --")
    await expectUnavailable(page)
    await lookup(page, '<script>alert(1)</script>')
    await expect(page).toHaveURL(/\/register\/identify$/)
    await expect(page.getByText('Algo salió mal de nuestro lado. Intenta más tarde.')).toHaveCount(0)
    expect(dialogs).toEqual([])
  })

  test('PR-23 offline the number step disables Continuar and keeps the number', async ({ page }, info) => {
    onlyOn(info, A, I)
    await openIdentify(page)
    await numberField(page).fill('PR23TEST')
    await goOffline(page)
    await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
    await expect(next(page)).toBeDisabled()
    // Back online, the page reloads the privacy notice and clears the offline state when it answers; wait for it, or it
    // can land after the failed lookup below and hide the offline texts.
    const reloaded = page.waitForResponse((response) => response.url().includes('/api/user/registration/privacy'))
    await goOnline(page)
    await reloaded
    await expect(next(page)).toBeEnabled()
    await expect(numberField(page)).toHaveValue('PR23TEST')

    await page.route('**/api/user/registration/lookup', (route) => route.abort('internetdisconnected'), { times: 1 })
    await next(page).click()
    await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible()
    await expect(page.locator('.registration-intro')).toContainText('Conéctate para consultar tu número.')
    await expect(page.locator('.registration-intro')).toContainText('Lo que escribiste se conserva mientras esta página siga abierta.')
    await expect(page.locator('.field__error')).toHaveCount(0)
    await expect(numberField(page)).toHaveValue('PR23TEST')
  })

  test('PR-24 a server error on the lookup shows the generic message and keeps the number', async ({ page }, info) => {
    onlyOn(info, A, I)
    await openIdentify(page)
    await page.route('**/api/user/registration/lookup', (route) => route.fulfill({ status: 500, json: { error: { code: 'server_error' } } }))
    await lookup(page, 'PR24TEST')
    await expect(page.getByText('Algo salió mal de nuestro lado. Intenta más tarde.').first()).toBeVisible()
    await expect(numberField(page)).toHaveValue('PR24TEST')
  })

  test('PR-26 tapping Continuar twice sends one lookup', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    let lookups = 0
    page.on('request', (request) => { if (request.url().endsWith('/registration/lookup')) lookups += 1 })
    await openIdentify(page)
    await numberField(page).fill(order.number)
    await next(page).dblclick()
    await expect(page).toHaveURL(/\/register\/password$/)
    expect(lookups).toBe(1)
  })

  test('PR-28 a valid password moves on and the show buttons reveal both fields', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toPassword(page, order.number)
    const password = page.getByLabel('Contraseña', { exact: true })
    const confirmation = page.getByLabel('Confirmar contraseña', { exact: true })
    await password.fill(PASSWORD)
    await confirmation.fill(PASSWORD)
    await expect(password).toHaveAttribute('type', 'password')
    await page.getByRole('button', { name: 'Mostrar contraseña' }).first().click()
    await page.getByRole('button', { name: 'Mostrar contraseña' }).first().click()
    await expect(password).toHaveAttribute('type', 'text')
    await expect(confirmation).toHaveAttribute('type', 'text')
    await next(page).click()
    await expect(page).toHaveURL(/\/register\/photo$/)
  })

  test('PR-31 a password of 255 characters is accepted and the 256th is not typed', async ({ page }, info) => {
    onlyOn(info, A, I)
    const long = 'p'.repeat(255)
    const order = createOrder('PR')
    await toPassword(page, order.number)
    await page.getByLabel('Contraseña', { exact: true }).fill('p'.repeat(256))
    expect((await page.getByLabel('Contraseña', { exact: true }).inputValue()).length).toBe(255)
    await setPassword(page, long)
    await expect(page).toHaveURL(/\/register\/photo$/)
    await choosePhoto(page)
    await next(page).click()
    await fillContact(page)
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
  })

  test('PR-34 a photo is taken or chosen on the camera input and shows a preview', async ({ page }, info) => {
    onlyOn(info, A)
    const order = createOrder('PR')
    await toPhoto(page, order.number)
    await expect(page.getByText('Aún no has elegido una foto')).toBeVisible()
    await expect(next(page)).toBeDisabled()
    if (info.project.name === A) {
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Tomar foto' }).click()
      await (await chooser).setFiles(photo('selfie.png'))
    } else {
      await page.getByTestId('camera-input').setInputFiles(photo('selfie.png'))
    }
    await expect(previewImage(page)).toBeVisible()
    await expect(page.getByText('Aún no has elegido una foto')).toHaveCount(0)
    await expect(next(page)).toBeEnabled()
  })

  test('PR-35 an uploaded photo replaces the taken one and a cancelled picker keeps it', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toPhoto(page, order.number)
    await choosePhoto(page, photo('primera.png'))
    const first = await previewImage(page).getAttribute('src')
    await page.getByTestId('upload-input').setInputFiles(photo('segunda.png', Buffer.concat([PNG, Buffer.alloc(4)])))
    await expect.poll(() => previewImage(page).getAttribute('src')).not.toBe(first)
    const second = await previewImage(page).getAttribute('src')
    await page.getByTestId('upload-input').setInputFiles([])
    await expect(previewImage(page)).toHaveAttribute('src', second ?? '')
    await expect(next(page)).toBeEnabled()
  })

  test('PR-36 with the camera permission denied only Subir foto is offered', async ({ page }, info) => {
    onlyOn(info, A, I)
    await page.addInitScript(() => {
      const devices = (async () => [{ kind: 'videoinput', deviceId: 'cam', label: '', groupId: 'g' }]) as never
      if (navigator.mediaDevices) navigator.mediaDevices.enumerateDevices = devices
      else Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: devices } })
      const query = async () => ({ state: 'denied' })
      if (navigator.permissions) navigator.permissions.query = query as never
      else Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query } })
    })
    const order = createOrder('PR')
    await toPhoto(page, order.number)
    await expect(page.getByText('No tenemos permiso para usar tu cámara. Puedes subir una foto de tu dispositivo.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tomar foto' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Subir foto' })).toBeVisible()
    await page.getByTestId('upload-input').setInputFiles(photo())
    await expect(previewImage(page)).toBeVisible()
  })

  test('PR-37 without a camera only Subir foto is offered', async ({ page }, info) => {
    onlyOn(info, A, I)
    await page.addInitScript(() => {
      const devices = (async () => []) as never
      if (navigator.mediaDevices) navigator.mediaDevices.enumerateDevices = devices
      else Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: devices } })
    })
    const order = createOrder('PR')
    await toPhoto(page, order.number)
    await expect(page.getByText('Este dispositivo o navegador no tiene una cámara disponible. Puedes subir una foto.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tomar foto' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Subir foto' })).toBeVisible()
  })

  test('PR-40 a photo of exactly 10 MB is accepted, one byte more is refused before sending', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toPhoto(page, order.number)
    await choosePhoto(page, photo('limite.jpg', Buffer.alloc(10485760), 'image/jpeg'))
    await expect(next(page)).toBeEnabled()
    await page.getByTestId('upload-input').setInputFiles(photo('grande.jpg', Buffer.alloc(10485761), 'image/jpeg'))
    await expect(page.getByText('La foto supera 10 MB')).toBeVisible()
    await expect(page.getByText('Elige una foto de hasta 10 MB o vuelve a tomarla. Tus otros datos se conservan.')).toBeVisible()
    await expect(next(page)).toBeDisabled()
  })

  test('PR-46 Crear cuenta names each missing field and each error clears when its field is edited', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toContact(page, order.number)
    const accept = page.getByLabel('He leído y acepto el relevo de responsabilidad.')
    const acceptError = page.getByText('Acepta el relevo para crear tu cuenta.')
    const nameError = page.getByText('Escribe el nombre de tu contacto.')
    const phoneError = page.getByText('Escribe un número de teléfono válido.')

    await create(page).click()
    await expect(acceptError).toBeVisible()
    await expect(nameError).toBeVisible()
    await expect(phoneError).toBeVisible()
    await expect(accept).toBeFocused()

    await accept.check()
    await expect(acceptError).toHaveCount(0)
    await signWaiver(page)
    await expect(nameError).toBeVisible()
    await page.getByLabel('Nombre completo').fill('Contacto')
    await expect(nameError).toHaveCount(0)
    await expect(phoneError).toBeVisible()
    await create(page).click()
    await expect(phoneError).toBeVisible()
    await expect(page.getByLabel('Teléfono')).toBeFocused()
    await page.getByLabel('Teléfono').fill('787-555-0100')
    await expect(phoneError).toHaveCount(0)

    await accept.uncheck()
    await page.getByLabel('Nombre completo').fill('')
    await create(page).click()
    await expect(acceptError).toBeVisible()
    await expect(nameError).toBeVisible()
    await expect(phoneError).toHaveCount(0)
  })

  test('PR-47 the full waiver opens, shows its text without a version, and Volver keeps the form', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toContact(page, order.number)
    await fillContact(page)
    await page.getByRole('button', { name: 'Leer relevo completo' }).click()
    await expect(page).toHaveURL(/\/register\/waiver$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Relevo', exact: true })).toBeVisible()
    await expect(page.getByText(/Yo declaro que he decidido utilizar voluntariamente/)).toBeVisible()
    await expect(page.getByText(/^Versión/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Volver al registro' }).click()
    await expect(page).toHaveURL(/\/register\/contact$/)
    await expect(page.getByLabel('He leído y acepto el relevo de responsabilidad.')).toBeChecked()
    await expect(page.getByLabel('Nombre completo')).toHaveValue('Contacto de Prueba')
    await expect(page.getByLabel('Teléfono')).toHaveValue('787-555-0100')
  })

  test('PR-51 a phone of 30 digits is accepted and the 31st is not typed', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toContact(page, order.number)
    await fillContact(page, 'Contacto de Prueba', '7'.repeat(31))
    expect((await page.getByLabel('Teléfono').inputValue()).length).toBe(30)
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
  })

  test('PR-54 a save error returns to the photo with the data kept and the second try succeeds', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toContact(page, order.number)
    await fillContact(page)
    await page.route('**/api/user/registration/complete', (route) => route.fulfill({ status: 500, json: { error: { code: 'server_error' } } }), { times: 1 })
    await create(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'No pudimos crear tu cuenta' })).toBeVisible()
    await expect(page.getByText('El registro no se completó')).toBeVisible()
    await page.getByRole('button', { name: 'Volver a mi foto' }).click()
    await expect(previewImage(page)).toBeVisible()
    await next(page).click()
    await expect(page.getByLabel('Nombre completo')).toHaveValue('Contacto de Prueba')
    await expect(page.getByLabel('He leído y acepto el relevo de responsabilidad.')).toBeChecked()
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
  })

  test('PR-55 a connection that drops during the save shows the save error and the number stays free', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await toContact(page, order.number)
    await fillContact(page)
    await page.route('**/api/user/registration/complete', (route) => route.abort('internetdisconnected'), { times: 1 })
    await create(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'No pudimos crear tu cuenta' })).toBeVisible()
    await page.getByRole('button', { name: 'Volver a mi foto' }).click()
    await next(page).click()
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
  })

  test('PR-56 tapping Crear cuenta twice creates one account', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    let completes = 0
    page.on('request', (request) => { if (request.url().endsWith('/registration/complete')) completes += 1 })
    await toContact(page, order.number)
    await fillContact(page)
    await create(page).dblclick()
    await expect(page).toHaveURL(/\/install\?registered$/)
    expect(completes).toBe(1)
  })

  test('PR-60 a rate limited save stays on the contact step with a wait time', async ({ page, baseURL }, info) => {
    onlyOn(info, A, I)
    flushLimiter()
    try {
      const order = createOrder('PR')
      await toContact(page, order.number)
      await fillContact(page)
      await spendFailures(page, 11, baseURL ?? '')
      await create(page).click()
      await expect(page).toHaveURL(/\/register\/contact$/)
      await expect(page.getByText(/^Intenta de nuevo a las \d{1,2}:\d{2}/).first()).toBeVisible()
      await expect(create(page)).toBeDisabled()
    } finally { flushLimiter() }
  })

  test('PR-62 the install help on iPhone lists the Safari steps and Continuar goes to Check In', { tag: '@main' }, async ({ page }, info) => {
    onlyOn(info, I)
    await register(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Instala la app' })).toBeVisible()
    await page.getByRole('tab', { name: 'iPhone' }).click()
    for (const step of ['Abre esta página en Safari.', 'Toca Compartir.', 'Selecciona Agregar a Inicio.', 'Confirma con Agregar.']) {
      await expect(page.getByText(step)).toBeVisible()
    }
    if (info.project.name === I) await expect(page.getByRole('tab', { name: 'iPhone' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('link', { name: 'Continuar' }).click()
    await expect(page).toHaveURL(/\/check-in$/)
  })

  test('PR-63 the install help on Android lists the Chrome steps, offers the browser prompt and Ahora no goes to Check In', async ({ page }, info) => {
    onlyOn(info, A)
    await register(page)
    await page.getByRole('tab', { name: 'Android' }).click()
    await expect(page.getByText('Ten la app a mano')).toBeVisible()
    await expect(page.getByText('1. Abre el menú ⋮.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Instalar app' })).toHaveCount(0)
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
      event.prompt = async () => undefined
      event.userChoice = Promise.resolve({ outcome: 'dismissed' })
      window.dispatchEvent(event)
    })
    await expect(page.getByRole('button', { name: 'Instalar app' })).toBeVisible()
    if (info.project.name === A) await expect(page.getByRole('tab', { name: 'Android' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('link', { name: 'Ahora no' }).click()
    await expect(page).toHaveURL(/\/check-in$/)
  })

  test('PR-64 an already installed app says so and continues to Check In', async ({ page }, info) => {
    onlyOn(info, A, I)
    await page.addInitScript(() => {
      const original = window.matchMedia.bind(window)
      window.matchMedia = (query: string) => query.includes('display-mode: standalone')
        ? ({ matches: true, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList
        : original(query)
    })
    await page.goto('/install?registered')
    await expect(page.getByRole('heading', { level: 1, name: '¡Todo listo!' })).toBeVisible()
    await expect(page.getByText('Ya estás usando la app instalada.')).toBeVisible()
    await page.getByRole('link', { name: 'Continuar' }).click()
    await expect(page).toHaveURL(/\/check-in$/)
  })

  test('PR-65 Mi cuenta shows the name, email, Miembro badge and the current term', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = await register(page)
    await page.getByRole('link', { name: /^(Continuar|Ahora no)$/ }).click()
    await expect(page).toHaveURL(/\/check-in$/)
    await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Mi cuenta' }).click()
    await expect(page).toHaveURL(/\/account$/)
    await expect(page.getByRole('heading', { level: 2, name: order.name })).toBeVisible()
    await expect(page.getByText(order.email, { exact: true })).toBeVisible()
    await expect(page.getByText('Miembro', { exact: true })).toBeVisible()
    await expect(page.getByText('Acceso vigente · Término actual')).toBeVisible()
    await expect(page.getByRole('link', { name: /Instalar app/ })).toBeVisible()
    await expect(page.getByText('Soy atleta')).toHaveCount(0)
  })

  test('PR-68 the whole registration runs in English when English is chosen on Welcome', async ({ page, baseURL }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    await page.goto('/welcome')
    await page.getByRole('button', { name: 'Toca o desliza para continuar' }).click()
    await page.getByRole('button', { name: 'English', exact: true }).click()
    await page.getByRole('link', { name: 'Get started' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Before you begin' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue registration' }).click()
    await page.getByLabel('Student or authorization number').fill(order.number)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Create a password' })).toBeVisible()
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByLabel('Confirm password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Your ID photo' })).toBeVisible()
    await page.getByTestId('camera-input').setInputFiles(photo())
    await expect(page.getByRole('img', { name: 'Preview of the chosen photo' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Release and emergency contact' })).toBeVisible()
    await page.getByRole('button', { name: 'Read the full release' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Release', exact: true })).toBeVisible()
    await expect(page.locator('.registration-document')).not.toContainText('Yo declaro que he decidido')
    await page.getByRole('button', { name: 'Back to registration' }).click()
    await page.getByLabel('I have read and accept the release of liability.').check()
    await signWaiver(page)
    await page.getByLabel('Full name').fill('Test Contact')
    await page.getByLabel('Phone').fill('787-555-0100')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Install the app' })).toBeVisible()
    expect((await (await apiGet(page, '/api/user/me', baseURL ?? '')).json()).locale).toBe('en')
  })

  test('PR-69 the registration fits the phone screen at every step', async ({ page }, info) => {
    onlyOn(info, A, I)
    const order = createOrder('PR')
    expect(page.viewportSize()?.width).toBe(info.project.name === A ? 412 : 390)
    await openPrivacy(page)
    await noHorizontalScroll(page)
    await page.getByRole('button', { name: 'Continuar con el registro' }).click()
    await noHorizontalScroll(page)
    await expect(next(page)).toBeInViewport()
    await lookup(page, order.number)
    await expect(page).toHaveURL(/\/register\/password$/)
    await noHorizontalScroll(page)
    await expect(next(page)).toBeInViewport()
    await setPassword(page)
    await choosePhoto(page)
    await noHorizontalScroll(page)
    await expect(next(page)).toBeInViewport()
    await next(page).click()
    await expect(page).toHaveURL(/\/register\/contact$/)
    await fillContact(page)
    await noHorizontalScroll(page)
    await create(page).scrollIntoViewIfNeeded()
    await expect(create(page)).toBeInViewport()
    await create(page).click()
    await expect(page).toHaveURL(/\/install\?registered$/)
    await noHorizontalScroll(page)
  })

  test('PR-70 on a slow 3G network the save keeps showing Guardando until the answer arrives', async ({ page, context }, info) => {
    onlyOn(info, A)
    const order = createOrder('PR')
    await toContact(page, order.number)
    await fillContact(page)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 2000, downloadThroughput: 50_000, uploadThroughput: 50_000 })
    await create(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Guardando tu cuenta' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Guardando…' })).toBeDisabled()
    await expect(page.getByRole('heading', { level: 1, name: 'No pudimos crear tu cuenta' })).toHaveCount(0)
    await expect(page).toHaveURL(/\/install\?registered$/, { timeout: 90_000 })
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  })
})
