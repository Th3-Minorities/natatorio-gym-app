import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_AUDIT_PATH, STAFF_PATH } from '../staffPath'
import { fakeApi, goOffline, goOnline, json, lorena, offline } from '../team/fakeTeamApi'

// A-13 "Registro de auditoría" (Figma 115:2088 and the states in section 170:2222, #69).

const t = es.auditLog
const LOG = '/api/staff/audit-log'
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0'

const lookupAlert = {
  id: 4, occurred_at: '2026-11-05T14:12:00.000000Z', account: null, action: 'registration_lookup_slow_mode', subject: null,
  ip_address: null, user_agent: null, before_values: null, after_values: { failure_count: 50 }, reason: null,
}
const edit = {
  id: 3, occurred_at: '2026-11-05T13:42:00.000000Z', account: { name: 'Lorena Ortiz', email: 'lorena.ortiz@example.edu' },
  action: 'roster.update', subject: { name: 'Mariela Torres Rivera', student_number: '802287614' }, ip_address: '192.0.2.24',
  user_agent: CHROME, before_values: { sport: 'Baloncesto femenino' }, after_values: { sport: 'Voleibol femenino' }, reason: null,
}
const signIn = {
  id: 2, occurred_at: '2026-11-03T12:05:00.000000Z', account: { name: 'Lorena Ortiz', email: 'lorena.ortiz@example.edu' },
  action: 'staff.sign_in', subject: { name: 'Lorena Ortiz', email: 'lorena.ortiz@example.edu' }, ip_address: '198.51.100.18',
  user_agent: FIREFOX, before_values: null, after_values: null, reason: null,
}

function page(changes: object = {}) {
  return {
    total: 3,
    entries: [lookupAlert, edit, signIn],
    accounts: [{ id: 1, name: 'Lorena Ortiz' }],
    actions: ['registration_lookup_slow_mode', 'roster.update', 'staff.sign_in'],
    ...changes,
  }
}

let saved: string[] = []

beforeEach(() => {
  window.history.pushState(null, '', STAFF_AUDIT_PATH)
  saved = []
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:audit'), revokeObjectURL: vi.fn() }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download)
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  goOnline()
  window.history.pushState(null, '', '/')
})

async function openScreen(routes: Parameters<typeof fakeApi>[0] = {}) {
  const fetchMock = fakeApi({ '/api/staff/me': () => json(lorena), [LOG]: () => json(page()), ...routes })
  render(<StaffApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
  return fetchMock
}

describe('the audit log screen', () => {
  it('opens from "Registro de auditoría" in the menu', async () => {
    window.history.pushState(null, '', STAFF_PATH)
    fakeApi({ '/api/staff/me': () => json(lorena), [LOG]: () => json(page()) })
    render(<StaffApp />)

    fireEvent.click(await screen.findByRole('link', { name: es.dashboard.adminItems.auditLog }))

    expect(window.location.pathname).toBe(STAFF_AUDIT_PATH)
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
  })

  it('a Staff account at the address does not get the screen: it goes to Sesiones activas', async () => {
    fakeApi({ '/api/staff/me': () => json({ ...lorena, role: 'staff' }) })
    render(<StaffApp />)

    expect(await screen.findByRole('heading', { level: 1, name: es.activeSessions.title })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/staff')
    expect(screen.queryByRole('heading', { level: 1, name: t.title })).not.toBeInTheDocument()
    expect(screen.queryByText(es.dashboard.adminItems.auditLog)).not.toBeInTheDocument()
  })

  it('lists each entry newest first with when, what and to whom, and leaves who and where to the detail', async () => {
    await openScreen()

    expect(await screen.findByText(t.count(3))).toBeInTheDocument()
    const table = screen.getByRole('table', { name: t.title })
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([t.columns.date, t.columns.action, t.columns.subject])
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(4)
    expect(within(rows[1]).getByText('05 nov · 10:12 AM')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Alerta de búsqueda')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Editar atleta')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Mariela Torres Rivera')).toBeInTheDocument()
    // Every action the app records has a readable name.
    expect(within(rows[3]).getByText('Inicio de sesión')).toBeInTheDocument()
    expect(within(table).queryByText('192.0.2.24')).not.toBeInTheDocument()
    expect(within(table).queryByText(t.system)).not.toBeInTheDocument()
  })

  it('selects the newest entry first, a system one with no person', async () => {
    await openScreen()
    await screen.findByText(t.count(3))

    const detail = screen.getByRole('region', { name: t.detailTitle })
    expect(within(detail).getByText(t.doneBy).nextSibling).toHaveTextContent(t.system)
    expect(within(detail).queryByText(t.person)).not.toBeInTheDocument()
    expect(within(detail).getByText(t.where(t.notApplicable, t.systemService, t.notApplicable))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '05 nov · 10:12 AM' })).toHaveAttribute('aria-current', 'true')
  })

  it('shows the selected entry with its values before and after', async () => {
    await openScreen()

    fireEvent.click(await screen.findByRole('button', { name: '05 nov · 9:42 AM' }))

    const detail = screen.getByRole('region', { name: t.detailTitle })
    const value = (label: string) => within(detail).getByText(label).parentElement
    expect(value(t.action)).toHaveTextContent('Editar atleta')
    expect(value(t.person)).toHaveTextContent('Mariela Torres Rivera' + t.studentNumber('802287614'))
    expect(value(t.doneBy)).toHaveTextContent('Lorena Ortizlorena.ortiz@example.edu')
    expect(value(t.when)).toHaveTextContent('5 nov 2026, 9:42 AM')
    expect(within(detail).getByText('Deporte')).toBeInTheDocument()
    expect(within(detail).getByText('Baloncesto femenino').tagName).toBe('DEL')
    expect(within(detail).getByText('Voleibol femenino').tagName).toBe('INS')
    // Screen readers do not announce del and ins, so each value carries a hidden "Antes" or "Después".
    expect(within(detail).getByText('Baloncesto femenino')).toHaveTextContent(`${t.before}: Baloncesto femenino`)
    expect(within(detail).getByText('Voleibol femenino')).toHaveTextContent(`${t.after}: Voleibol femenino`)
    expect(within(detail).getByText('Dirección IP: 192.0.2.24 · Dispositivo: Windows · Navegador: Chrome 130')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '05 nov · 9:42 AM' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: '05 nov · 10:12 AM' })).not.toHaveAttribute('aria-current')
  })

  it('shows no change box for an entry without changes', async () => {
    await openScreen()

    fireEvent.click(await screen.findByRole('button', { name: '03 nov · 8:05 AM' }))

    const detail = screen.getByRole('region', { name: t.detailTitle })
    expect(within(detail).getByText(t.action).parentElement).toHaveTextContent('Inicio de sesión')
    expect(detail.querySelector('.audit-change')).toBeNull()
  })

  it('names every action in the list, the detail and the action filter, and shows an unknown code as it is', async () => {
    const unknown = { ...signIn, id: 1, action: 'future.thing' }
    await openScreen({
      [LOG]: () => json(page({ total: 2, entries: [signIn, unknown], actions: ['future.thing', 'staff.sign_in', 'backup.restore_failed', 'store_sync.run', 'store_sync.failed', 'store_sync.revoke', 'store_key.replace'] })),
    })
    await screen.findByText(t.count(2))

    const options = within(screen.getByLabelText(t.action)).getAllByRole('option').map((option) => option.textContent)
    expect(options).toEqual([t.allActions, t.rosterChanges, 'future.thing', 'Inicio de sesión', 'Restauración fallida',
      'Sincronización con la tienda', 'Falló la sincronización con la tienda', 'Acceso revocado por la tienda', 'Llave de la tienda reemplazada',
    ])
    const detail = screen.getByRole('region', { name: t.detailTitle })
    expect(within(detail).getByText('Inicio de sesión')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('table', { name: t.title })).getAllByRole('button', { current: false })[0])
    expect(within(detail).getByText('future.thing')).toBeInTheDocument()
  })

  it('names actions, fields and coded values in the words of the screens that change them, never as codes', async () => {
    const release = {
      ...edit, id: 5, action: 'authorization.release', subject: null,
      before_values: { number: 'A123', status: 'active', term: 'Agosto - diciembre 2026' }, after_values: null,
    }
    const number = { ...edit, id: 6, before_values: { student_number: '802287614' }, after_values: { student_number: '802287615' } }
    const withdraw = { ...edit, id: 7, action: 'roster.withdraw', before_values: { status: 'active', reason: null }, after_values: { status: 'withdrawn', reason: null } }
    await openScreen({ [LOG]: () => json(page({ total: 3, entries: [release, number, withdraw], actions: ['authorization.release', 'roster.update', 'roster.withdraw'] })) })
    await screen.findByText(t.count(3))
    const detail = screen.getByRole('region', { name: t.detailTitle })
    const rows = () => within(screen.getByRole('table', { name: t.title })).getAllByRole('button')

    expect(within(detail).getByText(t.action).parentElement).toHaveTextContent(es.userAccounts.release)
    expect(within(detail).getByText(es.releaseNumber.number)).toBeInTheDocument()
    expect(within(detail).getByText(es.userAccounts.status.active)).toBeInTheDocument()
    expect(within(detail).queryByText('number')).not.toBeInTheDocument()
    expect(within(detail).queryByText('active')).not.toBeInTheDocument()

    fireEvent.click(rows()[1])
    expect(within(detail).getByText(es.roster.studentNumber)).toBeInTheDocument()
    expect(within(detail).queryByText('student_number')).not.toBeInTheDocument()

    fireEvent.click(rows()[2])
    expect(within(detail).getByText(es.roster.status.withdrawn)).toBeInTheDocument()
    expect(within(detail).queryByText('withdrawn')).not.toBeInTheDocument()
    // A field empty before and after gets no box.
    expect(within(detail).queryByText(t.reason)).not.toBeInTheDocument()
  })

  it('names the person, statuses, reasons and counts the approved labels give, and hides the staff account id', async () => {
    const at = { ...edit, subject: null, before_values: null }
    const entries = [
      { ...at, id: 10, action: 'authorization.release', before_values: { number: 'A123', user_id: 41 }, after_values: null },
      { ...at, id: 11, action: 'roster.withdraw', after_values: { status: 'withdrawn', authorizations: { 7: 'revoked', 8: 'revoked' } } },
      { ...at, id: 12, action: 'sport.remove', after_values: { athletes_without_sport: 2 } },
      { ...at, id: 13, action: 'staff.sign_out', after_values: { ended_by: 'timeout' } },
      { ...at, id: 14, action: 'backup.create', after_values: { name: 'backup-2026-12-14.dump', prune_ok: false, staff_account_id: 1 } },
      { ...at, id: 15, action: 'facility_information.update', after_values: null },
      { ...lookupAlert, id: 16, after_values: { failure_count: 50, window_seconds: 60 } },
      { ...at, id: 17, action: 'store_sync.failed', after_values: { kind: 'sync_now', error: 'store_unreachable' } },
      { ...at, id: 18, action: 'store_sync.run', after_values: { kind: 'scheduled', created_count: 1, updated_count: 2, revoked_count: 3, skipped_count: 4 } },
      { ...at, id: 19, action: 'store_key.replace', after_values: { key_last7: 'abc1234' } },
    ]
    await openScreen({ [LOG]: () => json(page({ total: entries.length, entries, actions: [], people: { 41: 'Ana Rivera Soto' } })) })
    await screen.findByText(t.count(entries.length))
    const detail = screen.getByRole('region', { name: t.detailTitle })
    const rows = () => within(screen.getByRole('table', { name: t.title })).getAllByRole('button')
    const field = (label: string) => within(detail).getByText(label).nextElementSibling

    expect(field(t.fields.user_id)).toHaveTextContent('Ana Rivera Soto')
    expect(within(detail).queryByText('41')).not.toBeInTheDocument()

    fireEvent.click(rows()[1])
    expect(field(t.fields.authorizations)).toHaveTextContent(new RegExp(`^${es.userAccounts.status.revoked}$`))

    fireEvent.click(rows()[2])
    expect(field(t.fields.athletes_without_sport)).toHaveTextContent('2')

    fireEvent.click(rows()[3])
    expect(field(t.fields.ended_by)).toHaveTextContent(t.endedBy.timeout)

    fireEvent.click(rows()[4])
    expect(field(t.backupName)).toHaveTextContent('backup-2026-12-14.dump')
    expect(field(t.fields.prune_ok)).toHaveTextContent(t.yesNo.false)
    expect(within(detail).queryByText('false')).not.toBeInTheDocument()
    expect(within(detail).getByText(t.fields.prune_ok)).toBeInTheDocument()
    expect(within(detail).queryByText('staff_account_id')).not.toBeInTheDocument()

    fireEvent.click(rows()[5])
    expect(within(detail).getByText(t.action).parentElement).toHaveTextContent('Editar tema')

    fireEvent.click(rows()[6])
    expect(field(t.fields.failure_count)).toHaveTextContent('50')
    expect(field(t.fields.window_seconds)).toHaveTextContent('60')

    fireEvent.click(rows()[7])
    expect(field(t.fields.kind)).toHaveTextContent(t.syncKind.sync_now)
    expect(within(detail).queryByText('sync_now')).not.toBeInTheDocument()
    expect(field(t.fields.error)).toHaveTextContent(es.errors.store_unreachable)

    fireEvent.click(rows()[8])
    for (const label of [t.fields.created_count, t.fields.updated_count, t.fields.revoked_count, t.fields.skipped_count]) {
      expect(within(detail).getByText(label)).toBeInTheDocument()
    }

    fireEvent.click(rows()[9])
    expect(field(t.fields.key_last7)).toHaveTextContent('abc1234')
  })

  it('shows the reason of an entry in its detail only when it has one', async () => {
    const withReason = { ...edit, id: 5, action: 'staff.deactivate', reason: 'Cuenta sin uso por un año' }
    await openScreen({ [LOG]: () => json(page({ total: 2, entries: [withReason, signIn] })) })
    await screen.findByText(t.count(2))

    const detail = screen.getByRole('region', { name: t.detailTitle })
    expect(within(detail).getByText(t.reason).parentElement).toHaveTextContent('Cuenta sin uso por un año')
    fireEvent.click(within(screen.getByRole('table', { name: t.title })).getAllByRole('button', { current: false })[0])
    expect(within(detail).queryByText(t.reason)).not.toBeInTheDocument()
  })

  it('asks the server again with each filter', async () => {
    const fetchMock = await openScreen({
      [`${LOG}?action=roster.update`]: () => json(page({ total: 1, entries: [edit] })),
      [`${LOG}?action=roster.update&account=system`]: () => json(page({ total: 0, entries: [] })),
      [`${LOG}?from=2026-11-01&action=roster.update&account=system`]: () => json(page({ total: 0, entries: [] })),
    })
    await screen.findByText(t.count(3))

    fireEvent.change(screen.getByLabelText(t.action), { target: { value: 'roster.update' } })
    expect(await screen.findByText(t.count(1))).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(t.account), { target: { value: 'system' } })
    expect(await screen.findByText(t.emptyTitle)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(t.from), { target: { value: '2026-11-01' } })

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`${LOG}?from=2026-11-01&action=roster.update&account=system`, expect.anything()))
    expect(screen.getByLabelText(t.to)).toHaveAttribute('min', '2026-11-01')
  })

  it('offers every roster change right after all actions and asks the server for the group', async () => {
    const fetchMock = await openScreen({ [`${LOG}?action=roster`]: () => json(page({ total: 1, entries: [edit] })) })
    await screen.findByText(t.count(3))

    const options = within(screen.getByLabelText(t.action)).getAllByRole('option')
    expect(options.slice(0, 2).map((option) => option.textContent)).toEqual([t.allActions, t.rosterChanges])
    fireEvent.change(screen.getByLabelText(t.action), { target: { value: 'roster' } })

    expect(await screen.findByText(t.count(1))).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(`${LOG}?action=roster`, expect.anything())
  })

  it('sends nothing while the range ends before it starts, and keeps Export off', async () => {
    const fetchMock = await openScreen({ [`${LOG}?from=2026-11-10`]: () => json(page({ total: 1, entries: [edit] })) })
    await screen.findByText(t.count(3))
    fireEvent.change(screen.getByLabelText(t.from), { target: { value: '2026-11-10' } })
    await screen.findByText(t.count(1))
    const calls = fetchMock.mock.calls.length

    fireEvent.change(screen.getByLabelText(t.to), { target: { value: '2026-11-05' } })

    expect(fetchMock).toHaveBeenCalledTimes(calls)
    expect(screen.getByText(t.count(1))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.export })).toHaveAttribute('aria-disabled', 'true')
  })

  it('says when no entry matches and clears the filters', async () => {
    await openScreen({ [`${LOG}?account=system`]: () => json(page({ total: 0, entries: [] })) })
    await screen.findByText(t.count(3))

    fireEvent.change(screen.getByLabelText(t.account), { target: { value: 'system' } })

    expect(await screen.findByText(t.emptyText)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.export })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('button', { name: t.clearFilters }))
    expect(await screen.findByText(t.count(3))).toBeInTheDocument()
    expect(screen.getByLabelText(t.account)).toHaveValue('')
  })

  it('says it is loading and keeps Export off until entries arrive', async () => {
    fakeApi({ '/api/staff/me': () => json(lorena), [LOG]: () => new Promise(() => {}) })
    render(<StaffApp />)

    expect(await screen.findByText(t.loadingLead)).toBeInTheDocument()
    expect(screen.getByText(t.loadingText)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.export })).toHaveAttribute('aria-disabled', 'true')
  })

  it('says the log could not load and tries again with the same filters', async () => {
    let calls = 0
    await openScreen({ [LOG]: () => (calls++ === 0 ? json({ error: { code: 'server_error' } }, 500) : json(page())) })

    expect(await screen.findByText(t.errorText)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))

    expect(await screen.findByText(t.count(3))).toBeInTheDocument()
  })

  it('says there is no connection and keeps Retry off while offline', async () => {
    goOffline()
    await openScreen({ [LOG]: offline })

    expect(await screen.findByText(es.states.offlineLead)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.states.retry })).toBeDisabled()
  })

  it('exports the filtered entries as a CSV file', async () => {
    const fetchMock = await openScreen({
      [`${LOG}?action=roster.update`]: () => json(page({ total: 1, entries: [edit] })),
      [`${LOG}/export?action=roster.update`]: () =>
        new Response('id,occurred_at', { headers: { 'Content-Disposition': 'attachment; filename=audit-log-2026-11-08.csv' } }),
    })
    // The action option only exists once the list has loaded; changing the select before that selects nothing.
    await screen.findByText(t.count(3))
    fireEvent.change(screen.getByLabelText(t.action), { target: { value: 'roster.update' } })
    await screen.findByText(t.count(1))

    fireEvent.click(screen.getByRole('button', { name: t.export }))
    const dialog = await screen.findByRole('dialog', { name: t.exportTitle })
    expect(within(dialog).getByText(t.exportText(1))).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.downloadCsv }))

    await waitFor(() => expect(saved).toEqual(['audit-log-2026-11-08.csv']))
    expect(fetchMock).toHaveBeenCalledWith(`${LOG}/export?action=roster.update`, expect.anything())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('joins a list of sports and names the field', async () => {
    await openScreen({ [LOG]: () => json(page({ total: 1, entries: [{ ...edit, before_values: { sports: ['Judo'] }, after_values: { sports: ['Judo', 'Natación'] } }] })) })

    expect(await screen.findByText('Judo, Natación')).toBeInTheDocument()
    expect(screen.getByText('Deporte')).toBeInTheDocument()
  })

  it('shows text saved in an entry as plain text', async () => {
    const script = '<script>alert(1)</script>'
    await openScreen({ [LOG]: () => json(page({ total: 1, entries: [{ ...edit, subject: { name: script }, after_values: { sport: script } }] })) })

    expect(await screen.findAllByText(script)).toHaveLength(3)
    expect(document.querySelector('script')).toBeNull()
  })
})

describe('losing the connection with the export dialog open', () => {
  it('says so in the dialog, and stops when the connection returns', async () => {
    await openScreen()
    await screen.findByText(t.count(3))
    fireEvent.click(screen.getByRole('button', { name: t.export }))
    const dialog = await screen.findByRole('dialog', { name: t.exportTitle })
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument())
  })
})
