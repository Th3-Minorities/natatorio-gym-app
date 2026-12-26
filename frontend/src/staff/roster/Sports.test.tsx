import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_ROSTER_PATH, STAFF_ROSTER_VIEW_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, goOffline, goOnline, json, lorena, offline } from '../team/fakeTeamApi'

// Deportes on A-05, the sport filter on A-05 and S-05, and "Sin deporte" (#346).

const t = es.roster
const alina = { id: 1, name: 'Alina Mercado Cruz', sports: ['Voleibol'], student_number: '802612346', institutional_email: 'alina.mercado@upr.edu', status: 'active' }
const lost = { id: 2, name: 'Jairo Pagán Vélez', sports: [], student_number: '802523481', institutional_email: 'jairo.pagan@upr.edu', status: 'active' }

const ROSTER_PATH = '/api/staff/roster/search'
const ROSTER = `POST ${ROSTER_PATH}`
const SPORTS = '/api/staff/sports'

function sportList(extra: { id: number; name: string; preset: boolean; active_count: number; only_count: number }[] = []) {
  return {
    sports: [
      { id: 1, name: 'Baloncesto', preset: true, active_count: 0, only_count: 0 },
      { id: 3, name: 'Voleibol', preset: true, active_count: 1, only_count: 1 },
      { id: 4, name: 'Voleibol de cancha', preset: false, active_count: 3, only_count: 2 },
      { id: 5, name: 'Esgrima', preset: false, active_count: 0, only_count: 0 },
      ...extra,
    ],
    no_sport_count: 1,
  }
}

/** The roster answer, picked by the sport filter in the body. */
function rosterBySport(noSportCount = 1) {
  return (body: unknown) => {
    const { sport, no_sport: noSport } = (body ?? {}) as { sport?: string; no_sport?: boolean }
    const athletes = noSport ? [lost] : sport ? [alina].filter((a) => a.sports.includes(sport)) : [alina, lost]
    return json({ athletes, active_count: 2, total_count: 2, withdrawn_count: 0, sport_count: 4, no_sport_count: noSportCount })
  }
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_ROSTER_PATH)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function openScreen(routes: Parameters<typeof fakeApi>[0] = {}) {
  const fetchMock = fakeApi({
    '/api/staff/me': () => json(lorena),
    [SPORTS]: () => json(sportList()),
    [ROSTER]: rosterBySport(),
    ...routes,
  })
  render(<StaffApp />)
  await screen.findByRole('table', { name: t.tableTitle })
  return fetchMock
}

async function openSports() {
  fireEvent.click(screen.getByRole('button', { name: t.sportsButton }))
  const dialog = screen.getByRole('dialog', { name: t.sportsTitle })
  await within(dialog).findByText('Voleibol de cancha')
  return dialog
}

/** Opens the new row and gives its name field. */
function openAdd(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: t.sportAdd }))
  return within(dialog).getByLabelText(t.sportName)
}

describe('Deportes on the Administrator roster', () => {
  it('opens from a plain Deportes button before the other header buttons, with the list and no instructions', async () => {
    await openScreen()

    const button = screen.getByRole('button', { name: t.sportsButton })
    expect(button.querySelector('svg')).toBeNull()
    const header = button.parentElement!
    expect(within(header).getAllByRole('button').map((b) => b.textContent)).toEqual([t.sportsButton, t.download, t.paste, t.add])

    const dialog = await openSports()
    // The name field waits for Añadir deporte, so the table does not read as search suggestions.
    expect(within(dialog).queryByLabelText(t.sportName)).not.toBeInTheDocument()
    expect(within(dialog).getByText(t.sportsCount(4))).toBeInTheDocument()
    // One table: the gym's own sports first, then the RUM's, each group under its name. Only the first can be removed.
    const rows = within(within(dialog).getByRole('table')).getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent))
    expect(rows).toEqual([
      [t.columns.sport, t.sportAthletes, t.columns.actions],
      [`${t.sportsAdded}2`],
      ['Voleibol de cancha', '3', t.removeSport],
      ['Esgrima', '0', t.removeSport],
      [`${t.sportsPreset}2`],
      ['Baloncesto', '0', t.sportFixed],
      ['Voleibol', '1', t.sportFixed],
    ])
    expect(within(dialog).queryByRole('button', { name: `${t.removeSport}, Baloncesto` })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: `${t.removeSport}, Voleibol` })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: `${t.removeSport}, Esgrima` })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: `${t.removeSport}, Voleibol de cancha` })).toBeInTheDocument()
    expect(dialog.querySelectorAll('.modal__text')).toHaveLength(0)

    fireEvent.click(within(dialog).getByRole('button', { name: t.close }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('loads the counts again when it opens, and the warning uses them even if Quitar was pressed first', async () => {
    let calls = 0
    let answer = () => {}
    await openScreen({
      [SPORTS]: () => {
        calls += 1
        if (calls === 1) return json(sportList())
        // Someone gave Esgrima to an athlete after the screen loaded. This answer waits until Quitar is pressed.
        const list = sportList()
        const sports = list.sports.map((sport) => (sport.id === 5 ? { ...sport, active_count: 1, only_count: 1 } : sport))
        return new Promise<Response>((resolve) => {
          answer = () => resolve(json({ ...list, sports }))
        })
      },
    })
    const dialog = await openSports()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar, Esgrima' }))
    await waitFor(() => expect(calls).toBe(2))
    answer()

    expect(await screen.findByText('1 atleta quedará sin deporte.')).toBeInTheDocument()
  })

  it('adds a sport from the new row, puts the row away and says so', async () => {
    let added = false
    const fetchMock = await openScreen({
      [SPORTS]: () => json(sportList(added ? [{ id: 9, name: 'Polo acuático', preset: false, active_count: 0, only_count: 0 }] : [])),
      'POST /api/staff/sports': (body) => {
        added = true
        return json({ sport: { id: 9, name: (body as { name: string }).name, preset: false, active_count: 0 } }, 201)
      },
    })
    const dialog = await openSports()
    const field = openAdd(dialog)
    await waitFor(() => expect(field).toHaveFocus())

    fireEvent.change(field, { target: { value: '  Polo acuático ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.sportSave }))

    expect(await within(within(dialog).getAllByRole('status')[0]).findByText(t.sportAdded('Polo acuático'))).toBeInTheDocument()
    expect(within(dialog).queryByLabelText(t.sportName)).not.toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getByRole('button', { name: t.sportAdd })).toHaveFocus())
    expect(await within(dialog).findByText('Polo acuático')).toBeInTheDocument()
    expect(callsTo(fetchMock, SPORTS).filter(([method]) => method === 'POST')).toEqual([['POST', { name: 'Polo acuático' }]])
    // The roster reloads too, for the number of sports.
    await waitFor(() => expect(callsTo(fetchMock, ROSTER_PATH).length).toBeGreaterThan(1))
  })

  it('says the name is required when it is empty, and sends nothing', async () => {
    const fetchMock = await openScreen()
    const dialog = await openSports()
    const field = openAdd(dialog)

    fireEvent.click(within(dialog).getByRole('button', { name: t.sportSave }))

    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription(es.validation.required)
    expect(callsTo(fetchMock, SPORTS).filter(([method]) => method === 'POST')).toEqual([])
  })

  it('names the sport already on the list under the field', async () => {
    await openScreen({
      'POST /api/staff/sports': () => json({ error: { code: 'sport_taken', details: { sport: { name: 'Voleibol de cancha' } } } }, 422),
    })
    const dialog = await openSports()
    const field = openAdd(dialog)
    await waitFor(() => expect(field).toHaveFocus())

    fireEvent.change(field, { target: { value: 'voleibol DE cancha' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.sportSave }))

    await waitFor(() => expect(field).toHaveAccessibleDescription(t.sportTaken('Voleibol de cancha')))
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveValue('voleibol DE cancha')
    expect(field).toHaveFocus()
  })

  it('Cancelar puts the new row away with what was typed, and sends nothing', async () => {
    const fetchMock = await openScreen()
    const dialog = await openSports()

    fireEvent.change(openAdd(dialog), { target: { value: 'Polo' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.cancel }))

    expect(within(dialog).queryByLabelText(t.sportName)).not.toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getByRole('button', { name: t.sportAdd })).toHaveFocus())
    expect(openAdd(dialog)).toHaveValue('')
    expect(callsTo(fetchMock, SPORTS).filter(([method]) => method === 'POST')).toEqual([])
  })

  it('removes a sport after asking, says how many athletes are left with none, and goes back to the list', async () => {
    let removed = false
    const fetchMock = await openScreen({
      [SPORTS]: () => json(removed ? { ...sportList(), sports: sportList().sports.filter((s) => s.id !== 4) } : sportList()),
      'DELETE /api/staff/sports/4': () => {
        removed = true
        return json({ cleared: 3 })
      },
    })
    const dialog = await openSports()

    fireEvent.click(within(dialog).getByRole('button', { name: `${t.removeSport}, Voleibol de cancha` }))
    const title = within(dialog).getByRole('heading', { name: t.removeSportTitle('Voleibol de cancha') })
    await waitFor(() => expect(title).toHaveFocus())
    // Of the 3 athletes who have it, one has another sport.
    expect(within(dialog).getByText('2 atletas quedarán sin deporte.')).toBeInTheDocument()
    // Like the other destructive confirmations: the red confirm first, Cancelar after.
    const confirm = within(dialog).getByRole('button', { name: t.removeSportConfirm })
    expect(confirm).toHaveClass('button--danger')
    expect([...confirm.parentElement!.querySelectorAll('button')].map((button) => button.textContent)).toEqual([t.removeSportConfirm, t.cancel])
    fireEvent.click(confirm)

    expect(await within(dialog).findByText(t.sportRemoved('Voleibol de cancha'))).toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: t.sportsTitle })).toBeInTheDocument()
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: `${t.removeSport}, Voleibol de cancha` })).not.toBeInTheDocument())
    expect(callsTo(fetchMock, '/api/staff/sports/4')).toEqual([['DELETE', undefined]])
    await waitFor(() => expect(callsTo(fetchMock, ROSTER_PATH).length).toBeGreaterThan(1))
  })

  it.each([
    ['no athlete has the sport', 0],
    ['every athlete who has it has another sport', 2],
  ])('asks with no consequence line when %s, and Cancelar goes back to its Quitar', async (_case, activeCount) => {
    const list = sportList()
    const sports = list.sports.map((sport) => (sport.id === 5 ? { ...sport, active_count: activeCount } : sport))
    const fetchMock = await openScreen({ [SPORTS]: () => json({ ...list, sports }) })
    const dialog = await openSports()

    fireEvent.click(within(dialog).getByRole('button', { name: `${t.removeSport}, Esgrima` }))
    expect(within(dialog).getByRole('heading', { name: t.removeSportTitle('Esgrima') })).toBeInTheDocument()
    expect(dialog.querySelectorAll('.modal__text')).toHaveLength(0)
    expect(within(dialog).queryByText(/sin deporte/)).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.cancel }))

    await waitFor(() => expect(within(dialog).getByRole('button', { name: `${t.removeSport}, Esgrima` })).toHaveFocus())
    expect(callsTo(fetchMock, '/api/staff/sports/5')).toEqual([])
  })

  it('shows the refusal when the sport came with the app', async () => {
    await openScreen({ 'DELETE /api/staff/sports/5': () => apiError('sport_preset', 422) })
    const dialog = await openSports()

    fireEvent.click(within(dialog).getByRole('button', { name: `${t.removeSport}, Esgrima` }))
    fireEvent.click(within(dialog).getByRole('button', { name: t.removeSportConfirm }))

    expect(await within(dialog).findByText(es.errors.sport_preset)).toBeInTheDocument()
  })
})

describe('the sport filter and "Sin deporte"', () => {
  it('shows an athlete with no sport as "Sin deporte", muted', async () => {
    await openScreen()

    const row = screen.getByText(lost.name).closest('tr')!
    expect(within(row).getByText(t.noSport)).toHaveClass('roster-no-sport')
  })

  it('sends the sport or no_sport with the roster search', async () => {
    const fetchMock = await openScreen()
    const filter = screen.getByRole('combobox', { name: t.sportFilter })
    await within(filter).findByRole('option', { name: 'Voleibol de cancha' })
    expect(within(filter).getAllByRole('option').map((o) => o.textContent).slice(0, 3)).toEqual([t.allSports, t.noSport, 'Baloncesto'])

    fireEvent.change(filter, { target: { value: 'sport:Voleibol' } })
    await waitFor(() => expect(screen.queryByText(lost.name)).not.toBeInTheDocument())
    fireEvent.change(filter, { target: { value: 'none' } })
    await waitFor(() => expect(screen.queryByText(alina.name)).not.toBeInTheDocument())
    fireEvent.change(filter, { target: { value: 'all' } })
    await screen.findByText(alina.name)

    expect(callsTo(fetchMock, ROSTER_PATH)).toEqual([
      ['POST', { status: 'active' }],
      ['POST', { status: 'active', sport: 'Voleibol' }],
      ['POST', { status: 'active', no_sport: true }],
      ['POST', { status: 'active' }],
    ])
  })

  it('tells the Administrator about athletes with no sport, and Ver atletas shows them', async () => {
    const fetchMock = await openScreen()

    expect(screen.getByText('1 atleta sin deporte necesita que le asignes uno.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t.viewAthletes }))

    const filter = screen.getByRole('combobox', { name: t.sportFilter })
    expect(filter).toHaveValue('none')
    expect(filter).toHaveFocus()
    await waitFor(() => expect(callsTo(fetchMock, ROSTER_PATH).at(-1)).toEqual(['POST', { status: 'active', no_sport: true }]))
  })

  it('uses the plural for more than one athlete', async () => {
    await openScreen({ [ROSTER]: rosterBySport(3) })
    expect(screen.getByText('3 atletas sin deporte necesitan que les asignes uno.')).toBeInTheDocument()
  })

  it('has no notice when no athlete is missing a sport', async () => {
    await openScreen({ [ROSTER]: rosterBySport(0) })
    expect(screen.queryByRole('button', { name: t.viewAthletes })).not.toBeInTheDocument()
  })

  it('filters the Staff roster too, and shows "Sin deporte" there', async () => {
    window.history.pushState(null, '', STAFF_ROSTER_VIEW_PATH)
    const staffRow = (athlete: typeof alina | typeof lost) => ({ id: athlete.id, name: athlete.name, sports: athlete.sports, student_number: athlete.student_number, active_session: null })
    const fetchMock = fakeApi({
      '/api/staff/me': () => json({ ...lorena, role: 'staff' }),
      [SPORTS]: () => json(sportList()),
      [ROSTER]: (body) => {
        const noSport = (body as { no_sport?: boolean }).no_sport
        const athletes = noSport ? [staffRow(lost)] : [staffRow(alina), staffRow(lost)]
        return json({ athletes, active_count: athletes.length, total_count: athletes.length })
      },
    })
    render(<StaffApp />)

    const table = await screen.findByRole('table', { name: es.staffRoster.title })
    expect(within(table).getByText(t.noSport)).toHaveClass('roster-no-sport')
    const filter = screen.getByRole('combobox', { name: t.sportFilter })
    await within(filter).findByRole('option', { name: 'Esgrima' })
    fireEvent.change(filter, { target: { value: 'none' } })

    await waitFor(() => expect(screen.queryByText(alina.name)).not.toBeInTheDocument())
    expect(callsTo(fetchMock, ROSTER_PATH)).toEqual([['POST', {}], ['POST', { no_sport: true }]])
    // Staff get no notice and no Deportes button.
    expect(screen.queryByRole('button', { name: t.viewAthletes })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.sportsButton })).not.toBeInTheDocument()
  })
})

describe('losing the connection while asked to remove a sport', () => {
  it('says so in the confirmation, and stops when the connection returns', async () => {
    await openScreen()
    const dialog = await openSports()
    fireEvent.click(within(dialog).getByRole('button', { name: `${t.removeSport}, Voleibol de cancha` }))
    const confirm = screen.getByRole('dialog', { name: t.removeSportTitle('Voleibol de cancha') })
    expect(within(confirm).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await within(confirm).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(confirm).queryByRole('alert')).not.toBeInTheDocument())
  })
})

describe('a sport that fails to save by connection', () => {
  it('shows only the dialog notice once the browser also reports no connection', async () => {
    await openScreen({ 'POST /api/staff/sports': offline })
    const dialog = await openSports()
    fireEvent.change(openAdd(dialog), { target: { value: 'Polo acuático' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.sportSave }))
    expect(await within(dialog).findByText(es.states.offlineRetryText)).toBeInTheDocument()

    try {
      act(() => goOffline())

      expect(within(dialog).getByText(t.offlineText)).toBeInTheDocument()
      expect(within(dialog).queryByText(es.states.offlineRetryText)).not.toBeInTheDocument()
    } finally {
      act(() => goOnline())
    }
  })
})
