import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_PATH, STAFF_STORE_SYNC_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, goOffline, goOnline, json, lorena } from '../team/fakeTeamApi'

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
    memberships: {
      active: 2,
      revoked: 1,
      rows: [
        { authorization_id: 11, name: 'Mariela Torres Rivera', authorization_number: 'AX7K2P', order_reference: '10791', status: 'active', refunded: false, revoked_at: null },
        { authorization_id: 12, name: 'Luis Méndez', authorization_number: 'N4K8WQ', order_reference: '10798', status: 'active', refunded: false, revoked_at: null },
        { authorization_id: 13, name: 'Valeria Ortiz Díaz', authorization_number: 'B3N8R1', order_reference: '10804', status: 'revoked', refunded: false, revoked_at: '2026-11-04T15:00:00.000000Z' },
      ],
    },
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
    expect(values.getByText(t.active).closest('div')).toHaveTextContent('2')
    expect(values.getByText(t.revoked).closest('div')).toHaveTextContent('1')
    expect(values.getByText('3')).toBeInTheDocument()
    expect(values.getByText('5 nov 2026, 8:30 AM')).toBeInTheDocument()
    expect(values.getByText('Ago a dic 2026')).toBeInTheDocument()
    // Only the last 7 characters of the key ever reach the screen.
    expect(values.getByText('***a1b2c3d')).toBeInTheDocument()
  })

  it('with no last sync the label shows no separator and no "Detalles", and with one it separates them with a dot', async () => {
    await openScreen({}, status({ last_sync: null }))
    const label = (await screen.findByText(new RegExp(`^${t.lastSync}`))).closest('dt') as HTMLElement
    expect(label).toHaveTextContent(/^Última sincronización$/)
    expect(within(label).queryByRole('button', { name: t.details })).not.toBeInTheDocument()
    cleanup()
    await openScreen()
    expect((await screen.findByText(new RegExp(`^${t.lastSync}`))).closest('dt')).toHaveTextContent(/^Última sincronización · Detalles$/)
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
    const table = within(await screen.findByRole('region', { name: t.skippedTitle }))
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

  it('lists the term\'s memberships with a chip each and "Marcar reembolso" only on the active ones', async () => {
    await openScreen()

    const table = within(await screen.findByRole('region', { name: t.membershipsTitle }))
    expect(table.getAllByRole('row')).toHaveLength(4)
    expect(table.getByText('AX7K2P')).toBeInTheDocument()
    expect(table.getByText('#10798')).toBeInTheDocument()
    expect(table.getByText(t.chips.revoked)).toBeInTheDocument()
    expect(table.getAllByRole('button', { name: new RegExp(t.markRefund) })).toHaveLength(2)
    expect(screen.getByText(t.noRefunds)).toBeInTheDocument()
  })

  it('"Marcar reembolso" asks to confirm, sends the reason with the refund flag and shows the row under "Reembolsos registrados"', async () => {
    const after = status()
    after.memberships = {
      active: 1,
      revoked: 2,
      rows: after.memberships.rows.map((row) => (row.authorization_id === 11 ? { ...row, status: 'revoked' as const, refunded: true, revoked_at: '2026-11-06T14:05:00.000000Z' } : row)),
    }
    let revoked = false
    const fetchMock = await openScreen({
      [SYNC]: () => json(revoked ? after : status()),
      'POST /api/staff/authorizations/11/revoke': () => {
        revoked = true
        return json({ account: {} })
      },
    })

    fireEvent.click(await screen.findByRole('button', { name: `${t.markRefund}, #10791 Mariela Torres Rivera` }))
    const dialog = within(await screen.findByRole('dialog', { name: t.refundTitle }))
    expect(dialog.getByText(t.refundText('10791', 'Mariela Torres Rivera'))).toBeInTheDocument()
    expect(dialog.getByLabelText(t.refundReason)).toHaveValue(t.refundReasonValue)

    fireEvent.change(dialog.getByLabelText(t.refundReason), { target: { value: 'corto' } })
    fireEvent.click(dialog.getByRole('button', { name: t.refundConfirm }))
    expect(await dialog.findByText(es.validation.min)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/authorizations/11/revoke')).toHaveLength(0)

    fireEvent.change(dialog.getByLabelText(t.refundReason), { target: { value: t.refundReasonValue } })
    fireEvent.click(dialog.getByRole('button', { name: t.refundConfirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(callsTo(fetchMock, '/api/staff/authorizations/11/revoke')).toEqual([['POST', { reason: t.refundReasonValue, refund: true }]])
    const refunds = within(await screen.findByRole('region', { name: t.refundsTitle }))
    expect(refunds.getByText('#10791')).toBeInTheDocument()
    expect(screen.queryByText(t.noRefunds)).not.toBeInTheDocument()
    expect(within(await strip()).getByText(t.revoked).closest('div')).toHaveTextContent('2')
  })

  it('a refusal from the server shows the usual error in the modal and reloads the rows behind it', async () => {
    const fetchMock = await openScreen({ 'POST /api/staff/authorizations/11/revoke': () => apiError('conflict', 409) })

    fireEvent.click(await screen.findByRole('button', { name: `${t.markRefund}, #10791 Mariela Torres Rivera` }))
    const dialog = within(await screen.findByRole('dialog', { name: t.refundTitle }))
    fireEvent.click(dialog.getByRole('button', { name: t.refundConfirm }))

    expect(await dialog.findByText(es.errors.conflict)).toBeInTheDocument()
    await waitFor(() => expect(callsTo(fetchMock, SYNC).filter(([method]) => method === 'GET').length).toBeGreaterThan(1))
  })

  it('a Staff account at the address does not get the screen and has no menu entry: it goes to Sesiones activas', async () => {
    fakeApi({ '/api/staff/me': () => json({ ...lorena, role: 'staff' }), '/api/staff/sessions': () => json({ sessions: [] }) })
    render(<StaffApp />)

    expect(await screen.findByRole('heading', { level: 1, name: es.activeSessions.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/staff')
    expect(screen.queryByText(es.dashboard.adminItems.storeSync)).not.toBeInTheDocument()
  })
})

describe('losing the connection with a dialog open', () => {
  it.each([
    ['the key', t.replace, t.replaceTitle],
    ['the refund', `${t.markRefund}, #10791 Mariela Torres Rivera`, t.refundTitle],
  ])('says so in the dialog for %s, and stops when the connection returns', async (_name, opener, title) => {
    await openScreen()
    fireEvent.click(await screen.findByRole('button', { name: opener }))
    const dialog = within(await screen.findByRole('dialog', { name: title }))
    expect(dialog.queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await dialog.findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(dialog.queryByRole('alert')).not.toBeInTheDocument())
  })
})
