import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { en } from '../../i18n/en'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_ROSTER_PATH } from '../staffPath'
import { apiError, bySearch, callsTo, fakeApi, json, lorena } from '../team/fakeTeamApi'
import type { PastedRow } from './RosterPaste'

// A-05 "Pegar roster", concept 2 (Figma 4850:5442, 4850:6265, 4850:7088, #207). Made-up athletes only.

const t = es.roster
const REVIEW = 'POST /api/staff/roster/paste/review'
const SAVE = 'POST /api/staff/roster/paste'
const SEARCH = 'POST /api/staff/roster/search'
const ADD_SPORT = 'POST /api/staff/sports'
const sportList = { sports: [{ id: 1, name: 'Voleibol', preset: true, active_count: 1 }], no_sport_count: 0 }

const TEXT = [
  'Atleta Ejemplo Uno\t802-00-0201\tatleta.uno@upr.edu',
  'Atleta Ejemplo Dos\t802000202\tatleta.dos@upr.edu',
  'Atleta Ejemplo Tres\t802000203\tatleta.tres@upr.edu',
  'Atleta Ejemplo Cuatro\t802000204\tatleta.cuatro@upr.edu',
  'Atleta Ejemplo Cinco\t802000205\tatleta.cinco@upr.edu',
  'Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu',
  'Atleta Ejemplo Seis\t802000206\tatleta.seis@gmail.com',
].join('\n')

function row(line: number, name: string, number: string, email: string, result: PastedRow['result'], extra: Partial<PastedRow> = {}): PastedRow {
  return { line, name, student_number: number, institutional_email: email, result, errors: [], ...extra }
}

const ROWS: PastedRow[] = [
  row(1, 'Atleta Ejemplo Uno', '802000201', 'atleta.uno@upr.edu', 'new'),
  row(2, 'Atleta Ejemplo Dos', '802000202', 'atleta.dos@upr.edu', 'new'),
  row(3, 'Atleta Ejemplo Tres', '802000203', 'atleta.tres@upr.edu', 'new'),
  row(4, 'Atleta Ejemplo Cuatro', '802000204', 'atleta.cuatro@upr.edu', 'different', {
    athlete_id: 9,
    differences: { institutional_email: { list: 'atleta.cuatro@upr.edu', app: 'a.cuatro@upr.edu' } },
  }),
  row(6, 'Atleta Ejemplo Uno', '802000201', 'atleta.uno@upr.edu', 'repeated', { same_as: 1 }),
  row(7, 'Atleta Ejemplo Seis', '802000206', 'atleta.seis@gmail.com', 'error', { errors: ['email_not_institutional'] }),
]
const COUNTS = { new: 3, different: 1, repeated: 1, error: 1 }

const athlete = { id: 1, name: 'Alina Mercado Cruz', sports: ['Voleibol'], student_number: '802612346', institutional_email: 'alina.mercado@upr.edu', status: 'active' }

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_ROSTER_PATH)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function openPaste(routes: Parameters<typeof fakeApi>[0] = {}) {
  const fetchMock = fakeApi({
    '/api/staff/me': () => json(lorena),
    [SEARCH]: bySearch({ active: () => json({ athletes: [athlete], active_count: 1, total_count: 1 }), all: () => json({ athletes: [athlete], active_count: 1, total_count: 1 }) }),
    '/api/staff/sports': () => json(sportList),
    [REVIEW]: () => json({ rows: ROWS, counts: COUNTS }),
    ...routes,
  })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
  fireEvent.click(screen.getByRole('button', { name: t.paste }))
  await screen.findByRole('heading', { level: 1, name: t.paste })
  await screen.findByRole('option', { name: 'Voleibol' })
  return fetchMock
}

function paste(text = TEXT, sport = 'Voleibol') {
  fireEvent.change(screen.getByLabelText(t.sport), { target: { value: sport } })
  fireEvent.change(screen.getByLabelText(t.pasteRows), { target: { value: text } })
}

const group = (title: string) => screen.findByRole('region', { name: title })

describe('pasting a roster', () => {
  it('opens from the roster with the sport, the paste area and its hint, and goes back with Roster de atletas', async () => {
    await openPaste()

    expect(screen.getByLabelText(t.pasteRows)).toHaveAccessibleDescription('Nombre · Núm. estudiante · Correo institucional')
    expect(screen.getByRole('option', { name: `+ ${t.addSport}` })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.saveChanges })).toHaveAttribute('aria-disabled', 'true')

    fireEvent.click(screen.getByRole('button', { name: t.title }))
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
  })

  it('adds a sport to the list of sports, and Cancelar goes back to the list', async () => {
    const fetchMock = await openPaste({ [ADD_SPORT]: () => json({ sport: { id: 2, name: 'Tenis de mesa', preset: false, active_count: 0 } }, 201) })

    fireEvent.change(screen.getByLabelText(t.sport), { target: { value: '\u0000add' } })
    fireEvent.click(screen.getByRole('button', { name: t.cancel }))
    expect(screen.getByLabelText(t.sport).tagName).toBe('SELECT')

    fireEvent.change(screen.getByLabelText(t.sport), { target: { value: '\u0000add' } })
    expect(screen.getByRole('button', { name: t.addSportConfirm })).toBeDisabled()
    fireEvent.change(screen.getByLabelText(t.sport), { target: { value: ' Tenis de mesa ' } })
    fireEvent.click(screen.getByRole('button', { name: t.addSportConfirm }))

    await waitFor(() => expect(screen.getByLabelText(t.sport)).toHaveValue('Tenis de mesa'))
    expect(callsTo(fetchMock, '/api/staff/sports').filter(([method]) => method === 'POST')).toEqual([['POST', { name: 'Tenis de mesa' }]])
    fireEvent.change(screen.getByLabelText(t.pasteRows), { target: { value: TEXT } })
    await waitFor(() =>
      expect(callsTo(fetchMock, '/api/staff/roster/paste/review')).toEqual([['POST', { sport: 'Tenis de mesa', rows: TEXT }]]),
    )
  })

  it('picks the sport already on the list when the added one is the same sport written another way', async () => {
    await openPaste({ [ADD_SPORT]: () => json({ error: { code: 'sport_taken', details: { sport: { name: 'Voleibol' } } } }, 422) })

    fireEvent.change(screen.getByLabelText(t.sport), { target: { value: '\u0000add' } })
    fireEvent.change(screen.getByLabelText(t.sport), { target: { value: 'voleibol' } })
    fireEvent.click(screen.getByRole('button', { name: t.addSportConfirm }))

    await waitFor(() => expect(screen.getByLabelText(t.sport)).toHaveValue('Voleibol'))
  })

  it('says the sport is added to the ones the athlete has', async () => {
    const differences = { sport: { list: 'Voleibol', app: 'Judo, Natación' } }
    await openPaste({
      [REVIEW]: () => json({
        rows: [
          row(1, 'Atleta Uno', '802000201', 'uno@upr.edu', 'different', { athlete_id: 9, differences }),
          row(2, 'Atleta Dos', '802000202', 'dos@upr.edu', 'different', { athlete_id: 10, differences: { sport: { list: 'Voleibol', app: null } } }),
        ],
        counts: { new: 0, different: 2, repeated: 0, error: 0 },
      }),
    })
    paste()

    const rows = within(await group(t.pasteDifferent)).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Se añade: Voleibol')
    expect(rows[0]).toHaveTextContent('En la app: Judo, Natación')
    expect(rows[1]).toHaveTextContent('En la app: Sin deporte')
  })

  it('groups the reviewed rows: new, different data with both values, repeated rows and rows with errors', async () => {
    const fetchMock = await openPaste()
    paste()

    const news = await group(t.pasteNew)
    expect(within(news).getAllByRole('listitem')).toHaveLength(3)
    expect(within(news).getByText('3')).toBeInTheDocument()

    const different = await group(t.pasteDifferent)
    expect(within(different).getByText('Lista: atleta.cuatro@upr.edu')).toBeInTheDocument()
    expect(within(different).getByText('En la app: a.cuatro@upr.edu')).toBeInTheDocument()
    expect(within(different).getByRole('checkbox', { name: `${t.pasteUpdate}, Atleta Ejemplo Cuatro` })).toBeChecked()

    expect(within(await group(t.pasteRepeated)).getByText('Filas 1 y 6')).toBeInTheDocument()
    const errors = await group(t.pasteErrors)
    expect(within(errors).getByText('Fila 7')).toBeInTheDocument()
    expect(within(errors).getByText('El correo debe terminar en @upr.edu.')).toBeInTheDocument()

    expect(screen.getByText('Se añadirán 3 atletas y se actualizará 1.')).toBeInTheDocument()
    expect(screen.getByText('Nuevos 3, Datos distintos 1, Repetidos 1, Con errores 1')).toHaveAttribute('role', 'status')
    expect(callsTo(fetchMock, '/api/staff/roster/paste/review')).toEqual([['POST', { sport: 'Voleibol', rows: TEXT }]])
  })

  it('shows a withdrawn athlete on the list as a row to update, from Retirado to Activo, marked by default', async () => {
    const withdrawn = row(1, 'Atleta Ejemplo Uno', '802000201', 'atleta.uno@upr.edu', 'different', { athlete_id: 9, differences: {}, status: 'withdrawn' })
    await openPaste({ [REVIEW]: () => json({ rows: [withdrawn], counts: { new: 0, different: 1, repeated: 0, error: 0 } }) })
    paste()

    const different = await group(t.pasteDifferent)
    expect(within(different).getByText(t.pasteList(t.status.active))).toBeInTheDocument()
    expect(within(different).getByText(t.pasteApp(t.status.withdrawn))).toBeInTheDocument()
    expect(within(different).getByRole('checkbox', { name: `${t.pasteUpdate}, Atleta Ejemplo Uno` })).toBeChecked()
  })

  it('names the athlete whose other active authorization stops the save', async () => {
    const details = { term: { name: 'Agosto - diciembre 2026' }, athlete: { id: 9, name: 'Atleta Ejemplo Cuatro' } }
    await openPaste({ [SAVE]: () => json({ error: { code: 'roster_reinstate_active_authorization', details } }, 409) })
    paste()
    await group(t.pasteNew)

    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }))

    const notice = (await screen.findByText(es.errors.roster_reinstate_active_authorization)).closest('.notice') as HTMLElement
    expect(within(notice).getByText('Atleta Ejemplo Cuatro')).toBeInTheDocument()
  })

  it('reviews the rows again when a line is fixed, and the groups follow', async () => {
    const fetchMock = await openPaste({
      [REVIEW]: (body) => {
        const fixed = !(body as { rows: string }).rows.includes('gmail')
        const rows = fixed ? [...ROWS.slice(0, 5), row(7, 'Atleta Ejemplo Seis', '802000206', 'atleta.seis@upr.edu', 'new')] : ROWS
        return json({ rows, counts: fixed ? { ...COUNTS, new: 4, error: 0 } : COUNTS })
      },
    })
    paste()
    await group(t.pasteErrors)

    paste(TEXT.replace('gmail.com', 'upr.edu'))
    // The groups on screen are for the old text until the new review arrives: no save with their counts.
    expect(screen.getByRole('button', { name: t.saveChanges })).toHaveAttribute('aria-disabled', 'true')

    await waitFor(() => expect(screen.queryByRole('region', { name: t.pasteErrors })).not.toBeInTheDocument())
    expect(within(await group(t.pasteNew)).getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByText('Se añadirán 4 atletas y se actualizará 1.')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/roster/paste/review')).toHaveLength(2)
  })

  it('saves the new rows and only the rows marked Actualizar, then shows the result on the roster', async () => {
    const fetchMock = await openPaste({
      [SAVE]: () => json({ saved: [athlete, athlete, athlete], updated: [], rows: ROWS, counts: COUNTS }, 201),
    })
    paste()
    const box = await screen.findByRole('checkbox', { name: `${t.pasteUpdate}, Atleta Ejemplo Cuatro` })

    fireEvent.click(box)
    expect(box).not.toBeChecked()
    expect(screen.getByText('Se añadirán 3 atletas.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }))

    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(screen.getByText('Se añadieron 3 atletas.')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/roster/paste')).toEqual([
      ['POST', { sport: 'Voleibol', rows: TEXT, counts: COUNTS, update: [] }],
    ])
  })

  it('keeps an unmarked athlete unmarked when a line above is added', async () => {
    const fetchMock = await openPaste({
      [REVIEW]: (body) => {
        const moved = (body as { rows: string }).rows.startsWith('\n')
        const rows = moved ? ROWS.map((r) => ({ ...r, line: r.line + 1, same_as: r.same_as && r.same_as + 1 })) : ROWS
        return json({ rows, counts: COUNTS })
      },
      [SAVE]: () => json({ saved: [athlete, athlete, athlete], updated: [], rows: ROWS, counts: COUNTS }, 201),
    })
    paste()
    fireEvent.click(await screen.findByRole('checkbox', { name: `${t.pasteUpdate}, Atleta Ejemplo Cuatro` }))

    paste(`\n${TEXT}`)
    await waitFor(() => expect(callsTo(fetchMock, '/api/staff/roster/paste/review')).toHaveLength(2))
    await waitFor(() => expect(screen.getByRole('button', { name: t.saveChanges })).not.toHaveAttribute('aria-disabled'))
    expect(screen.getByRole('checkbox', { name: `${t.pasteUpdate}, Atleta Ejemplo Cuatro` })).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/staff/roster/paste')[0][1]).toMatchObject({ update: [] }))
  })

  it('sends the marked lines and says how many were added and updated', async () => {
    const fetchMock = await openPaste({
      [SAVE]: () => json({ saved: [athlete, athlete, athlete], updated: [athlete], rows: ROWS, counts: COUNTS }, 201),
    })
    paste()
    await group(t.pasteDifferent)
    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }))

    expect(await screen.findByText('Se añadieron 3 atletas y se actualizó 1.')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/roster/paste')[0][1]).toMatchObject({ update: [4] })
  })

  it('shows a refused save and reviews the rows again when the roster changed', async () => {
    const fetchMock = await openPaste({ [SAVE]: () => apiError('roster_paste_changed', 409) })
    paste()
    await group(t.pasteNew)
    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }))

    expect(await screen.findByText(es.errors.roster_paste_changed)).toBeInTheDocument()
    await waitFor(() => expect(callsTo(fetchMock, '/api/staff/roster/paste/review')).toHaveLength(2))
    expect(screen.getByText(es.errors.roster_paste_changed)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: t.paste })).toBeInTheDocument()
  })

  it('says nothing to save when no row adds or updates an athlete', async () => {
    const fetchMock = await openPaste({ [REVIEW]: () => json({ rows: [], counts: { new: 0, different: 0, repeated: 0, error: 0 } }) })
    paste()

    await waitFor(() => expect(callsTo(fetchMock, '/api/staff/roster/paste/review')).toHaveLength(1))
    expect(screen.queryByRole('region', { name: t.pasteNew })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.saveChanges })).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('the paste texts', () => {
  it('count in Spanish and English', () => {
    expect(es.roster.pasteWillSave(1, 2)).toBe('Se añadirá 1 atleta y se actualizarán 2.')
    expect(es.roster.pasteWillSave(0, 1)).toBe('Se actualizará 1.')
    expect(es.roster.pasteWillSave(0, 0)).toBe('')
    expect(es.roster.pasteSaved(4, 1)).toBe('Se añadieron 4 atletas y se actualizó 1.')
    expect(es.roster.pasteSaved(1, 0)).toBe('Se añadió 1 atleta.')
    expect(es.roster.pasteLines([1, 6, 9])).toBe('Filas 1, 6 y 9')
    expect(en.roster.pasteWillSave(4, 1)).toBe('4 athletes will be added and 1 will be updated.')
    expect(en.roster.pasteSaved(4, 1)).toBe('Added 4 athletes and updated 1.')
    expect(en.roster.pasteLines([1, 6])).toBe('Rows 1 and 6')
  })
})
