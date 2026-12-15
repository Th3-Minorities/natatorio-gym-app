import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { findState, STAFF_FIND_PATH, STAFF_PATH, STAFF_ROSTER_VIEW_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, json, lorena, offline } from '../team/fakeTeamApi'
import { camila } from '../sessions/fakeSessions'

// S-03 "Buscar persona y Check in asistido" (Figma 4283:1011, 4288:1573, 4288:1920, 4288:2028 and the states, #26).

const t = es.findPerson
const name = 'Camila Rivera Santiago'
const PEOPLE_PATH = '/api/staff/people/search'
const PEOPLE = `POST ${PEOPLE_PATH}`
const NUMBER = '802612345'
const luis = { ...camila, user_id: 8, name: 'Luis Méndez', student_number: null, type: 'student', sports: [], email: 'luis.mendez@upr.edu' }
const luis2 = { ...luis, user_id: 9, name: 'Luis Méndez Rivera', email: 'luis.mendez4@upr.edu' }

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_FIND_PATH)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function search(text: string, routes: Parameters<typeof fakeApi>[0] = {}, loadPhoto = true) {
  const fetchMock = fakeApi({
    '/api/staff/me': () => json(lorena),
    [PEOPLE]: () => json({ people: [camila] }),
    '/api/staff/occupancy': () => json({ count: 1, max: 30, updated_at: new Date().toISOString(), gym: 'open' }),
    '/api/staff/sessions': () => json({ sessions: [] }),
    ...routes,
  })
  render(<StaffApp />)
  expect(await screen.findByLabelText(t.search)).not.toHaveAttribute('placeholder')
  fireEvent.change(screen.getByLabelText(t.search), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: t.submit }))
  await waitFor(() => expect(screen.queryByText(t.searchingTitle)).not.toBeInTheDocument())
  const photo = screen.queryByAltText(es.sessionDetail.photo)
  if (loadPhoto && photo) fireEvent.load(photo)
  return fetchMock
}

describe('S-03 assisted Check In', () => {
  it.each(['load', 'error'] as const)('announces the photo loading state until the image fires %s (4288:1354)', async (event) => {
    const fetchMock = await search('802612345', {
      'POST /api/staff/check-in': () => json({ session: { id: 31, status: 'active' } }, 201),
    }, false)
    const photo = await screen.findByAltText(es.sessionDetail.photo)
    const searchBox = screen.getByLabelText(t.search)
    searchBox.focus()

    const loading = screen.getByRole('heading', { name: t.photoLoadingTitle }).closest<HTMLElement>('[role="status"]')!
    expect(within(loading).getByText(t.photoLoadingText)).toBeInTheDocument()
    expect(within(loading).getByRole('button', { name: t.confirm })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(loading).getByRole('button', { name: t.confirm }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/check-in')).toEqual([])
    expect(searchBox).toHaveFocus()
    expect(screen.queryByText(es.sessionDetail.photoLoading)).not.toBeInTheDocument()

    fireEvent[event](photo)

    expect(screen.queryByText(t.photoLoadingTitle)).not.toBeInTheDocument()
    if (event === 'load') expect(photo).not.toHaveClass('person-photo__img--hidden')
    else {
      expect(photo).not.toBeInTheDocument()
      const failed = screen.getByRole('heading', { name: 'No pudimos cargar la foto' }).closest<HTMLElement>('[role="status"]')!
      expect(failed).toHaveClass('state', 'find-photo-loading')
      expect(within(failed).getByText('Sin la foto de la cuenta no puedes verificar la identidad. Intenta cargarla de nuevo antes de confirmar la entrada.')).toHaveClass('state__detail')
      expect(within(failed).getByRole('button', { name: t.confirm })).toHaveAttribute('aria-disabled', 'true')
      fireEvent.click(within(failed).getByRole('button', { name: t.confirm }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()
      expect(searchBox).toHaveFocus()
      expect(callsTo(fetchMock, '/api/staff/check-in')).toEqual([])

      const retryButton = within(failed).getByRole('button', { name: es.states.retry })
      retryButton.focus()
      fireEvent.click(retryButton)
      expect(screen.getByRole('heading', { name: t.photoLoadingTitle })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: t.confirm })).toHaveAttribute('aria-disabled', 'true')
      expect(screen.getByRole('button', { name: t.confirm })).toHaveFocus()
      const retryPhoto = screen.getByAltText(es.sessionDetail.photo)
      expect(retryPhoto).not.toBe(photo)
      fireEvent.load(retryPhoto)
    }
    expect(screen.getByRole('heading', { name: t.verifyTitle })).toHaveFocus()
    if (event === 'error') {
      fireEvent.click(screen.getByRole('button', { name: t.photoMatches }))
      const dialog = screen.getByRole('dialog', { name: t.confirmTitle })
      fireEvent.click(within(dialog).getByRole('button', { name: t.confirm }))

      await waitFor(() => expect(window.location.pathname).toBe(STAFF_PATH))
      expect(callsTo(fetchMock, '/api/staff/check-in')).toEqual([['POST', { user_id: 7 }]])
    }
  })

  it('opens from "Buscar persona" in the menu', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({
      '/api/staff/me': () => json(lorena),
      '/api/staff/occupancy': () => json({ count: 0, max: 30, updated_at: new Date().toISOString(), gym: 'open' }),
      '/api/staff/sessions': () => json({ sessions: [] }),
    })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.staffItems.searchPerson }))

    expect(window.location.pathname).toBe(STAFF_FIND_PATH)
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
  })

  it('finds an athlete, checks the photo and records the entry after asking', async () => {
    const fetchMock = await search(NUMBER, {
      'POST /api/staff/check-in': () => json({ session: { id: 31, status: 'active' } }, 201),
    })

    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    // The number a person types goes in the body, never in an address.
    expect(callsTo(fetchMock, PEOPLE_PATH)).toEqual([['POST', { search: NUMBER }]])
    expect(window.location.search).toBe('')
    expect(fetchMock.mock.calls.some(([path]) => String(path).includes(NUMBER))).toBe(false)
    expect(screen.getByText(t.noSession)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: es.sessionDetail.photo })).toHaveAttribute('src', '/api/staff/people/7/photo?v=p1')
    fireEvent.click(screen.getByRole('button', { name: t.photoMatches }))
    const dialog = screen.getByRole('dialog', { name: t.confirmTitle })
    expect(within(dialog).getByText(t.confirmText(name))).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.confirm }))

    await waitFor(() => expect(window.location.pathname).toBe(STAFF_PATH))
    expect(callsTo(fetchMock, '/api/staff/check-in')).toEqual([['POST', { user_id: 7 }]])
  })

  it('shows every sport of an athlete in one line', async () => {
    await search(NUMBER, { [PEOPLE]: () => json({ people: [camila] }) })

    expect(await screen.findByText('Baloncesto femenino, Natación')).toBeInTheDocument()
  })

  it('shows "Sin deporte" for an athlete whose sport was removed', async () => {
    await search(NUMBER, { [PEOPLE]: () => json({ people: [{ ...camila, sports: [] }] }) })

    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    expect(screen.getAllByText(new RegExp(es.roster.noSport)).length).toBeGreaterThan(0)
  })

  it('lets Staff pick the right account when names repeat, by the masked email', async () => {
    await search('Luis Méndez', { [PEOPLE]: () => json({ people: [luis, luis2] }) })

    expect(await screen.findByRole('heading', { name: t.selectTitle })).toBeInTheDocument()
    expect(screen.getByText('Luis Méndez · luis.mendez@upr.edu')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t.selectOne('Luis Méndez Rivera') }))

    expect(await screen.findByRole('heading', { name: 'Luis Méndez Rivera' })).toBeInTheDocument()
  })

  // Was path SS-66.
  it('sends nothing for an empty or all-space search', async () => {
    const fetchMock = fakeApi({
      '/api/staff/me': () => json(lorena),
      [PEOPLE]: () => json({ people: [camila] }),
      '/api/staff/occupancy': () => json({ count: 1, max: 30, updated_at: new Date().toISOString(), gym: 'open' }),
      '/api/staff/sessions': () => json({ sessions: [] }),
    })
    render(<StaffApp />)
    expect(await screen.findByLabelText(t.search)).not.toHaveAttribute('placeholder')

    for (const text of ['', '    ']) {
      fireEvent.change(screen.getByLabelText(t.search), { target: { value: text } })
      fireEvent.click(screen.getByRole('button', { name: t.submit }))
    }

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByText(t.searchingTitle)).not.toBeInTheDocument()
    expect(callsTo(fetchMock, PEOPLE_PATH)).toEqual([])
  })

  it('says when nobody matches', async () => {
    await search('Zoe', { [PEOPLE]: () => json({ people: [] }) })

    expect(await screen.findByRole('heading', { name: t.notFoundTitle })).toBeInTheDocument()
  })

  it('says when the search fails or there is no connection', async () => {
    await search('Zoe', { [PEOPLE]: () => apiError('server_error', 500) })
    expect(await screen.findByRole('heading', { name: t.failedTitle })).toBeInTheDocument()
  })

  it('says when there is no connection', async () => {
    await search('Zoe', { [PEOPLE]: offline })
    expect(await screen.findByRole('heading', { name: t.offlineTitle })).toBeInTheDocument()
  })

  it.each([
    ['no current authorization', { authorization: { current: false, term: null } }, t.refusals.noAuthorization.title],
    ['no photo', { has_photo: false }, t.refusals.photoRequired.title],
    ['a pending photo', { photo_pending: true }, t.refusals.photoPending.title],
  ])('explains %s before any entry, with no way to confirm', async (_, change, title) => {
    await search('802612345', { [PEOPLE]: () => json({ people: [{ ...camila, ...change }] }) })

    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()
  })

  describe('a new photo to approve (4840:5429, 4840:5556, #178)', () => {
    const d = es.sessionDetail
    const APPROVE = '/api/staff/people/7/new-photo/approve'
    const waiting = (id: string | null) => ({ ...camila, photo_pending: true, new_photo_id: id })

    it('shows the saved and the new photo and approves the one Staff saw after asking, then offers the normal Check In', async () => {
      let person: object = waiting('abc')
      const fetchMock = await search(NUMBER, {
        [PEOPLE]: () => json({ people: [person] }),
        [`POST ${APPROVE}`]: () => {
          person = camila
          return json({ person: camila })
        },
      })

      expect(await screen.findByRole('img', { name: d.savedPhoto })).toHaveAttribute('src', '/api/staff/people/7/photo?v=p1')
      expect(screen.getByRole('img', { name: d.newPhoto })).toHaveAttribute('src', '/api/staff/people/7/new-photo?id=abc')
      // No title or text of its own (team, 2026-12-12): focus lands on the name, and the facts say there is no visit.
      await waitFor(() => expect(screen.getByRole('heading', { name })).toHaveFocus())
      expect(screen.queryByText(d.newPhotoTitle)).not.toBeInTheDocument()
      expect(screen.getByText(t.noSession)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: d.approveNewPhoto }))
      const dialog = screen.getByRole('dialog', { name: d.approveHeading })
      expect(within(dialog).getByText(d.approveText(name))).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: d.approveConfirm })).not.toHaveClass('button--danger')
      fireEvent.click(within(dialog).getByRole('button', { name: d.approveConfirm }))

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(callsTo(fetchMock, APPROVE)).toEqual([['POST', { new_photo_id: 'abc' }]])
      expect(screen.queryByRole('button', { name: d.approveNewPhoto })).not.toBeInTheDocument()
      // The approved photo is now the saved one: it loads fresh, then the usual identity check comes back.
      const photo = await screen.findByAltText(d.photo)
      expect(photo.getAttribute('src')).toMatch(/^\/api\/staff\/people\/7\/photo\?v=p1&retry=\d+$/)
      fireEvent.load(photo)
      expect(await screen.findByRole('button', { name: t.photoMatches })).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('heading', { name: t.verifyTitle })).toHaveFocus())
    })

    it('cancels without approving', async () => {
      const fetchMock = await search(NUMBER, { [PEOPLE]: () => json({ people: [waiting('abc')] }) })

      fireEvent.click(await screen.findByRole('button', { name: d.approveNewPhoto }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.cancel }))

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(callsTo(fetchMock, APPROVE)).toEqual([])
    })

    it('keeps the mark and shows the newer photo when the person uploaded again meanwhile (409)', async () => {
      let person: object = waiting('abc')
      await search(NUMBER, {
        [PEOPLE]: () => json({ people: [person] }),
        [`POST ${APPROVE}`]: () => {
          person = waiting('def')
          return apiError('new_photo_not_waiting', 409)
        },
      })

      fireEvent.click(await screen.findByRole('button', { name: d.approveNewPhoto }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.approveConfirm }))

      expect(await within(screen.getByRole('dialog')).findByText('La foto nueva cambió. Revisa la foto otra vez antes de aprobar.')).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('img', { name: d.newPhoto })).toHaveAttribute('src', '/api/staff/people/7/new-photo?id=def'))
      expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()
    })

    it('closes the question when the reload shows no new photo waiting any more', async () => {
      let person: object = waiting('abc')
      await search(NUMBER, {
        [PEOPLE]: () => json({ people: [person] }),
        [`POST ${APPROVE}`]: () => {
          person = camila
          return apiError('new_photo_not_waiting', 409)
        },
      })

      fireEvent.click(await screen.findByRole('button', { name: d.approveNewPhoto }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.approveConfirm }))

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.queryByRole('button', { name: d.approveNewPhoto })).not.toBeInTheDocument()
      const photo = await screen.findByAltText(d.photo)
      expect(photo.getAttribute('src')).toMatch(/^\/api\/staff\/people\/7\/photo\?v=p1&retry=\d+$/)
    })

    it('offers no approval while the person has not uploaded a new photo', async () => {
      await search(NUMBER, { [PEOPLE]: () => json({ people: [waiting(null)] }) })

      expect(await screen.findByRole('heading', { name: t.refusals.photoPending.title })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: d.approveNewPhoto })).not.toBeInTheDocument()
    })
  })

  it('shows the open visit instead of a second one (4288:1695)', async () => {
    await search('802612345', { [PEOPLE]: () => json({ people: [{ ...camila, active_session: { id: 11, started_at: '2026-12-12T09:42:00-04:00' } }] }) })

    expect(await screen.findByText(t.activeSince('9:42 AM'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.openActive })).toHaveAttribute('href', '/staff/sesiones/11')
    expect(screen.queryByRole('link', { name: es.sessionDetail.backToSessions })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()
  })

  it.each([
    ['check_in_gym_closed', t.refusals.gymClosed.title],
    ['check_in_athletes_only', t.refusals.athletesOnly.title],
  ])('explains a refusal from the server (%s)', async (code, title) => {
    await search('802612345', { 'POST /api/staff/check-in': () => apiError(code, 409) })

    fireEvent.click(await screen.findByRole('button', { name: t.photoMatches }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.confirm }))

    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
    expect(window.location.pathname).toBe(STAFF_FIND_PATH)
  })

  it('marks the photo pending when it does not match, and records no entry', async () => {
    const fetchMock = await search('802612345', {
      'POST /api/staff/people/7/photo-pending': () => json({ person: { ...camila, photo_pending: true } }),
    })

    fireEvent.click(await screen.findByRole('button', { name: t.photoDiffers }))
    const dialog = screen.getByRole('dialog', { name: t.pendingTitle })
    expect(within(dialog).getByText(t.pendingText(name))).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.pendingConfirm }))

    expect(await screen.findByRole('heading', { name: t.refusals.photoPending.title })).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/check-in')).toEqual([])
  })

  it('closes the confirmation with Cancelar and records nothing', async () => {
    const fetchMock = await search('802612345')

    fireEvent.click(await screen.findByRole('button', { name: t.photoMatches }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: es.sessionDetail.cancel }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/check-in')).toEqual([])
  })

  it('moves focus to the verify title after the search (WCAG 2.4.3)', async () => {
    await search('802612345')

    // The screen moves focus in an effect after the title renders: wait for it.
    const title = await screen.findByRole('heading', { name: t.verifyTitle })
    await waitFor(() => expect(title).toHaveFocus())
  })

  it('keeps the search in the box when nobody matches, with no other button (team, 2026-12-12)', async () => {
    await search('Zoe', { [PEOPLE]: () => json({ people: [] }) })
    await screen.findByRole('heading', { name: t.notFoundTitle })

    expect(screen.getByLabelText(t.search)).toHaveValue('Zoe')
    expect(screen.getAllByRole('button').map((button) => button.textContent)).not.toContain('Volver a buscar')
  })

  it('asks the same search again from Reintentar (4288:1135)', async () => {
    let calls = 0
    const fetchMock = await search('Zoe', {
      [PEOPLE]: () => (++calls === 1 ? apiError('server_error', 500) : json({ people: [] })),
    })
    await screen.findByRole('heading', { name: t.failedTitle })

    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))

    expect(await screen.findByRole('heading', { name: t.notFoundTitle })).toBeInTheDocument()
    expect(callsTo(fetchMock, PEOPLE_PATH)).toEqual([
      ['POST', { search: 'Zoe' }],
      ['POST', { search: 'Zoe' }],
    ])
  })

  it('shows a disabled Confirmar Check in when there is no connection (4288:1160)', async () => {
    await search('Zoe', { [PEOPLE]: offline })

    await screen.findByRole('heading', { name: t.offlineTitle })
    expect(screen.getByRole('button', { name: t.confirm })).toHaveAttribute('aria-disabled', 'true')
  })

  it('shows only the notice and the photo when the account has no authorization (4288:1183)', async () => {
    await search('802612345', { [PEOPLE]: () => json({ people: [{ ...camila, authorization: { current: false, term: null } }] }) })
    await screen.findByRole('heading', { name: t.refusals.noAuthorization.title })

    expect(screen.getByText(es.sessionDetail.photo)).toBeInTheDocument()
    expect(screen.queryByText(t.session)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.confirm })).not.toBeInTheDocument()
  })

  it.each([
    ['no photo (4288:1207)', { has_photo: false }, t.refusals.photoRequired.title],
    ['a pending photo (4288:1232)', { photo_pending: true }, t.refusals.photoPending.title],
  ])('draws only a disabled Confirmar Check in for %s', async (_, change, title) => {
    await search('802612345', { [PEOPLE]: () => json({ people: [{ ...camila, ...change }] }) })
    await screen.findByRole('heading', { name: title })

    expect(screen.getByRole('button', { name: t.confirm })).toHaveAttribute('aria-disabled', 'true')
  })

  it.each([
    ['the gym is closed', 'check_in_gym_closed', t.refusals.gymClosed.title],
    ['it is athletes-only time', 'check_in_athletes_only', t.refusals.athletesOnly.title],
  ])('offers no button when %s', async (_, code, title) => {
    await search('802612345', { 'POST /api/staff/check-in': () => apiError(code, 409) })
    fireEvent.click(await screen.findByRole('button', { name: t.photoMatches }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.confirm }))
    await screen.findByRole('heading', { name: title })

    expect(screen.queryByRole('button', { name: t.confirm })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()
  })

  it('says it is recording the entry while it waits (4288:1305)', async () => {
    let finish: (response: Response) => void = () => {}
    await search('802612345', { 'POST /api/staff/check-in': () => new Promise<Response>((resolve) => (finish = resolve)) })
    fireEvent.click(await screen.findByRole('button', { name: t.photoMatches }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.confirm }))

    expect(await screen.findByText(t.registeringTitle)).toBeInTheDocument()
    expect(screen.getByText(t.registeringText)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: t.registeringTitle })).toHaveFocus())
    expect(screen.getByRole('button', { name: t.registeringButton })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()

    finish(json({ session: { id: 31, status: 'active' } }, 201))
    await waitFor(() => expect(window.location.pathname).toBe(STAFF_PATH))
  })

  it.each(['server_error', 'offline'] as const)('shows the existing request error when Actualizar datos fails with %s', async (code) => {
    let requests = 0
    const fetchMock = await search('802612345', {
      [PEOPLE]: () => ++requests === 1 ? json({ people: [camila] }) : code === 'offline' ? offline() : apiError(code, 500),
      'POST /api/staff/check-in': () => apiError('server_error', 500),
    })
    fireEvent.click(screen.getByRole('button', { name: t.photoMatches }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.confirm }))
    await screen.findByRole('heading', { name: t.unconfirmedTitle })
    fireEvent.click(screen.getByRole('button', { name: es.sessionDetail.refresh }))

    const title = await screen.findByRole('heading', { name: code === 'offline' ? t.offlineTitle : t.failedTitle })
    expect(title.closest('[role="alert"]')).toHaveTextContent(code === 'offline' ? t.offlineText : t.failedText)
    await waitFor(() => expect(title).toHaveFocus())
    expect(callsTo(fetchMock, PEOPLE_PATH)).toHaveLength(2)
    expect(callsTo(fetchMock, '/api/staff/check-in')).toHaveLength(1)
  })

  it('checks again for the entry from Actualizar datos when it could not be confirmed (4288:1329)', async () => {
    let entered = false
    const fetchMock = await search('802612345', {
      [PEOPLE]: () => json({ people: [entered ? { ...camila, active_session: { id: 11, started_at: new Date().toISOString() } } : camila] }),
      'POST /api/staff/check-in': () => {
        entered = true
        return apiError('server_error', 500)
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: t.photoMatches }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.confirm }))
    await screen.findByRole('heading', { name: t.unconfirmedTitle })
    expect(screen.queryByRole('button', { name: t.photoMatches })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: es.sessionDetail.refresh }))

    expect(await screen.findByRole('link', { name: t.openActive })).toHaveAttribute('href', '/staff/sesiones/11')
    expect(callsTo(fetchMock, PEOPLE_PATH)).toHaveLength(2)
  })
})

describe('S-03 and the athlete roster (S-05)', () => {
  it('has "Ver roster" once, in the page header, also when nothing matches', async () => {
    await search('Zoe', { [PEOPLE]: () => json({ people: [] }) })

    await screen.findByRole('heading', { name: t.notFoundTitle })
    expect(screen.getByText(t.notFoundText)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.viewRoster })).toHaveAttribute('href', STAFF_ROSTER_VIEW_PATH)
  })

  it('opens the roster from "Ver roster"', async () => {
    await search('Zoe', {
      [PEOPLE]: () => json({ people: [] }),
      'POST /api/staff/roster/search': () => json({ athletes: [], active_count: 0, total_count: 0 }),
    })

    fireEvent.click(screen.getAllByRole('link', { name: t.viewRoster })[0])

    expect(window.location.pathname).toBe(STAFF_ROSTER_VIEW_PATH)
    expect(await screen.findByRole('heading', { level: 1, name: es.staffRoster.title })).toBeInTheDocument()
  })

  it('fills the box from the student number in the address and searches once', async () => {
    window.history.pushState(findState(NUMBER), '', STAFF_FIND_PATH)
    const fetchMock = fakeApi({
      '/api/staff/me': () => json(lorena),
      [PEOPLE]: () => json({ people: [camila] }),
    })
    render(<StaffApp />)

    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    expect(screen.getByLabelText(t.search)).toHaveValue(NUMBER)
    // The number is in neither the address nor any request address: it travels in the body, once.
    expect(window.location.search).toBe('')
    expect(callsTo(fetchMock, PEOPLE_PATH)).toEqual([['POST', { search: NUMBER }]])
    expect(fetchMock.mock.calls.some(([path]) => String(path).includes(NUMBER))).toBe(false)
    // Used once: Back or a reload does not search it again.
    expect(window.history.state).toBeNull()
  })

  it('does not take a student number from the address', async () => {
    window.history.pushState(null, '', `${STAFF_FIND_PATH}?numero=${NUMBER}`)
    const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena) })
    render(<StaffApp />)

    expect(await screen.findByLabelText(t.search)).toHaveValue('')
    expect(callsTo(fetchMock, PEOPLE_PATH)).toEqual([])
  })

  it('does not search on its own when the address has no number', async () => {
    const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena) })
    render(<StaffApp />)

    expect(await screen.findByLabelText(t.search)).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([path]) => String(path).startsWith('/api/staff/people'))).toHaveLength(0)
  })
})
