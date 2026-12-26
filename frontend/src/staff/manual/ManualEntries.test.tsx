import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate, formatTimeRange } from '../../format/dateTime'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_MANUAL_PATH, STAFF_PATH } from '../staffPath'
import { apiError, bySearch, callsTo, fakeApi, goOffline, goOnline, json, lorena, offline } from '../team/fakeTeamApi'

// A-17 "Entradas manuales" (#87): the history of paper log entries, "Nueva entrada" and "Anular".

const t = es.manualEntries
const LIST = '/api/staff/manual-entries'
const SEARCH = '/api/staff/people/search'

const mariela = { id: 7, name: 'Mariela Torres Rivera', email: 'mariela@example.com' }
// S-03's search answer, with the email in full (E-219).
const found = { user_id: 7, name: mariela.name, email: mariela.email }

const visit = {
  id: 11, kind: 'person', starts_at: '2026-12-09T08:00:00-04:00', ends_at: '2026-12-09T09:30:00-04:00',
  person: { name: mariela.name, email: mariela.email }, visits: null, status: 'recorded', entered_by: 'Lorena Ortiz', void_reason: null,
}
const count = {
  id: 5, kind: 'count', starts_at: '2026-12-08T17:00:00-04:00', ends_at: '2026-12-08T18:00:00-04:00',
  person: null, visits: 3, status: 'recorded', entered_by: 'Lorena Ortiz', void_reason: null,
}
const voided = {
  id: 12, kind: 'person', starts_at: '2026-11-01T10:00:00-04:00', ends_at: '2026-11-01T11:00:00-04:00',
  person: { name: 'Damián Ruiz Solís', email: 'damian@example.com' }, visits: null, status: 'void',
  entered_by: 'Mariel Vélez Soto', void_reason: 'La hora de salida estaba equivocada',
}

const list = (entries: object[] = [visit, count, voided]) => () => json({ entries })
// The search waits 250 ms after the typing stops; a busy full run can pass the default 1 s wait.
const SEARCH_WAIT = { timeout: 3000 }

beforeEach(() => {
  // Only the clock is fake: today is Thursday 10 December 2026 in Puerto Rico. Timers stay real for the search delay.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T16:00:00Z') })
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_MANUAL_PATH)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  goOnline()
  window.history.pushState(null, '', '/')
})

async function openScreen(routes: Parameters<typeof fakeApi>[0] = {}) {
  const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena), [LIST]: list(), ...routes })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
  return fetchMock
}

async function row(text: string) {
  return (await screen.findByText(text)).closest('tr') as HTMLElement
}

async function openNewEntry() {
  const button = await screen.findByRole('button', { name: t.newEntry })
  // The button stays aria-disabled until the list has loaded, and a click before that does nothing.
  await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
  fireEvent.click(button)
  return screen.findByRole('dialog', { name: t.newTitle })
}

/** Searches for Mariela and picks her from the matches. */
async function pickMariela(dialog: HTMLElement) {
  fireEvent.change(within(dialog).getByLabelText(t.person), { target: { value: 'Mariela' } })
  fireEvent.click(await within(dialog).findByRole('button', { name: /Mariela Torres Rivera/ }, SEARCH_WAIT))
}

function fillTimes(dialog: HTMLElement, date: string, start: string, end: string, kind: 'person' | 'count' = 'person') {
  fireEvent.change(within(dialog).getByLabelText(t.date), { target: { value: date } })
  fireEvent.change(within(dialog).getByLabelText(kind === 'person' ? t.entry : t.start), { target: { value: start } })
  fireEvent.change(within(dialog).getByLabelText(kind === 'person' ? t.exit : t.end), { target: { value: end } })
}

const saveRoutes = (answer: () => Response | Promise<Response>) => ({
  [`POST ${SEARCH}`]: bySearch({ Mariela: () => json({ people: [found] }) }),
  [`POST ${LIST}`]: answer,
})

describe('getting to the manual entries screen', () => {
  it('opens from "Entradas manuales" in the menu', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [LIST]: list() })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.staffItems.manualEntries }))

    expect(window.location.pathname).toBe(STAFF_MANUAL_PATH)
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
  })

  it('a Staff account gets the screen from its own menu section, and can void', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({ '/api/staff/me': () => json({ ...lorena, role: 'staff' }), [LIST]: list() })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.staffItems.manualEntries }))

    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(screen.queryByText(es.dashboard.adminSection)).not.toBeInTheDocument()
    expect((await screen.findAllByRole('button', { name: new RegExp(`^${t.voidAction}, `) })).length).toBeGreaterThan(0)
  })
})

describe('the history of entries', () => {
  it('lists each entry with the person or the count, the time, the status and who entered it', async () => {
    await openScreen()

    expect(await screen.findByText(t.count(3))).toBeInTheDocument()
    const rows = within(screen.getByRole('table', { name: t.tableTitle })).getAllByRole('row')
    expect(rows).toHaveLength(4)

    expect(within(rows[1]).getByText(formatDate(visit.starts_at, 'es'))).toBeInTheDocument()
    expect(within(rows[1]).getByText(mariela.name)).toBeInTheDocument()
    expect(within(rows[1]).getByText(mariela.email)).toBeInTheDocument()
    expect(within(rows[1]).getByText(t.kinds.person)).toBeInTheDocument()
    expect(within(rows[1]).getByText(formatTimeRange(visit.starts_at, visit.ends_at, 'es'))).toBeInTheDocument()
    expect(within(rows[1]).getByText(t.statuses.recorded)).toBeInTheDocument()
    expect(within(rows[1]).getByText('Lorena Ortiz')).toBeInTheDocument()
    expect(within(rows[1]).getByRole('button', { name: new RegExp(`^${t.voidAction}, `) })).toBeInTheDocument()

    expect(within(rows[2]).getByText(t.visits(3))).toBeInTheDocument()
    expect(within(rows[2]).getByText('3 visitas')).toBeInTheDocument()
    expect(within(rows[2]).getByText(t.kinds.count)).toBeInTheDocument()

    expect(within(rows[3]).getByText(t.statuses.void)).toBeInTheDocument()
    expect(within(rows[3]).getByText(t.voidReason(voided.void_reason))).toBeInTheDocument()
    expect(within(rows[3]).getByText('Mariel Vélez Soto')).toBeInTheDocument()
    // A void entry cannot be voided again.
    expect(within(rows[3]).queryByRole('button')).not.toBeInTheDocument()
  })

  it('names a deleted account with no name or email left', async () => {
    await openScreen({ [LIST]: list([{ ...visit, person: { name: null, email: null } }]) })

    expect(await screen.findByText(t.deletedAccount)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${t.voidAction}, ${t.deletedAccount}, `) }))
    expect(screen.getByRole('dialog', { name: t.voidTitle })).toHaveTextContent(t.deletedAccount)
  })

  it('shows the email alone when a person has no name left', async () => {
    await openScreen({ [LIST]: list([{ ...visit, person: { name: null, email: mariela.email } }]) })

    const shown = await row(mariela.email)
    expect(within(shown).getAllByText(mariela.email)).toHaveLength(1)
  })

  it('filters by type and status, and "Quitar filtros" brings every entry back', async () => {
    await openScreen()
    await screen.findByText(t.count(3))

    fireEvent.change(screen.getByLabelText(t.type), { target: { value: 'count' } })
    expect(screen.getByText(t.count(1))).toBeInTheDocument()
    expect(screen.getByText(t.visits(3))).toBeInTheDocument()
    expect(screen.queryByText(mariela.name)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(t.type), { target: { value: 'person' } })
    fireEvent.change(screen.getByLabelText(t.status), { target: { value: 'void' } })
    expect(screen.getByText(t.count(1))).toBeInTheDocument()
    expect(screen.getByText('Damián Ruiz Solís')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(t.type), { target: { value: 'count' } })
    expect(screen.getByText(t.noMatchTitle)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: t.clearFilters }))
    expect(screen.getByText(t.count(3))).toBeInTheDocument()
    expect(screen.getByLabelText(t.type)).toHaveValue('')
    expect(screen.getByLabelText(t.status)).toHaveValue('')
  })

  it('filters by the last 30 days in Puerto Rico', async () => {
    await openScreen()
    await screen.findByText(t.count(3))

    fireEvent.change(screen.getByLabelText(t.date), { target: { value: '30' } })

    expect(screen.getByText(t.count(2))).toBeInTheDocument()
    expect(screen.queryByText('Damián Ruiz Solís')).not.toBeInTheDocument()
  })

  it('says there is no active term, and still lets the paper log be entered', async () => {
    await openScreen({ '/api/staff/me': () => json({ ...lorena, active_term: null }) })

    const banner = await screen.findByRole('region', { name: es.staffTeam.noTermTitle })
    expect(within(banner).getByText(t.noTermText)).toBeInTheDocument()
    const button = screen.getByRole('button', { name: t.newEntry })
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
  })

  it('says there are no entries yet', async () => {
    await openScreen({ [LIST]: list([]) })

    expect(await screen.findByText(t.emptyTitle)).toBeInTheDocument()
    expect(screen.getByText(t.emptyText)).toBeInTheDocument()
    expect(screen.getByText(t.count(0))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.clearFilters })).not.toBeInTheDocument()
  })

  it('says it is loading and keeps "Nueva entrada" off', async () => {
    const fetchMock = await openScreen({ [LIST]: () => new Promise(() => {}) })

    expect(await screen.findByText(t.loadingTitle)).toBeInTheDocument()
    expect(screen.getByText(t.loadingText)).toBeInTheDocument()
    const button = screen.getByRole('button', { name: t.newEntry })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(callsTo(fetchMock, LIST)).toHaveLength(1)
  })

  it('says the list could not load and tries again', async () => {
    let calls = 0
    await openScreen({ [LIST]: () => (calls++ === 0 ? apiError('server_error', 500) : list()()) })

    expect(await screen.findByText(es.states.errorDetail)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))

    expect(await screen.findByText(t.count(3))).toBeInTheDocument()
    expect(calls).toBe(2)
  })

  it('says there is no connection and keeps Retry off while offline', async () => {
    goOffline()
    await openScreen({ [LIST]: offline })

    expect(await screen.findByText(es.states.offlineLead)).toBeInTheDocument()
    expect(screen.getByText(t.offlineText)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.states.retry })).toBeDisabled()
  })

  it('keeps the list but turns adding and voiding off when the connection drops', async () => {
    const fetchMock = await openScreen()
    await screen.findByText(t.count(3))

    goOffline()

    expect(await screen.findByText(es.states.offlineLead)).toBeInTheDocument()
    // The list is still there, so the notice says what it is, and not that it cannot be seen.
    expect(screen.getByText(t.offlineLoadedText)).toBeInTheDocument()
    expect(screen.queryByText(t.offlineText)).not.toBeInTheDocument()
    expect(screen.getByText(mariela.name)).toBeInTheDocument()
    const add = screen.getByRole('button', { name: t.newEntry })
    expect(add).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(add)
    const voidButton = within(await row(mariela.name)).getByRole('button', { name: new RegExp(`^${t.voidAction}`) })
    expect(voidButton).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(voidButton)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
  })

  it('shows HTML in a name or a void reason as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>'
    const reason = '<script>alert(1)</script> motivo'
    await openScreen({
      [LIST]: list([{ ...visit, person: { name, email: mariela.email } }, { ...voided, void_reason: reason }]),
    })

    expect(await screen.findByText(name)).toBeInTheDocument()
    expect(screen.getByText(t.voidReason(reason))).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('"Nueva entrada"', () => {
  it('saves a visit for a person with an account and reloads the list', async () => {
    let lists = 0
    const fetchMock = await openScreen({
      ...saveRoutes(() => json({ entry: { id: 13, kind: 'person' } }, 201)),
      [LIST]: () => (lists++ === 0 ? list([count])() : list([visit, count])()),
    })
    await screen.findByText(t.count(1))
    const dialog = await openNewEntry()
    expect(within(dialog).getByLabelText(t.date)).toHaveValue('2026-12-10')
    expect(within(dialog).getByLabelText(t.date)).toHaveAttribute('max', '2026-12-10')

    await pickMariela(dialog)
    expect(within(dialog).getByText(mariela.name).closest('span')).toHaveTextContent(`${mariela.name} · ${mariela.email}`)
    fillTimes(dialog, '2026-12-09', '08:00', '09:30')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.saved)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(callsTo(fetchMock, `${LIST}`).filter(([method]) => method === 'POST')).toEqual([
      ['POST', { kind: 'person', user_id: 7, date: '2026-12-09', start: '08:00', end: '09:30' }],
    ])
    expect(callsTo(fetchMock, SEARCH)).toEqual([['POST', { search: 'Mariela' }]])
    expect(await screen.findByText(t.count(2))).toBeInTheDocument()
    expect(screen.getByText(mariela.name)).toBeInTheDocument()
  })

  it('says when nobody matches the search', async () => {
    await openScreen({ [`POST ${SEARCH}`]: bySearch({ Zoe: () => json({ people: [] }) }) })
    const dialog = await openNewEntry()
    expect(within(dialog).getByText(t.resultsHint)).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText(t.person), { target: { value: 'Zoe' } })

    expect(await within(dialog).findByText(t.noPeople, {}, SEARCH_WAIT)).toBeInTheDocument()
    expect(within(dialog).queryByText(t.resultsHint)).not.toBeInTheDocument()
  })

  it('saves a count of visits without names', async () => {
    const fetchMock = await openScreen({ [`POST ${LIST}`]: () => json({ entry: { id: 6, kind: 'count' } }, 201) })
    const dialog = await openNewEntry()

    fireEvent.click(within(dialog).getByLabelText(t.kinds.count))
    expect(within(dialog).queryByLabelText(t.person)).not.toBeInTheDocument()
    fillTimes(dialog, '2026-12-08', '17:00', '18:00', 'count')
    fireEvent.change(within(dialog).getByLabelText(t.visitCount), { target: { value: '4' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.saved)).toBeInTheDocument()
    expect(callsTo(fetchMock, LIST).filter(([method]) => method === 'POST')).toEqual([
      ['POST', { kind: 'count', visits: 4, date: '2026-12-08', start: '17:00', end: '18:00' }],
    ])
  })

  it('sends nothing without a person, and asks for one', async () => {
    const fetchMock = await openScreen()
    const dialog = await openNewEntry()

    fillTimes(dialog, '2026-12-09', '08:00', '09:30')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(within(dialog).getByLabelText(t.person)).toHaveAccessibleDescription(t.errors.person)
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
  })

  it('moves focus to the first refused field, so a screen reader reads the error', async () => {
    await openScreen(saveRoutes(() => json({ entry: { id: 13, kind: 'person' } }, 201)))
    const dialog = await openNewEntry()

    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
    await waitFor(() => expect(within(dialog).getByLabelText(t.person)).toHaveFocus())

    // Picking the person clears that error and leaves focus alone: only a refused save moves it.
    await pickMariela(dialog)
    expect(within(dialog).getByLabelText(t.entry)).not.toHaveFocus()
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
    await waitFor(() => expect(within(dialog).getByLabelText(t.entry)).toHaveFocus())
    expect(within(dialog).getByLabelText(t.entry)).toHaveAccessibleDescription(t.errors.time)
  })

  it('sends nothing when the exit is not after the entry', async () => {
    const fetchMock = await openScreen(saveRoutes(() => json({}, 201)))
    const dialog = await openNewEntry()

    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-09', '10:00', '09:00')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(within(dialog).getByLabelText(t.exit)).toHaveAccessibleDescription(t.errors.exitBeforeEntry)
    expect(callsTo(fetchMock, LIST).filter(([method]) => method === 'POST')).toEqual([])
  })

  it('sends nothing for a date after today', async () => {
    const fetchMock = await openScreen(saveRoutes(() => json({}, 201)))
    const dialog = await openNewEntry()

    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-11', '08:00', '09:00')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(within(dialog).getByLabelText(t.date)).toHaveAccessibleDescription(t.errors.future)
    expect(callsTo(fetchMock, LIST).filter(([method]) => method === 'POST')).toEqual([])
  })

  it('sends nothing for a count of 0 visits', async () => {
    const fetchMock = await openScreen()
    const dialog = await openNewEntry()

    fireEvent.click(within(dialog).getByLabelText(t.kinds.count))
    fillTimes(dialog, '2026-12-08', '17:00', '18:00', 'count')
    fireEvent.change(within(dialog).getByLabelText(t.visitCount), { target: { value: '0' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(within(dialog).getByLabelText(t.visitCount)).toHaveAccessibleDescription(`${t.countHint} ${t.errors.visits}`)
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
  })

  it('shows an overlap with another visit under the exit', async () => {
    await openScreen(saveRoutes(() => apiError('manual_entry_overlap', 409)))
    const dialog = await openNewEntry()

    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-09', '08:00', '09:30')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    await waitFor(() => expect(within(dialog).getByLabelText(t.exit)).toHaveAccessibleDescription(t.errors.overlap))
    await waitFor(() => expect(within(dialog).getByLabelText(t.exit)).toHaveFocus())
    expect(screen.getByRole('dialog', { name: t.newTitle })).toBeInTheDocument()
    expect(screen.queryByText(t.saved)).not.toBeInTheDocument()
  })

  it('shows a missing authorization under the person', async () => {
    await openScreen(saveRoutes(() => apiError('manual_entry_no_authorization', 409)))
    const dialog = await openNewEntry()

    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-09', '08:00', '09:30')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    const error = await within(dialog).findByText(es.errors.manual_entry_no_authorization)
    expect(error.closest('.field')).toHaveTextContent(t.person)
    expect(error.closest('.field')).toHaveTextContent(mariela.name)
  })

  it('shows an exit the server finds later than now under the exit', async () => {
    // The device clock says 12:00 PM; the server's clock is the one that counts.
    await openScreen(saveRoutes(() => apiError('validation_failed', 422, { end: ['before_or_equal'] })))
    const dialog = await openNewEntry()

    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-10', '11:00', '11:50')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    await waitFor(() => expect(within(dialog).getByLabelText(t.exit)).toHaveAccessibleDescription(t.errors.laterThanNow))
  })

  it('sends nothing when the exit today is later than now', async () => {
    const fetchMock = await openScreen(saveRoutes(() => json({ entry: { id: 1, kind: 'person' } }, 201)))
    const dialog = await openNewEntry()

    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-10', '11:00', '13:00')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(within(dialog).getByLabelText(t.exit)).toHaveAccessibleDescription(t.errors.laterThanNow)
    expect(callsTo(fetchMock, LIST).filter(([method]) => method === 'POST')).toEqual([])
  })

  it('asks for at most 500 visits, here and from the server', async () => {
    const fetchMock = await openScreen({ [`POST ${LIST}`]: () => apiError('validation_failed', 422, { visits: ['max'] }) })
    const dialog = await openNewEntry()

    fireEvent.click(within(dialog).getByLabelText(t.kinds.count))
    fillTimes(dialog, '2026-12-08', '17:00', '18:00', 'count')
    fireEvent.change(within(dialog).getByLabelText(t.visitCount), { target: { value: '501' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
    expect(within(dialog).getByLabelText(t.visitCount)).toHaveAccessibleDescription(`${t.countHint} ${t.errors.tooManyVisits}`)
    expect(callsTo(fetchMock, LIST).filter(([method]) => method === 'POST')).toEqual([])

    fireEvent.change(within(dialog).getByLabelText(t.visitCount), { target: { value: '40' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
    await waitFor(() =>
      expect(within(dialog).getByLabelText(t.visitCount)).toHaveAccessibleDescription(`${t.countHint} ${t.errors.tooManyVisits}`))
  })

  it('says why the search failed and stops saying it is searching', async () => {
    await openScreen({ [`POST ${SEARCH}`]: () => apiError('server_error', 500) })
    const dialog = await openNewEntry()

    fireEvent.change(within(dialog).getByLabelText(t.person), { target: { value: 'Mariela' } })

    expect(await within(dialog).findByRole('alert', {}, SEARCH_WAIT)).toHaveTextContent(es.errors.server_error)
    expect(within(dialog).queryByText(t.searching)).not.toBeInTheDocument()
  })

  it('announces a missing authorization once the person is picked', async () => {
    await openScreen(saveRoutes(() => apiError('manual_entry_no_authorization', 409)))
    const dialog = await openNewEntry()

    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-08', '09:00', '10:00')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.errors.manual_entry_no_authorization)
    expect(within(dialog).getByRole('group', { name: t.person })).toBeInTheDocument()
  })

  it('shows the server refusing 0 visits under the count', async () => {
    await openScreen({ [`POST ${LIST}`]: () => apiError('validation_failed', 422, { visits: ['min'] }) })
    const dialog = await openNewEntry()

    fireEvent.click(within(dialog).getByLabelText(t.kinds.count))
    fillTimes(dialog, '2026-12-08', '17:00', '18:00', 'count')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    await waitFor(() =>
      expect(within(dialog).getByLabelText(t.visitCount)).toHaveAccessibleDescription(`${t.countHint} ${t.errors.visits}`))
  })

  it('says when the day is already saved in the statistics', async () => {
    await openScreen({ [`POST ${LIST}`]: () => apiError('manual_entry_day_saved', 409) })
    const dialog = await openNewEntry()

    fireEvent.click(within(dialog).getByLabelText(t.kinds.count))
    fillTimes(dialog, '2021-12-07', '14:00', '16:00', 'count')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await within(dialog).findByText(es.errors.manual_entry_day_saved)).toBeInTheDocument()
    expect(screen.queryByText(t.saved)).not.toBeInTheDocument()
  })

  it('sends nothing while offline and turns Guardar off', async () => {
    const fetchMock = await openScreen(saveRoutes(() => json({}, 201)))
    const dialog = await openNewEntry()
    await pickMariela(dialog)
    fillTimes(dialog, '2026-12-09', '08:00', '09:30')

    goOffline()
    const save = within(dialog).getByRole('button', { name: t.save })
    await waitFor(() => expect(save).toHaveAttribute('aria-disabled', 'true'))
    fireEvent.click(save)

    expect(callsTo(fetchMock, LIST).filter(([method]) => method === 'POST')).toEqual([])
    expect(screen.getByRole('dialog', { name: t.newTitle })).toBeInTheDocument()
  })
})

describe('"Anular"', () => {
  async function openVoid(name: string) {
    fireEvent.click(within(await row(name)).getByRole('button', { name: new RegExp(`^${t.voidAction}`) }))
    return screen.getByRole('dialog', { name: t.voidTitle })
  }

  it('names the entry it voids', async () => {
    await openScreen()

    const dialog = await openVoid(mariela.name)

    const described = `${mariela.name}, ${formatDate(visit.starts_at, 'es')}, ${formatTimeRange(visit.starts_at, visit.ends_at, 'es')}`
    expect(within(dialog).getByText(t.voidText(described))).toBeInTheDocument()
  })

  it('refuses a reason under 10 characters and sends nothing', async () => {
    const fetchMock = await openScreen()
    const dialog = await openVoid(mariela.name)

    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: '  corto   ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.confirmVoid }))

    expect(within(dialog).getByText(t.errors.reason)).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
  })

  it('moves focus to the reason each time it is refused', async () => {
    await openScreen()
    const dialog = await openVoid(mariela.name)
    const confirm = within(dialog).getByRole('button', { name: t.confirmVoid })

    fireEvent.click(confirm)
    await waitFor(() => expect(within(dialog).getByLabelText(t.reason)).toHaveFocus())
    expect(within(dialog).getByLabelText(t.reason)).toHaveAccessibleDescription(t.errors.reason)

    confirm.focus()
    fireEvent.click(confirm)
    await waitFor(() => expect(within(dialog).getByLabelText(t.reason)).toHaveFocus())
  })

  it('voids a visit with its reason and reloads the list', async () => {
    const URL = `${LIST}/visits/11/void`
    let lists = 0
    const fetchMock = await openScreen({
      [`POST ${URL}`]: () => json({}),
      [LIST]: () => (lists++ === 0 ? list()() : list([{ ...visit, status: 'void', void_reason: 'Se anotó dos veces' }, count, voided])()),
    })
    const dialog = await openVoid(mariela.name)

    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: '  Se anotó dos veces ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.confirmVoid }))

    expect(await screen.findByText(t.voided)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(callsTo(fetchMock, URL)).toEqual([['POST', { reason: 'Se anotó dos veces' }]])
    expect(await screen.findByText(t.voidReason('Se anotó dos veces'))).toBeInTheDocument()
    expect(callsTo(fetchMock, LIST)).toHaveLength(2)
  })

  it('voids a count at its own address', async () => {
    const URL = `${LIST}/counts/5/void`
    const fetchMock = await openScreen({ [`POST ${URL}`]: () => json({}) })
    const dialog = await openVoid(t.visits(3))

    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'Conteo de otro día' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.confirmVoid }))

    expect(await screen.findByText(t.voided)).toBeInTheDocument()
    expect(callsTo(fetchMock, URL)).toEqual([['POST', { reason: 'Conteo de otro día' }]])
  })

  it('says when the entry was already void', async () => {
    await openScreen({ [`POST ${LIST}/visits/11/void`]: () => apiError('manual_entry_already_void', 409) })
    const dialog = await openVoid(mariela.name)

    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'Se anotó dos veces' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.confirmVoid }))

    expect(await within(dialog).findByText(es.errors.manual_entry_already_void)).toBeInTheDocument()
    expect(screen.queryByText(t.voided)).not.toBeInTheDocument()
  })

  it('says when the day of the entry is already saved in the statistics', async () => {
    await openScreen({ [`POST ${LIST}/counts/5/void`]: () => apiError('manual_entry_day_saved', 409) })
    const dialog = await openVoid(t.visits(3))

    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'Conteo de otro día' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.confirmVoid }))

    expect(await within(dialog).findByText(es.errors.manual_entry_day_saved)).toBeInTheDocument()
  })

  it('sends nothing while offline and turns the button off', async () => {
    const fetchMock = await openScreen({ [`POST ${LIST}/visits/11/void`]: () => json({}) })
    const dialog = await openVoid(mariela.name)
    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'Se anotó dos veces' } })

    goOffline()
    const confirm = within(dialog).getByRole('button', { name: t.confirmVoid })
    await waitFor(() => expect(confirm).toHaveAttribute('aria-disabled', 'true'))
    fireEvent.click(confirm)

    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
    expect(screen.getByRole('dialog', { name: t.voidTitle })).toBeInTheDocument()
  })
})

describe('losing the connection with a dialog open', () => {
  it.each([
    ['Nueva entrada', async () => openNewEntry()],
    ['Anular', async () => {
      const voidButton = within(await row(mariela.name)).getByRole('button', { name: new RegExp(`^${t.voidAction}`) })
      fireEvent.click(voidButton)
      return screen.findByRole('dialog', { name: t.voidTitle })
    }],
  ])('says so in the %s dialog, and stops when the connection returns', async (_name, open) => {
    await openScreen()
    await screen.findByText(t.count(3))
    const dialog = await open()
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument())
  })
})
