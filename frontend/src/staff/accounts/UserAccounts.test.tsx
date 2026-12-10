import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_ACCOUNTS_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, json, lorena } from '../team/fakeTeamApi'

// A-08 "Cuentas" (Figma 107:1560, 107:1791, 107:1813, 107:1863, 107:1851, 107:1897, #27).

const t = es.userAccounts
const current = { id: 11, term: 'Agosto - diciembre 2026', ends_on: '2026-12-18', origin: 'student', status: 'active', revocable: true }
const ended = { id: 10, term: 'Enero - mayo 2026', ends_on: '2026-05-22', origin: 'manual', status: 'expired', revocable: false }
const mariela = {
  id: 5,
  name: 'Mariela Torres Rivera',
  email: 'mariela.torres@example.edu',
  photo_pending: true,
  authorizations: [current, ended],
}
const javier = { id: 6, name: 'Javier Colón Vega', email: 'javier.colon@example.edu', photo_pending: false, authorizations: [ended] }

const search = (text: string) => `/api/staff/users?${new URLSearchParams({ search: text })}`

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_ACCOUNTS_PATH)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

async function find(text: string, routes: Parameters<typeof fakeApi>[0]) {
  const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena), ...routes })
  render(<StaffApp />)
  fireEvent.change(await screen.findByLabelText(t.search), { target: { value: text } })
  return fetchMock
}

describe('A-08 accounts', () => {
  it('opens from the Administrator menu', async () => {
    // An address with no screen yet, so nothing but the session loads.
    window.history.pushState(null, '', '/staff/nada')
    fakeApi({ '/api/staff/me': () => json(lorena) })
    render(<StaffApp />)
    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.adminItems.accounts }))
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe(STAFF_ACCOUNTS_PATH)
  })

  it('shows the account, its authorizations by term and why it cannot be deleted', async () => {
    await find('Mariela', { [search('Mariela')]: () => json({ accounts: [mariela] }) })

    expect(await screen.findByRole('heading', { name: mariela.name })).toBeInTheDocument()
    expect(screen.getByText(mariela.email)).toBeInTheDocument()
    expect(screen.getByText(t.photoPending)).toBeInTheDocument()
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(within(rows[1]).getByText(t.origin.student)).toBeInTheDocument()
    expect(within(rows[1]).getByText(t.status.active)).toBeInTheDocument()
    expect(within(rows[1]).getByText('18 dic 2026')).toBeInTheDocument()
    expect(within(rows[2]).getByText(t.status.expired)).toBeInTheDocument()
    expect(within(rows[2]).getByText(t.noActions)).toBeInTheDocument()
    expect(screen.getByRole('table')).toHaveAccessibleName(t.authorizationsTitle)
    const remove = screen.getByRole('button', { name: `${t.deleteAccount}, ${mariela.name}` })
    expect(remove).toHaveAttribute('aria-disabled', 'true')
    expect(remove).toHaveAccessibleDescription(t.deleteBlockedText)
  })

  it('says when nothing matches', async () => {
    await find('Lidia Solís', { [search('Lidia Solís')]: () => json({ accounts: [] }) })
    expect(await screen.findByText(t.noMatch('Lidia Solís'))).toBeInTheDocument()
    expect(screen.getByText(t.noMatchText)).toBeInTheDocument()
  })

  it('shows a name with markup as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>'
    await find('img', { [search('img')]: () => json({ accounts: [{ ...javier, name }] }) })
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('revoking an authorization', () => {
  it('asks for a reason of 10 characters, then revokes and shows the row as revoked', async () => {
    const fetchMock = await find('Mariela', {
      [search('Mariela')]: () => json({ accounts: [mariela] }),
      'POST /api/staff/authorizations/11/revoke': () =>
        json({ account: { ...mariela, photo_pending: false, authorizations: [{ ...current, status: 'revoked' }, ended] } }),
    })
    fireEvent.click(await screen.findByRole('button', { name: `${t.revoke}, ${current.term}` }))
    const dialog = await screen.findByRole('dialog', { name: t.revokeTitle })

    const reason = within(dialog).getByLabelText(t.reason)
    fireEvent.change(reason, { target: { value: 'corto' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.revokeConfirm }))
    expect(within(dialog).getByRole('heading', { name: t.shortTitle })).toBeInTheDocument()
    expect(within(dialog).getByText(t.shortText(5))).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/authorizations/11/revoke')).toEqual([])

    fireEvent.change(reason, { target: { value: 'Membresía reembolsada en UPR Payment Gateway.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.revokeConfirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(callsTo(fetchMock, '/api/staff/authorizations/11/revoke')).toEqual([
      ['POST', { reason: 'Membresía reembolsada en UPR Payment Gateway.' }],
    ])
    expect(screen.getByText(t.status.revoked)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `${t.deleteAccount}, ${mariela.name}` })).not.toHaveAttribute('aria-disabled')
  })
})

describe('an athlete authorization', () => {
  it('shows no revoke button, as the roster removes athletes', async () => {
    const athlete = { ...current, origin: 'athlete', revocable: false }
    await find('Mariela', { [search('Mariela')]: () => json({ accounts: [{ ...mariela, authorizations: [athlete] }] }) })

    await screen.findByRole('heading', { name: mariela.name })
    expect(screen.queryByRole('button', { name: `${t.revoke}, ${athlete.term}` })).toBeNull()
    expect(within(screen.getByRole('table')).getByText(t.noActions)).toBeInTheDocument()
  })
})

describe('deleting an account', () => {
  it('needs the confirmation, then deletes and removes the account from the results', async () => {
    const fetchMock = await find('Javier', {
      [search('Javier')]: () => json({ accounts: [javier] }),
      'DELETE /api/staff/users/6': () => json(null, 204),
    })
    fireEvent.click(await screen.findByRole('button', { name: `${t.deleteAccount}, ${javier.name}` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTitle })
    expect(within(dialog).getByText(t.confirmRequested, { exact: false })).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: t.deleteAccount }))
    expect(callsTo(fetchMock, '/api/staff/users/6')).toEqual([])

    fireEvent.click(within(dialog).getByRole('checkbox', { name: t.confirmCheck }))
    fireEvent.click(within(dialog).getByRole('button', { name: t.deleteAccount }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(callsTo(fetchMock, '/api/staff/users/6')).toEqual([['DELETE', undefined]])
    expect(screen.queryByRole('heading', { name: javier.name })).toBeNull()
  })

  it('shows the blocked notice when the account got an active authorization meanwhile', async () => {
    await find('Javier', {
      [search('Javier')]: () => json({ accounts: [javier] }),
      'DELETE /api/staff/users/6': () => apiError('user_authorization_active', 409),
    })
    fireEvent.click(await screen.findByRole('button', { name: `${t.deleteAccount}, ${javier.name}` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTitle })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: t.confirmCheck }))
    fireEvent.click(within(dialog).getByRole('button', { name: t.deleteAccount }))

    expect(await screen.findByRole('heading', { name: t.blockedTitle })).toBeInTheDocument()
    expect(screen.getByText(t.blockedText)).toBeInTheDocument()
  })
})
