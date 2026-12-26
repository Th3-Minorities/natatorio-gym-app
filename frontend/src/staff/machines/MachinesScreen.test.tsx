import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_MACHINES_PATH, STAFF_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, goOffline, json, lorena, offline } from '../team/fakeTeamApi'

// The machine guide on the dashboard (#201): Staff see the machines; the Administrator edits the list.

const t = es.machines
const mariel = { ...lorena, name: 'Mariel Vélez Soto', email: 'mariel@example.com', role: 'staff' }
const press = { id: '11111111-1111-4111-8111-111111111111', name: 'Machine Chest Press' }
const curl = { id: '22222222-2222-4222-8222-222222222222', name: 'Machine Biceps Curl' }
const row = { id: '33333333-3333-4333-8333-333333333333', name: 'Machine Seated Row' }
const bike = { id: '44444444-4444-4444-8444-444444444444', name: 'Stationary bike walk' }
const MACHINES = '/api/staff/machines'
const CATALOG = '/api/staff/machines/catalog'

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function openAt(routes: Record<string, (body: unknown) => Response>, account: object = lorena) {
  window.history.pushState(null, '', STAFF_MACHINES_PATH)
  const fetchMock = fakeApi({ '/api/staff/me': () => json(account), ...routes })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
  return fetchMock
}

function cards() {
  return within(screen.getByRole('list', { name: t.list })).getAllByRole('listitem')
}

describe('the machine guide on the dashboard', () => {
  it('opens from "Máquinas" in the menu, and Staff see each GIF and name with no edit button', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({
      '/api/staff/me': () => json(mariel),
      '/api/staff/sessions': () => json({ sessions: [], updated_at: '2026-12-11T14:00:00Z' }),
      '/api/staff/occupancy': () => json({ count: 0, capacity: null, updated_at: '2026-12-11T14:00:00Z' }),
      [MACHINES]: () => json({ machines: [press, curl] }),
    })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.generalItems.machines }))

    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe(STAFF_MACHINES_PATH)
    await screen.findByText('Machine Chest Press')
    expect(cards()).toHaveLength(2)
    const gif = cards()[0].querySelector('img')
    expect(gif).toHaveAttribute('src', `/api/staff/machines/${press.id}/gif`)
    expect(gif).toHaveAttribute('alt', '')
    // With reduced motion the browser takes the first frame instead, so the animation can be stopped (WCAG 2.2.2).
    const still = cards()[0].querySelector('source')
    expect(still).toHaveAttribute('media', '(prefers-reduced-motion: reduce)')
    expect(still).toHaveAttribute('srcset', `/api/staff/machines/${press.id}/still`)
    expect(screen.queryByRole('button', { name: t.edit })).not.toBeInTheDocument()
  })

  it('shows a dumbbell when a GIF does not load', async () => {
    await openAt({ [MACHINES]: () => json({ machines: [press] }) })
    const gif = (await screen.findByText('Machine Chest Press')).parentElement!.querySelector('img')!

    fireEvent.error(gif)

    expect(cards()[0].querySelector('img')).toBeNull()
    expect(cards()[0].querySelector('svg')).not.toBeNull()
  })

  it('says when there are no machines yet', async () => {
    await openAt({ [MACHINES]: () => json({ machines: [] }) }, mariel)

    expect(await screen.findByText(t.emptyTitle)).toBeInTheDocument()
  })

  it('offers to retry when the list does not load', async () => {
    let answer = () => apiError('server_error', 500)
    await openAt({ [MACHINES]: () => answer() })
    const retry = await screen.findByRole('button', { name: es.states.retry })
    answer = () => json({ machines: [press] })

    fireEvent.click(retry)

    expect(await screen.findByText('Machine Chest Press')).toBeInTheDocument()
  })

  it('says so when it is offline', async () => {
    await openAt({ [MACHINES]: offline })

    expect(await screen.findByText(es.states.offlineTitle)).toBeInTheDocument()
  })
})

describe('the Administrator edits the machines', () => {
  it('removes one and adds two from the set, then saves the list at once', async () => {
    const fetchMock = await openAt({
      [MACHINES]: () => json({ machines: [press, curl] }),
      [CATALOG]: () => json({ machines: [press, row, bike, curl] }),
      [`PUT ${MACHINES}`]: () => json({ machines: [curl, row, bike] }),
    })
    fireEvent.click(await screen.findByRole('button', { name: t.edit }))
    expect(screen.getByText(t.editHint)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: t.removeLabel('Machine Chest Press') }))
    expect(cards()).toHaveLength(1)
    await waitFor(() => expect(screen.getByRole('button', { name: t.removeLabel('Machine Biceps Curl') })).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: t.add }))
    const dialog = await screen.findByRole('dialog', { name: t.addTitle })
    // The machines already on the list are not offered; the removed one is.
    await within(dialog).findByText('Machine Seated Row')
    expect(within(dialog).queryByText('Machine Biceps Curl')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Machine Chest Press')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Machine Seated Row' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Stationary bike walk' }))
    expect(within(dialog).getByText(t.selected(2))).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.addSelected }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(cards().map((card) => card.textContent)).toEqual([
      expect.stringContaining('Machine Biceps Curl'),
      expect.stringContaining('Machine Seated Row'),
      expect.stringContaining('Stationary bike walk'),
    ])
    // Nothing is sent until "Guardar cambios".
    expect(callsTo(fetchMock, MACHINES).filter(([method]) => method === 'PUT')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.saved)).toBeInTheDocument()
    expect(callsTo(fetchMock, MACHINES).filter(([method]) => method === 'PUT')).toEqual([['PUT', { ids: [curl.id, row.id, bike.id] }]])
    expect(screen.queryByText(t.editHint)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.removeLabel('Machine Biceps Curl') })).not.toBeInTheDocument()
  })

  it('searches the set by name', async () => {
    await openAt({
      [MACHINES]: () => json({ machines: [] }),
      [CATALOG]: () => json({ machines: [row, bike] }),
    })
    fireEvent.click(await screen.findByRole('button', { name: t.edit }))
    fireEvent.click(screen.getByRole('button', { name: t.add }))
    const dialog = await screen.findByRole('dialog', { name: t.addTitle })
    await within(dialog).findByText('Machine Seated Row')

    fireEvent.change(within(dialog).getByRole('searchbox', { name: t.search }), { target: { value: 'BIKE' } })

    expect(within(dialog).queryByText('Machine Seated Row')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Stationary bike walk')).toBeInTheDocument()

    fireEvent.change(within(dialog).getByRole('searchbox', { name: t.search }), { target: { value: 'rowing' } })

    expect(within(dialog).getByText(t.searchEmpty)).toBeInTheDocument()
  })

  it('says when the set has nothing more to add', async () => {
    await openAt({
      [MACHINES]: () => json({ machines: [press] }),
      [CATALOG]: () => json({ machines: [press] }),
    })
    fireEvent.click(await screen.findByRole('button', { name: t.edit }))
    fireEvent.click(screen.getByRole('button', { name: t.add }))

    expect(await within(await screen.findByRole('dialog')).findByText(t.catalogEmpty)).toBeInTheDocument()
  })

  it('"Cancelar" puts the list back as it was and sends nothing', async () => {
    const fetchMock = await openAt({ [MACHINES]: () => json({ machines: [press, curl] }) })
    fireEvent.click(await screen.findByRole('button', { name: t.edit }))
    fireEvent.click(screen.getByRole('button', { name: t.removeLabel('Machine Chest Press') }))

    fireEvent.click(screen.getByRole('button', { name: t.cancel }))

    expect(cards()).toHaveLength(2)
    expect(screen.queryByText(t.editHint)).not.toBeInTheDocument()
    expect(callsTo(fetchMock, MACHINES).filter(([method]) => method === 'PUT')).toHaveLength(0)
    await waitFor(() => expect(screen.getByRole('button', { name: t.edit })).toHaveFocus())
  })

  it('keeps the edits and says why when saving fails', async () => {
    await openAt({
      [MACHINES]: () => json({ machines: [press, curl] }),
      [`PUT ${MACHINES}`]: () => apiError('server_error', 500),
    })
    fireEvent.click(await screen.findByRole('button', { name: t.edit }))
    fireEvent.click(screen.getByRole('button', { name: t.removeLabel('Machine Chest Press') }))

    fireEvent.click(screen.getByRole('button', { name: t.save }))

    expect(await screen.findByText(es.errors.server_error)).toBeInTheDocument()
    expect(screen.getByText(t.editHint)).toBeInTheDocument()
    expect(cards()).toHaveLength(1)
  })

  it('does not start editing while offline', async () => {
    await openAt({ [MACHINES]: () => json({ machines: [press] }) })
    goOffline()

    const edit = await screen.findByRole('button', { name: t.edit })
    expect(edit).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(edit)

    expect(screen.queryByText(t.editHint)).not.toBeInTheDocument()
  })
})
