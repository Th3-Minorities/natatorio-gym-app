import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { apiError, callsTo, fakeApi, json, lorena } from '../team/fakeTeamApi'
import { camilaDetail } from './fakeSessions'

// S-02 "Persona y sesión" (Figma 121:3142, the confirmations 122:3040 to 122:3094 and the states, #26).

const t = es.sessionDetail
const DETAIL = '/api/staff/sessions/11'
const name = 'Camila Rivera Santiago'

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', '/staff/sesiones/11')
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

function openDetail(routes: Parameters<typeof fakeApi>[0] = {}, detail: object = camilaDetail) {
  const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena), [DETAIL]: () => json(detail), ...routes })
  render(<StaffApp />)
  return fetchMock
}

function ended(status: string) {
  return { ...camilaDetail, session: { ...camilaDetail.session, status, ended_at: new Date().toISOString() } }
}

describe('S-02 detail', () => {
  it('shows the person, what Staff may see, and the active session', async () => {
    openDetail()

    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    expect(screen.getByText(t.studentNumber('802612345'))).toBeInTheDocument()
    expect(screen.getByText(es.activeSessions.types.athlete)).toBeInTheDocument()
    expect(screen.getByText(`Baloncesto femenino, Natación · ${t.authorizationActive}`)).toBeInTheDocument()
    expect(screen.getByText(t.term('Agosto - diciembre 2026'))).toBeInTheDocument()
    expect(screen.getByText(t.waiver('12 ago 2026'))).toBeInTheDocument()
    expect(screen.getByText('Marisol Santiago · 787-555-0146')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: t.photo })).toHaveAttribute('src', '/api/staff/sessions/11/photo?v=p1')
    const session = screen.getByRole('region', { name: t.currentSession })
    expect(within(session).getByText(t.activeChip)).toBeInTheDocument()
    expect(within(session).getByText('1 h 14 min')).toBeInTheDocument()
    for (const action of [t.checkOut, t.endEarly, t.void]) {
      expect(within(session).getByRole('button', { name: action })).toBeInTheDocument()
    }
    // Under the photo, in the identity card (Figma 4846:4664), not in a card of its own.
    const flag = screen.getByRole('button', { name: t.markPending })
    expect(within(screen.getByRole('region', { name })).getByRole('button', { name: t.markPending })).toBe(flag)
    expect(flag.closest('.person-card__photo-column')).toContainElement(screen.getByRole('img', { name: t.photo }))
    expect(within(session).queryByRole('button', { name: t.markPending })).not.toBeInTheDocument()
    expect(screen.queryByText(t.observations)).not.toBeInTheDocument()
  })

  it('shows the waiver observations as plain text (E-195)', async () => {
    const observations = '<img src=x onerror=alert(1)> Prefiere el carril 3'
    openDetail({}, { ...camilaDetail, person: { ...camilaDetail.person, observations } })

    expect(await screen.findByText(t.observations)).toBeInTheDocument()
    expect(screen.getByText(observations)).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it.each([
    ['end early', t.endEarly, t.endEarlyHeading, t.endEarlyTitle(name), t.endEarlyConfirm, 'end-early', 'ended_early'],
    ['void', t.void, t.voidHeading, t.voidTitle(name), t.voidConfirm, 'void', 'void'],
    ['check out', t.checkOut, t.checkOutHeading, t.checkOutTitle(name), t.checkOutConfirm, 'check-out', 'checked_out'],
  ])('can %s an active session after asking', async (_, action, title, question, confirm, path, status) => {
    let detail: object = camilaDetail
    const fetchMock = openDetail({
      [DETAIL]: () => json(detail),
      [`POST ${DETAIL}/${path}`]: () => {
        detail = ended(status)
        return json({ session: ended(status).session })
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: action }))
    const dialog = screen.getByRole('dialog', { name: title })
    expect(within(dialog).getByText(question)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: confirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const session = await screen.findByRole('region', { name: t.endedSession })
    expect(within(session).getByText(t.ended[status as keyof typeof t.ended])).toBeInTheDocument()
    expect(within(session).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText(t.done[status as keyof typeof t.done])).toBeInTheDocument()
    expect(callsTo(fetchMock, `${DETAIL}/${path}`)).toEqual([['POST', undefined]])
  })

  it('shows "Sin deporte" for an athlete with no sport', async () => {
    openDetail({}, { ...camilaDetail, person: { ...camilaDetail.person, sports: [] } })

    expect(await screen.findByText(`${es.roster.noSport} · ${t.authorizationActive}`)).toBeInTheDocument()
  })

  it('says the session changed elsewhere and reloads it', async () => {
    let detail: object = camilaDetail
    openDetail({
      [DETAIL]: () => json(detail),
      [`POST ${DETAIL}/end-early`]: () => {
        detail = ended('checked_out')
        return apiError('check_out_session_not_active', 409)
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: t.endEarly }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.endEarlyConfirm }))

    expect(await screen.findByRole('heading', { name: t.changedTitle })).toBeInTheDocument()
    expect(screen.getByText(t.changedHint)).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: t.endedSession })).toBeInTheDocument()
  })

  it('marks the photo pending after asking, and keeps the session', async () => {
    let detail: object = camilaDetail
    const fetchMock = openDetail({
      [DETAIL]: () => json(detail),
      'POST /api/staff/people/7/photo-pending': () => {
        detail = { ...camilaDetail, person: { ...camilaDetail.person, photo_pending: true } }
        return json({ person: { ...camilaDetail.person, photo_pending: true } })
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: t.markPending }))
    const dialog = screen.getByRole('dialog', { name: t.pendingHeading })
    expect(within(dialog).getByText(t.pendingConfirmTitle(name))).toBeInTheDocument()
    expect(within(dialog).getByText(t.pendingConfirmNote)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.pendingConfirm }))

    expect(await screen.findByRole('heading', { name: t.pendingTitle })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.markPending })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: t.currentSession })).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/people/7/photo-pending')).toEqual([['POST', undefined]])
  })

  describe('a new photo to approve (4816:17795, 4816:17932, #178)', () => {
    const waiting = (id: string) => ({ ...camilaDetail, person: { ...camilaDetail.person, photo_pending: true, new_photo_id: id } })
    const APPROVE = '/api/staff/people/7/new-photo/approve'

    it('shows the saved and the new photo side by side and approves the one Staff saw after asking', async () => {
      let detail: object = waiting('abc')
      const fetchMock = openDetail({
        [DETAIL]: () => json(detail),
        [`POST ${APPROVE}`]: () => {
          detail = { ...camilaDetail, person: { ...camilaDetail.person, photo_id: 'p2' } }
          return json({ person: camilaDetail.person })
        },
      })

      expect(await screen.findByRole('img', { name: t.savedPhoto })).toHaveAttribute('src', '/api/staff/sessions/11/photo?v=p1')
      expect(screen.getByRole('img', { name: t.newPhoto })).toHaveAttribute('src', '/api/staff/people/7/new-photo?id=abc')
      // The labels show under both photos even once they load (Carlos, 2026-12-09).
      for (const img of screen.getAllByRole('img')) fireEvent.load(img)
      expect(screen.getByText(t.savedPhoto, { selector: 'figcaption' })).toBeInTheDocument()
      expect(screen.getByText(t.newPhoto, { selector: 'figcaption' })).toBeInTheDocument()
      expect(screen.getByText(t.pendingTitle)).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: t.newPhotoTitle })).toBeInTheDocument()
      expect(screen.getByText(t.newPhotoText)).toBeInTheDocument()
      expect(screen.queryByText(t.pendingText)).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: t.approveNewPhoto }))
      const dialog = screen.getByRole('dialog', { name: t.approveHeading })
      expect(within(dialog).getByText(t.approveText(name))).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: t.approveConfirm })).not.toHaveClass('button--danger')
      fireEvent.click(within(dialog).getByRole('button', { name: t.approveConfirm }))

      await waitFor(() => expect(screen.getByRole('button', { name: t.markPending })).toHaveFocus())
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: t.newPhotoTitle })).not.toBeInTheDocument()
      expect(callsTo(fetchMock, APPROVE)).toEqual([['POST', { new_photo_id: 'abc' }]])
      // The approved photo shows at once: its address changes, so the browser does not reuse the old image.
      expect(screen.getByRole('img', { name: t.photo })).toHaveAttribute('src', '/api/staff/sessions/11/photo?v=p2')
    })

    it('cancels without approving', async () => {
      const fetchMock = openDetail({ [DETAIL]: () => json(waiting('abc')) })

      fireEvent.click(await screen.findByRole('button', { name: t.approveNewPhoto }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.cancel }))

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(callsTo(fetchMock, APPROVE)).toEqual([])
    })

    it('keeps the mark and shows the newer photo when the person uploaded again meanwhile', async () => {
      let detail: object = waiting('abc')
      openDetail({
        [DETAIL]: () => json(detail),
        [`POST ${APPROVE}`]: () => {
          detail = waiting('def')
          return apiError('new_photo_not_waiting', 409)
        },
      })

      fireEvent.click(await screen.findByRole('button', { name: t.approveNewPhoto }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.approveConfirm }))

      expect(await within(screen.getByRole('dialog')).findByText('La foto nueva cambió. Revisa la foto otra vez antes de aprobar.')).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('img', { name: t.newPhoto })).toHaveAttribute('src', '/api/staff/people/7/new-photo?id=def'))
    })

    it('offers no approval while the person has not uploaded a new photo', async () => {
      openDetail({ [DETAIL]: () => json({ ...camilaDetail, person: { ...camilaDetail.person, photo_pending: true, new_photo_id: null } }) })

      expect(await screen.findByRole('heading', { name: t.pendingTitle })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: t.approveNewPhoto })).not.toBeInTheDocument()
    })
  })

  it('shows a finished session with how it ended and no actions', async () => {
    openDetail({}, ended('expired'))

    const session = await screen.findByRole('region', { name: t.endedSession })
    expect(within(session).getByText(t.ended.expired)).toBeInTheDocument()
    expect(within(session).getByText(t.exit)).toBeInTheDocument()
    expect(within(session).queryByRole('button')).not.toBeInTheDocument()
  })

  it('offers a retry when the data cannot load', async () => {
    let calls = 0
    openDetail({ [DETAIL]: () => (++calls === 1 ? apiError('server_error', 500) : json(camilaDetail)) })

    expect(await screen.findByRole('heading', { name: t.errorTitle })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))

    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
  })

  it('is also open to Staff accounts', async () => {
    fakeApi({ '/api/staff/me': () => json({ ...lorena, role: 'staff' }), [DETAIL]: () => json(camilaDetail) })
    render(<StaffApp />)

    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
  })

  it('moves focus to the session title after an action, since the pressed button is gone', async () => {
    let detail: object = camilaDetail
    openDetail({
      [DETAIL]: () => json(detail),
      [`POST ${DETAIL}/end-early`]: () => {
        detail = ended('ended_early')
        return json({ session: ended('ended_early').session })
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: t.endEarly }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.endEarlyConfirm }))

    await waitFor(() => expect(screen.getByRole('heading', { name: t.endedSession })).toHaveFocus())
  })

  it('moves focus to the pending panel after marking the photo pending', async () => {
    let detail: object = camilaDetail
    openDetail({
      [DETAIL]: () => json(detail),
      'POST /api/staff/people/7/photo-pending': () => {
        detail = { ...camilaDetail, person: { ...camilaDetail.person, photo_pending: true } }
        return json({ person: { ...camilaDetail.person, photo_pending: true } })
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: t.markPending }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.pendingConfirm }))

    await waitFor(() => expect(screen.getByRole('heading', { name: t.pendingTitle })).toHaveFocus())
  })

  it('offers Actualizar datos when the session changed (122:3141) and loads it again', async () => {
    let detail: object = camilaDetail
    const fetchMock = openDetail({
      [DETAIL]: () => json(detail),
      [`POST ${DETAIL}/end-early`]: () => {
        detail = ended('checked_out')
        return apiError('check_out_session_not_active', 409)
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: t.endEarly }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.endEarlyConfirm }))
    await screen.findByRole('heading', { name: t.changedTitle })
    const before = callsTo(fetchMock, DETAIL).length

    fireEvent.click(screen.getByRole('button', { name: t.refresh }))

    await waitFor(() => expect(screen.queryByRole('heading', { name: t.changedTitle })).not.toBeInTheDocument())
    expect(callsTo(fetchMock, DETAIL).length).toBeGreaterThan(before)
  })

  it('goes back to the sessions from the error state, with the hint line (4228:1671)', async () => {
    openDetail({ [DETAIL]: () => apiError('server_error', 500) })

    expect(await screen.findByRole('heading', { name: t.errorTitle })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.backToSessions })).toHaveAttribute('href', '/staff')
    expect(screen.getByText(t.loadingHint)).toBeInTheDocument()
  })

  it('shows the skeleton bars and the hint line while it loads (4228:1557)', async () => {
    openDetail({ [DETAIL]: () => new Promise<Response>(() => {}) })

    expect(await screen.findByText(t.loadingTitle)).toBeInTheDocument()
    expect(screen.getByText(t.loadingHint)).toBeInTheDocument()
    expect(document.querySelectorAll('.sessions-skeleton span')).toHaveLength(3)
  })
})
