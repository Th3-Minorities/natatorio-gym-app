import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_INFORMATION_PATH, STAFF_NOTICES_PATH, STAFF_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, json, lorena, offline } from '../team/fakeTeamApi'

// C-03 and C-04 on the dashboard, and A-11 and A-12, the Administrator's editors (#200).

const t = es.content
const mariel = { ...lorena, name: 'Mariel Vélez Soto', email: 'mariel@example.com', role: 'staff' }
const current = { id: 2, text_es: 'La máquina de remo está en reparación.', text_en: null, shown_from: '2026-12-05', shown_until: '2026-12-10', status: 'current' }
const upcoming = { id: 3, text_es: 'Cierre por feriado.', text_en: 'Closed for the holiday.', shown_from: '2026-12-24', shown_until: null, status: 'upcoming' }
const information = {
  topics: [
    { topic: 'rules', text_es: 'Recoge las pesas al terminar.', text_en: null },
    { topic: 'towel', text_es: null, text_en: null },
    { topic: 'footwear', text_es: 'Tenis cerrados.', text_en: null },
  ],
  contact_number: '265-3866',
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function openAt(path: string, routes: Record<string, (body: unknown) => Response>, account: object = lorena, title = t.noticesTitle) {
  window.history.pushState(null, '', path)
  const fetchMock = fakeApi({ '/api/staff/me': () => json(account), ...routes })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: title })
  return fetchMock
}

describe('notices on the dashboard', () => {
  it('opens from "Avisos" in the menu, and Staff read the current notices with no editor', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({
      '/api/staff/me': () => json(mariel),
      '/api/staff/sessions': () => json({ sessions: [], updated_at: '2026-12-07T14:00:00Z' }),
      '/api/staff/occupancy': () => json({ count: 0, capacity: null, updated_at: '2026-12-07T14:00:00Z' }),
      '/api/staff/notices': () => json({ notices: [current] }),
    })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.generalItems.notices }))

    expect(await screen.findByRole('heading', { level: 1, name: t.noticesTitle })).toBeInTheDocument()
    expect(window.location.pathname).toBe(STAFF_NOTICES_PATH)
    expect(await screen.findByText('La máquina de remo está en reparación.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.createNotice })).not.toBeInTheDocument()
  })

  it('shows the Administrator every notice with its state and actions', async () => {
    await openAt(STAFF_NOTICES_PATH, { '/api/staff/notices/manage': () => json({ notices: [upcoming, current] }) })

    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(within(rows[1]).getByText('Cierre por feriado.')).toBeInTheDocument()
    expect(within(rows[1]).getByText(t.status.upcoming)).toBeInTheDocument()
    expect(within(rows[2]).getByText(t.status.current)).toBeInTheDocument()
    expect(within(rows[2]).getByRole('button', { name: `${t.edit}, La máquina de remo está en reparación.` })).toBeInTheDocument()
  })

  it('creates a notice with the sensitive-data warning, then shows it saved', async () => {
    let list: object[] = [current]
    const fetchMock = await openAt(STAFF_NOTICES_PATH, {
      '/api/staff/notices/manage': () => json({ notices: list }),
      'POST /api/staff/notices': () => {
        list = [upcoming, current]
        return json({ notice: upcoming }, 201)
      },
    })

    fireEvent.click(screen.getByRole('button', { name: t.createNotice }))
    const dialog = await screen.findByRole('dialog', { name: t.createTitle })
    expect(within(dialog).getByText(t.sensitive)).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Cierre por feriado.' } })
    fireEvent.change(within(dialog).getByLabelText(t.textEn), { target: { value: 'Closed for the holiday.' } })
    fireEvent.change(within(dialog).getByLabelText(t.shownFrom), { target: { value: '2026-12-24' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveNotice }))

    expect(await screen.findByText(t.saved)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/notices')).toEqual([
      ['POST', { text_es: 'Cierre por feriado.', text_en: 'Closed for the holiday.', shown_from: '2026-12-24', shown_until: '' }],
    ])
    expect(await screen.findByText('Cierre por feriado.')).toBeInTheDocument()
  })

  it('shows the server refusal next to its field', async () => {
    await openAt(STAFF_NOTICES_PATH, {
      '/api/staff/notices/manage': () => json({ notices: [] }),
      'POST /api/staff/notices': () => apiError('validation_failed', 422, { shown_until: ['after_or_equal'] }),
    })

    fireEvent.click(screen.getAllByRole('button', { name: t.createNotice })[0])
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Aviso' } })
    fireEvent.change(within(dialog).getByLabelText(t.shownFrom), { target: { value: '2026-12-10' } })
    fireEvent.change(within(dialog).getByLabelText(t.shownUntil), { target: { value: '2026-12-01' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveNotice }))

    const until = within(dialog).getByLabelText(t.shownUntil)
    await waitFor(() => expect(until).toHaveAccessibleDescription(es.validation.after_or_equal))
    await waitFor(() => expect(until).toHaveFocus())
  })

  it('edits a notice with PATCH', async () => {
    const fetchMock = await openAt(STAFF_NOTICES_PATH, {
      '/api/staff/notices/manage': () => json({ notices: [current] }),
      'PATCH /api/staff/notices/2': () => json({ notice: { ...current, text_es: 'Ya está lista.' } }),
    })

    fireEvent.click(await screen.findByRole('button', { name: `${t.edit}, La máquina de remo está en reparación.` }))
    const dialog = await screen.findByRole('dialog', { name: t.editTitle })
    expect(within(dialog).getByLabelText(t.textEs)).toHaveValue('La máquina de remo está en reparación.')
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Ya está lista.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveChanges }))

    expect(await screen.findByText(t.saved)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/notices/2')[0][1]).toEqual({
      text_es: 'Ya está lista.', text_en: '', shown_from: '2026-12-05', shown_until: '2026-12-10',
    })
  })

  it('deletes a notice after the confirmation', async () => {
    let list: object[] = [current]
    const fetchMock = await openAt(STAFF_NOTICES_PATH, {
      '/api/staff/notices/manage': () => json({ notices: list }),
      'DELETE /api/staff/notices/2': () => {
        list = []
        return json(null, 204)
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, La máquina de remo está en reparación.` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTitle })
    fireEvent.click(within(dialog).getByRole('button', { name: t.deleteConfirm }))

    expect(await screen.findByText(t.deleted)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/notices/2')).toEqual([['DELETE', undefined]])
  })

  it('shows the no connection state when the list cannot load', async () => {
    await openAt(STAFF_NOTICES_PATH, { '/api/staff/notices/manage': offline })

    expect(await screen.findByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
  })
})

describe('facility information on the dashboard', () => {
  it('Staff read the topics and the contact number, with no editor', async () => {
    await openAt(STAFF_INFORMATION_PATH, { '/api/staff/facility-information': () => json(information) }, mariel, t.informationTitle)

    expect(await screen.findByText('Recoge las pesas al terminar.')).toBeInTheDocument()
    expect(screen.getByText(t.topicEmpty)).toBeInTheDocument()
    expect(screen.getByText('265-3866')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.editTopic(t.topics.rules) })).not.toBeInTheDocument()
  })

  it('the Administrator edits a topic', async () => {
    const fetchMock = await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json({ contact_number: '265-3866', store_url: null }),
      'PUT /api/staff/facility-information/towel': () => json({ topic: { topic: 'towel', text_es: 'Trae toalla.', text_en: null } }),
    }, lorena, t.informationTitle)

    fireEvent.click(await screen.findByRole('button', { name: t.editTopic(t.topics.towel) }))
    const dialog = await screen.findByRole('dialog', { name: t.topicTitle(t.topics.towel) })
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Trae toalla.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.topicSaved(t.topics.towel))).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/facility-information/towel')).toEqual([['PUT', { text_es: 'Trae toalla.', text_en: '' }]])
  })

  it('the Administrator changes the contact number and the store link, and sees a refused link', async () => {
    const fetchMock = await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json({ contact_number: '265-3866', store_url: null }),
      'PUT /api/staff/gym-settings': (body) => (body as { store_url: string }).store_url.startsWith('https://')
        ? json({ contact_number: '787-832-4040', store_url: 'https://tienda.example.com' })
        : apiError('validation_failed', 422, { store_url: ['url'] }),
    }, lorena, t.informationTitle)

    expect(await screen.findByText(t.storeNone)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t.editSettings }))
    const dialog = await screen.findByRole('dialog', { name: t.settingsTitle })
    fireEvent.change(within(dialog).getByLabelText(t.contactNumber), { target: { value: '787-832-4040' } })
    fireEvent.change(within(dialog).getByLabelText(t.storeUrl), { target: { value: 'http://tienda.example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
    await waitFor(() => expect(within(dialog).getByLabelText(t.storeUrl)).toHaveAccessibleDescription(`${t.storeHint} ${es.validation.url}`))

    fireEvent.change(within(dialog).getByLabelText(t.storeUrl), { target: { value: 'https://tienda.example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.settingsSaved)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/gym-settings').filter(([method]) => method === 'PUT')).toHaveLength(2)
  })
})
