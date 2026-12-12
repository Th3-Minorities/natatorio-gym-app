import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatTime } from '../../format/dateTime'
import { I18nProvider } from '../../i18n'
import { en } from '../../i18n/en'
import { es } from '../../i18n/es'
import { StaffSessionContext } from '../useStaffSession'
import { StaffStatistics } from './StaffStatistics'

const dailyCounts = [16, 25, 18, 32, 20, 11, 0]
// 6:00 AM to 9:00 PM, 122 visits in all; the most, 17, at 8:00 AM
const hourlyCounts = [2, 9, 17, 6, 3, 1, 0, 4, 12, 15, 16, 14, 11, 9, 2, 1]
const weekly = {
  period: 'week',
  start_date: '2026-12-07',
  end_date: '2026-12-13',
  visits: 122,
  unique_people: 75,
  average_occupancy: 12,
  maximum_occupancy: 28,
  days: dailyCounts.map((visits, i) => ({
    date: `2026-12-${String(7 + i).padStart(2, '0')}`,
    visits,
    peak_occupancy: [12, 20, 17, 28, 18, 10, 0][i],
  })),
  hours: hourlyCounts.map((visits, i) => ({ hour: 6 + i, visits })),
  member_visits: { student: 72, employee: 20, athlete: 30, unclassified: 0 },
  sports: [{ sport: 'Voleibol', visits: 30 }],
  // Over the days that ended with the gym open: Monday to Saturday.
  quietest_hour: { hours: [12], visits: 0 },
  quietest_day: { dates: ['2026-12-12'], visits: 11 },
  paper: true,
  paper_visits: 0,
}

function reply() {
  return new Response(JSON.stringify(weekly), { headers: { 'Content-Type': 'application/json' } })
}

function openStatistics(locale: 'es' | 'en' = 'es', role: 'staff' | 'admin' = 'staff') {
  render(
    <I18nProvider locale={locale}>
      <StaffSessionContext.Provider value={{
        state: { status: 'checking' },
        signIn: vi.fn(),
        signOut: vi.fn(),
        retry: vi.fn(),
        reportError: vi.fn(),
      }}>
        <StaffStatistics shell={{ account: { name: 'Demo', email: 'demo@example.edu', role }, onSignOut: vi.fn(), notice: null }} />
      </StaffSessionContext.Provider>
    </I18nProvider>,
  )
}

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value })
}

beforeEach(() => setOnline(true))

afterEach(() => {
  setOnline(true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The file the server sends; a text body, since Node's Response does not take a jsdom Blob. */
function file(name: string) {
  return new Response('file', { headers: { 'Content-Disposition': `attachment; filename=${name}` } })
}

/** The names of the files saved through a download link. */
function savedFiles() {
  const saved: string[] = []
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:statistics'), revokeObjectURL: vi.fn() }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download)
  })
  return saved
}

describe('StaffStatistics', () => {
  it('uses the weekly API response for the metrics and breakdowns', async () => {
    const fetchMock = vi.fn(async () => reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    const t = es.statistics
    expect(await screen.findByText(t.withPaper(0))).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/staff\/statistics\?period=week&date=/), expect.objectContaining({ method: 'GET' }))
    expect(screen.getByText(t.visits, { selector: 'dt' }).nextElementSibling).toHaveTextContent('122')
    expect(screen.getByText(t.uniquePeople).nextElementSibling).toHaveTextContent('75')
    expect(screen.getByText(t.maximumOccupancy, { selector: 'dt' }).nextElementSibling).toHaveTextContent('28')
    expect(screen.getByText(t.peakHour).nextElementSibling).toHaveTextContent(`8:00 AM${t.visits}: 17`)
    expect(screen.getByText(t.busiestDay).nextElementSibling).toHaveTextContent(`10 dic 2026${t.visits}: 32`)
    expect(screen.getByText(t.quietestHour).nextElementSibling).toHaveTextContent(`12:00 PM${t.visits}: 0`)
    expect(screen.getByText(t.quietestDay).nextElementSibling).toHaveTextContent(`12 dic 2026${t.visits}: 11`)
    expect(within(screen.getByRole('table', { name: t.visitsByGroup })).getByText(t.studentMembers)).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: t.visitsBySport })).getByText('Voleibol')).toBeInTheDocument()
  })

  it('shows visits by hour with the peak hour and with tied hours', async () => {
    const tied = weekly.hours.map(({ hour }) => ({ hour, visits: hour === 7 || hour === 17 ? 9 : 1 }))
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(weekly)))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...weekly, period: 'month', hours: tied })))
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    const t = es.statistics
    const chart = await screen.findByRole('region', { name: t.visitsByHour })
    expect(within(chart).getByText(t.hourBasis)).toBeInTheDocument()
    expect(within(chart).getByText('Más visitas: 17')).toBeInTheDocument()
    expect(within(chart).getByText('8:00 AM', { selector: '.statistics-chart__peak span' })).toBeInTheDocument()
    expect(within(chart).getByText(t.hour, { selector: 'p' })).toBeInTheDocument()
    expect(chart.querySelectorAll('.statistics-chart__bar')).toHaveLength(16)
    expect(chart.querySelectorAll('.statistics-chart__bar--peak')).toHaveLength(1)
    const plot = within(chart).getByRole('slider', { name: t.visitsByHour })
    fireEvent.keyDown(plot, { key: 'End' })
    expect(within(chart).getByRole('status')).toHaveTextContent('9:00 PM')

    fireEvent.change(screen.getByLabelText(t.periodLabel), { target: { value: 'month' } })
    expect(await within(chart).findByText('2 horas empatadas')).toBeInTheDocument()
    expect(chart.querySelectorAll('.statistics-chart__bar--peak')).toHaveLength(2)
  })

  it('shows HTML in a sport name as plain text', async () => {
    const sport = '<img src=x onerror="alert(1)">'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ ...weekly, sports: [{ sport, visits: 30 }] }),
      { headers: { 'Content-Type': 'application/json' } },
    )))
    openStatistics()
    expect(await screen.findByText(sport)).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('highlights the busiest positive days and does not highlight an empty period', async () => {
    const visits = weekly.days.map((day, index) => ({ ...day, visits: index < 2 ? 12 : 0 }))
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...weekly, visits: 24, days: visits })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...weekly,
        visits: 0,
        days: visits.map((day) => ({ ...day, visits: 0 })),
      })))
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    const chart = await screen.findByRole('region', { name: es.statistics.visitsByDay })
    expect(within(chart).getByText('Más visitas: 12')).toBeInTheDocument()
    expect(within(chart).getByText('2 días empatados')).toBeInTheDocument()
    expect(chart.querySelectorAll('.statistics-chart__bar--peak')).toHaveLength(2)
    expect(chart.querySelector('svg circle')).toBeNull()
    fireEvent.change(screen.getByLabelText(es.statistics.periodLabel), { target: { value: 'month' } })
    expect(await screen.findByText(es.statistics.noVisits)).toBeInTheDocument()
    expect(chart.querySelectorAll('.statistics-chart__bar--peak')).toHaveLength(0)
  })

  it('lists tied quietest hours and days, and waits for an open day to end', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...weekly,
        quietest_hour: { hours: [12, 20], visits: 1 },
        quietest_day: { dates: ['2026-12-12', '2026-12-13'], visits: 0 },
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...weekly, period: 'day', quietest_hour: null, quietest_day: null })))
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    const t = es.statistics
    expect(await screen.findByText(t.quietestHour)).toBeInTheDocument()
    expect(screen.getByText(t.quietestHour).nextElementSibling).toHaveTextContent(`12:00 PM${t.visits}: 1 · 2 ${t.tiedHours}`)
    expect(screen.getByText(t.quietestDay).nextElementSibling).toHaveTextContent(`12 dic 2026${t.visits}: 0 · 2 ${t.tiedDays}`)

    fireEvent.change(screen.getByLabelText(t.periodLabel), { target: { value: 'day' } })
    expect(await screen.findAllByText(t.noQuiet)).toHaveLength(2)
    expect(screen.getByText(t.quietestHour).nextElementSibling).toHaveTextContent(t.noQuiet)
    expect(screen.getByText(t.quietestDay).nextElementSibling).toHaveTextContent(t.noQuiet)
  })

  it('exposes exact chart values in the account language', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply()))
    openStatistics('en')
    const t = en.statistics
    const open = (chart: HTMLElement) =>
      within(chart).getByText(t.viewData, { selector: 'summary' }).parentElement?.setAttribute('open', '')
    const visits = await screen.findByRole('region', { name: t.visitsByDay })
    open(visits)
    expect(within(visits).getByRole('table', { name: t.visitsByDay })).toHaveTextContent('32')
    const occupancy = screen.getByRole('region', { name: t.occupancyOverTime })
    open(occupancy)
    expect(within(occupancy).getByRole('table', { name: t.occupancyOverTime })).toHaveTextContent('28')
    const hours = screen.getByRole('region', { name: t.visitsByHour })
    open(hours)
    expect(within(hours).getByRole('table', { name: t.visitsByHour })).toHaveTextContent('8:00 AM17')
  })

  it('requests the chosen date and switches from week to month', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const request = new URL(url, 'http://localhost')
      if (request.searchParams.get('period') === 'month') {
        return new Response(JSON.stringify({ ...weekly, period: 'month', visits: 207 }), {
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return reply()
    })
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    expect(await screen.findByText('122')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(es.statistics.referenceDate), { target: { value: '2026-01-15' } })
    await screen.findByText('122')
    fireEvent.change(screen.getByLabelText(es.statistics.periodLabel), { target: { value: 'month' } })
    expect(await screen.findByText('207')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/staff/statistics?period=month&date=2026-01-15', expect.anything())
    expect(screen.getByLabelText(es.statistics.periodLabel)).toHaveValue('month')
  })

  it('keeps the loaded charts mounted while a different period is loading', async () => {
    let resolveMonth: (response: Response) => void = () => {}
    const month = new Promise<Response>((resolve) => { resolveMonth = resolve })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('period=month') ? month : reply()))
    openStatistics()
    const chart = await screen.findByRole('region', { name: es.statistics.visitsByDay })
    expect(within(chart).getByText('Más visitas: 32')).toBeInTheDocument()
    const details = chart.querySelector('details')
    details?.setAttribute('open', '')

    fireEvent.change(screen.getByLabelText(es.statistics.periodLabel), { target: { value: 'month' } })
    expect(chart.closest('.statistics')).toHaveAttribute('aria-busy', 'true')
    expect(within(chart).getByText('Más visitas: 32')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: es.statistics.visitsByDay })).toBe(chart)

    const doubled = weekly.days.map((day) => ({ ...day, visits: day.visits * 2 }))
    resolveMonth(new Response(JSON.stringify({ ...weekly, period: 'month', visits: 244, days: doubled }), {
      headers: { 'Content-Type': 'application/json' },
    }))
    expect(await within(chart).findByText('Más visitas: 64')).toBeInTheDocument()
    expect(details).toHaveAttribute('open')
    expect(chart.closest('.statistics')).toHaveAttribute('aria-busy', 'false')
  })

  it('labels chart axes and shows exact values with keyboard navigation', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply()))
    openStatistics()
    const chart = await screen.findByRole('region', { name: es.statistics.occupancyOverTime })
    expect(within(chart).getByText(es.statistics.peopleInside)).toBeInTheDocument()
    expect(within(chart).getByText(es.statistics.day, { selector: 'p' })).toBeInTheDocument()
    const plot = within(chart).getByRole('slider', { name: es.statistics.occupancyOverTime })
    fireEvent.keyDown(plot, { key: 'ArrowRight' })
    expect(within(chart).getByRole('status')).toHaveTextContent('12')
    expect(chart.querySelectorAll('svg circle.statistics-chart__dot')).toHaveLength(7)
    expect(chart.querySelector('svg polyline.statistics-chart__trend')).not.toBeNull()
    fireEvent.keyDown(plot, { key: 'End' })
    expect(within(chart).getByRole('status')).toHaveTextContent('0')
    fireEvent.keyDown(plot, { key: 'Escape' })
    expect(within(chart).getByRole('status')).toBeEmptyDOMElement()
  })

  it('requests custom dates only when the range is applied', async () => {
    const fetchMock = vi.fn(async () => reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    const t = es.statistics
    await screen.findByText('122')
    const asked = fetchMock.mock.calls.length

    fireEvent.change(screen.getByLabelText(t.periodLabel), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText(t.startDate), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText(t.endDate), { target: { value: '2026-02-01' } })
    fireEvent.click(screen.getByLabelText(t.includePaper))
    // Picking the period, the dates and the paper switch loads nothing, and the old figures do not show as loading.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchMock).toHaveBeenCalledTimes(asked)
    expect(screen.getByText(t.pickRange)).toBeInTheDocument()
    expect(screen.getByText('122').closest('.statistics')).toHaveAttribute('aria-busy', 'false')

    fireEvent.click(screen.getByRole('button', { name: t.applyRange }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(asked + 1))
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringMatching(/period=custom.*start_date=2026-01-01&end_date=2026-02-01&paper=0$/), expect.anything())
    await waitFor(() => expect(screen.queryByText(t.pickRange)).not.toBeInTheDocument())
  })

  it('writes every number and date the same way', async () => {
    const big = {
      ...weekly, visits: 12345, unique_people: 4321, average_occupancy: 1234.5,
      days: weekly.days.map((day, i) => i === 3 ? { ...day, visits: 12345 } : day),
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(big))))
    openStatistics()
    const t = es.statistics
    expect(await screen.findByText(t.visits, { selector: 'dt' })).toBeInTheDocument()
    expect(screen.getByText(t.visits, { selector: 'dt' }).nextElementSibling).toHaveTextContent('12,345')
    expect(screen.getByText(t.averageOccupancy).nextElementSibling).toHaveTextContent('1,234.5')
    const chart = screen.getByRole('region', { name: t.visitsByDay })
    expect(within(chart).getByText(`${t.mostVisits}: 12,345`)).toBeInTheDocument()
    const table = within(chart).getByRole('table', { name: t.visitsByDay })
    expect(within(table).getByText('10 dic 2026').nextElementSibling).toHaveTextContent('12,345')
    expect(within(chart).getByRole('slider')).toHaveAttribute('aria-valuetext', '7 dic 2026: 16')
    expect(screen.getByText('7 dic 2026 – 13 dic 2026')).toBeInTheDocument()
  })

  it('says when the figures were updated', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-10T13:30:00Z'))
    vi.stubGlobal('fetch', vi.fn(async () => reply()))
    openStatistics()
    expect(await screen.findByText(es.statistics.updated(formatTime('2026-12-10T13:30:00Z', 'es')))).toBeInTheDocument()
  })

  it('keeps the figures without a connection, marked as not current, and loads again when it is back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-10T13:30:00Z'))
    const fetchMock = vi.fn(async () => reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    await screen.findByText('122')
    const time = formatTime('2026-12-10T13:30:00Z', 'es')

    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    setOnline(false)
    fireEvent(window, new Event('offline'))
    expect(await screen.findByText(es.statistics.stale(time))).toBeInTheDocument()
    expect(screen.getByText('122')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    vi.setSystemTime(new Date('2026-12-10T14:05:00Z'))
    fetchMock.mockImplementation(async () => reply())
    setOnline(true)
    fireEvent(window, new Event('online'))
    expect(await screen.findByText(es.statistics.updated(formatTime('2026-12-10T14:05:00Z', 'es')))).toBeInTheDocument()
  })

  it('shows the offline state when it opens without a connection', async () => {
    setOnline(false)
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    expect(await screen.findByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.states.retry })).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fetchMock.mockImplementation(async () => reply())
    setOnline(true)
    fireEvent(window, new Event('online'))
    expect(await screen.findByText('122')).toBeInTheDocument()
  })

  it('keeps the earlier figures and says so when a new period fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('period=month')
      ? new Response(JSON.stringify({ error: { code: 'server_error' } }), { status: 500, headers: { 'Content-Type': 'application/json' } })
      : reply()))
    openStatistics()
    const t = es.statistics
    await screen.findByText('122')
    fireEvent.change(screen.getByLabelText(t.periodLabel), { target: { value: 'month' } })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(t.previousPeriod)).toBeInTheDocument()
    expect(screen.getByText('122')).toBeInTheDocument()
    expect(screen.getByText(/^No actualizado/)).toBeInTheDocument()
  })

  it('asks for another date when it is between terms, without old figures or a retry', async () => {
    const noTerm = () => new Response(JSON.stringify({ error: { code: 'statistics_no_term' } }), {
      status: 422, headers: { 'Content-Type': 'application/json' },
    })
    const fetchMock = vi.fn(async (url: string) => url.includes('period=term') ? noTerm() : reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    await screen.findByText('122')
    fireEvent.change(screen.getByLabelText(es.statistics.periodLabel), { target: { value: 'term' } })
    expect(await screen.findByText(es.errors.statistics_no_term)).toHaveAttribute('role', 'status')
    expect(screen.queryByText('122')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: es.states.retry })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(es.statistics.periodLabel), { target: { value: 'week' } })
    expect(await screen.findByText('122')).toBeInTheDocument()
    expect(screen.queryByText(es.errors.statistics_no_term)).not.toBeInTheDocument()
  })

  it('says unique people are not available for dates from the daily totals', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ...weekly, unique_people: null }))))
    openStatistics()
    const t = es.statistics
    expect(await screen.findByText(t.uniquePeople)).toBeInTheDocument()
    expect(screen.getByText(t.uniquePeople).nextElementSibling).toHaveTextContent(t.notAvailable)
    expect(screen.getByText(t.oldTotals, { exact: false })).toBeInTheDocument()
  })

  it('leaves the paper log out when the switch is off, also in the download', async () => {
    savedFiles()
    const withPaper = { ...weekly, paper_visits: 3 }
    const fetchMock = vi.fn(async (url: string) => url.includes('/download')
      ? file('estadisticas-2026-12-07-2026-12-13.pdf')
      : new Response(JSON.stringify(url.includes('paper=0') ? { ...withPaper, paper: false, visits: 119 } : withPaper)))
    vi.stubGlobal('fetch', fetchMock)
    openStatistics('es', 'admin')
    const t = es.statistics
    const toggle = await screen.findByRole('checkbox', { name: t.includePaper })
    expect(toggle).toBeChecked()
    expect(await screen.findByText(t.withPaper(3))).toBeInTheDocument()
    expect(screen.getByText(t.paperBasis, { exact: false })).toBeInTheDocument()

    fireEvent.click(toggle)
    expect(await screen.findByText(t.withoutPaper(3))).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/^\/api\/staff\/statistics\?period=week&date=[\d-]+&paper=0$/), expect.anything())
    expect(screen.getByText(t.visits, { selector: 'dt' }).nextElementSibling).toHaveTextContent('119')
    expect(screen.queryByText(t.paperBasis, { exact: false })).not.toBeInTheDocument()

    fireEvent.click(within(screen.getByRole('group', { name: t.download })).getByRole('button', { name: t.downloadPdf }))
    expect(await screen.findByText(t.downloaded)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/staff/statistics/download?period=week&date=2026-12-07&paper=0&format=pdf', expect.anything())
  })

  it('lets only Administrators download the period on screen', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply()))
    openStatistics()
    await screen.findByText('122')
    expect(screen.queryByRole('group', { name: es.statistics.download })).not.toBeInTheDocument()
  })

  it('downloads the period on screen as PDF or Excel', async () => {
    const saved = savedFiles()
    const fetchMock = vi.fn(async (url: string) => url.includes('/download')
      ? file(url.includes('format=pdf') ? 'estadisticas-2026-12-07-2026-12-13.pdf' : 'estadisticas-2026-12-07-2026-12-13.xlsx')
      : reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics('es', 'admin')
    const t = es.statistics
    const group = await screen.findByRole('group', { name: t.download })
    await screen.findByText('122')

    fireEvent.click(within(group).getByRole('button', { name: t.downloadPdf }))
    expect(await screen.findByText(t.downloaded)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/staff/statistics/download?period=week&date=2026-12-07&format=pdf', expect.anything())
    fireEvent.click(within(group).getByRole('button', { name: t.downloadExcel }))
    await waitFor(() => expect(saved).toEqual(['estadisticas-2026-12-07-2026-12-13.pdf', 'estadisticas-2026-12-07-2026-12-13.xlsx']))
    expect(fetchMock).toHaveBeenLastCalledWith('/api/staff/statistics/download?period=week&date=2026-12-07&format=xlsx', expect.anything())
  })

  it('downloads a custom range with its own dates and waits while a period loads', async () => {
    savedFiles()
    let release: () => void = () => {}
    const loaded = new Promise<void>((resolve) => { release = resolve })
    const custom = { ...weekly, period: 'custom', start_date: '2026-12-01', end_date: '2026-12-09' }
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/download')) return file('estadisticas-2026-12-01-2026-12-09.xlsx')
      if (!url.includes('period=custom')) return reply()
      await loaded
      return new Response(JSON.stringify(custom))
    })
    vi.stubGlobal('fetch', fetchMock)
    openStatistics('es', 'admin')
    const t = es.statistics
    await screen.findByText('122')
    fireEvent.change(screen.getByLabelText(t.periodLabel), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText(t.startDate), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText(t.endDate), { target: { value: '2026-12-09' } })
    fireEvent.click(screen.getByRole('button', { name: t.applyRange }))

    // The old week is still on screen, so its file is not offered for the new range.
    const excel = screen.getByRole('button', { name: t.downloadExcel })
    expect(excel).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(excel)
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/download'), expect.anything())

    release()
    await waitFor(() => expect(excel).not.toHaveAttribute('aria-disabled'))
    fireEvent.click(excel)
    await screen.findByText(t.downloaded)
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/staff/statistics/download?period=custom&date=2026-12-01&start_date=2026-12-01&end_date=2026-12-09&format=xlsx',
      expect.anything(),
    )
  })

  it('says when the download fails and keeps the statistics', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/download')
      ? new Response(JSON.stringify({ error: { code: 'server_error' } }), { status: 500, headers: { 'Content-Type': 'application/json' } })
      : reply()))
    openStatistics('es', 'admin')
    await screen.findByText('122')
    fireEvent.click(screen.getByRole('button', { name: es.statistics.downloadPdf }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('122')).toBeInTheDocument()
    expect(screen.queryByText(es.statistics.downloaded)).not.toBeInTheDocument()
  })

  it('shows an error rather than fake totals and retries', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'server_error' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }))
      .mockImplementation(async () => reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('122')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))
    expect(await screen.findByText('122')).toBeInTheDocument()
  })
})
