import { expect, test, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { ADMIN, api, fakeLocation, INSIDE, STAFF } from '../e2e/flows/flow.ts'
import { countRequests, createMember, flushCache, rawApi, resetSchedule, signInApi, dropMarkedSlots, type MemberOptions } from './setup.ts'

import { createAthlete } from './setup-athlete.ts'
import { unique } from './setup-sign-in.ts'
import {
  addBulkRoster, allRoster, auditOf, call, docxTexts, dropBulkRoster, freeNumber, pdfPages, rosterById, rosterByNumber, rosterCounts, rosterOf, termIdOf,
  addDays, chipLabel, CURRENT, dropRoster, dropSport, dropTermsNamed, NEXT, restoreTerms, setTerms, snapshotTerms, todayPR, withdraw, type TermRow,
} from './setup-terms.ts'
import { only, onlyDesktop } from './devices.ts'
import { setSports } from './sports-picker.ts'

// #152 path tests for flow 9, Terms and athlete roster. One test per path: TR-01 to TR-21 from the seed and
// the phone, TR-Nxx for the Administrator and Staff screens A-04, A-05 and S-05. Phone and mixed rows live in
// cross-device-roster.spec.ts (TR-Xxx). Term rows move the dates of the current term for the whole stack: this file runs alone on its
// own stack with one worker, and every change is restored in finally (and again after the last test).

test.setTimeout(150_000)

let original: TermRow[] = []

test.beforeAll(() => {
  flushCache()
  resetSchedule()
  original = snapshotTerms()
  const today = todayPR()
  const current = original.find((term) => term.name === CURRENT)!
  if (!(current.starts_on <= today && today <= current.ends_on)) throw new Error(`"${CURRENT}" does not contain today (${today}): reseed the stack`)
})
test.afterAll(() => {
  if (original.length > 0) restoreTerms(original)
  dropMarkedSlots()
})

const HOLD = '.check-in-hold'
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

/** Runs `body` with the terms shifted and always gives them their dates back. */
async function withTerms<T>(patch: Partial<Record<string, Partial<TermRow>>>, body: (saved: TermRow[], changed: TermRow[]) => Promise<T>): Promise<T> {
  const saved = snapshotTerms()
  const changed = saved.filter((term) => patch[term.name]).map((term) => ({ ...term, ...patch[term.name] }))
  try {
    setTerms(changed)
    return await body(saved, changed)
  } finally {
    restoreTerms(saved)
  }
}

const find = (rows: TermRow[], name: string) => rows.find((term) => term.name === name)!

// ------------------------------------------------------------------------------------------------------- the dashboard

async function staffIn(page: Page, baseURL: string | undefined, who: { email: string; password: string }) {
  await api(page.request, 'post', '/api/staff/sign-in', baseURL!, { email: who.email, password: who.password })
}

// The term chip shows only where the term changes the page: Cuentas (A-08), Liberar número and Entradas manuales.
// Cuentas del staff lost it in #265, so these rows read it on A-08.
async function openAccounts(page: Page, baseURL: string | undefined) {
  await staffIn(page, baseURL, ADMIN)
  await page.goto('/staff/cuentas')
  await expect(page.getByRole('heading', { level: 1, name: 'Cuentas' })).toBeVisible()
}

/** The dashboard on a desktop screen, next to the phone: an Administrator signed in on A-08. */
async function dashboard(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  await openAccounts(page, baseURL)
  return { context, page }
}

const chip = (page: Page) => page.locator('.team-term .team-chip')

async function expectChip(page: Page, term: Pick<TermRow, 'starts_on' | 'ends_on'>) {
  await expect(chip(page)).toHaveText(chipLabel(term))
  await expect(page.locator('.team-term__text')).toHaveText('Término activo')
  await expect(page.getByText('Sin término activo', { exact: true })).toHaveCount(0)
}

async function expectNoTermBanner(page: Page) {
  await expect(page.locator('.team-chip').filter({ hasText: 'Sin término activo' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'No hay un término activo hoy' })).toBeVisible()
  await expect(page.getByText('No se pueden crear autorizaciones nuevas. Revisa las fechas en Términos.', { exact: true })).toBeVisible()
  await expect(chip(page)).toHaveCount(0)
}

// ------------------------------------------------------------------------------------------------------------ the phone

async function signedInPhone(page: Page, baseURL: string | undefined, member: { email: string; password: string }) {
  await fakeLocation(page, INSIDE)
  await signInApi(page.request, baseURL!, member)
}

async function fresh(page: Page, baseURL: string | undefined, options: MemberOptions = {}) {
  const member = createMember(options)
  await signedInPhone(page, baseURL, member)
  return member
}

const MEMBER_PANEL = { title: 'Tu acceso no está vigente', text: 'No encontramos una autorización vigente para registrar tu entrada.', action: 'Revisar mi acceso' }
const ATHLETE_PANEL = {
  title: 'Tu acceso de atleta no está vigente',
  text: 'No encontramos una autorización de atleta vigente. Consulta con el personal para revisar tu acceso.',
  action: 'Ver información de contacto',
}

async function expectPanel(page: Page, panel: typeof MEMBER_PANEL) {
  await expect(heading(page, panel.title)).toBeVisible()
  await expect(page.getByText(panel.text, { exact: true })).toBeVisible()
  await expect(page.locator('.check-in-action').filter({ hasText: panel.action })).toBeVisible()
}

/** From a signed-in phone: Check In opens straight on the refusal panel, with no hold button (frames 4106:1284 and 4631:4463). */
async function openAndExpectPanel(page: Page, panel: typeof MEMBER_PANEL) {
  await page.goto('/check-in')
  await expectPanel(page, panel)
  await expect(page.locator(HOLD)).toHaveCount(0)
}

const badge = (page: Page) => page.locator('.user-profile__badge')
const noAccess = (page: Page) => page.getByText('Sin autorización activa', { exact: true })

async function openAccount(page: Page) {
  await page.goto('/account')
  await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible()
}

/** The phone refetches its profile when the tab gets focus back (or every 60 seconds). */
const refocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))

// ================================================================================================== the term chip (A-08)

test('TR-01 the term chip on Cuentas names the months and year of Término actual next to Término activo', async ({ page, baseURL }) => {
  only('D')
  await staffIn(page, baseURL, ADMIN)
  const me = (await api(page.request, 'get', '/api/staff/me', baseURL!)).body
  const term = (me.active_term ?? me.data?.active_term) as TermRow
  expect(term.name).toBe(CURRENT)
  await openAccounts(page, baseURL)
  await expectChip(page, term)
})

test('TR-02 a term that crosses a year names both years in the chip', async ({ page, baseURL }) => {
  only('D')
  const year = Number(todayPR().slice(0, 4))
  const end = `${year + 1}-02-15`
  await withTerms({
    [CURRENT]: { ends_on: end },
    [NEXT]: { starts_on: `${year + 1}-02-16`, ends_on: `${year + 1}-06-30` },
  }, async (saved) => {
    await openAccounts(page, baseURL)
    const label = chipLabel({ starts_on: find(saved, CURRENT).starts_on, ends_on: end })
    expect(label).toMatch(/^\p{Lu}\p{L}+ \d{4} - \p{L}+ \d{4}$/u)
    await expect(chip(page)).toHaveText(label)
    await expect(page.getByText('Sin término activo', { exact: true })).toHaveCount(0)
  })
})

test('TR-03 with no term today the chip on Cuentas is replaced by the Sin término activo notice and the account search still works', async ({ page, baseURL }) => {
  only('D')
  const member = createMember()
  await withTerms({ [CURRENT]: { ends_on: addDays(todayPR(), -1) } }, async () => {
    await openAccounts(page, baseURL)
    await expectNoTermBanner(page)
    await page.getByLabel('Buscar cuenta por nombre o correo').fill(member.email)
    await expect(page.getByRole('heading', { level: 2, name: member.name })).toBeVisible()
  })
})

// ================================================================================================ cross-device: dates

test('TR-04 when the term has ended, the dashboard shows the notice and the phone refuses the member', async ({ page, baseURL, browser }) => {
  only('AI')
  const member = createMember()
  await withTerms({ [CURRENT]: { ends_on: addDays(todayPR(), -1) } }, async () => {
    const desk = await dashboard(browser, baseURL)
    try {
      await expectNoTermBanner(desk.page)
      await signedInPhone(page, baseURL, member)
      await openAccount(page)
      await expect(noAccess(page)).toBeVisible()
      await expect(badge(page)).toHaveText('Miembro')
      await expect(page.getByText('Soy atleta', { exact: true })).toBeVisible()
      await openAndExpectPanel(page, MEMBER_PANEL)
    } finally { await desk.context.close() }
  })
})

test('TR-06 when a new term starts today the chip shows it and the phone member has no authorization in it', async ({ page, baseURL, browser }) => {
  only('AI')
  const today = todayPR()
  const member = createMember()
  await withTerms({ [CURRENT]: { ends_on: addDays(today, -1) }, [NEXT]: { starts_on: today } }, async (saved) => {
    const desk = await dashboard(browser, baseURL)
    try {
      await expectChip(desk.page, { starts_on: today, ends_on: find(saved, NEXT).ends_on })
      await signedInPhone(page, baseURL, member)
      await openAccount(page)
      await expect(noAccess(page)).toBeVisible()
      await expect(badge(page)).toHaveText('Miembro')
      await openAndExpectPanel(page, MEMBER_PANEL)
    } finally { await desk.context.close() }
  })
})

// ==================================================================================================== permissions (menu)

test('TR-10 Staff see Roster de atletas only; an Administrator also sees Términos and Gestionar atletas', async ({ page, baseURL }) => {
  only('D')
  const menu = page.getByRole('navigation', { name: 'Menú del dashboard' })
  await staffIn(page, baseURL, STAFF)
  await page.goto('/staff')
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('list', { name: 'Staff' }).getByText('Roster de atletas', { exact: true })).toBeVisible()
  await expect(menu.getByText('Términos', { exact: true })).toHaveCount(0)
  await expect(menu.getByText('Gestionar atletas', { exact: true })).toHaveCount(0)

  // Leave the dashboard first: a photo still loading for the Staff list would set the Staff session cookie again after the clear.
  await page.goto('about:blank')
  await page.context().clearCookies()
  await staffIn(page, baseURL, ADMIN)
  await page.goto('/staff')
  await expect(menu.getByRole('list', { name: 'Staff' }).getByText('Roster de atletas', { exact: true })).toBeVisible()
  const admin = menu.getByRole('list', { name: 'Administración' })
  await expect(admin.getByText('Términos', { exact: true })).toBeVisible()
  await expect(admin.getByText('Gestionar atletas', { exact: true })).toBeVisible()
})

test('TR-11 the Términos, Gestionar atletas and Roster de atletas items are links to A-04, A-05 and S-05, and their API routes answer the Administrator', async ({ page, baseURL }) => {
  only('D')
  await staffIn(page, baseURL, ADMIN)
  await page.goto('/staff')
  const menu = page.getByRole('navigation', { name: 'Menú del dashboard' })
  const screens: [string, string, string][] = [
    ['Términos', '/staff/terminos', 'Términos'],
    ['Gestionar atletas', '/staff/atletas', 'Roster de atletas'],
    ['Roster de atletas', '/staff/roster', 'Roster de atletas'],
  ]
  for (const [item, path, title] of screens) {
    await menu.getByRole('link', { name: item, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(menu.getByRole('link', { name: item, exact: true })).toHaveAttribute('aria-current', 'page')
  }
  expect((await rawApi(page.request, 'get', '/api/staff/terms', baseURL!)).status, '/api/staff/terms').toBe(200)
  expect((await rawApi(page.request, 'post', '/api/staff/roster/search', baseURL!)).status, '/api/staff/roster/search').toBe(200)
})

// ==================================================================== phone: accounts whose access is not current (seed)

test('TR-15 an athlete withdrawn while signed in loses the access caption within one refetch and is refused on Check In', async ({ page, baseURL }) => {
  only('A')
  const athlete = await fresh(page, baseURL, { kind: 'athlete' })
  await openAccount(page)
  await expect(page.getByText('Acceso vigente · Primer semestre 2026-2027', { exact: true })).toBeVisible()
  withdraw(athlete)
  await refocus(page)
  await expect(noAccess(page)).toBeVisible()
  await expect(badge(page)).toHaveText('Atleta')
  await openAndExpectPanel(page, ATHLETE_PANEL)
})

// ================================================================================================ A-04 Términos (screen)

const farYear = (n: number) => 2200 + n
const termDialog = (page: Page) => page.getByRole('dialog')
const savedCard = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
const termRow = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
async function openTerms(page: Page, baseURL: string | undefined, who: { email: string; password: string } = ADMIN) {
  await staffIn(page, baseURL, who)
  await page.goto('/staff/terminos')
  await expect(page.getByRole('heading', { level: 1, name: 'Términos' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Corrige un término editando sus fechas' })).toBeVisible()
}

async function startTerm(page: Page) {
  await page.getByRole('button', { name: 'Crear término' }).first().click()
  await expect(page.getByRole('dialog', { name: 'Crear término' })).toBeVisible()
}

async function typeTerm(page: Page, values: { name?: string; from?: string; to?: string }) {
  const dialog = termDialog(page)
  if (values.name !== undefined) await dialog.getByLabel('Nombre del término').fill(values.name)
  if (values.from !== undefined) await dialog.getByLabel('Fecha de inicio').fill(values.from)
  if (values.to !== undefined) await dialog.getByLabel('Fecha de fin').fill(values.to)
}

const saveNewTerm = (page: Page) => termDialog(page).getByRole('button', { name: 'Guardar término' }).click()

/** Creates a term on A-04 and waits for its confirmation. */
async function createTermOnScreen(page: Page, name: string, from: string, to: string) {
  await startTerm(page)
  await typeTerm(page, { name, from, to })
  await saveNewTerm(page)
  await expect(savedCard(page, `${name} se guardó.`)).toBeVisible()
  await expect(termDialog(page)).toHaveCount(0)
}

/** The audit entries of a term by name. */
function termAudit(name: string) {
  const id = termIdOf(name)
  expect(id, `term ${name} exists`).not.toBeNull()
  return auditOf('academic_terms', id!)
}

test('TR-N01 an Administrator adds a term on A-04: it appears as Próximo, a confirmation shows and one audit entry holds the dates', { tag: '@main' }, async ({ page, baseURL }) => {
  onlyDesktop()
  const y = farYear(1)
  const name = `p152-n01-${unique()}`
  try {
    await openTerms(page, baseURL)
    await createTermOnScreen(page, name, `${y}-12-11`, `${y}-12-18`)
    const row = termRow(page, name)
    await expect(row).toContainText('Próximo')
    await expect(row).toContainText(`11 dic ${y}`)
    await expect(row).toContainText(`18 dic ${y}`)
    expect(termAudit(name)).toEqual([{ action: 'term.create', before: null, after: { name, starts_on: `${y}-12-11`, ends_on: `${y}-12-18` }, reason: null }])
  } finally { dropTermsNamed('p152-n01') }
})

test('TR-N09 with no term today A-04, A-05 and A-08 each show the Sin término activo notice with its reason', async ({ page, baseURL }) => {
  onlyDesktop()
  await withTerms({ [CURRENT]: { ends_on: addDays(todayPR(), -1) } }, async () => {
    await openTerms(page, baseURL)
    const notice = page.getByRole('heading', { level: 2, name: 'No hay un término activo hoy' })
    await expect(notice).toBeVisible()
    await expect(page.getByText('No se pueden crear autorizaciones nuevas. Crea o edita un término para cubrir la fecha de hoy.', { exact: true })).toBeVisible()
    await expect(page.locator('.team-chip').filter({ hasText: 'Sin término activo' })).toBeVisible()

    await page.goto('/staff/atletas')
    await expect(page.getByRole('heading', { level: 1, name: 'Roster de atletas' })).toBeVisible()
    await expect(notice).toBeVisible()
    await expect(page.getByText('No se puede crear una autorización nueva. Revisa las fechas en Términos.', { exact: true })).toBeVisible()

    // Since #265 Cuentas (A-08) shows the notice and Cuentas del staff (A-15) does not.
    await page.goto('/staff/cuentas')
    await expectNoTermBanner(page)
  })
})

// ============================================================================================ A-05 and S-05 (screens)

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const athleteRow = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(escapeRe(name)) })
const rosterSearch = (page: Page) => page.getByRole('searchbox', { name: 'Buscar atleta' })

async function openRoster(page: Page, baseURL: string | undefined, who: { email: string; password: string } = ADMIN) {
  await staffIn(page, baseURL, who)
  await page.goto('/staff/atletas')
  await expect(page.getByRole('heading', { level: 1, name: 'Roster de atletas' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Atletas del roster' }).or(page.getByRole('heading', { level: 2, name: 'Aún no hay atletas' }))).toBeVisible()
}

/** Types in the search and waits for the row (the search waits 300 ms after the last key). */
async function findAthlete(page: Page, text: string, name: string) {
  await rosterSearch(page).fill(text)
  await expect(athleteRow(page, name)).toBeVisible()
}

async function startAthlete(page: Page) {
  await page.getByRole('button', { name: 'Añadir atleta' }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

async function typeAthlete(page: Page, values: { sport?: string; name?: string; number?: string; email?: string }) {
  const dialog = page.getByRole('dialog')
  if (values.sport !== undefined) await setSports(dialog, values.sport)
  if (values.name !== undefined) await dialog.getByLabel('Nombre completo').fill(values.name)
  if (values.number !== undefined) await dialog.getByLabel('Número de estudiante').fill(values.number)
  if (values.email !== undefined) await dialog.getByLabel('Correo institucional').fill(values.email)
}

const saveAndNext = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Guardar y añadir otro' }).click()

function rosterAudit(id: number) { return auditOf('roster_records', id) }

/** A throwaway roster record that has no account. */
function dropByNumber(...numbers: string[]) {
  for (const number of numbers) {
    const row = rosterByNumber(number)
    if (row) dropRoster(row.id)
  }
}

test('TR-N10 the quick form keeps the sport and empties the rest after each save, shows the sport large, and writes one audit entry per athlete', { tag: '@main' }, async ({ page, baseURL }) => {
  onlyDesktop()
  const sport = 'Voleibol de cancha'
  const [first, second] = [freeNumber(), freeNumber()]
  try {
    await openRoster(page, baseURL)
    await startAthlete(page)
    const dialog = page.getByRole('dialog')
    await typeAthlete(page, { sport })
    await expect(dialog.getByRole('heading', { name: `Añadiendo atletas de: ${sport}` })).toBeVisible()
    for (const [index, number] of [first, second].entries()) {
      const name = `Atleta N10 ${index}`
      await typeAthlete(page, { name, number, email: `p152-n10-${number}@upr.edu` })
      await saveAndNext(page)
      await expect(savedCard(page, `${name} se guardó.`)).toBeVisible()
      await expect(dialog.getByText('Atleta guardado', { exact: true })).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: `Deporte ${sport}`, exact: true })).toBeVisible()
      for (const label of ['Nombre completo', 'Número de estudiante', 'Correo institucional']) await expect(dialog.getByLabel(label)).toHaveValue('')
      await expect(dialog.getByLabel('Nombre completo')).toBeFocused()
      await expect(dialog.getByRole('heading', { name: `Añadiendo atletas de: ${sport}` })).toBeVisible()
    }
    // The toast's own close button is also "Cerrar" while it sits in the dialog, after the dialog's own.
    await dialog.getByRole('button', { name: 'Cerrar' }).first().click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    for (const [index, number] of [first, second].entries()) {
      const record = rosterByNumber(number)!
      expect(rosterAudit(record.id)).toEqual([{ action: 'roster.add', before: null, after: { name: `Atleta N10 ${index}`, sports: [sport], student_number: number, institutional_email: `p152-n10-${number}@upr.edu` }, reason: null }])
    }
  } finally { dropByNumber(first, second) }
})

test('TR-N37 an Administrator adds a sport, gives it to an athlete and removes it: the athlete shows under Sin deporte until someone picks another', { tag: '@main' }, async ({ page, baseURL }) => {
  onlyDesktop()
  const sport = `p152 ${unique()}`.slice(0, 50)
  const athlete = createAthlete()
  try {
    await openRoster(page, baseURL)
    const dialog = page.getByRole('dialog')
    const pickSport = async (name: string) => {
      await athleteRow(page, athlete.name).getByRole('button', { name: `Editar, ${athlete.name}` }).click()
      await setSports(dialog, name)
      await dialog.getByRole('button', { name: 'Guardar cambios' }).click()
      await expect(dialog).toHaveCount(0)
    }

    await page.getByRole('button', { name: 'Deportes', exact: true }).click()
    await dialog.getByRole('button', { name: 'Añadir deporte' }).click()
    await dialog.getByLabel('Nombre del deporte').fill(sport)
    await dialog.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(dialog.getByText(`${sport} se añadió.`, { exact: true })).toBeVisible()
    // Only the added sport can be removed; the RUM's are fixed.
    await expect(dialog.getByRole('button', { name: `Quitar, ${sport}` })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Quitar, Natación' })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cerrar' }).click()

    await findAthlete(page, athlete.number, athlete.name)
    await pickSport(sport)
    await expect(athleteRow(page, athlete.name)).toContainText(sport)

    await page.getByRole('button', { name: 'Deportes', exact: true }).click()
    await dialog.getByRole('button', { name: `Quitar, ${sport}` }).click()
    await expect(dialog.getByText('1 atleta quedará sin deporte.', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Quitar deporte' }).click()
    await expect(dialog.getByText(`${sport} se quitó.`, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Cerrar' }).click()

    expect(rosterById(athlete.id).sports).toEqual([])
    await page.getByRole('button', { name: 'Ver atletas' }).click()
    await expect(page.getByRole('combobox', { name: 'Deporte' })).toHaveValue('none')
    await expect(athleteRow(page, athlete.name)).toContainText('Sin deporte')

    await pickSport('Natación')
    expect(rosterById(athlete.id).sports).toEqual(['Natación'])
    await expect(athleteRow(page, athlete.name)).toHaveCount(0)
  } finally {
    dropRoster(athlete.id)
    dropSport(sport)
  }
})

test('TR-N14 Staff see the roster read only on S-05: search by name and number, no email, no add, edit, remove or download, and 403 on every write', async ({ page, baseURL }) => {
  onlyDesktop()
  const athlete = createMember({ kind: 'athlete' })
  const record = rosterOf(athlete)
  const withdrawnSeed = allRoster().find((row) => row.removed)!
  await staffIn(page, baseURL, STAFF)
  await page.goto('/staff/roster')
  await expect(page.getByRole('heading', { level: 1, name: 'Roster de atletas' })).toBeVisible()
  await expect(page.getByText('Solo lectura', { exact: true })).toBeVisible()
  await expect(page.getByText(`Un solo roster · ${rosterCounts().active} atletas`, { exact: true })).toBeVisible()
  for (const column of ['Nombre', 'Núm. de estudiante', 'Deporte', 'Acción']) await expect(page.getByRole('columnheader', { name: column })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Correo institucional' })).toHaveCount(0)

  const search = page.getByLabel('Buscar por nombre o número de estudiante')
  await search.fill(record.name.toLowerCase())
  await expect(page.getByRole('row', { name: new RegExp(escapeRe(record.name)) })).toContainText(record.student_number)
  await search.fill(record.student_number)
  await expect(page.getByRole('row', { name: new RegExp(escapeRe(record.name)) })).toBeVisible()
  await expect(page.locator('body')).not.toContainText(record.institutional_email)
  await search.fill(withdrawnSeed.name)
  await expect(page.getByText(`No encontramos atletas para “${withdrawnSeed.name}”.`, { exact: true })).toBeVisible()
  for (const name of ['Añadir atleta', 'Editar', 'Retirar', 'Restituir', 'Descargar roster']) {
    await expect(page.getByRole('button', { name: new RegExp(`^${name}`) }), name).toHaveCount(0)
  }
  const menu = page.getByRole('navigation', { name: 'Menú del dashboard' })
  await expect(menu.getByText('Gestionar atletas', { exact: true })).toHaveCount(0)

  const writes = [
    ['post', '/api/staff/roster', { name: 'p152n14', sports: ['Voleibol de cancha'], student_number: freeNumber(), institutional_email: 'p152-n14@upr.edu' }],
    ['patch', `/api/staff/roster/${record.id}`, { name: 'p152n14', sports: ['Voleibol de cancha'], student_number: record.student_number, institutional_email: record.institutional_email }],
    ['post', `/api/staff/roster/${record.id}/withdraw`, undefined],
    ['post', `/api/staff/roster/${withdrawnSeed.id}/reinstate`, { reason: 'Prueba de permisos 1' }],
    ['get', '/api/staff/roster/download?format=docx', undefined],
    ['get', '/api/staff/roster/download?format=pdf', undefined],
  ] as const
  for (const [method, path, data] of writes) {
    const answer = await call(page.request, method, path, baseURL!, data)
    expect(answer.status, `${method} ${path}`).toBe(403)
    expect(answer.body?.error?.code, `${method} ${path}`).toBe('forbidden')
  }
  expect(rosterById(record.id)).toEqual(record)
  const asked = await call(page.request, 'post', '/api/staff/roster/search', baseURL!, { status: 'withdrawn' })
  expect(asked.status).toBe(200)
  expect((asked.body.athletes as { status: string }[]).every((row) => row.status === 'active')).toBe(true)
  expect(JSON.stringify(asked.body)).not.toContain('institutional_email')

  await page.goto('/staff/atletas')
  await expect(page.getByRole('button', { name: 'Añadir atleta' })).toHaveCount(0)
})

test('TR-N16 withdrawing a record with no account: confirm text, confirmation card, hidden from the default list and from Staff, shown with Retirado, one audit entry', { tag: '@main' }, async ({ page, baseURL, playwright }) => {
  onlyDesktop()
  const athlete = createAthlete()
  const staff = await playwright.request.newContext({ baseURL })
  try {
    await openRoster(page, baseURL)
    await findAthlete(page, athlete.number, athlete.name)
    await athleteRow(page, athlete.name).getByRole('button', { name: `Retirar, ${athlete.name}` }).click()
    const dialog = page.getByRole('dialog', { name: `¿Retirar a ${athlete.name}?` })
    await expect(dialog.getByText('El Gym ID deja de valer de inmediato. No podrá hacer nuevos Check In. Su sesión activa, si existe, permanece abierta hasta su cierre.', { exact: true })).toBeVisible()
    await expect(dialog.getByText(`${athlete.number} · ${rosterById(athlete.id).sports.join(', ')}`, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Retirar atleta' }).click()
    await expect(savedCard(page, `${athlete.name} se retiró del roster.`)).toBeVisible()
    await expect(athleteRow(page, athlete.name)).toHaveCount(0)

    await page.getByRole('button', { name: 'Retirados' }).click()
    await expect(athleteRow(page, athlete.name)).toContainText('Retirado')
    await expect(athleteRow(page, athlete.name).getByRole('button', { name: `Restituir, ${athlete.name}` })).toBeVisible()
    expect(rosterById(athlete.id).removed).toBe(true)
    expect(rosterAudit(athlete.id)).toEqual([{ action: 'roster.withdraw', before: { status: 'active', authorizations: [] }, after: { status: 'withdrawn', authorizations: [] }, reason: null }])

    await api(staff, 'post', '/api/staff/sign-in', baseURL!, { email: STAFF.email, password: STAFF.password })
    const seen = await call(staff, 'post', '/api/staff/roster/search', baseURL!, { search: String(athlete.number) })
    expect(seen.body.athletes).toEqual([])
  } finally {
    dropRoster(athlete.id)
    await staff.dispose()
  }
})

test('TR-N33 A-05 and S-05 with no athletes say so, and a filter that hides every athlete says Sin resultados', async ({ page, baseURL }) => {
  onlyDesktop()
  await staffIn(page, baseURL, ADMIN)
  await page.route(ROSTER_LIST, (route) => route.fulfill({ json: { athletes: [], active_count: 0, total_count: 0, withdrawn_count: 0, sport_count: 0 } }))
  await page.goto('/staff/atletas')
  await expect(page.getByRole('heading', { level: 2, name: 'Aún no hay atletas' })).toBeVisible()
  await expect(page.getByText('Añade el primer atleta al roster.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Añadir atleta' })).toHaveCount(2)
  await page.goto('/staff/roster')
  await expect(page.getByRole('heading', { level: 2, name: 'Sin registros' })).toBeVisible()
  await expect(page.getByText('No hay registros en el roster de atletas.', { exact: true })).toBeVisible()
  await expect(page.getByText('Solo lectura', { exact: true })).toBeVisible()

  await page.unroute(ROSTER_LIST)
  await page.route(ROSTER_LIST, (route) => route.fulfill({ json: { athletes: [], active_count: 3, total_count: 3, withdrawn_count: 0, sport_count: 2 } }))
  await page.goto('/staff/atletas')
  await expect(page.getByText('Sin resultados', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Aún no hay atletas' })).toHaveCount(0)
})

// ====================================================================================================== download, offline

/** Chooses the format on the download dialog, downloads and returns the saved file. */
async function downloadRoster(page: Page, format: 'docx' | 'pdf') {
  await page.getByRole('button', { name: 'Descargar roster' }).click()
  const dialog = page.getByRole('dialog', { name: 'Descargar roster' })
  await expect(dialog.getByRole('radio', { name: 'Word (.docx)' })).toBeChecked()
  await expect(dialog.getByText('Todos los atletas, activos y retirados, sin aplicar los filtros de la tabla.', { exact: false })).toBeVisible()
  if (format === 'pdf') {
    await dialog.getByRole('radio', { name: 'PDF (.pdf)' }).click()
    await expect(dialog.getByRole('radio', { name: 'PDF (.pdf)' })).toBeChecked()
  }
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Descargar', exact: true }).click()])
  await expect(savedCard(page, 'Se descargó el roster.')).toBeVisible()
  expect(download.suggestedFilename()).toMatch(new RegExp(`^roster-atletas-\\d{4}-\\d{2}-\\d{2}\\.${format}$`))
  return download.path()
}

/** Every roster record appears, in the order name, sport, number, email, status. */
function expectWordRows(texts: string[], rows: ReturnType<typeof allRoster>) {
  const status = (row: { removed: boolean }) => (row.removed ? 'Retirado' : 'Activo')
  const found = new Set<string>()
  for (let i = 0; i + 4 < texts.length; i++) found.add(texts.slice(i, i + 5).join('|'))
  const missing = rows.filter((row) => !found.has([row.name, row.sports.join(', ') || 'Sin deporte', row.student_number, row.institutional_email, status(row)].join('|')))
  expect(missing.map((row) => row.student_number), 'roster rows missing from the Word file').toEqual([])
}

test('TR-N24 a roster of about 100 athletes downloads complete in Word and in PDF, the PDF over several pages', async ({ page, baseURL }) => {
  onlyDesktop()
  test.setTimeout(240_000)
  try {
    addBulkRoster(100)
    await openRoster(page, baseURL)
    const rows = allRoster()
    expect(rows.length).toBeGreaterThanOrEqual(100)
    expectWordRows(docxTexts(readFileSync((await downloadRoster(page, 'docx'))!)), rows)
    const pages = pdfPages((await downloadRoster(page, 'pdf'))!)
    expect(pages.length).toBeGreaterThan(1)
    const text = pages.join('\n')
    expect(text).toContain(`${rows.length} atletas`)
    const missing = rows.filter((row) => !text.includes(row.student_number)).map((row) => row.student_number)
    expect(missing, 'student numbers missing from the PDF').toEqual([])
  } finally { dropBulkRoster() }
})

/** Goes offline for the page and tells the app, which listens for the browser's events. */
async function goOffline(page: Page) {
  await page.context().setOffline(true)
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
}

async function goOnline(page: Page) {
  await page.context().setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
}

// A-05 and S-05 load the list with POST /staff/roster/search, so the student number stays out of the address.
const ROSTER_LIST = /\/api\/staff\/roster\/search$/

const SERVER_ERROR = { status: 500, json: { error: { code: 'server_error' } } }

test('TR-N27 A-04 without connection or on a server error offers Reintentar, and a form open when the connection drops keeps what was typed and cannot save until it is back', async ({ page, baseURL }) => {
  onlyDesktop()
  const y = farYear(27)
  await staffIn(page, baseURL, ADMIN)
  await page.route('**/api/staff/terms', (route) => route.abort('failed'))
  await page.goto('/staff/terminos')
  await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible()
  await page.unroute('**/api/staff/terms')
  await page.route('**/api/staff/terms', (route) => route.fulfill(SERVER_ERROR))
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('heading', { name: 'Error al cargar' })).toBeVisible()
  await page.unroute('**/api/staff/terms')
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Corrige un término editando sus fechas' })).toBeVisible()

  try {
    await startTerm(page)
    await typeTerm(page, { name: 'p152-n27', from: `${y}-12-11`, to: `${y}-12-18` })
    await goOffline(page)
    const dialog = termDialog(page)
    await expect(dialog.getByRole('alert').filter({ hasText: 'Sin conexión' })).toBeVisible()
    await expect(dialog.getByText('Tus cambios siguen en el formulario. Podrás guardarlos cuando vuelva la conexión.', { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Guardar término' })).toHaveAttribute('aria-disabled', 'true')
    await expect(dialog.getByLabel('Nombre del término')).toHaveValue('p152-n27')
    const posts = countRequests(page, 'POST', '/api/staff/terms')
    await dialog.getByRole('button', { name: 'Guardar término' }).click({ force: true })
    await page.waitForTimeout(500)
    expect(posts).toEqual([])
    await goOnline(page)
    await expect(dialog.getByRole('alert').filter({ hasText: 'Sin conexión' })).toHaveCount(0)
    await saveNewTerm(page)
    await expect(savedCard(page, 'p152-n27 se guardó.')).toBeVisible()
  } finally { dropTermsNamed('p152-n27') }
})

test('TR-N28 A-05 without connection or on a server error offers Reintentar, and a list on screen turns read only until the connection is back', async ({ page, baseURL }) => {
  onlyDesktop()
  await staffIn(page, baseURL, ADMIN)
  await page.route(ROSTER_LIST, (route) => route.abort('failed'))
  await page.goto('/staff/atletas')
  await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible()
  await page.unroute(ROSTER_LIST)
  await page.route(ROSTER_LIST, (route) => route.fulfill(SERVER_ERROR))
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('heading', { name: 'Error al cargar' })).toBeVisible()
  await page.unroute(ROSTER_LIST)
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('table', { name: 'Atletas del roster' }).or(page.getByRole('heading', { level: 2, name: 'Aún no hay atletas' }))).toBeVisible()

  await goOffline(page)
  await expect(page.getByText('Recupera la conexión para guardar cambios.', { exact: true })).toBeVisible()
  for (const name of ['Añadir atleta', 'Descargar roster']) await expect(page.getByRole('button', { name }).first()).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('button', { name: 'Añadir atleta' }).first().click({ force: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await goOnline(page)
  await expect(page.getByText('Recupera la conexión para guardar cambios.', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Añadir atleta' }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('TR-N29 S-05 keeps the old rows marked as not current while offline, with the search and Check in disabled, and shows an error with Reintentar on a server error', async ({ page, baseURL }) => {
  onlyDesktop()
  await staffIn(page, baseURL, STAFF)
  await page.route(ROSTER_LIST, (route) => route.fulfill(SERVER_ERROR))
  await page.goto('/staff/roster')
  await expect(page.getByRole('heading', { name: 'Error al cargar roster' })).toBeVisible()
  await expect(page.getByText('No pudimos cargar el roster. Inténtalo de nuevo.', { exact: true })).toBeVisible()
  await page.unroute(ROSTER_LIST)
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByText('Solo lectura', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Check in, / }).first()).toBeVisible()

  await goOffline(page)
  await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible()
  await expect(page.getByText('Datos no actuales', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Sin conexión\. Última actualización a las /)).toBeVisible()
  await expect(page.getByPlaceholder('Buscar atleta')).toBeDisabled()
  await expect(page.getByRole('button', { name: /^Check in, / }).first()).toHaveAttribute('aria-disabled', 'true')
  await goOnline(page)
  await expect(page.getByText('Datos no actuales', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Buscar por nombre o número de estudiante')).toBeEnabled()
})

