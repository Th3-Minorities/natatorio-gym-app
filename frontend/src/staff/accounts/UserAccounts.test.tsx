import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { releaseState, STAFF_ACCOUNTS_PATH, STAFF_PATH, STAFF_RELEASE_PATH } from '../staffPath'
import { apiError, callsTo, fakeApi, goOffline, goOnline, json, lorena } from '../team/fakeTeamApi'

// A-08 "Cuentas" (Figma 107:1560, 107:1761, 107:1791, 107:1813, 107:1833, 107:1845, 107:1863, 107:1851, 107:1897,
// 107:1903) and A-09 "Liberar número" (108:1782, 108:1966), #27.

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

const SEARCH_PATH = '/api/staff/users/search'
const SEARCH = `POST ${SEARCH_PATH}`

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_ACCOUNTS_PATH)
})

afterEach(() => {
  goOnline()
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
    // S-01 opens with the menu; its own list has no fake answer and is not needed here.
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena) })
    render(<StaffApp />)
    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.adminItems.accounts }))
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe(STAFF_ACCOUNTS_PATH)
  })

  it('shows the account, its authorizations by term and why it cannot be deleted', async () => {
    const fetchMock = await find('Mariela', { [SEARCH]: () => json({ accounts: [mariela] }) })

    expect(await screen.findByRole('heading', { name: mariela.name })).toBeInTheDocument()
    expect(callsTo(fetchMock, SEARCH_PATH)).toEqual([['POST', { search: 'Mariela' }]])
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
    await find('Lidia Solís', { [SEARCH]: () => json({ accounts: [] }) })
    expect(await screen.findByText(t.noMatch('Lidia Solís'))).toBeInTheDocument()
    expect(screen.getByText(t.noMatchText)).toBeInTheDocument()
  })

  it('shows a name with markup as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>'
    await find('img', { [SEARCH]: () => json({ accounts: [{ ...javier, name }] }) })
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('revoking an authorization', () => {
  it('asks for a reason of 10 characters, then revokes and shows the row as revoked', async () => {
    const fetchMock = await find('Mariela', {
      [SEARCH]: () => json({ accounts: [mariela] }),
      'POST /api/staff/authorizations/11/revoke': () =>
        json({ account: { ...mariela, photo_pending: false, authorizations: [{ ...current, status: 'revoked' }, ended] } }),
    })
    fireEvent.click(await screen.findByRole('button', { name: `${t.revoke}, ${current.term}` }))
    const dialog = await screen.findByRole('dialog', { name: t.revokeTitle })

    const reason = within(dialog).getByLabelText(t.reason)
    fireEvent.change(reason, { target: { value: 'corto' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.revokeConfirm }))
    // The title stays; the short reason is the error under it (D3).
    expect(within(dialog).getByRole('heading', { name: t.revokeTitle })).toBeInTheDocument()
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t.shortTitle)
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
    await find('Mariela', { [SEARCH]: () => json({ accounts: [{ ...mariela, authorizations: [athlete] }] }) })

    await screen.findByRole('heading', { name: mariela.name })
    expect(screen.queryByRole('button', { name: `${t.revoke}, ${athlete.term}` })).toBeNull()
    expect(within(screen.getByRole('table')).getByText(t.noActions)).toBeInTheDocument()
  })
})

describe('deleting an account', () => {
  it('needs the confirmation, then deletes and removes the account from the results', async () => {
    const fetchMock = await find('Javier', {
      [SEARCH]: () => json({ accounts: [javier] }),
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
      [SEARCH]: () => json({ accounts: [javier] }),
      'DELETE /api/staff/users/6': () => apiError('user_authorization_active', 409),
    })
    fireEvent.click(await screen.findByRole('button', { name: `${t.deleteAccount}, ${javier.name}` }))
    const dialog = await screen.findByRole('dialog', { name: t.deleteTitle })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: t.confirmCheck }))
    fireEvent.click(within(dialog).getByRole('button', { name: t.deleteAccount }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t.blockedTitle)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t.blockedText)
    expect(within(dialog).getByRole('heading', { name: t.deleteTitle })).toBeInTheDocument()
  })
})

describe('giving access by hand', () => {
  const terms = [
    { id: 3, name: 'Enero - mayo 2027', starts_on: '2027-01-11', ends_on: '2027-05-21', status: 'upcoming' },
    { id: 2, name: 'Agosto - diciembre 2026', starts_on: '2026-08-10', ends_on: '2026-12-18', status: 'active' },
    { id: 1, name: 'Enero - mayo 2026', starts_on: '2026-01-12', ends_on: '2026-05-22', status: 'past' },
  ]
  const reason = 'Acceso aprobado por el departamento.'

  async function openGrant(routes: Parameters<typeof fakeApi>[0]) {
    const fetchMock = await find('Javier', {
      [SEARCH]: () => json({ accounts: [javier] }),
      '/api/staff/terms': () => json({ terms }),
      ...routes,
    })
    await screen.findByRole('heading', { name: javier.name })
    fireEvent.click(screen.getByRole('button', { name: `${t.grant}, ${javier.name}` }))
    const dialog = await screen.findByRole('dialog', { name: t.grant })
    await within(dialog).findByRole('option', { name: 'Agosto - diciembre 2026' })
    return { fetchMock, dialog }
  }

  it('offers the button in each account found, for that account', async () => {
    await find('Torres', {
      [SEARCH]: () => json({ accounts: [mariela, javier] }),
      '/api/staff/terms': () => json({ terms }),
    })
    await screen.findByRole('heading', { name: javier.name })
    expect(screen.getByRole('button', { name: `${t.grant}, ${mariela.name}` })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: `${t.grant}, ${javier.name}` }))
    const dialog = await screen.findByRole('dialog', { name: t.grant })
    expect(within(dialog).getByText(javier.name)).toBeInTheDocument()
  })

  it('offers only terms that have not ended, needs student or employee and a reason, then shows the photo is required', async () => {
    const manual = { id: 12, term: 'Enero - mayo 2027', ends_on: '2027-05-21', origin: 'manual', status: 'active', revocable: true, number: null }
    const { fetchMock, dialog } = await openGrant({
      'POST /api/staff/users/6/authorizations': () => json({ account: { ...javier, authorizations: [manual, ended] } }, 201),
    })

    const term = within(dialog).getByLabelText(t.grantTerm)
    expect(within(term).getAllByRole('option').map((option) => option.textContent)).toEqual(['Agosto - diciembre 2026', 'Enero - mayo 2027'])
    fireEvent.change(term, { target: { value: '3' } })
    const give = within(dialog).getByRole('button', { name: t.grant })
    expect(give).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(dialog).getByRole('radio', { name: t.memberGroup.employee }))
    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'corto' } })
    fireEvent.click(give)
    expect(within(dialog).getByText(t.shortText(5))).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: reason } })
    fireEvent.click(give)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(callsTo(fetchMock, '/api/staff/users/6/authorizations')).toEqual([
      ['POST', { academic_term_id: 3, member_group: 'employee', reason }],
    ])
    expect(screen.getByRole('heading', { name: t.grantedTitle })).toBeInTheDocument()
    expect(screen.getByText(t.grantedLead(javier.name))).toBeInTheDocument()
    expect(screen.getByText(t.photoRequired)).toBeInTheDocument()
  })

  it('says when the term ended meanwhile, and Cambiar término goes back to the form', async () => {
    const { dialog } = await openGrant({
      'POST /api/staff/users/6/authorizations': () => apiError('term_ended', 409),
    })
    fireEvent.click(within(dialog).getByRole('radio', { name: t.memberGroup.student }))
    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: reason } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.grant }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t.endedTitle)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t.endedText('Agosto - diciembre 2026', '18 dic 2026'))
    expect(within(dialog).getByRole('heading', { name: t.grant })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t.changeTerm }))
    expect(await screen.findByLabelText(t.grantTerm)).toBeInTheDocument()
  })

  it('says when the account already has access in that term', async () => {
    const { dialog } = await openGrant({
      'POST /api/staff/users/6/authorizations': () => apiError('grant_authorization_active', 409),
    })
    fireEvent.click(within(dialog).getByRole('radio', { name: t.memberGroup.student }))
    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: reason } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.grant }))

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent(t.activeTitle)
    expect(alert).toHaveTextContent(t.activeLead('Agosto - diciembre 2026'))
    expect(alert).toHaveTextContent(t.activeText)
  })
})

describe('releasing a number (A-09)', () => {
  const r = es.releaseNumber
  const claim = {
    id: 11,
    number: 'AX7K2P',
    term: 'Agosto - diciembre 2026',
    name: 'Alba Serrano Méndez',
    email: 'alba.serrano@uprm.example.edu',
    claimed_at: '2026-11-04T14:42:00Z',
    releasable: true,
  }
  const lookup = 'POST /api/staff/claims/lookup'

  it('opens from Liberar número on the row with the number found, and releases it', async () => {
    const fetchMock = await find('Mariela', {
      [SEARCH]: () => json({ accounts: [{ ...mariela, authorizations: [{ ...current, number: 'AX7K2P' }, ended] }] }),
      [lookup]: () => json({ claim }),
      'DELETE /api/staff/authorizations/11': () => json(null, 204),
    })
    const link = await screen.findByRole('link', { name: `${t.release}, ${current.term}` })
    expect(link).toHaveAttribute('href', STAFF_RELEASE_PATH)
    fireEvent.click(link)

    expect(await screen.findByRole('heading', { level: 1, name: r.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe(STAFF_RELEASE_PATH)
    // The number is in neither the address nor the lookup's address: it travels in the body.
    expect(window.location.search).toBe('')
    expect(callsTo(fetchMock, '/api/staff/claims/lookup')).toEqual([['POST', { number: 'AX7K2P' }]])
    expect(fetchMock.mock.calls.some(([path]) => String(path).includes('AX7K2P'))).toBe(false)
    expect(await screen.findByRole('heading', { name: r.claimedTitle })).toBeInTheDocument()
    expect(screen.getByLabelText(r.number)).toHaveValue('AX7K2P')
    expect(screen.getByText(r.account(claim.name))).toBeInTheDocument()
    expect(screen.getByText(r.email(claim.email), { exact: false })).toBeInTheDocument()
    expect(screen.getByText(r.claimedAt('4 nov 2026, 10:42 AM'), { exact: false })).toBeInTheDocument()
    expect(screen.getByText(r.freeText('AX7K2P'))).toBeInTheDocument()

    // Liberar autorización only opens the confirmation: nothing is deleted yet.
    fireEvent.click(screen.getByRole('button', { name: r.confirm }))
    const dialog = await screen.findByRole('dialog', { name: r.confirmTitle })
    expect(callsTo(fetchMock, '/api/staff/authorizations/11')).toEqual([])
    expect(within(dialog).getByText(r.confirmWho(claim.number, claim.name), { exact: false })).toBeInTheDocument()
    expect(within(dialog).getByText(claim.email, { exact: false })).toBeInTheDocument()
    expect(within(dialog).getByText(r.claimedAt('4 nov 2026, 10:42 AM'), { exact: false })).toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: r.confirmKeeps })).toBeInTheDocument()
    expect(within(dialog).getByText(r.confirmText)).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: r.confirmButton }))
    // The toast says the title only; the term and what the release did stay in a card on the page (team, 2026-12-13).
    const toast = document.querySelector('.toast-region') as HTMLElement
    await waitFor(() => expect(toast).toHaveTextContent(r.releasedTitle))
    expect(toast).not.toHaveTextContent(r.releasedLead('AX7K2P'))
    expect(callsTo(fetchMock, '/api/staff/authorizations/11')).toEqual([['DELETE', undefined]])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('heading', { name: r.claimedTitle })).toBeNull()
    const card = screen.getByText(r.releasedLead('AX7K2P')).closest('section') as HTMLElement
    expect(card).not.toBeNull()
    expect(within(card).getByText(r.releasedText(claim.name))).toBeInTheDocument()
    await waitFor(() => expect(card).toHaveFocus())
    // Focus moves to the card, so it is not also a live region that would read it twice.
    expect(card.closest('[role="status"]')).toBeNull()

    // Buscar otro número starts over with the cursor in an empty box.
    fireEvent.click(within(card).getByRole('button', { name: r.findAnother }))
    expect(screen.queryByText(r.releasedLead('AX7K2P'))).toBeNull()
    expect(screen.getByLabelText(r.number)).toHaveValue('')
    await waitFor(() => expect(screen.getByLabelText(r.number)).toHaveFocus())
  })

  it('closes the confirmation with Cancelar or Esc and deletes nothing', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim }) })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('button', { name: r.confirm }))
    let dialog = await screen.findByRole('dialog', { name: r.confirmTitle })
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent)).toEqual([r.confirmButton, r.cancel])
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: r.claimedTitle })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: r.confirm }))
    dialog = await screen.findByRole('dialog', { name: r.confirmTitle })
    fireEvent.click(within(dialog).getByRole('button', { name: r.cancel }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(callsTo(fetchMock, '/api/staff/authorizations/11')).toEqual([])
  })

  it('opens Confirmar liberación with Cancelar focused, since the other button releases the number', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim }) })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('button', { name: r.confirm }))
    const dialog = await screen.findByRole('dialog', { name: r.confirmTitle })

    expect(within(dialog).getByRole('button', { name: r.cancel })).toHaveFocus()
  })

  it('says why Liberar autorización is off when the connection drops with the result on screen, and stops when it returns', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim }) })
    render(<StaffApp />)
    await screen.findByRole('button', { name: r.confirm })
    expect(screen.queryByText(es.states.offlineLead)).toBeNull()

    act(() => goOffline())

    const notice = (await screen.findByText(es.states.offlineLead)).closest('section') as HTMLElement
    expect(notice).toHaveAttribute('role', 'status')
    expect(within(notice).getByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()

    act(() => goOnline())

    await waitFor(() => expect(screen.queryByText(es.states.offlineLead)).toBeNull())
  })

  it('says it in Confirmar liberación when the connection drops while it is open, and stops when it returns', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim }) })
    render(<StaffApp />)
    fireEvent.click(await screen.findByRole('button', { name: r.confirm }))
    const dialog = await screen.findByRole('dialog', { name: r.confirmTitle })
    expect(within(dialog).queryByRole('alert')).toBeNull()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)
    expect(within(dialog).getByRole('button', { name: r.confirmButton })).toHaveAttribute('aria-disabled', 'true')

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull())
  })

  it('shows no offline notice for a revoked or expired claim, which has no release button', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim: { ...claim, releasable: false } }) })
    render(<StaffApp />)
    await screen.findByRole('heading', { name: r.claimedTitle })
    expect(screen.queryByRole('button', { name: r.confirm })).toBeNull()

    act(() => goOffline())

    await waitFor(() => expect(screen.getByRole('heading', { name: r.claimedTitle })).toBeInTheDocument())
    expect(screen.queryByText(es.states.offlineLead)).toBeNull()
  })

  it('keeps Liberar autorización disabled with no connection and opens no dialog', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim }) })
    render(<StaffApp />)
    const button = await screen.findByRole('button', { name: r.confirm })

    act(() => goOffline())
    fireEvent.click(button)

    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the confirmation open with the problem when the release fails', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({
      '/api/staff/me': () => json(lorena),
      [lookup]: () => json({ claim }),
      'DELETE /api/staff/authorizations/11': () => apiError('server_error', 500),
    })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('button', { name: r.confirm }))
    const dialog = await screen.findByRole('dialog', { name: r.confirmTitle })
    fireEvent.click(within(dialog).getByRole('button', { name: r.confirmButton }))

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: r.releasedTitle })).toBeNull()
  })

  it('shows a revoked or expired claim with no release', async () => {
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim: { ...claim, releasable: false } }) })
    render(<StaffApp />)

    expect(await screen.findByRole('heading', { name: r.claimedTitle })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: r.confirm })).toBeNull()
    expect(screen.queryByText(r.keepsTitle)).toBeNull()
  })

  it('says when a number is not claimed, and Buscar otro número starts over', async () => {
    window.history.pushState(null, '', STAFF_RELEASE_PATH)
    const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => apiError('number_not_claimed', 404) })
    render(<StaffApp />)
    fireEvent.change(await screen.findByLabelText(r.number), { target: { value: 'Q8N4R2' } })
    fireEvent.click(screen.getByRole('button', { name: r.find }))

    expect(await screen.findByRole('heading', { name: r.unclaimedTitle })).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/claims/lookup')).toEqual([['POST', { number: 'Q8N4R2' }]])
    expect(window.location.search).toBe('')
    expect(screen.getByText(r.unclaimedText)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: r.findAnother }))
    expect(screen.getByLabelText(r.number)).toHaveValue('')
    expect(screen.queryByRole('heading', { name: r.unclaimedTitle })).toBeNull()
  })

  it('shows a name with markup as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>'
    window.history.pushState(releaseState('AX7K2P'), '', STAFF_RELEASE_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [lookup]: () => json({ claim: { ...claim, name } }) })
    render(<StaffApp />)

    expect(await screen.findByText(r.account(name))).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('losing the connection with an access dialog open', () => {
  const terms = [{ id: 2, name: 'Agosto - diciembre 2026', starts_on: '2026-08-10', ends_on: '2026-12-18', status: 'active' }]
  const routes = { [SEARCH]: () => json({ accounts: [javier, mariela] }), '/api/staff/terms': () => json({ terms }) }

  it.each([
    ['giving access', `${t.grant}, ${javier.name}`, t.grant, javier.name],
    ['revoking', `${t.revoke}, ${current.term}`, t.revokeTitle, mariela.name],
    ['deleting', `${t.deleteAccount}, ${javier.name}`, t.deleteTitle, javier.name],
  ])('says so when %s, and stops when the connection returns', async (_name, opener, title, who) => {
    await find('a', routes)
    await screen.findByRole('heading', { name: who })
    fireEvent.click(screen.getByRole('button', { name: opener }))
    const dialog = await screen.findByRole('dialog', { name: title })
    expect(within(dialog).queryByRole('alert')).toBeNull()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull())
  })
})
