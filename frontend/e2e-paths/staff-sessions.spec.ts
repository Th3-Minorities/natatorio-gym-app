import { expect, test, type Page } from '@playwright/test'

import { dropMarkedSlots, flushCache, resetSchedule } from './setup.ts'
import { release, setOccupancy, ensurePhotoFile } from './setup-occupancy.ts'
import { deskCheckOut } from './setup-end-of-visit.ts'
import {
  auditCount, createNamed, dropPhoto, deskPage, dialog, findBox, heading1, listTitle, memberInside, message,
  pendingAt, POLL_WAIT, revokeAuthorization, rowOf, searchBox, staffCount, studentNumber, TIME, token, visit, visitsOf,
} from './setup-sessions.ts'
import { onlyDesktop } from './devices.ts'

// #152 path tests for the Staff sessions and people screens: S-01 active sessions, S-02 person and session, S-03 find a person and
// the assisted Check In (SS-01 to SS-92). Dashboard paths run on desktop Chrome only (E-171).
// The schedule rows (closure, athletes-only period) end other visits, so they sit at the end of the file.

test.setTimeout(150_000)

test.beforeAll(() => {
  if (test.info().project.name !== 'desktop') return
  flushCache()
  resetSchedule()
  ensurePhotoFile()
})
test.afterAll(() => {
  if (test.info().project.name === 'desktop') dropMarkedSlots()
})
test.beforeEach(() => onlyDesktop())

// ------------------------------------------------------------------------------------------------------ helpers

const listReady = (page: Page) => expect(listTitle(page)).toHaveText(/^\d+ sesi(ón|ones) activas?$/)
const confirmButton = (page: Page, name: string | RegExp) => dialog(page).getByRole('button', { name })
const personName = (page: Page) => page.locator('.person-card__name')
const search = async (page: Page, text: string) => {
  await findBox(page).fill(text)
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
}
const openS03 = (page: Page, baseURL: string | undefined, who: 'staff' | 'admin' = 'staff') => deskPage(page, baseURL, who, '/staff/buscar')
const openS02 = async (page: Page, baseURL: string | undefined, id: number, who: 'staff' | 'admin' = 'staff') => {
  await deskPage(page, baseURL, who, `/staff/sesiones/${id}`)
  await expect(page.getByRole('heading', { level: 2, name: /^Sesión (actual|registrada)$/ })).toBeVisible()
}
async function withOccupancy<T>(n: number, body: () => Promise<T>): Promise<T> {
  const state = setOccupancy(n)
  try { return await body() } finally { release(state) }
}

// ======================================================================================================== S-01

test('SS-01 Staff lands on S-01 with the chip, the occupancy card, the search and the table', { tag: '@main' }, async ({ page, baseURL, playwright }) => {
  const { member } = await memberInside(playwright.request, baseURL, {}, `Prueba SS01 ${token()}`)
  await deskPage(page, baseURL)
  await expect(page).toHaveURL(/\/staff$/)
  await expect(heading1(page, 'Sesiones activas')).toBeVisible()
  await expect(page.getByText('Gimnasio abierto', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Personas dentro ahora' })).toBeVisible()
  await expect(staffCount(page)).toHaveText(/^\d+$/)
  await expect(page.getByText('Las sesiones se cierran automáticamente 2 horas después del Check In.')).toBeVisible()
  await expect(searchBox(page)).toBeVisible()
  for (const name of ['Persona', 'Check In', 'Tiempo dentro', 'Autorización', 'Acción']) await expect(page.getByRole('columnheader', { name, exact: true })).toBeVisible()
  await expect(rowOf(page, member.name)).toBeVisible()
  const menu = page.getByRole('navigation', { name: 'Menú del dashboard' })
  for (const name of ['Sesiones activas', 'Buscar persona', 'Roster de atletas']) await expect(menu.getByRole('link', { name })).toBeVisible()
  await expect(menu.getByText('Administración', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Staff', { exact: true }).first()).toBeVisible()
})

test('SS-02 an Administrator lands on the same S-01 with the Administrator items in the menu', async ({ page, baseURL }) => {
  await deskPage(page, baseURL, 'admin')
  await expect(heading1(page, 'Sesiones activas')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Administradora de prueba · Administrador' })).toBeVisible()
  const menu = page.getByRole('navigation', { name: 'Menú del dashboard' })
  await expect(menu.getByText('Administración', { exact: true })).toBeVisible()
  await expect(menu.getByRole('link', { name: 'Cuentas del staff' })).toBeVisible()
  await expect(staffCount(page)).toHaveText(/^\d+$/)
})

test('SS-05 the row of a paid student shows name, Check In time, time inside, chip and the Marcar salida button', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS05 ${token()}`)
  await deskPage(page, baseURL)
  const row = rowOf(page, member.name)
  await expect(row).toBeVisible()
  await expect(row.getByRole('link', { name: `Ver ${member.name}` })).toHaveAttribute('href', `/staff/sesiones/${id}`)
  await expect(row.getByRole('cell').nth(1)).toHaveText(TIME)
  await expect(row.getByRole('cell').nth(2)).toHaveText(/^[01] min$/)
  await expect(row.getByRole('cell').nth(3)).toHaveText('Socio estudiante')
  await expect(row.getByRole('button', { name: `Marcar salida, ${member.name}` })).toBeVisible()
  await expect(page.getByText('Selecciona una persona para ver su foto, autorización y sesión.')).toBeVisible()
})

test('SS-23 search with no match: "Sin coincidencias" with the text, and "Limpiar búsqueda" brings the list back', async ({ page, baseURL, playwright }) => {
  const { member } = await memberInside(playwright.request, baseURL, {}, `Prueba SS23 ${token()}`)
  await deskPage(page, baseURL)
  await searchBox(page).fill('nadie se llama asi')
  await expect(page.getByRole('heading', { level: 3, name: 'Sin coincidencias' })).toBeVisible()
  await expect(page.getByText('No hay sesiones activas que coincidan con “nadie se llama asi”.')).toBeVisible()
  await page.getByRole('button', { name: 'Limpiar búsqueda' }).click()
  await expect(searchBox(page)).toHaveValue('')
  await expect(searchBox(page)).toBeFocused()
  await expect(rowOf(page, member.name)).toBeVisible()
})

test('SS-29 a Check In made after the list opened appears at the next poll, and the count goes up, with no reload', async ({ page, baseURL, playwright }) => {
  await withOccupancy(2, async () => {
    await deskPage(page, baseURL)
    await expect(staffCount(page)).toHaveText('2')
    const { member } = await memberInside(playwright.request, baseURL, {}, `Prueba SS29 ${token()}`)
    await expect(rowOf(page, member.name)).toBeVisible({ timeout: POLL_WAIT })
    await expect(staffCount(page)).toHaveText('3', { timeout: POLL_WAIT })
  })
})

test('SS-30 a visit ended at another desk leaves the list at the next poll', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS30 ${token()}`)
  await deskPage(page, baseURL)
  await expect(rowOf(page, member.name)).toBeVisible()
  await deskCheckOut(playwright.request, baseURL, id)
  await expect(rowOf(page, member.name)).toHaveCount(0, { timeout: POLL_WAIT })
})

test('SS-31 no connection: the number is hidden with "Datos no actuales", and Marcar salida is disabled', async ({ page, baseURL, playwright, context }) => {
  const { member } = await memberInside(playwright.request, baseURL, {}, `Prueba SS31 ${token()}`)
  await deskPage(page, baseURL)
  await expect(rowOf(page, member.name)).toBeVisible()
  await expect(staffCount(page)).toBeVisible()
  await context.setOffline(true)
  await expect(page.locator('.staff-occupancy__problem')).toContainText('Sin conexión')
  await expect(page.getByText('Datos no actuales', { exact: true })).toBeVisible()
  await expect(page.getByText('Sin internet no podemos actualizar la ocupación.')).toBeVisible()
  await expect(staffCount(page)).toHaveCount(0)
  await expect(rowOf(page, member.name).getByRole('button', { name: /^Marcar salida/ })).toHaveAttribute('aria-disabled', 'true')
  await rowOf(page, member.name).getByRole('button', { name: /^Marcar salida/ }).click({ force: true })
  await expect(dialog(page)).toHaveCount(0)
  await context.setOffline(false)
  await expect(staffCount(page)).toBeVisible({ timeout: POLL_WAIT })
})

test('SS-32 the list fails to load: "No actualizado" with Reintentar, which loads it', async ({ page, baseURL, playwright }) => {
  const { member } = await memberInside(playwright.request, baseURL, {}, `Prueba SS32 ${token()}`)
  const broken = (url: URL) => url.pathname === '/api/staff/sessions'
  await page.route(broken, (route) => route.fulfill({ status: 500, json: { error: { code: 'server_error' } } }))
  await deskPage(page, baseURL)
  await expect(page.getByRole('heading', { name: 'No actualizado' })).toBeVisible()
  await expect(page.getByText('No pudimos cargar las sesiones activas. Inténtalo de nuevo.')).toBeVisible()
  await page.unroute(broken)
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(rowOf(page, member.name)).toBeVisible()
})

test('SS-33 while the list loads it says "Cargando sesiones"', async ({ page, baseURL }) => {
  await page.route((url) => url.pathname === '/api/staff/sessions', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await route.continue()
  })
  await deskPage(page, baseURL)
  await expect(page.getByText('Cargando sesiones', { exact: true })).toBeVisible()
  await expect(page.getByText('Cargando ocupación y sesiones activas…')).toBeVisible()
  await listReady(page)
})

test('SS-34 Marcar salida asks first; Cancelar closes the question and the visit stays open', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS34 ${token()}`)
  await deskPage(page, baseURL)
  await rowOf(page, member.name).getByRole('button', { name: /^Marcar salida/ }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Confirmar salida' })).toBeVisible()
  await expect(dialog(page).getByText(`¿Marcar la salida de ${member.name}?`)).toBeVisible()
  await expect(dialog(page).getByText('La sesión terminará con la hora actual de salida.')).toBeVisible()
  await confirmButton(page, 'Cancelar').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(rowOf(page, member.name)).toBeVisible()
  expect(visit(id).status).toBe('active')
})

test('SS-35 confirming Marcar salida says so, removes the row, and records the visit as checked out by this Staff account', { tag: '@main' }, async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS35 ${token()}`)
  await deskPage(page, baseURL)
  await rowOf(page, member.name).getByRole('button', { name: /^Marcar salida/ }).click()
  await confirmButton(page, 'Sí, marcar salida').click()
  await expect(message(page)).toHaveText(`Se marcó la salida de ${member.name}.`)
  await expect(rowOf(page, member.name)).toHaveCount(0)
  await expect(listTitle(page)).toBeFocused()
  const row = visit(id)
  expect(row.status).toBe('checked_out')
  expect(row.by).not.toBeNull()
})

test('SS-37 state transition: the visit already ended elsewhere when the question is confirmed; the list refreshes and no exit is claimed', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS37 ${token()}`)
  await deskPage(page, baseURL)
  await rowOf(page, member.name).getByRole('button', { name: /^Marcar salida/ }).click()
  await expect(dialog(page)).toBeVisible()
  await deskCheckOut(playwright.request, baseURL, id)
  await confirmButton(page, 'Sí, marcar salida').click()
  await expect(rowOf(page, member.name)).toHaveCount(0)
  await expect(message(page)).toHaveCount(0)
  expect(visit(id).status).toBe('checked_out')
})

// ======================================================================================================== S-02

test('SS-40 S-02 of a paid student: identity, authorization, term, waiver, emergency contact, the visit and its actions', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS40 ${token()}`)
  await deskPage(page, baseURL)
  await rowOf(page, member.name).getByRole('link', { name: `Ver ${member.name}` }).click()
  await expect(page).toHaveURL(new RegExp(`/staff/sesiones/${id}$`))
  await expect(heading1(page, 'Persona y sesión')).toBeVisible()
  await expect(personName(page)).toHaveText(member.name)
  await expect(page.locator('.person-card')).toContainText('Socio estudiante')
  await expect(page.locator('.person-card')).toContainText('Autorización activa')
  await expect(page.locator('.person-card')).toContainText('Término: Término actual')
  await expect(page.locator('.person-card')).toContainText(/Waiver aceptado el .+ · Versión /)
  await expect(page.getByText('Contacto de emergencia', { exact: true })).toBeVisible()
  await expect(page.locator('.person-card__line').filter({ hasText: /787-555-\d{4}/ })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Sesión actual' })).toBeVisible()
  await expect(page.locator('.session-card__head .team-chip')).toHaveText('Activa')
  await expect(page.getByText('Tiempo dentro', { exact: true })).toBeVisible()
  for (const name of ['Marcar salida', 'Terminar antes', 'Anular']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  // Since #265 "Marcar foto pendiente" sits under the photo in the person card, with no question above it.
  await expect(page.locator('.person-card').getByRole('button', { name: 'Marcar foto pendiente' })).toBeVisible()
  await expect(page.getByText('¿La foto no corresponde a la persona?')).toHaveCount(0)
  await expect(page.getByAltText('Foto de identificación')).toBeVisible()
})

test('SS-41 S-02 of an athlete shows the student number in full, the sport and the athlete chip', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, { kind: 'athlete', sport: 'Voleibol' }, `Prueba SS41 ${token()}`)
  await openS02(page, baseURL, id)
  const number = studentNumber(member)
  expect(number).toMatch(/^\d{9}$/)
  await expect(page.locator('.person-card')).toContainText(`Núm. estudiante: ${number}`)
  await expect(page.locator('.person-card')).toContainText('Atleta')
  await expect(page.locator('.person-card')).toContainText('Voleibol · Autorización activa')
})

test('SS-43 Marcar salida on S-02: the question names the person and the number, and the page shows the visit as registered', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, { kind: 'athlete' }, `Prueba SS43 ${token()}`)
  await openS02(page, baseURL, id)
  await page.getByRole('button', { name: 'Marcar salida', exact: true }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Confirmar salida' })).toBeVisible()
  await expect(dialog(page).getByText(`¿Marcar la salida de ${member.name}?`)).toBeVisible()
  await expect(dialog(page).getByText(`Núm. estudiante: ${studentNumber(member)}`)).toBeVisible()
  await expect(dialog(page).getByText('La sesión dejará de contar como activa. La visita se conserva.')).toBeVisible()
  await confirmButton(page, 'Sí, marcar salida').click()
  await expect(message(page)).toHaveText('Se marcó la salida.')
  await expect(page.getByRole('heading', { level: 2, name: 'Sesión registrada' })).toBeFocused()
  await expect(page.locator('.session-card__head .team-chip')).toHaveText('Salida marcada')
  await expect(page.getByText('Salida', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Terminar antes' })).toHaveCount(0)
  expect(visit(id).status).toBe('checked_out')
})

test('SS-46 Cancelar on each of the three S-02 questions leaves the visit active', async ({ page, baseURL, playwright }) => {
  const { id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS46 ${token()}`)
  await openS02(page, baseURL, id)
  for (const action of ['Marcar salida', 'Terminar antes', 'Anular']) {
    await page.getByRole('button', { name: action, exact: true }).click()
    await expect(dialog(page)).toBeVisible()
    await confirmButton(page, 'Cancelar').click()
    await expect(dialog(page)).toHaveCount(0)
  }
  await expect(page.locator('.session-card__head .team-chip')).toHaveText('Activa')
  expect(visit(id).status).toBe('active')
})

test('SS-49 state transition: the visit ends at another desk while S-02 is open; the action is not applied and "La sesión cambió" shows', async ({ page, baseURL, playwright }) => {
  const { id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS49 ${token()}`)
  await openS02(page, baseURL, id)
  await deskCheckOut(playwright.request, baseURL, id)
  await page.getByRole('button', { name: 'Anular', exact: true }).click()
  await confirmButton(page, 'Sí, anular sesión').click()
  await expect(page.getByRole('heading', { name: 'La sesión cambió' })).toBeVisible()
  await expect(page.getByText('Esta sesión ya terminó o cambió desde otra computadora.')).toBeVisible()
  await expect(page.getByText('Actualiza los datos antes de continuar. No se aplicó tu acción.')).toBeVisible()
  expect(visit(id).status).toBe('checked_out')
  await page.getByRole('button', { name: 'Actualizar datos' }).click()
  await expect(page.locator('.session-card__head .team-chip')).toHaveText('Salida marcada')
})

test('SS-51 a person whose authorization was revoked while inside: "Sin autorización vigente" and no photo question', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS51 ${token()}`)
  revokeAuthorization(member)
  await openS02(page, baseURL, id)
  await expect(page.locator('.person-card')).toContainText('Sin autorización vigente')
  await expect(page.getByRole('button', { name: 'Marcar foto pendiente' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Marcar salida', exact: true })).toBeVisible()
})

test('SS-53 a person without a term photo shows initials, not a broken image', async ({ page, baseURL, playwright }) => {
  const { member, id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS53 ${token()}`)
  dropPhoto(member)
  await openS02(page, baseURL, id)
  await expect(page.locator('.person-photo__initials').first()).toHaveText('PS')
  await expect(page.getByAltText('Foto de identificación')).toHaveCount(0)
  expect(member.id).toBeGreaterThan(0)
})

test('SS-54 Back from S-02 returns to S-01 with the list', async ({ page, baseURL, playwright }) => {
  const { member } = await memberInside(playwright.request, baseURL, {}, `Prueba SS54 ${token()}`)
  await deskPage(page, baseURL)
  await rowOf(page, member.name).getByRole('link', { name: `Ver ${member.name}` }).click()
  await expect(heading1(page, 'Persona y sesión')).toBeVisible()
  await page.goBack()
  await expect(heading1(page, 'Sesiones activas')).toBeVisible()
  await expect(rowOf(page, member.name)).toBeVisible()
})

test('SS-56 S-02 without a connection: the actions are disabled and the page says when the data was updated', async ({ page, baseURL, playwright, context }) => {
  const { id } = await memberInside(playwright.request, baseURL, {}, `Prueba SS56 ${token()}`)
  await openS02(page, baseURL, id)
  await context.setOffline(true)
  await expect(page.getByText(/^Sin conexión\. Datos actualizados a las /)).toBeVisible()
  for (const name of ['Marcar salida', 'Terminar antes', 'Anular', 'Marcar foto pendiente']) {
    await page.getByRole('button', { name, exact: true }).click({ force: true })
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-disabled', 'true')
  }
  await expect(dialog(page)).toHaveCount(0)
  await context.setOffline(false)
})

// ======================================================================================================== S-03

test('SS-60 the menu opens S-03 with the start state', async ({ page, baseURL }) => {
  await deskPage(page, baseURL)
  await page.getByRole('navigation', { name: 'Menú del dashboard' }).getByRole('link', { name: 'Buscar persona' }).click()
  await expect(page).toHaveURL(/\/staff\/buscar$/)
  await expect(heading1(page, 'Buscar persona y Check in asistido')).toBeVisible()
  // #265 removed the start title; the hint under the search stays.
  await expect(page.getByText('Socios: busca por nombre. Atletas: usa el número de estudiante completo.', { exact: true })).toBeVisible()
  await expect(findBox(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Buscar', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ver roster' })).toHaveAttribute('href', '/staff/roster')
})

test('SS-61 search by full name finds one paid member: the card, no session, and the two verification buttons', async ({ page, baseURL }) => {
  const member = createNamed(`Prueba SS61 ${token()}`)
  await openS03(page, baseURL)
  await search(page, member.name)
  await expect(page.getByRole('heading', { level: 2, name: 'Verifica la identidad' })).toBeFocused()
  await expect(personName(page)).toHaveText(member.name)
  await expect(page.locator('.person-card')).toContainText('Socio estudiante')
  await expect(page.locator('.person-card')).toContainText('Autorización activa')
  await expect(page.getByText('Sin sesión activa. Revisa la foto antes de continuar.')).toBeVisible()
  await expect(page.getByText('Compara la foto con la persona que está frente a ti. Continuar todavía no registra la entrada.')).toBeVisible()
  await expect(page.getByAltText('Foto de identificación')).toBeVisible()
  await expect(page.getByRole('button', { name: 'La foto coincide · Continuar' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'La foto no coincide' })).toBeVisible()
})

test('SS-70 assisted Check In of a paid member: confirm, back on S-01 with the welcome and the highlighted row, logged as an exception', { tag: '@main' }, async ({ page, baseURL }) => {
  const member = createNamed(`Prueba SS70 ${token()}`)
  const before = auditCount('check_in.assisted')
  await openS03(page, baseURL)
  await search(page, member.name)
  await page.getByRole('button', { name: 'La foto coincide · Continuar' }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Confirmar Check in' })).toBeVisible()
  await expect(dialog(page).getByText(`Confirmas que la foto corresponde a ${member.name}. ¿Registrar su entrada ahora?`)).toBeVisible()
  await confirmButton(page, 'Confirmar Check in').click()
  await expect(page).toHaveURL(/\/staff$/)
  await expect(heading1(page, 'Sesiones activas')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Check in registrado' })).toBeVisible()
  await expect(page.getByText(`${member.name} ya aparece en sesiones activas.`)).toBeVisible()
  await expect(rowOf(page, member.name)).toHaveClass(/sessions-row--new/)
  const visits = visitsOf(member)
  expect(visits).toHaveLength(1)
  expect(visits[0]).toMatchObject({ status: 'active', assisted: true })
  expect(auditCount('check_in.assisted')).toBe(before + 1)
  await page.reload()
  await expect(rowOf(page, member.name)).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Check in registrado' })).toHaveCount(0)
})

test('SS-73 "La foto no coincide": the question, then the mark; no entry, the refusal shows and the confirm button is off', async ({ page, baseURL }) => {
  const member = createNamed(`Prueba SS73 ${token()}`)
  await openS03(page, baseURL)
  await search(page, member.name)
  await page.getByRole('button', { name: 'La foto no coincide' }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Marcar foto pendiente' })).toBeVisible()
  await expect(dialog(page).getByText(`La foto no corresponde a ${member.name}. Al marcarla como pendiente, no se registra la entrada y se bloquea el Check in hasta que suba una foto nueva desde su teléfono.`)).toBeVisible()
  await confirmButton(page, 'Marcar foto pendiente').click()
  await expect(page.getByRole('heading', { level: 2, name: 'Foto pendiente de actualizar' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmar Check in' })).toHaveAttribute('aria-disabled', 'true')
  expect(pendingAt(member)).not.toBeNull()
  expect(visitsOf(member)).toHaveLength(0)
})

test('SS-82 a double click on the confirm button makes one visit', async ({ page, baseURL }) => {
  const member = createNamed(`Prueba SS82 ${token()}`)
  await openS03(page, baseURL)
  await search(page, member.name)
  await page.getByRole('button', { name: 'La foto coincide · Continuar' }).click()
  await confirmButton(page, 'Confirmar Check in').dblclick()
  await expect(rowOf(page, member.name)).toBeVisible()
  expect(visitsOf(member)).toHaveLength(1)
})

test('SS-90 the welcome address is read once: a foreign ?registrado= shows no welcome and the address is cleaned', async ({ page, baseURL }) => {
  await deskPage(page, baseURL, 'staff', '/staff?registrado=999999999')
  await expect(heading1(page, 'Sesiones activas')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Check in registrado' })).toHaveCount(0)
  await expect(page).toHaveURL(/\/staff$/)
})
