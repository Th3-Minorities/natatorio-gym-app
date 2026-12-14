import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_PATH, STAFF_STORE_SYNC_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, json, lorena } from '../team/fakeTeamApi'

// A-07 "Sincronización de la tienda" (Figma 4869:3446 and the modal 4864:4867, #25).

const t = es.storeSync
const SYNC = '/api/staff/store-sync'
const KEY = `ck_${'a'.repeat(40)}`
const SECRET = `cs_${'b'.repeat(40)}`

function status(changes: object = {}) {
  return {
    last_sync: {
      kind: 'scheduled',
      ran_at: '2026-11-05T12:30:00.000000Z',
      created: 18,
      updated: 42,
      revoked: 2,
      skipped: 3,
      skipped_orders: [
        { order_reference: '10842', reason: 'outside_terms' },
        { order_reference: '10843', reason: 'repeated_authorization_number' },
        { order_reference: '10844', reason: 'missing_buyer' },
      ],
    },
    key: { last7: 'a1b2c3d', saved_by: 'Lorena Ortiz', saved_at: '2026-11-01T12:00:00.000000Z' },
    last_error: null,
    ...changes,
  }
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_STORE_SYNC_PATH)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function openScreen(routes: Parameters<typeof fakeApi>[0] = {}, first: object = status()) {
  const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena), [SYNC]: () => json(first), ...routes })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
  return fetchMock
}

const strip = async () => (await screen.findByText(t.term)).closest('dl') as HTMLElement

describe('the store sync screen', () => {
  it('opens from "Sincronización de la tienda" in the menu and shows the values the API sends in one strip', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), '/api/staff/store-sync': () => json(status()), '/api/staff/sessions': () => json({ sessions: [] }) })
    render(<StaffApp />)
    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.adminItems.storeSync }))

    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe(STAFF_STORE_SYNC_PATH)
    const values = within(await strip())
    expect(values.getByText('3')).toBeInTheDocument()
    expect(values.getByText('5 nov 2026, 8:30 AM')).toBeInTheDocument()
    expect(values.getByText('Ago a dic 2026')).toBeInTheDocument()
    // Only the last 7 characters of the key ever reach the screen.
    expect(values.getByText('***a1b2c3d')).toBeInTheDocument()
  })

  it('"Sincronizar ahora" calls the API once and shows the new result', async () => {
    const fetchMock = await openScreen({
      [`POST ${SYNC}`]: () => json(status({ last_sync: { ...status().last_sync, kind: 'sync_now', ran_at: '2026-11-06T14:05:00.000000Z', skipped: 0, skipped_orders: [] } })),
    })

    fireEvent.click(await screen.findByRole('button', { name: t.syncNow }))

    expect(await screen.findByText('6 nov 2026, 10:05 AM')).toBeInTheDocument()
    expect(callsTo(fetchMock, SYNC).filter(([method]) => method === 'POST')).toHaveLength(1)
    // With nothing skipped "Omitidos" is a plain label, not a link that opens an empty list.
    expect(screen.queryByRole('button', { name: t.omitted })).not.toBeInTheDocument()
  })

  it('a store that does not answer shows the usual error text and keeps the values', async () => {
    await openScreen({ [`POST ${SYNC}`]: () => apiError('store_unreachable', 502) })

    fireEvent.click(await screen.findByRole('button', { name: t.syncNow }))

    expect(await screen.findByText(es.errors.store_unreachable)).toBeInTheDocument()
    expect(within(await strip()).getByText('5 nov 2026, 8:30 AM')).toBeInTheDocument()
  })

  it('"Omitidos" lists each skipped order with the drawn reason, and "Detalles" the counts of the last run', async () => {
    await openScreen()

    fireEvent.click(await screen.findByRole('button', { name: t.omitted }))
    const table = within(await screen.findByRole('table'))
    expect(table.getByText('#10842')).toBeInTheDocument()
    expect(table.getByText(t.reasons.outside_terms)).toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: t.details }))
    expect(await screen.findByText(t.detailsText(18, 42, 2))).toBeInTheDocument()
  })

  it('"Reemplazar" asks for the key, the secret and the password and sends them, then shows the new key ending', async () => {
    const fetchMock = await openScreen({
      [`PUT ${SYNC}/key`]: () => json(status({ key: { last7: 'f00ba12', saved_by: 'Lorena Ortiz', saved_at: '2026-11-06T12:00:00.000000Z' } })),
    })

    fireEvent.click(await screen.findByRole('button', { name: t.replace }))
    const dialog = within(await screen.findByRole('dialog', { name: t.replaceTitle }))
    fireEvent.click(dialog.getByRole('button', { name: t.save }))
    expect(await dialog.findAllByText(es.validation.required)).toHaveLength(3)
    expect(callsTo(fetchMock, `${SYNC}/key`)).toHaveLength(0)

    fireEvent.change(dialog.getByLabelText(t.consumerKey), { target: { value: KEY } })
    fireEvent.change(dialog.getByLabelText(t.consumerSecret), { target: { value: SECRET } })
    fireEvent.change(dialog.getByLabelText(t.password), { target: { value: 'my-password-15' } })
    fireEvent.click(dialog.getByRole('button', { name: t.save }))

    expect(await screen.findByText('***f00ba12')).toBeInTheDocument()
    expect(callsTo(fetchMock, `${SYNC}/key`)).toEqual([['PUT', { consumer_key: KEY, consumer_secret: SECRET, current_password: 'my-password-15' }]])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('a key the store refuses shows the error in the modal, which stays open with the old key on screen', async () => {
    await openScreen({ [`PUT ${SYNC}/key`]: () => apiError('store_key_rejected', 422) })

    fireEvent.click(await screen.findByRole('button', { name: t.replace }))
    const dialog = within(await screen.findByRole('dialog', { name: t.replaceTitle }))
    fireEvent.change(dialog.getByLabelText(t.consumerKey), { target: { value: KEY } })
    fireEvent.change(dialog.getByLabelText(t.consumerSecret), { target: { value: SECRET } })
    fireEvent.change(dialog.getByLabelText(t.password), { target: { value: 'my-password-15' } })
    fireEvent.click(dialog.getByRole('button', { name: t.save }))

    expect(await dialog.findByText(es.errors.store_key_rejected)).toBeInTheDocument()
    expect(await screen.findByText('***a1b2c3d')).toBeInTheDocument()
  })

  it('a wrong password marks the password field and nothing else', async () => {
    await openScreen({ [`PUT ${SYNC}/key`]: () => apiError('validation_failed', 422, { current_password: ['current_password'] }) })

    fireEvent.click(await screen.findByRole('button', { name: t.replace }))
    const dialog = within(await screen.findByRole('dialog', { name: t.replaceTitle }))
    fireEvent.change(dialog.getByLabelText(t.consumerKey), { target: { value: KEY } })
    fireEvent.change(dialog.getByLabelText(t.consumerSecret), { target: { value: SECRET } })
    fireEvent.change(dialog.getByLabelText(t.password), { target: { value: 'wrong-password' } })
    fireEvent.click(dialog.getByRole('button', { name: t.save }))

    await waitFor(() => expect(dialog.getByLabelText(t.password)).toBeInvalid())
    expect(dialog.getByLabelText(t.consumerKey)).not.toBeInvalid()
  })

  it('a Staff account at the address does not get the screen and has no menu entry: it goes to Sesiones activas', async () => {
    fakeApi({ '/api/staff/me': () => json({ ...lorena, role: 'staff' }), '/api/staff/sessions': () => json({ sessions: [] }) })
    render(<StaffApp />)

    expect(await screen.findByRole('heading', { level: 1, name: es.activeSessions.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/staff')
    expect(screen.queryByText(es.dashboard.adminItems.storeSync)).not.toBeInTheDocument()
  })
})
