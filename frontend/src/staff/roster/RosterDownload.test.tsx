import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_ROSTER_PATH } from '../staffPath'
import { apiError, bySearch, callsTo, fakeApi, goOffline, goOnline, json, lorena } from '../team/fakeTeamApi'

// "Descargar roster" on A-05 (Figma 4039:2032 and 4039:2077, REQ-F-100, #21).

const t = es.roster
const alina = {
  id: 1,
  name: 'Alina Mercado Cruz',
  sports: ['Voleibol'],
  student_number: '802612346',
  institutional_email: 'alina.mercado@upr.edu',
  status: 'active',
}

function file(name: string, type: string) {
  return () =>
    // A text body: a jsdom Blob is not one Node's Response accepts.
    new Response('file', {
      status: 200,
      headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename=${name}` },
    })
}

let saved: { href: string; download: string; onPage: boolean }[] = []

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_ROSTER_PATH)
  saved = []
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:roster'), revokeObjectURL: vi.fn() }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ href: this.href, download: this.download, onPage: document.body.contains(this) })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.pushState(null, '', '/')
})

async function openDialog(routes: Parameters<typeof fakeApi>[0] = {}, search = '') {
  const fetchMock = fakeApi({
    '/api/staff/me': () => json(lorena),
    '/api/staff/sports': () => json({ sports: [], no_sport_count: 0 }),
    'POST /api/staff/roster/search': bySearch({ active: () => json({ athletes: [alina], active_count: 1 }) }),
    ...routes,
  })
  render(<StaffApp />)
  const searchBox = await screen.findByRole('searchbox', { name: t.search })
  if (search) {
    fireEvent.change(searchBox, { target: { value: search } })
    await waitFor(() => expect(callsTo(fetchMock, '/api/staff/roster/search').at(-1)).toEqual(['POST', { status: 'active', search }]))
  }
  fireEvent.click(screen.getByRole('button', { name: t.download }))
  return { fetchMock, dialog: screen.getByRole('dialog', { name: t.downloadTitle }) }
}

describe('downloading the roster', () => {
  it('downloads the whole roster as Word by default', async () => {
    const { fetchMock, dialog } = await openDialog({
      '/api/staff/roster/download?format=docx': file('roster-atletas-2026-11-08.docx', 'application/octet-stream'),
    })
    expect(within(dialog).getByRole('radiogroup', { name: t.format })).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: t.word })).toBeChecked()
    expect(within(dialog).getByRole('radio', { name: t.pdf })).not.toBeChecked()
    expect(within(dialog).getByText(t.wholeText)).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: t.downloadConfirm }))

    expect(within(dialog).getByRole('heading', { name: t.preparingTitle })).toBeInTheDocument()
    expect(within(dialog).getByText(t.preparingText(t.wordName))).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: t.preparing })).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(saved).toEqual([{ href: 'blob:roster', download: 'roster-atletas-2026-11-08.docx', onPage: true }])
    expect(document.querySelector('a[download]')).toBeNull()
    expect(document.querySelector('.toast-region[role="status"]')).toHaveTextContent(t.downloaded)
    expect(callsTo(fetchMock, '/api/staff/roster/download?format=docx')).toHaveLength(1)
  })

  it('downloads it as PDF when chosen', async () => {
    const { fetchMock, dialog } = await openDialog({
      '/api/staff/roster/download?format=pdf': file('roster-atletas-2026-11-08.pdf', 'application/pdf'),
    })

    fireEvent.click(within(dialog).getByRole('radio', { name: t.pdf }))
    expect(within(dialog).getByRole('radio', { name: t.pdf })).toBeChecked()
    fireEvent.click(within(dialog).getByRole('button', { name: t.downloadConfirm }))

    await waitFor(() => expect(saved).toEqual([{ href: 'blob:roster', download: 'roster-atletas-2026-11-08.pdf', onPage: true }]))
    expect(callsTo(fetchMock, '/api/staff/roster/download?format=pdf')).toHaveLength(1)
  })

  it('downloads only what the table shows, with the search in the body and not in the address', async () => {
    const { fetchMock, dialog } = await openDialog({
      'POST /api/staff/roster/search': () => json({ athletes: [alina], active_count: 1, total_count: 1 }),
      'POST /api/staff/roster/download': file('roster-atletas-filtrado-2026-11-08.docx', 'application/octet-stream'),
    }, '802612346')
    // A search on the table: that choice comes first, and says what goes in the file.
    expect(within(dialog).getByRole('radio', { name: t.filteredTitle })).toBeChecked()
    expect(within(dialog).getByText('Activos · “802612346” · 1 atleta')).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: t.downloadConfirm }))

    expect(within(dialog).getByText(t.preparingText(t.wordName, false))).toBeInTheDocument()
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(callsTo(fetchMock, '/api/staff/roster/download')).toEqual([['POST', { format: 'docx', status: 'active', search: '802612346' }]])
  })

  it.each([
    ['sport:Voleibol', 'Activos · Voleibol · 1 atleta', { sport: 'Voleibol' }],
    ['none', `Activos · ${t.noSport} · 1 atleta`, { no_sport: true }],
  ])('downloads the table with its sport filter %s in the body', async (choice, shown, sportPart) => {
    const fetchMock = fakeApi({
      '/api/staff/me': () => json(lorena),
      '/api/staff/sports': () => json({ sports: [{ id: 1, name: 'Voleibol', preset: true, active_count: 1 }], no_sport_count: 0 }),
      'POST /api/staff/roster/search': () => json({ athletes: [alina], active_count: 1, total_count: 1 }),
      'POST /api/staff/roster/download': file('roster-atletas-filtrado-2026-11-08.docx', 'application/octet-stream'),
    })
    render(<StaffApp />)
    const filter = await screen.findByRole('combobox', { name: t.sportFilter })
    await within(filter).findByRole('option', { name: 'Voleibol' })
    fireEvent.change(filter, { target: { value: choice } })
    await waitFor(() => expect(callsTo(fetchMock, '/api/staff/roster/search').at(-1)).toEqual(['POST', { status: 'active', ...sportPart }]))
    fireEvent.click(screen.getByRole('button', { name: t.download }))
    const dialog = screen.getByRole('dialog', { name: t.downloadTitle })
    expect(within(dialog).getByText(shown)).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: t.downloadConfirm }))

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(callsTo(fetchMock, '/api/staff/roster/download')).toEqual([['POST', { format: 'docx', status: 'active', ...sportPart }]])
  })

  it('cannot download the table when it shows nobody', async () => {
    const { dialog } = await openDialog({
      'POST /api/staff/roster/search': () => json({ athletes: [], active_count: 1, total_count: 1 }),
    })
    const filtered = within(dialog).getByRole('radio', { name: t.filteredTitle })
    expect(filtered).toBeDisabled()
    // A click on the segment, as a person would, does not pick it.
    fireEvent.click(filtered.closest('label')!)
    expect(filtered).not.toBeChecked()
    expect(within(dialog).getByRole('radio', { name: t.wholeTitle })).toBeChecked()
  })

  it('stays open and says why when the file cannot be made', async () => {
    const { dialog } = await openDialog({
      '/api/staff/roster/download?format=docx': () => apiError('server_error', 500),
    })

    fireEvent.click(within(dialog).getByRole('button', { name: t.downloadConfirm }))

    expect((await within(dialog).findByText(es.errors.server_error)).closest('.notice')).toHaveClass('notice--error')
    expect(within(dialog).getByRole('heading', { name: t.downloadTitle })).toBeInTheDocument()
    expect(saved).toEqual([])
  })

  it('closes with Cancelar and asks for nothing', async () => {
    const { fetchMock, dialog } = await openDialog()

    fireEvent.click(within(dialog).getByRole('button', { name: t.cancel }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([path]) => String(path).includes('download'))).toEqual([])
  })
})

describe('losing the connection with the download dialog open', () => {
  it('says so in the dialog, and stops when the connection returns', async () => {
    const { dialog } = await openDialog()
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument())
  })
})
