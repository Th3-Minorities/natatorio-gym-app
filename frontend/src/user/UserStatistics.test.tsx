import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { formatHour, formatTime } from '../format/dateTime'
import { es } from '../i18n/es'
import { UserApp } from './UserApp'

// C-05 for Users from the occupancy card on Gimnasio (E-208, #29).

const t = es.userStatistics
const member = { name: 'Daniel Rivera', email: 'daniel@email.com', locale: 'es', authorization: null, updated_at: '2026-12-07T14:00:00Z' }
const hour = (value: number, locale: 'es' | 'en' = 'es') => formatHour(value, locale)
// Thursday 10 December, at 9 a.m. With a top of 60: under 20 is Baja, 20 to 40 Moderada, over 40 Alta.
const stats = {
  max: 60,
  updated_at: '2026-12-10T13:00:00Z',
  today: { date: '2026-12-10', hour: 9, closed: false, hours: [{ hour: 6, visits: 1 }, { hour: 7, visits: 3 }, { hour: 8, visits: 0 }, { hour: 9, visits: 0 }] },
  pattern: {
    weeks: 4,
    days: [
      { weekday: 1, enough: true, hours: [{ hour: 6, average: 1 }, { hour: 7, average: 1 }] },
      { weekday: 2, enough: true, hours: [] },
      { weekday: 3, enough: true, hours: [] },
      { weekday: 4, enough: true, hours: [{ hour: 6, average: 2 }, { hour: 7, average: 25 }, { hour: 8, average: 45 }, { hour: 9, average: 10 }] },
      { weekday: 5, enough: true, hours: [] },
      { weekday: 6, enough: true, hours: [] },
      { weekday: 7, enough: true, hours: [] },
    ],
  },
}

let answer: () => Promise<Response>
let profile: object

beforeEach(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  profile = member
  answer = async () => new Response(JSON.stringify(stats))
  vi.stubGlobal('fetch', vi.fn((path: string) => {
    if (path.endsWith('/user/me')) return Promise.resolve(new Response(JSON.stringify(profile)))
    if (path.endsWith('/user/statistics')) return answer()
    if (path.endsWith('/user/occupancy')) return Promise.resolve(new Response(JSON.stringify({ count: 12, max: 60, updated_at: '2026-12-10T13:00:00Z' })))
    return Promise.resolve(new Response(null, { status: 204 }))
  }))
})

afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

async function open(path = '/statistics') {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

const fact = (term: string) => screen.getByText(term, { selector: 'dt' }).nextElementSibling?.textContent

describe('C-05 for Users', () => {
  it('opens from the occupancy card on Gimnasio', async () => {
    await open('/gym')

    fireEvent.click(await screen.findByRole('link', { name: es.gym.bestHours }))

    expect(window.location.pathname).toBe('/statistics')
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
  })

  it('goes back to Gimnasio with the arrow', async () => {
    await open()

    fireEvent.click(await screen.findByRole('link', { name: t.back }))

    expect(window.location.pathname).toBe('/gym')
    expect(await screen.findByRole('heading', { level: 1, name: es.user.gym })).toBeInTheDocument()
  })

  it('shows today with the occupancy now, the peak hour and the quietest finished hour', async () => {
    await open()

    const today = await screen.findByRole('region', { name: t.today })
    expect(await within(today).findByText('12', { selector: 'strong' })).toBeInTheDocument()
    expect(within(today).getByText(es.gym.low, { selector: '.gym-occupancy__badge' })).toBeInTheDocument()
    expect(within(today).getByRole('list', { name: t.todayChart })).toBeInTheDocument()
    expect(within(today).getByText(`${hour(7)}: ${t.entries(3)}`)).toBeInTheDocument()
    expect(fact(t.peakHour)).toBe(hour(7))
    // 9 a.m. is still running with no Check Ins yet, so only 8 a.m. is the quietest.
    expect(fact(t.quietHour)).toBe(hour(8))
  })

  describe('on a Tuesday with athletes-only hours from 10 to 12', () => {
    beforeEach(() => {
      const visits = [3, 5, 4, 2, 0, 6, 3, 1]
      answer = async () => new Response(JSON.stringify({ ...stats, today: {
        date: '2026-12-08', hour: 13, closed: false, athletes_only: [10, 11, 19, 20],
        hours: visits.map((count, index) => ({ hour: 6 + index, visits: count })),
      } }))
    })

    it('gives a member the peak and quietest hours only among the hours they may Check In', async () => {
      await open()

      expect(await screen.findByText(`${hour(10)}: ${t.entries(0)}`)).toBeInTheDocument()
      expect(fact(t.peakHour)).toBe(hour(7))
      expect(fact(t.quietHour)).toBe(hour(9))
    })

    it('gives an athlete the athletes-only hours too', async () => {
      profile = { ...member, account_type: 'athlete', authorization: { type: 'athlete', term: 'Primer semestre' } }
      await open()

      expect(await screen.findByText(`${hour(10)}: ${t.entries(0)}`)).toBeInTheDocument()
      expect(fact(t.peakHour)).toBe(hour(11))
      expect(fact(t.quietHour)).toBe(hour(10))
    })
  })

  it('starts the week on today and names the usual levels in runs of hours', async () => {
    await open()

    const week = await screen.findByRole('region', { name: t.week })
    expect(within(week).getByRole('button', { name: 'Jue' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(week).getByRole('list', { name: t.weekChart('Jueves') })).toBeInTheDocument()
    expect(fact(es.gym.low)).toBe(`${t.range(hour(6), hour(7))}, ${t.range(hour(9), hour(10))}`)
    expect(fact(es.gym.moderate)).toBe(t.range(hour(7), hour(8)))
    expect(fact(es.gym.high)).toBe(t.range(hour(8), hour(9)))
    expect(within(week).getByText(t.basis(4))).toBeInTheDocument()
  })

  it('changes the day with the day buttons and says when a day is closed', async () => {
    await open()

    fireEvent.click(await screen.findByRole('button', { name: 'Lun' }))
    expect(screen.getByRole('button', { name: 'Lun' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('list', { name: t.weekChart('Lunes') })).toBeInTheDocument()
    expect(fact(es.gym.low)).toBe(t.range(hour(6), hour(8)))
    expect(screen.queryByText(es.gym.high, { selector: 'dt' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Dom' }))
    expect(screen.getByText(t.closed)).toBeInTheDocument()
  })

  it('hides the week until there are 2 weeks of data', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, pattern: { ...stats.pattern, weeks: 1 } }))
    await open()

    expect(await screen.findByText(t.notEnough)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Lun' })).not.toBeInTheDocument()
  })

  it('says so before the gym opens today', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { date: '2026-12-10', closed: false, hours: [] } }))
    await open()

    expect(await screen.findByText(t.noHoursToday)).toBeInTheDocument()
  })

  it('shows only the occupancy now while today has no Check In', async () => {
    const hours = stats.today.hours.map(({ hour }) => ({ hour, visits: 0 }))
    answer = async () => new Response(JSON.stringify({ ...stats, today: { ...stats.today, hours } }))
    await open()

    const today = await screen.findByRole('region', { name: t.today })
    expect(await within(today).findByText('12', { selector: 'strong' })).toBeInTheDocument()
    expect(within(today).queryByRole('list', { name: t.todayChart })).not.toBeInTheDocument()
    expect(within(today).queryByText(t.peakHour)).not.toBeInTheDocument()
  })

  it('says the gym is closed today when Horarios closed it', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { date: '2026-12-10', closed: true, hours: [] } }))
    await open()

    const today = await screen.findByRole('region', { name: t.today })
    expect(within(today).getByText(t.closedToday)).toBeInTheDocument()
    expect(within(today).queryByText(t.now)).not.toBeInTheDocument()
  })

  it('says a day of the week has not enough data when most of its dates were closed', async () => {
    const days = stats.pattern.days.map((day) => day.weekday === 1 ? { weekday: 1, enough: false, hours: [] } : day)
    answer = async () => new Response(JSON.stringify({ ...stats, pattern: { ...stats.pattern, days } }))
    await open()

    fireEvent.click(await screen.findByRole('button', { name: 'Lun' }))
    expect(screen.getByText(t.notEnoughDay)).toBeInTheDocument()
    expect(screen.queryByText(t.closed)).not.toBeInTheDocument()
  })

  it('marks no hour as running after closing, so the last hour can be the quietest', async () => {
    answer = async () => new Response(JSON.stringify({
      ...stats, today: { date: '2026-12-10', hour: 23, closed: false, hours: [{ hour: 20, visits: 2 }, { hour: 21, visits: 0 }] },
    }))
    await open()

    const chart = await screen.findByRole('list', { name: t.todayChart })
    expect(chart.querySelector('.is-now')).toBeNull()
    expect(fact(t.quietHour)).toBe(hour(21))
  })

  it('says when the numbers were updated and asks again every minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await open()

    expect(await screen.findByText(es.gym.updated(formatTime(stats.updated_at, 'es', true)))).toBeInTheDocument()
    const asked = () => vi.mocked(fetch).mock.calls.filter(([path]) => String(path).endsWith('/user/statistics')).length
    const before = asked()
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    await waitFor(() => expect(asked()).toBe(before + 1))
  })

  it('keeps the last numbers with their time when the connection drops', async () => {
    await open()
    await screen.findByRole('region', { name: t.week })

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    act(() => { window.dispatchEvent(new Event('offline')) })

    expect(await screen.findByText(es.gym.stale(formatTime(stats.updated_at, 'es')))).toBeInTheDocument()
    expect(screen.getByRole('region', { name: t.today })).toBeInTheDocument()
  })

  it('shows the offline state when it opens with no connection', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await open()

    expect(await screen.findByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: t.today })).not.toBeInTheDocument()
  })

  it('says it is loading until the numbers arrive', async () => {
    answer = () => new Promise(() => {})
    await open()

    expect(await screen.findByRole('heading', { name: t.loadingTitle })).toBeInTheDocument()
  })

  it('shows the error state with a retry', async () => {
    let fail = true
    answer = async () => fail ? new Response(JSON.stringify({ error: { code: 'server_error' } }), { status: 500 }) : new Response(JSON.stringify(stats))
    await open()

    expect(await screen.findByRole('heading', { name: es.states.errorTitle })).toBeInTheDocument()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))

    expect(await screen.findByRole('region', { name: t.week })).toBeInTheDocument()
  })

  it('shows the screen in English', async () => {
    profile = { ...member, locale: 'en' }
    await open()

    expect(await screen.findByRole('heading', { level: 1, name: en.userStatistics.title })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Thu' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(`${hour(7, 'en')}: ${en.userStatistics.entries(3)}`)).toBeInTheDocument()
  })
})
