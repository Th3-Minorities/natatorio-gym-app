import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_INFORMATION_PATH, STAFF_NOTICES_PATH, STAFF_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, goOffline, goOnline, json, lorena, offline } from '../team/fakeTeamApi'

// C-03 and C-04 on the dashboard, and A-11 and A-12, the Administrator's editors (#200).

const t = es.content
const mariel = { ...lorena, name: 'Mariel Vélez Soto', email: 'mariel@example.com', role: 'staff' }
const current = { id: 2, text_es: 'La máquina de remo está en reparación.', text_en: null, shown_from: '2026-12-05', shown_until: '2026-12-10', status: 'current' }
const upcoming = { id: 3, text_es: 'Cierre por feriado.', text_en: 'Closed for the holiday.', shown_from: '2026-12-24', shown_until: null, status: 'upcoming' }
const information = {
  topics: [
    { id: 1, title_es: 'Reglas', title_en: 'Rules', text_es: 'Recoge las pesas al terminar.', text_en: null },
    { id: 2, title_es: 'Toalla', title_en: 'Towel', text_es: null, text_en: null },
    { id: 3, title_es: 'Calzado', title_en: 'Footwear', text_es: 'Tenis cerrados.', text_en: null },
  ],
  contact_number: '265-3866',
  contact_email: null as string | null,
}
const settings = { contact_number: '265-3866', store_url: null, contact_email: null }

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

  it('shows one No connection notice, not two, when the connection drops while the notice is being saved', async () => {
    await openAt(STAFF_NOTICES_PATH, {
      '/api/staff/notices/manage': () => json({ notices: [current] }),
      'POST /api/staff/notices': () => { goOffline(); return offline() },
    })

    fireEvent.click(screen.getByRole('button', { name: t.createNotice }))
    const dialog = await screen.findByRole('dialog', { name: t.createTitle })
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Cierre por feriado.' } })
    fireEvent.change(within(dialog).getByLabelText(t.shownFrom), { target: { value: '2026-12-24' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveNotice }))

    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(t.offlineText))
    expect(within(dialog).getAllByRole('alert')).toHaveLength(1)
  })

  it('still shows a server error from saving a notice while online', async () => {
    await openAt(STAFF_NOTICES_PATH, {
      '/api/staff/notices/manage': () => json({ notices: [current] }),
      'POST /api/staff/notices': () => apiError('server_error', 500),
    })

    fireEvent.click(screen.getByRole('button', { name: t.createNotice }))
    const dialog = await screen.findByRole('dialog', { name: t.createTitle })
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Cierre por feriado.' } })
    fireEvent.change(within(dialog).getByLabelText(t.shownFrom), { target: { value: '2026-12-24' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.saveNotice }))

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(within(dialog).getAllByRole('alert')).toHaveLength(1)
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

  it('opens the delete dialog with Cancelar focused, since the other button deletes', async () => {
    await openAt(STAFF_NOTICES_PATH, { '/api/staff/notices/manage': () => json({ notices: [current] }) })

    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, La máquina de remo está en reparación.` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTitle })

    expect(within(dialog).getByRole('button', { name: t.cancel })).toHaveFocus()
  })

  it('shows the no connection state when the list cannot load', async () => {
    await openAt(STAFF_NOTICES_PATH, { '/api/staff/notices/manage': offline })

    expect(await screen.findByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
  })

  it('says why the buttons turn off when the connection drops after the list loaded, and stops saying it when it returns', async () => {
    await openAt(STAFF_NOTICES_PATH, { '/api/staff/notices/manage': () => json({ notices: [current] }) })
    await screen.findByRole('table')
    expect(screen.queryByText(es.states.offlineLead)).not.toBeInTheDocument()

    act(() => goOffline())

    const notice = (await screen.findByText(es.states.offlineLead)).closest('section') as HTMLElement
    expect(notice).toHaveAttribute('role', 'status')
    expect(within(notice).getByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.createNotice })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('La máquina de remo está en reparación.')).toBeInTheDocument()

    act(() => goOnline())

    await waitFor(() => expect(screen.queryByText(es.states.offlineLead)).not.toBeInTheDocument())
  })

  it('says nothing to Staff when the connection drops, since they have no buttons to turn off', async () => {
    await openAt(STAFF_NOTICES_PATH, { '/api/staff/notices': () => json({ notices: [current] }) }, mariel)
    await screen.findByText('La máquina de remo está en reparación.')

    act(() => goOffline())

    await waitFor(() => expect(screen.getByText('La máquina de remo está en reparación.')).toBeInTheDocument())
    expect(screen.queryByText(es.states.offlineLead)).not.toBeInTheDocument()
  })

  it('says it in the delete dialog when the connection drops while it is open, and stops when it returns', async () => {
    await openAt(STAFF_NOTICES_PATH, { '/api/staff/notices/manage': () => json({ notices: [current] }) })
    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, La máquina de remo está en reparación.` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTitle })
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent(es.states.offlineRetryText)
    expect(within(dialog).getByRole('button', { name: t.deleteConfirm })).toHaveAttribute('aria-disabled', 'true')

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument())
  })
})

describe('facility information on the dashboard', () => {
  it('Staff read the topics, the contact number and email, with no editor', async () => {
    await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json({ ...information, contact_email: 'gimnasio@uprm.edu' }),
    }, mariel, t.informationTitle)

    expect(await screen.findByText('Recoge las pesas al terminar.')).toBeInTheDocument()
    expect(screen.getByText(t.topicEmpty)).toBeInTheDocument()
    expect(screen.getByText('265-3866')).toBeInTheDocument()
    expect(screen.getByText('gimnasio@uprm.edu')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.editTopic('Reglas') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.addTopic })).not.toBeInTheDocument()
  })

  it('shows one No connection notice, not two, when the connection drops while a topic is being saved', async () => {
    await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
      'POST /api/staff/facility-information': () => { goOffline(); return offline() },
    }, lorena, t.informationTitle)

    fireEvent.click(await screen.findByRole('button', { name: t.addTopic }))
    const dialog = await screen.findByRole('dialog', { name: t.addTopic })
    fireEvent.change(within(dialog).getByLabelText(t.titleEs), { target: { value: 'Piscina' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(t.offlineText))
    expect(within(dialog).getAllByRole('alert')).toHaveLength(1)
  })

  it('shows one No connection notice, not two, when the connection drops while the contact and store are being saved', async () => {
    await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
      'PUT /api/staff/gym-settings': () => { goOffline(); return offline() },
    }, lorena, t.informationTitle)

    fireEvent.click(await screen.findByRole('button', { name: t.editSettings }))
    const dialog = await screen.findByRole('dialog', { name: t.settingsTitle })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(t.offlineText))
    expect(within(dialog).getAllByRole('alert')).toHaveLength(1)
  })

  it('shows no email row when none is set', async () => {
    await openAt(STAFF_INFORMATION_PATH, { '/api/staff/facility-information': () => json(information) }, mariel, t.informationTitle)

    await screen.findByText('265-3866')
    expect(screen.queryByText(t.contactEmail)).not.toBeInTheDocument()
  })

  it('the Administrator edits a topic', async () => {
    const fetchMock = await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
      'PATCH /api/staff/facility-information/2': () => json({ topic: { ...information.topics[1], text_es: 'Trae toalla.' } }),
    }, lorena, t.informationTitle)

    fireEvent.click(await screen.findByRole('button', { name: t.editTopic('Toalla') }))
    const dialog = await screen.findByRole('dialog', { name: t.topicTitle('Toalla') })
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Trae toalla.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.topicSaved('Toalla'))).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/facility-information/2')).toEqual([
      ['PATCH', { title_es: 'Toalla', title_en: 'Towel', text_es: 'Trae toalla.', text_en: '' }],
    ])
  })

  it('the Administrator adds a topic, and a refused title gets the focus', async () => {
    const fetchMock = await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
      'POST /api/staff/facility-information': (body) => (body as { title_es: string }).title_es
        ? json({ topic: { id: 9, ...(body as object) } }, 201)
        : apiError('validation_failed', 422, { title_es: ['required'] }),
    }, lorena, t.informationTitle)

    fireEvent.click(await screen.findByRole('button', { name: t.addTopic }))
    const dialog = await screen.findByRole('dialog', { name: t.addTopic })
    fireEvent.change(within(dialog).getByLabelText(t.textEs), { target: { value: 'Trae gorro.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
    await waitFor(() => expect(within(dialog).getByLabelText(t.titleEs)).toHaveFocus())

    fireEvent.change(within(dialog).getByLabelText(t.titleEs), { target: { value: 'Piscina' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.topicSaved('Piscina'))).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/facility-information').filter(([method]) => method === 'POST')).toEqual([
      ['POST', { title_es: '', title_en: '', text_es: 'Trae gorro.', text_en: '' }],
      ['POST', { title_es: 'Piscina', title_en: '', text_es: 'Trae gorro.', text_en: '' }],
    ])
  })

  it('the Administrator deletes a topic only after confirming', async () => {
    let topics = information.topics
    const fetchMock = await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json({ ...information, topics }),
      '/api/staff/gym-settings': () => json(settings),
      'DELETE /api/staff/facility-information/3': () => {
        topics = topics.slice(0, 2)
        return new Response(null, { status: 204 })
      },
    }, lorena, t.informationTitle)

    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, Calzado` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTopicTitle })
    fireEvent.click(within(dialog).getByRole('button', { name: t.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(callsTo(fetchMock, '/api/staff/facility-information/3')).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: `${t.delete}, Calzado` }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: t.deleteTopicTitle })).getByRole('button', { name: t.deleteTopicTitle }))

    expect(await screen.findByText(t.topicDeleted('Calzado'))).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/facility-information/3')).toEqual([['DELETE', undefined]])
    await waitFor(() => expect(screen.queryByText('Tenis cerrados.')).not.toBeInTheDocument())
  })

  it('opens the topic delete dialog with Cancelar focused, since the other button deletes', async () => {
    await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
    }, lorena, t.informationTitle)

    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, Calzado` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTopicTitle })

    expect(within(dialog).getByRole('button', { name: t.cancel })).toHaveFocus()
  })

  it('says why the buttons turn off when the connection drops after the page loaded, and stops saying it when it returns', async () => {
    await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
    }, lorena, t.informationTitle)
    await screen.findByText('Recoge las pesas al terminar.')
    expect(screen.queryByText(es.states.offlineLead)).not.toBeInTheDocument()

    act(() => goOffline())

    const notice = (await screen.findByText(es.states.offlineLead)).closest('section') as HTMLElement
    expect(notice).toHaveAttribute('role', 'status')
    expect(within(notice).getByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.addTopic })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('Recoge las pesas al terminar.')).toBeInTheDocument()

    act(() => goOnline())

    await waitFor(() => expect(screen.queryByText(es.states.offlineLead)).not.toBeInTheDocument())
  })

  it('says it in the topic delete dialog when the connection drops while it is open, and stops when it returns', async () => {
    await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
    }, lorena, t.informationTitle)
    fireEvent.click(await screen.findByRole('button', { name: `${t.delete}, Calzado` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTopicTitle })
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument())
  })

  it('shows the Administrator the add button when there are no topics', async () => {
    await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json({ ...information, topics: [] }),
      '/api/staff/gym-settings': () => json(settings),
    }, lorena, t.informationTitle)

    expect(await screen.findByRole('heading', { name: t.topicEmpty })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: t.addTopic })).toHaveLength(2)
  })

  it('the Administrator changes the contact number, email and store link, and sees a refused link and email', async () => {
    const fetchMock = await openAt(STAFF_INFORMATION_PATH, {
      '/api/staff/facility-information': () => json(information),
      '/api/staff/gym-settings': () => json(settings),
      'PUT /api/staff/gym-settings': (body) => (body as { store_url: string }).store_url.startsWith('https://')
        ? json({ contact_number: '787-832-4040', store_url: 'https://tienda.example.com', contact_email: 'gimnasio@uprm.edu' })
        : apiError('validation_failed', 422, { contact_email: ['email'], store_url: ['url'] }),
    }, lorena, t.informationTitle)

    expect(await screen.findByText(t.storeNone)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t.editSettings }))
    const dialog = await screen.findByRole('dialog', { name: t.settingsTitle })
    fireEvent.change(within(dialog).getByLabelText(t.contactNumber), { target: { value: '787-832-4040' } })
    fireEvent.change(within(dialog).getByLabelText(t.contactEmail), { target: { value: 'gimnasio' } })
    fireEvent.change(within(dialog).getByLabelText(t.storeUrl), { target: { value: 'http://tienda.example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))
    await waitFor(() => expect(within(dialog).getByLabelText(t.contactEmail)).toHaveFocus())
    expect(within(dialog).getByLabelText(t.contactEmail)).toHaveAccessibleDescription(es.validation.email)
    expect(within(dialog).getByLabelText(t.storeUrl)).toHaveAccessibleDescription(`${t.storeHint} ${es.validation.url}`)

    fireEvent.change(within(dialog).getByLabelText(t.contactEmail), { target: { value: 'gimnasio@uprm.edu' } })
    fireEvent.change(within(dialog).getByLabelText(t.storeUrl), { target: { value: 'https://tienda.example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.settingsSaved)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/gym-settings').filter(([method]) => method === 'PUT').at(-1)).toEqual([
      'PUT', { contact_number: '787-832-4040', contact_email: 'gimnasio@uprm.edu', store_url: 'https://tienda.example.com' },
    ])
  })
})
