import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../../i18n'
import { en } from '../../i18n/en'
import { es } from '../../i18n/es'
import { StaffSessionContext } from '../useStaffSession'
import { StaffStatistics } from './StaffStatistics'

const dailyCounts = [16, 25, 18, 32, 20, 11, 0]
// 6 a. m. to 9 p. m., 122 visits in all; the most, 17, at 8 a. m.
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
}

function reply() {
  return new Response(JSON.stringify(weekly), { headers: { 'Content-Type': 'application/json' } })
}

function openStatistics(locale: 'es' | 'en' = 'es') {
  render(
    <I18nProvider locale={locale}>
      <StaffSessionContext.Provider value={{
        state: { status: 'checking' },
        signIn: vi.fn(),
        signOut: vi.fn(),
        retry: vi.fn(),
        reportError: vi.fn(),
      }}>
        <StaffStatistics shell={{ account: { name: 'Demo', role: 'staff' }, onSignOut: vi.fn(), notice: null }} />
      </StaffSessionContext.Provider>
    </I18nProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('StaffStatistics', () => {
  it('uses the weekly API response for the metrics and breakdowns', async () => {
    const fetchMock = vi.fn(async () => reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    const t = es.statistics
    expect(await screen.findByText(t.checkInsOnly)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/staff\/statistics\?period=week&date=/), expect.objectContaining({ method: 'GET' }))
    expect(screen.getByText(t.visits, { selector: 'dt' }).nextElementSibling).toHaveTextContent('122')
    expect(screen.getByText(t.uniquePeople).nextElementSibling).toHaveTextContent('75')
    expect(screen.getByText(t.maximumOccupancy, { selector: 'dt' }).nextElementSibling).toHaveTextContent('28')
    expect(screen.getByText(t.peakHour).nextElementSibling).toHaveTextContent(`8 a. m.${t.visits}: 17`)
    expect(screen.getByText(t.busiestDay).nextElementSibling).toHaveTextContent(`jue, 10 dic${t.visits}: 32`)
    expect(screen.getByText(t.quietestHour).nextElementSibling).toHaveTextContent(`12 p. m.${t.visits}: 0`)
    expect(screen.getByText(t.quietestDay).nextElementSibling).toHaveTextContent(`sáb, 12 dic${t.visits}: 11`)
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
    expect(within(chart).getByText('8 a. m.', { selector: '.statistics-chart__peak span' })).toBeInTheDocument()
    expect(within(chart).getByText(t.hour, { selector: 'p' })).toBeInTheDocument()
    expect(chart.querySelectorAll('.statistics-chart__bar')).toHaveLength(16)
    expect(chart.querySelectorAll('.statistics-chart__bar--peak')).toHaveLength(1)
    const plot = within(chart).getByRole('slider', { name: t.visitsByHour })
    fireEvent.keyDown(plot, { key: 'End' })
    expect(within(chart).getByRole('status')).toHaveTextContent('9 p. m.')

    fireEvent.change(screen.getByLabelText(t.periodLabel), { target: { value: 'month' } })
    expect(await within(chart).findByText('2 horas empatadas')).toBeInTheDocument()
    expect(chart.querySelectorAll('.statistics-chart__bar--peak')).toHaveLength(2)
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
    expect(await screen.findByText(es.statistics.noCheckIns)).toBeInTheDocument()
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
    expect(screen.getByText(t.quietestHour).nextElementSibling).toHaveTextContent(`12 p. m.${t.visits}: 1 · 2 ${t.tiedHours}`)
    expect(screen.getByText(t.quietestDay).nextElementSibling).toHaveTextContent(`sáb, 12 dic${t.visits}: 0 · 2 ${t.tiedDays}`)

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
    expect(within(hours).getByRole('table', { name: t.visitsByHour })).toHaveTextContent('8 AM17')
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
    await screen.findByText('122')
    fireEvent.change(screen.getByLabelText(es.statistics.periodLabel), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText(es.statistics.startDate), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText(es.statistics.endDate), { target: { value: '2026-02-01' } })
    fireEvent.click(screen.getByRole('button', { name: es.statistics.applyRange }))
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/period=custom.*start_date=2026-01-01&end_date=2026-02-01/), expect.anything())
    await screen.findByText('122')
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

  it('shows an error rather than fake totals and retries', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockImplementation(async () => reply())
    vi.stubGlobal('fetch', fetchMock)
    openStatistics()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('122')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))
    expect(await screen.findByText('122')).toBeInTheDocument()
  })
})
