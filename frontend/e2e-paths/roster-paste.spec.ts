import { expect, test, type Page } from '@playwright/test'
import { ADMIN, api } from '../e2e/flows/flow.ts'
import { tinker } from './setup.ts'
import { auditOf, dropRoster, freeNumber, rosterByNumber } from './setup-terms.ts'
import { onlyDesktop } from './devices.ts'

// #207 A-05 "Pegar roster" (Figma 4850:5442, 4850:6265, 4850:7088): an Administrator pastes one sport's rows, fixes a line,
// leaves the athlete with different data marked Actualizar and saves. Administrator only, so not a main flow (E-191).

test.setTimeout(120_000)

const group = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('RP-01 pasting a sport adds the new athletes, updates the marked one, skips the repeated row and the unchanged athlete', async ({ page, baseURL }) => {
  onlyDesktop()
  // A sport from the list (#346): the paste refuses any other.
  const sport = 'Voleibol de cancha'
  const [first, second, changed, same] = [freeNumber(), freeNumber(), freeNumber(), freeNumber()]
  const old = `p152-rp-old-${changed}@upr.edu`
  tinker(`\\App\\Models\\RosterRecord::factory()->create(['name' => 'Atleta RP Cambia', 'sports' => ['${sport}'], 'student_number' => '${changed}', 'institutional_email' => '${old}']);
\\App\\Models\\RosterRecord::factory()->create(['name' => 'Atleta RP Igual', 'sports' => ['${sport}'], 'student_number' => '${same}', 'institutional_email' => 'p152-rp-${same}@upr.edu']);`)
  const rows = (email: string) => [
    `Atleta RP Uno\t${first}\tp152-rp-${first}@upr.edu`,
    `Atleta RP Cambia\t${changed}\tp152-rp-${changed}@upr.edu`,
    `Atleta RP Igual\t${same}\tp152-rp-${same}@upr.edu`,
    `Atleta RP Uno\t${first}\tp152-rp-${first}@upr.edu`,
    `Atleta RP Dos\t${second}\t${email}`,
  ].join('\n')
  try {
    await api(page.request, 'post', '/api/staff/sign-in', baseURL!, { email: ADMIN.email, password: ADMIN.password })
    await page.goto('/staff/atletas')
    await page.getByRole('button', { name: 'Pegar roster', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Pegar roster' })).toBeVisible()

    await page.getByLabel('Deporte', { exact: true }).selectOption(sport)
    await page.getByLabel('Pega las filas').fill(rows(`p152-rp-${second}@gmail.com`))
    await expect(group(page, 'Con errores').getByText('El correo debe terminar en @upr.edu.')).toBeVisible()
    await expect(group(page, 'Repetidos').getByText('Filas 1 y 4')).toBeVisible()
    await expect(group(page, 'Datos distintos').getByText(`Lista: p152-rp-${changed}@upr.edu`)).toBeVisible()
    await expect(group(page, 'Datos distintos').getByText(`En la app: ${old}`)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Pegar roster', exact: true }).getByText('Atleta RP Igual')).toHaveCount(0)

    // Fixing the line on the left updates the groups on the right.
    await page.getByLabel('Pega las filas').fill(rows(`p152-rp-${second}@upr.edu`))
    await expect(group(page, 'Con errores')).toHaveCount(0)
    await expect(group(page, 'Nuevos').getByRole('listitem')).toHaveCount(2)
    await expect(page.getByText('Se añadirán 2 atletas y se actualizará 1.')).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Actualizar, Atleta RP Cambia' })).toBeChecked()

    await page.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Roster de atletas' })).toBeVisible()
    await expect(page.getByText('Se añadieron 2 atletas y se actualizó 1.')).toBeVisible()

    for (const number of [first, second]) expect(rosterByNumber(number)).toMatchObject({ sports: [sport], removed: false })
    const updated = rosterByNumber(changed)!
    expect(updated.institutional_email).toBe(`p152-rp-${changed}@upr.edu`)
    expect(auditOf('roster_records', updated.id).map((entry) => [entry.action, entry.before, entry.after])).toEqual([
      ['roster.update', { institutional_email: old }, { institutional_email: `p152-rp-${changed}@upr.edu` }],
    ])
    expect(auditOf('roster_records', rosterByNumber(same)!.id)).toEqual([])
  } finally {
    for (const number of [first, second, changed, same]) {
      const row = rosterByNumber(number)
      if (row) dropRoster(row.id)
    }
  }
})
