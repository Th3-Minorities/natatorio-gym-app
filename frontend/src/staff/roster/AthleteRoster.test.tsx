import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_PATH, STAFF_ROSTER_PATH } from '../staffPath'
import { apiError, bySearch, callsTo, fakeApi, goOffline, goOnline, json, lorena, offline } from '../team/fakeTeamApi'

// A-05 "Roster de atletas" (Figma 4007:1535, 4007:1918, 4007:2301 and the states in section 170:1373, #21).

const t = es.roster
const alina = {
  id: 1,
  name: 'Alina Mercado Cruz',
  sports: ['Voleibol'],
  student_number: '802612346',
  institutional_email: 'alina.mercado@upr.edu',
  status: 'active',
}
const jairo = {
  id: 2,
  name: 'Jairo Pagán Vélez',
  sports: ['Baloncesto'],
  student_number: '802523481',
  institutional_email: 'jairo.pagan@upr.edu',
  status: 'active',
}
const darel = {
  id: 3,
  name: 'Darel Colón Vega',
  sports: ['Baloncesto'],
  student_number: '802398412',
  institutional_email: 'darel.colon@upr.edu',
  status: 'withdrawn',
}

const ROSTER_PATH = '/api/staff/roster/search'
const ROSTER = `POST ${ROSTER_PATH}`
const SPORTS = '/api/staff/sports'
const sportList = {
  sports: [
    { id: 1, name: 'Baloncesto', preset: true, active_count: 1, only_count: 1 },
    { id: 2, name: 'Natación', preset: true, active_count: 0, only_count: 0 },
    { id: 3, name: 'Voleibol', preset: true, active_count: 1, only_count: 1 },
    { id: 4, name: 'Voleibol de cancha', preset: false, active_count: 3, only_count: 3 },
    { id: 5, name: 'Esgrima', preset: false, active_count: 0, only_count: 0 },
  ],
  no_sport_count: 0,
}

function roster(athletes: object[], activeCount = 2, totalCount = Math.max(athletes.length, activeCount)) {
  return () =>
    json({ athletes, active_count: activeCount, total_count: totalCount, withdrawn_count: totalCount - activeCount, sport_count: 2 })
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
    [SPORTS]: () => json(sportList),
    [ROSTER]: bySearch({ active: roster([alina, jairo]) }),
    ...routes,
  })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
  return fetchMock
}

function fill(dialog: HTMLElement, values: Partial<Record<'name' | 'number' | 'email', string>>) {
  const labels = { name: t.fullName, number: t.studentNumber, email: t.email }
  for (const [field, value] of Object.entries(values)) {
    fireEvent.change(within(dialog).getByLabelText(labels[field as keyof typeof labels]), { target: { value } })
  }
}

const sportsButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: /^Deporte / })

/** Opens the list of sports, marks or unmarks each one and closes it. */
async function pickSports(dialog: HTMLElement, ...names: string[]) {
  fireEvent.click(await within(dialog).findByRole('button', { name: /^Deporte / }))
  for (const name of names) fireEvent.click(within(dialog).getByRole('checkbox', { name }))
  fireEvent.click(sportsButton(dialog))
}

describe('the roster screen', () => {
  it('opens from "Gestionar atletas" in the menu', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [ROSTER]: bySearch({ active: roster([alina]) }) })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.adminItems.manageAthletes }))

    expect(window.location.pathname).toBe(STAFF_ROSTER_PATH)
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: es.dashboard.adminItems.manageAthletes })).toHaveAttribute('aria-current', 'page')
  })

  it('lists the active athletes with their data, the count and the term', async () => {
    await openScreen()

    const table = await screen.findByRole('table', { name: t.tableTitle })
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3)
    for (const text of ['Alina Mercado Cruz', 'Voleibol', '802612346', 'alina.mercado@upr.edu', t.status.active]) {
      expect(within(rows[1]).getByText(text)).toBeInTheDocument()
    }
    expect(within(rows[1]).getByRole('button', { name: `${t.edit}, Alina Mercado Cruz` })).toBeInTheDocument()
    // The numbers under the title: active, withdrawn and sports, each a term with its value.
    const numbers = within(screen.getByRole('main')).getAllByRole('definition').map((value) => value.textContent)
    expect(numbers).toEqual(['2', '0', '2'])
    expect(screen.getAllByRole('term').map((label) => label.textContent)).toEqual([t.filterActive, t.filterWithdrawn, t.sports])
    // The roster is the same across terms, so it has no term chip.
    expect(screen.queryByText('Agosto - diciembre 2026')).not.toBeInTheDocument()
  })

  it('filters by Activos or Retirados, one at a time', async () => {
    const fetchMock = await openScreen({
      [ROSTER]: bySearch({ active: roster([alina, jairo]), withdrawn: roster([darel]) }),
    })
    await screen.findByRole('table', { name: t.tableTitle })
    const active = screen.getByRole('button', { name: t.filterActive })
    const withdrawn = screen.getByRole('button', { name: t.filterWithdrawn })
    expect(active).toHaveAttribute('aria-pressed', 'true')
    expect(withdrawn).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(withdrawn)
    expect(await screen.findByText('Darel Colón Vega')).toBeInTheDocument()
    expect(screen.queryByText('Alina Mercado Cruz')).not.toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: t.tableTitle })).getByText(t.status.withdrawn)).toBeInTheDocument()
    expect(active).toHaveAttribute('aria-pressed', 'false')
    expect(withdrawn).toHaveAttribute('aria-pressed', 'true')

    // Pressing the selected one again changes nothing.
    fireEvent.click(withdrawn)
    fireEvent.click(active)
    expect(await screen.findByText('Alina Mercado Cruz')).toBeInTheDocument()
    expect(callsTo(fetchMock, ROSTER_PATH)).toEqual([
      ['POST', { status: 'active' }],
      ['POST', { status: 'withdrawn' }],
      ['POST', { status: 'active' }],
    ])
  })

  it('searches by name or student number', async () => {
    const fetchMock = await openScreen({ [ROSTER]: bySearch({ active: roster([alina, jairo]), 'active:8026': roster([alina]) }) })
    await screen.findByRole('table', { name: t.tableTitle })

    fireEvent.change(screen.getByRole('searchbox', { name: t.search }), { target: { value: '8026' } })

    await waitFor(() => expect(screen.queryByText('Jairo Pagán Vélez')).not.toBeInTheDocument())
    // The number is in the body, never in the address or in a request address.
    expect(callsTo(fetchMock, ROSTER_PATH)).toEqual([['POST', { status: 'active' }], ['POST', { status: 'active', search: '8026' }]])
    expect(window.location.search).toBe('')
    expect(fetchMock.mock.calls.some(([path]) => String(path).includes('8026'))).toBe(false)
  })

  it('says when a search finds nobody', async () => {
    await openScreen({ [ROSTER]: bySearch({ active: roster([alina, jairo]), 'active:Zoe': roster([]) }) })
    await screen.findByRole('table', { name: t.tableTitle })

    fireEvent.change(screen.getByRole('searchbox', { name: t.search }), { target: { value: 'Zoe' } })

    expect(await screen.findByText(t.noMatch('Zoe'))).toBeInTheDocument()
  })

  it('says "no results", not "no athletes yet", when only the filter hides the athletes', async () => {
    await openScreen({ [ROSTER]: bySearch({ active: roster([alina, jairo]), withdrawn: roster([], 2, 2) }) })
    await screen.findByRole('table', { name: t.tableTitle })

    fireEvent.click(screen.getByRole('button', { name: t.filterWithdrawn }))

    expect(await screen.findByText(es.states.empty)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: t.emptyTitle })).not.toBeInTheDocument()
  })

  it('says "no results" when every athlete is withdrawn and only Activo is on', async () => {
    await openScreen({ [ROSTER]: bySearch({ active: roster([], 0, 3) }) })

    expect(await screen.findByText(es.states.empty)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: t.emptyTitle })).not.toBeInTheDocument()
  })

  it('says in its own words that no term is active (101:1417)', async () => {
    fakeApi({
      '/api/staff/me': () => json({ ...lorena, active_term: null }),
      [ROSTER]: bySearch({ active: roster([alina, jairo]) }),
    })
    render(<StaffApp />)

    const banner = await screen.findByRole('region', { name: es.staffTeam.noTermTitle })
    expect(within(banner).getByText(t.noTermText)).toBeInTheDocument()
  })

  it('invites the first athlete when the roster is empty', async () => {
    await openScreen({ [ROSTER]: bySearch({ active: roster([], 0) }) })

    const title = await screen.findByRole('heading', { name: t.emptyTitle })
    fireEvent.click(within(title.closest('section')!).getByRole('button', { name: t.add }))

    expect(screen.getByRole('dialog', { name: t.addTitle })).toBeInTheDocument()
  })

  it('offers a retry when the list cannot load', async () => {
    let calls = 0
    await openScreen({ [ROSTER]: bySearch({ active: () => (++calls === 1 ? apiError('server_error', 500) : roster([alina])()) }) })

    fireEvent.click(await screen.findByRole('button', { name: es.states.retry }))

    expect(await screen.findByRole('table', { name: t.tableTitle })).toBeInTheDocument()
  })

  it('says when there is no connection', async () => {
    await openScreen({ [ROSTER]: bySearch({ active: offline }) })

    expect(await screen.findByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
  })

  it('stays an empty dashboard for a Staff account', async () => {
    const fetchMock = fakeApi({ '/api/staff/me': () => json({ ...lorena, role: 'staff' }) })
    render(<StaffApp />)

    expect(within((await screen.findByText(lorena.name)).closest('.person') as HTMLElement).getByText(es.dashboard.roles.staff)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: t.title })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([path]) => String(path).startsWith('/api/staff/roster'))).toEqual([])
  })
})

describe('adding and editing athletes', () => {
  it('adds athletes one after another, keeping the sport', async () => {
    const fetchMock = await openScreen({
      'POST /api/staff/roster': (body) => json({ athlete: { id: 9, status: 'active', ...(body as object) } }, 201),
    })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog', { name: t.addTitle })
    await pickSports(dialog, 'Voleibol')
    expect(within(dialog).getByRole('heading', { name: t.addingTitle('Voleibol') })).toBeInTheDocument()
    fill(dialog, { name: 'Zarela Vélez Matos', number: '802645901', email: 'zarela.velez@upr.edu' })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveAndNext }))

    // The confirmation is the toast above the open dialog, not a line inside it (D1).
    const toast = document.querySelector('.toast-region[role="status"]') as HTMLElement
    await waitFor(() => expect(toast).toHaveTextContent(t.saved('Zarela Vélez Matos')))
    expect(sportsButton(dialog)).toHaveAccessibleName('Deporte Voleibol')
    expect(within(dialog).getByLabelText(t.fullName)).toHaveValue('')
    expect(within(dialog).getByLabelText(t.studentNumber)).toHaveValue('')
    expect(within(dialog).getByLabelText(t.email)).toHaveValue('')
    await waitFor(() => expect(within(dialog).getByLabelText(t.fullName)).toHaveFocus())
    expect(callsTo(fetchMock, '/api/staff/roster')).toEqual([
      ['POST', { name: 'Zarela Vélez Matos', sports: ['Voleibol'], student_number: '802645901', institutional_email: 'zarela.velez@upr.edu' }],
    ])
    await waitFor(() => expect(callsTo(fetchMock, ROSTER_PATH).length).toBeGreaterThan(1))

    // The toast's own close button is also "Cerrar" while it sits in the dialog, after the dialog's own.
    fireEvent.click(within(dialog).getAllByRole('button', { name: t.close })[0])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(toast).toHaveTextContent(t.saved('Zarela Vélez Matos'))
  })

  it('names the athlete who already has the student number', async () => {
    await openScreen({
      'POST /api/staff/roster': () =>
        json({ error: { code: 'roster_student_number_taken', details: { athlete: { id: 1, name: alina.name } } } }, 422),
    })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog', { name: t.addTitle })
    await pickSports(dialog, 'Voleibol')
    fill(dialog, { name: 'Otra Persona', number: '802612346', email: 'otra@upr.edu' })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveAndNext }))

    // The title stays the form's; the refusal is the pink error under it (D3).
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t.takenTitle)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t.takenText('802612346', alina.name))
    expect(within(dialog).getByRole('heading', { name: t.addingTitle('Voleibol') })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.fixNumber }))

    await waitFor(() => expect(within(dialog).getByLabelText(t.studentNumber)).toHaveFocus())
    expect(within(dialog).getByLabelText(t.fullName)).toHaveValue('Otra Persona')
  })

  it('shows the plain error in the pink banner when the number race sends no athlete', async () => {
    await openScreen({ 'POST /api/staff/roster': () => apiError('roster_student_number_taken', 422) })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog', { name: t.addTitle })
    await pickSports(dialog, 'Voleibol')
    fill(dialog, { name: 'Otra Persona', number: '802612346', email: 'otra@upr.edu' })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveAndNext }))

    const notice = await within(dialog).findByText(es.errors.roster_student_number_taken)
    expect(notice.closest('.notice')).toHaveClass('notice--error')
    expect(within(dialog).queryByRole('heading', { name: t.takenTitle })).not.toBeInTheDocument()
  })

  it('shows a refused field under the field', async () => {
    await openScreen({
      'POST /api/staff/roster': () => apiError('validation_failed', 422, { student_number: ['digits'] }),
    })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog', { name: t.addTitle })
    await pickSports(dialog, 'Voleibol')
    fill(dialog, { name: 'Ana', number: '12', email: 'ana@upr.edu' })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveAndNext }))

    const number = within(dialog).getByLabelText(t.studentNumber)
    await waitFor(() => expect(number).toHaveFocus())
    expect(number).toHaveAccessibleDescription(es.validation.digits)
  })

  it('shows a refused sport under the list', async () => {
    const fetchMock = await openScreen({ 'POST /api/staff/roster': () => apiError('validation_failed', 422, { sports: ['required'] }) })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog', { name: t.addTitle })
    fill(dialog, { name: 'Ana', number: '802600001', email: 'ana@upr.edu' })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveAndNext }))

    const sport = sportsButton(dialog)
    await waitFor(() => expect(sport).toHaveFocus())
    expect(sport).toHaveAccessibleDescription(es.validation.required)
    expect(callsTo(fetchMock, '/api/staff/roster')).toEqual([['POST', expect.objectContaining({ sports: [] })]])
  })

  it('offers a retry in the dialog when the sports cannot load', async () => {
    let calls = 0
    await openScreen({ [SPORTS]: () => (++calls === 1 ? apiError('server_error', 500) : json(sportList)) })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog', { name: t.addTitle })
    expect(await within(dialog).findByText(t.sportsError)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: es.states.retry }))

    expect(await within(dialog).findByRole('button', { name: /^Deporte / })).toBeInTheDocument()
  })

  it('marks and unmarks sports on one list, and keeps them for the next athlete', async () => {
    const fetchMock = await openScreen({
      'POST /api/staff/roster': (body) => json({ athlete: { id: 9, status: 'active', ...(body as object) } }, 201),
    })
    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog')
    await pickSports(dialog, 'Voleibol', 'Natación', 'Esgrima')
    await pickSports(dialog, 'Esgrima')

    // In the order of the list, with the one marked twice gone.
    expect(sportsButton(dialog)).toHaveAccessibleName('Deporte Natación, Voleibol')
    fill(dialog, { name: 'Zarela Vélez Matos', number: '802645901', email: 'zarela.velez@upr.edu' })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveAndNext }))
    const toast = document.querySelector('.toast-region[role="status"]') as HTMLElement
    await waitFor(() => expect(toast).toHaveTextContent(t.saved('Zarela Vélez Matos')))

    expect(callsTo(fetchMock, '/api/staff/roster')).toEqual([['POST', expect.objectContaining({ sports: ['Natación', 'Voleibol'] })]])
    expect(sportsButton(dialog)).toHaveAccessibleName('Deporte Natación, Voleibol')
  })

  it('closes the list with Esc and keeps the dialog open', async () => {
    await openScreen()
    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Deporte / }))
    const option = within(dialog).getByRole('checkbox', { name: 'Voleibol' })

    // Not cancelled, Esc would close the dialog too.
    expect(fireEvent.keyDown(option, { key: 'Escape' })).toBe(false)
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument()
    expect(sportsButton(dialog)).toHaveFocus()
  })

  it('edits an athlete with two sports: the table joins them and the list has both marked', async () => {
    const fetchMock = await openScreen({
      [ROSTER]: bySearch({ active: roster([{ ...alina, sports: ['Natación', 'Voleibol'] }]) }),
      'PATCH /api/staff/roster/1': () => json({ athlete: alina }),
    })
    expect(await screen.findByRole('cell', { name: 'Natación, Voleibol' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: `${t.edit}, Alina Mercado Cruz` }))
    const dialog = screen.getByRole('dialog', { name: t.editTitle })
    await pickSports(dialog, 'Natación')
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveChanges }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(callsTo(fetchMock, '/api/staff/roster/1')).toEqual([['PATCH', expect.objectContaining({ sports: ['Voleibol'] })]])
  })

  it('edits an athlete with no sport: the list starts with none marked', async () => {
    const lost = { ...alina, sports: [] }
    await openScreen({ [ROSTER]: bySearch({ active: roster([lost, jairo]) }) })

    fireEvent.click(await screen.findByRole('button', { name: `${t.edit}, Alina Mercado Cruz` }))
    const dialog = screen.getByRole('dialog', { name: t.editTitle })

    expect(await within(dialog).findByRole('button', { name: `Deporte ${t.chooseSport}` })).toBeInTheDocument()
  })

  it('edits an athlete with the data filled in', async () => {
    const fetchMock = await openScreen({
      'PATCH /api/staff/roster/1': () => json({ athlete: { ...alina, sports: ['Natación'] } }),
    })

    fireEvent.click(await screen.findByRole('button', { name: `${t.edit}, Alina Mercado Cruz` }))
    const dialog = screen.getByRole('dialog', { name: t.editTitle })
    expect(within(dialog).getByText('Alina Mercado Cruz')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(t.studentNumber)).toHaveValue('802612346')
    await pickSports(dialog, 'Voleibol', 'Natación')
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveChanges }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const status = document.querySelector('.toast-region[role="status"]') as HTMLElement
    expect(within(status).getByText(t.saved('Alina Mercado Cruz'))).toBeInTheDocument()
    expect(within(status).queryByText('Agosto - diciembre 2026')).not.toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/roster/1')).toEqual([
      ['PATCH', { name: alina.name, sports: ['Natación'], student_number: alina.student_number, institutional_email: alina.institutional_email }],
    ])
  })
})

describe('a save that fails by connection', () => {
  it('shows only the dialog notice once the browser also reports no connection', async () => {
    await openScreen({ 'POST /api/staff/roster': offline })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = screen.getByRole('dialog', { name: t.addTitle })
    await pickSports(dialog, 'Voleibol')
    fill(dialog, { name: 'Zarela Vélez Matos', number: '802645901', email: 'zarela.velez@upr.edu' })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveAndNext }))
    expect(await within(dialog).findByText(es.states.offlineRetryText)).toBeInTheDocument()

    try {
      act(() => goOffline())

      expect(within(dialog).getByText(t.offlineText)).toBeInTheDocument()
      expect(within(dialog).getAllByRole('alert')).toHaveLength(1)
      expect(within(dialog).queryByText(es.states.offlineRetryText)).not.toBeInTheDocument()
    } finally {
      act(() => goOnline())
    }
  })
})
