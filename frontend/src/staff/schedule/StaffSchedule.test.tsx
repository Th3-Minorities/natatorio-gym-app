import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_PATH, STAFF_SCHEDULE_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, goOffline, goOnline, json, lorena, offline } from '../team/fakeTeamApi'

// C-02 on the dashboard and the A-10 editor (#199).

const t = es.schedule
const mariel = { ...lorena, name: 'Mariel Vélez Soto', email: 'mariel@example.com', role: 'staff' }
const monday = { id: 1, type: 'regular_hours', weekday: 1, start_time: '06:00', end_time: '22:00', text_es: null, text_en: null }
const saturday = { id: 2, type: 'athletes_only', weekday: 6, start_time: '08:00', end_time: '12:00', text_es: null, text_en: null }
const christmas = {
  id: 3, type: 'closure', starts_at: '2026-12-24T04:00:00.000000Z', ends_at: '2026-12-26T04:00:00.000000Z',
  text_es: 'Cerrado por Navidad.', text_en: 'Closed for Christmas.',
}
const schedule = { state: 'open', updated_at: '2026-12-07T14:00:00.000000Z', weekly: [saturday, monday], dated: [christmas] }

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_SCHEDULE_PATH)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function openScreen(account: object = lorena, routes = {}) {
  const fetchMock = fakeApi({ '/api/staff/me': () => json(account), '/api/staff/schedule': () => json(schedule), ...routes })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
  return fetchMock
}

describe('the schedules screen', () => {
  it('opens from "Horarios" in the menu', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({
      '/api/staff/me': () => json(lorena), '/api/staff/schedule': () => json(schedule),
      '/api/staff/occupancy': () => json({ count: 0, max: 60, updated_at: '2026-12-07T14:00:00Z', gym: 'open' }),
      '/api/staff/sessions': () => json({ sessions: [] }),
    })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.generalItems.schedules }))

    expect(window.location.pathname).toBe(STAFF_SCHEDULE_PATH)
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
  })

  it('lists the week from Monday and the coming closure with its reason', async () => {
    await openScreen()

    expect(await screen.findByText(t.state.open)).toBeInTheDocument()
    const week = screen.getByRole('region', { name: t.weeklyTitle })
    const days = within(week).getAllByRole('listitem')
    expect(days[0]).toHaveTextContent('Lunes')
    expect(days[1]).toHaveTextContent('Sábado')
    expect(days[1]).toHaveTextContent(t.types.athletes_only)
    const changes = screen.getByRole('region', { name: t.datedTitle })
    expect(within(changes).getByText('Cerrado por Navidad.')).toBeInTheDocument()
    expect(within(changes).getByText(t.types.closure)).toBeInTheDocument()
  })

  it('lets Staff read it without any edit action', async () => {
    await openScreen(mariel)

    await screen.findByText(t.state.open)
    expect(screen.queryByRole('button', { name: t.add })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: new RegExp(`^${t.edit},`) })).not.toBeInTheDocument()
  })

  it('adds weekly hours and asks for the schedule again', async () => {
    const fetchMock = await openScreen(lorena, { 'POST /api/staff/schedule': () => json({ slot: { ...monday, id: 9 } }, 201) })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(t.weekday), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText(t.startTime), { target: { value: '06:00' } })
    fireEvent.change(within(dialog).getByLabelText(t.endTime), { target: { value: '21:00' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.saved)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/schedule')).toContainEqual(['POST', {
      type: 'regular_hours', weekday: 2, start_time: '06:00', end_time: '21:00', text_es: null, text_en: null,
    }])
    await waitFor(() => expect(callsTo(fetchMock, '/api/staff/schedule').filter(([method]) => method === 'GET')).toHaveLength(2))
  })

  it('adds a closure with dates in Puerto Rico time and its reason', async () => {
    const fetchMock = await openScreen(lorena, { 'POST /api/staff/schedule': () => json({ slot: christmas }, 201) })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(t.type), { target: { value: 'closure' } })
    fireEvent.change(within(dialog).getByLabelText(t.startsAt), { target: { value: '2026-12-24T00:00' } })
    fireEvent.change(within(dialog).getByLabelText(t.endsAt), { target: { value: '2026-12-26T00:00' } })
    fireEvent.change(within(dialog).getByLabelText(t.reasonEs), { target: { value: 'Cerrado por Navidad.' } })
    expect(within(dialog).getByText(t.closureNote)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    await screen.findByText(t.saved)
    expect(callsTo(fetchMock, '/api/staff/schedule')).toContainEqual(['POST', {
      type: 'closure', starts_at: '2026-12-24T00:00:00-04:00', ends_at: '2026-12-26T00:00:00-04:00', text_es: 'Cerrado por Navidad.', text_en: null,
    }])
  })

  it('shows the field error the server gives and moves focus to it', async () => {
    await openScreen(lorena, {
      'POST /api/staff/schedule': () => apiError('validation_failed', 422, { end_time: ['after'] }),
    })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(t.startTime), { target: { value: '22:00' } })
    fireEvent.change(within(dialog).getByLabelText(t.endTime), { target: { value: '06:00' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    const field = within(dialog).getByLabelText(t.endTime)
    await waitFor(() => expect(field).toHaveAccessibleDescription(es.validation.after))
    await waitFor(() => expect(field).toHaveFocus())
  })

  it('edits a slot with its values already in the form', async () => {
    const fetchMock = await openScreen(lorena, { 'PATCH /api/staff/schedule/3': () => json({ slot: christmas }) })

    fireEvent.click(await screen.findByRole('button', { name: `${t.edit}, ${t.types.closure}, 24 dic 2026` }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(t.startsAt)).toHaveValue('2026-12-24T00:00')
    expect(within(dialog).getByLabelText(t.reasonEs)).toHaveValue('Cerrado por Navidad.')
    expect(within(dialog).getByLabelText(t.textEn)).toHaveValue('Closed for Christmas.')
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    await screen.findByText(t.saved)
    expect(callsTo(fetchMock, '/api/staff/schedule/3')[0][0]).toBe('PATCH')
  })

  it('deletes a slot after asking', async () => {
    const fetchMock = await openScreen(lorena, { 'DELETE /api/staff/schedule/1': () => json(null, 204) })

    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, Lunes, ${t.types.regular_hours}` }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(t.deleteText)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.deleteConfirm }))

    expect(await screen.findByText(t.deleted)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/schedule/1')).toEqual([['DELETE', undefined]])
  })

  it('shows the error state with a retry when the schedule does not load', async () => {
    let fail = true
    fakeApi({ '/api/staff/me': () => json(lorena), '/api/staff/schedule': () => (fail ? apiError('server_error', 500) : json(schedule)) })
    render(<StaffApp />)

    const retry = await screen.findByRole('button', { name: es.states.retry })
    fail = false
    fireEvent.click(retry)

    expect(await screen.findByText(t.state.open)).toBeInTheDocument()
  })

  it('shows the no connection state when the request cannot leave the computer', async () => {
    fakeApi({ '/api/staff/me': () => json(lorena), '/api/staff/schedule': offline })
    render(<StaffApp />)

    expect(await screen.findByText(es.states.offlineTitle)).toBeInTheDocument()
  })

  it('shows the closure text as plain text, never as markup', async () => {
    const script = { ...christmas, text_es: '<img src=x onerror=alert(1)>' }
    await openScreen(lorena, { '/api/staff/schedule': () => json({ ...schedule, dated: [script] }) })

    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('losing the connection with the delete dialog open', () => {
  it('says so in the dialog, and stops when the connection returns', async () => {
    await openScreen(lorena)
    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, Lunes, ${t.types.regular_hours}` }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument())
  })
})

describe('a save that fails by connection', () => {
  it('shows only the dialog notice once the browser also reports no connection', async () => {
    await openScreen(lorena, { 'POST /api/staff/schedule': offline })

    fireEvent.click(await screen.findByRole('button', { name: t.add }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(t.weekday), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText(t.startTime), { target: { value: '06:00' } })
    fireEvent.change(within(dialog).getByLabelText(t.endTime), { target: { value: '21:00' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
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
