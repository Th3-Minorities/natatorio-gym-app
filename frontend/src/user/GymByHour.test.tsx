import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { formatHour } from '../format/dateTime'
import { es } from '../i18n/es'
import { UserApp } from './UserApp'

// C-05 for Users: occupancy by hour on Gimnasio (E-208, #29).

const t = es.gym
const member = { name: 'Daniel Rivera', email: 'daniel@email.com', locale: 'es', authorization: null, updated_at: '2026-12-07T14:00:00Z' }
const hour = (value: number, locale: 'es' | 'en' = 'es') => formatHour(value, locale)
// Thursday 10 December, at 9 a.m. With a top of 60: under 20 is Baja, 20 to 40 Moderada, over 40 Alta.
const stats = {
  max: 60,
  updated_at: '2026-12-10T13:00:00Z',
  today: { date: '2026-12-10', hour: 9, closed: false, hours: [{ hour: 6, inside: 1 }, { hour: 7, inside: 3 }, { hour: 8, inside: 0 }, { hour: 9, inside: 0 }] },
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

async function open(path = '/gym') {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

describe('Occupancy by hour on Gimnasio', () => {
  it('shows each day by hour on Gimnasio, with today over the usual on today\'s chip', async () => {
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByRole('list', { name: t.todayChart })).toBeInTheDocument()
    // Every day gets a chip, Monday to Sunday, and "Hoy" sits on Thursday's, which opens chosen.
    expect(within(within(section).getByRole('group', { name: t.dayGroup })).getAllByRole('button').map((button) => button.textContent)).toEqual(['Lun', 'Mar', 'Mié', 'Hoy Jue', 'Vie', 'Sáb', 'Dom'])
    expect(within(section).getByRole('button', { name: 'Hoy Jue' })).toHaveAttribute('aria-pressed', 'true')
    // Today, 7 a. m. had the most people inside: 3 today against 25 on a usual Thursday.
    expect(within(section).getByText(hour(7), { selector: 'strong' })).toBeInTheDocument()
    expect(within(section).getByText(t.hourToday(hour(7), t.low, t.moderate))).toBeInTheDocument()
    // The usual day behind can be turned off, and back on.
    const usual = within(section).getByRole('button', { name: t.usual })
    expect(usual).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(usual)
    expect(usual).toHaveAttribute('aria-pressed', 'false')
    expect(within(section).getByText(t.hourToday(hour(7), t.low))).toBeInTheDocument()
    fireEvent.click(usual)
    expect(within(section).getByText(t.hourToday(hour(7), t.low, t.moderate))).toBeInTheDocument()
    // Today can be turned off too, to read a usual Thursday alone. The busiest hour is then the usual one.
    const today = within(section).getByRole('button', { name: t.today })
    fireEvent.click(today)
    expect(today).toHaveAttribute('aria-pressed', 'false')
    expect(within(section).getByRole('list', { name: t.dayChart('Jueves') })).toBeInTheDocument()
    expect(within(section).getByText(t.hourUsual(hour(7), t.moderate))).toBeInTheDocument()
    // Turning the usual day off as well brings today back, so the chart is never empty.
    fireEvent.click(usual)
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(usual).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(usual)
    fireEvent.click(within(section).getByRole('button', { name: 'Lun' }))
    expect(within(section).getByRole('list', { name: t.dayChart('Lunes') })).toBeInTheDocument()
    expect(within(section).getByText(t.hourUsual(hour(6), t.low))).toBeInTheDocument()
    // On another day the usual day is all there is, so it is not a switch.
    expect(within(section).queryByRole('button', { name: t.usual })).not.toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: t.today })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /mejores horas/i })).not.toBeInTheDocument()
  })

  it('never offers a member an athletes-only hour as the peak', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { ...stats.today, athletes_only: [7] } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    // 7 a. m. had the most people today, but members could not Check In then, so 6 a. m. is their peak.
    expect(await within(section).findByText(hour(6), { selector: 'strong' })).toBeInTheDocument()
  })

  it('never offers a member another day\'s athletes-only hour as the peak either', async () => {
    const days = stats.pattern.days.map((day) => day.weekday === 1 ? { ...day, athletes_only: [7] } : day)
    answer = async () => new Response(JSON.stringify({ ...stats, pattern: { ...stats.pattern, days: [{ ...days[0], hours: [{ hour: 6, average: 1 }, { hour: 7, average: 5 }] }, ...days.slice(1)] } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    fireEvent.click(await within(section).findByRole('button', { name: 'Lun' }))
    // 7 a. m. is the usual Monday peak, but members cannot Check In then, so 6 a. m. is theirs.
    expect(within(section).getByText(hour(6), { selector: 'strong' })).toBeInTheDocument()
  })

  it('shows an athlete the athletes-only hour as the peak', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { ...stats.today, athletes_only: [7] } }))
    profile = { ...member, authorization: { type: 'athlete' } }
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByText(hour(7), { selector: 'strong' })).toBeInTheDocument()
  })

  it('shows an athlete another day\'s athletes-only hour as the peak', async () => {
    const monday = { weekday: 1, enough: true, athletes_only: [7], hours: [{ hour: 6, average: 1 }, { hour: 7, average: 5 }] }
    answer = async () => new Response(JSON.stringify({ ...stats, pattern: { ...stats.pattern, days: [monday, ...stats.pattern.days.slice(1)] } }))
    profile = { ...member, authorization: { type: 'athlete' } }
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    fireEvent.click(await within(section).findByRole('button', { name: 'Lun' }))
    expect(within(section).getByText(hour(7), { selector: 'strong' })).toBeInTheDocument()
  })

  it('shows only today until there are 2 weeks of data', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, pattern: { ...stats.pattern, weeks: 1 } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByText(t.hourToday(hour(7), t.low))).toBeInTheDocument()
    expect(within(section).queryByRole('group', { name: t.dayGroup })).not.toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: t.usual })).not.toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: t.today })).not.toBeInTheDocument()
  })

  it('says so before the gym opens today', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { date: '2026-12-10', hour: 5, closed: false, hours: [] } }))
    await open()

    // The usual Thursday still shows, so the day ahead can be read.
    expect(await screen.findByText(t.hourUsual(hour(8), t.high))).toBeInTheDocument()
  })

  it('says the gym is closed today when Horarios closed it', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { date: '2026-12-10', hour: 9, closed: true, hours: [] } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByText(t.closedToday)).toBeInTheDocument()
    expect(within(section).queryByRole('list')).not.toBeInTheDocument()
  })

  it('marks no hour as running after closing', async () => {
    answer = async () => new Response(JSON.stringify({
      ...stats, today: { date: '2026-12-10', hour: 23, closed: false, hours: [{ hour: 20, inside: 2 }, { hour: 21, inside: 0 }] },
    }))
    await open()

    const chart = await screen.findByRole('list', { name: t.todayChart })
    expect(chart.querySelector('.is-now')).toBeNull()
  })

  it('on a day the gym never opens, says so in place of the chart, and the other chips still chart', async () => {
    // Sunday 13 December: the gym opens Monday only. Every day still gets a chip, and Sunday shows the closed note.
    answer = async () => new Response(JSON.stringify({
      ...stats,
      today: { date: '2026-12-13', hour: null, closed: false, hours: [{ hour: 6, inside: 0 }, { hour: 7, inside: 0 }] },
      pattern: { weeks: 4, days: [
        { weekday: 1, open: true, enough: true, hours: [{ hour: 6, average: 1 }, { hour: 7, average: 1 }] },
        { weekday: 6, open: false, enough: true, hours: [{ hour: 6, average: 0.5 }, { hour: 7, average: 1 }, { hour: 8, average: 0 }] },
        { weekday: 7, open: false, enough: true, hours: [{ hour: 6, average: 0 }, { hour: 7, average: 0 }, { hour: 8, average: 0 }] },
      ] },
    }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByText(t.closedToday)).toBeInTheDocument()
    expect(within(within(section).getByRole('group', { name: t.dayGroup })).getAllByRole('button').map((button) => button.textContent)).toEqual(['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Hoy Dom'])
    expect(within(section).queryByRole('list')).not.toBeInTheDocument()
    expect(section.querySelector('.gym-hours__peak, .gym-hours__key')).toBeNull()
    fireEvent.click(within(section).getByRole('button', { name: 'Lun' }))
    expect(within(section).getByRole('list', { name: t.dayChart('Lunes') })).toBeInTheDocument()
    expect(within(section).queryByText(t.closedToday)).not.toBeInTheDocument()
    // Saturday does not open, though its old hours are still in the window: it can be chosen and shows the closed note, no chart.
    fireEvent.click(within(section).getByRole('button', { name: 'Sáb' }))
    expect(within(section).getByRole('button', { name: 'Sáb' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(section).getByText(t.closedDay)).toHaveClass('gym-hours__note', 'gym-hours__note--room')
    expect(within(section).queryByRole('list')).not.toBeInTheDocument()
    expect(section.querySelector('.gym-hours__peak, .gym-hours__key, .gym-hours__grid')).toBeNull()
    // A day missing from the window altogether (Tuesday) is closed too.
    fireEvent.click(within(section).getByRole('button', { name: 'Mar' }))
    expect(within(section).getByText(t.closedDay)).toBeInTheDocument()
  })

  it('shows the peak at any hour on a day the gym opens, but no hour now while it is closed', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { ...stats.today, hour: null } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    const chart = await within(section).findByRole('list', { name: t.todayChart })
    expect(chart.querySelector('.is-now')).toBeNull()
    expect(section.querySelector('.gym-hours__swatch--now')).toBeNull()
    expect(within(section).getByText(hour(7), { selector: 'strong' })).toBeInTheDocument()
  })

  it('keeps the peak before the gym opens, from the open day\'s own chart', async () => {
    answer = async () => new Response(JSON.stringify({
      ...stats,
      today: { ...stats.today, hour: null, hours: [{ hour: 6, inside: 2 }, { hour: 7, inside: 0 }] },
      pattern: { ...stats.pattern, days: stats.pattern.days.map((day) => day.weekday === 4 ? { ...day, open: true } : day) },
    }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByText(hour(6), { selector: 'strong' })).toBeInTheDocument()
    expect(section.querySelector('.is-now')).toBeNull()
  })

  it('spreads the width over every hour of the day, so one busy hour is one column', async () => {
    const monday = { weekday: 1, enough: true, hours: [{ hour: 6, average: 0 }, { hour: 7, average: 0 }, { hour: 8, average: 5 }, { hour: 9, average: 0 }, { hour: 10, average: 0 }] }
    answer = async () => new Response(JSON.stringify({ ...stats, pattern: { ...stats.pattern, days: [monday, ...stats.pattern.days.slice(1)] } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    fireEvent.click(await within(section).findByRole('button', { name: 'Lun' }))
    const chart = within(section).getByRole('list', { name: t.dayChart('Lunes') })
    expect(chart.querySelectorAll('li')).toHaveLength(5)
    expect(chart.querySelectorAll('.gym-hours__usual')).toHaveLength(1)
  })

  it('draws the hour now in orange even with nobody inside', async () => {
    await open()

    const chart = await screen.findByRole('list', { name: t.todayChart })
    expect(chart.querySelector('li.is-now .gym-hours__bar')).not.toBeNull()
  })

  it('names Hoy and Ahora in the key only when something of today is drawn', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, today: { date: '2026-12-10', hour: 5, closed: false, hours: [] } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByText(t.hourUsual(hour(8), t.high))).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: t.today })).not.toBeInTheDocument()
    expect(within(section).queryByText(t.now)).not.toBeInTheDocument()
  })

  const lines = (section: HTMLElement) => [...section.querySelectorAll<HTMLElement>('.gym-hours__grid > span')].map((line) => [line.textContent, parseFloat(line.style.bottom)])

  it('draws every day on one scale up to the limit, higher only on a day that passes it, with a line every 10 people', async () => {
    const day = (weekday: number, average: number) => ({ weekday, enough: true, hours: [{ hour: 6, average }, { hour: 7, average: 1 }] })
    answer = async () => new Response(JSON.stringify({ ...stats, max: 30, pattern: { ...stats.pattern, days: [day(1, 12), day(2, 28), ...stats.pattern.days.slice(2)] } }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    await within(section).findByRole('list', { name: t.todayChart })
    // Thursday's 8 a.m. is 45, over the limit of 30: the top is 45, with lines at 10 to 40, each at its share of 45.
    expect(lines(section)).toEqual([['10', expect.closeTo(22.22, 1)], ['20', expect.closeTo(44.44, 1)], ['30', expect.closeTo(66.67, 1)], ['40', expect.closeTo(88.89, 1)]])
    expect(section.querySelector('.gym-hours__grid')).toHaveAttribute('aria-hidden', 'true')

    // Monday (tallest 12) and Tuesday (tallest 28) stay under 30: the same lines in the same place, and each 6 a.m. bar at its share of 30.
    for (const [name, weekday, average] of [['Lun', 1, 12], ['Mar', 2, 28]] as const) {
      fireEvent.click(within(section).getByRole('button', { name }))
      await within(section).findByRole('list', { name: t.dayChart(es.schedule.weekdays[weekday]) })
      expect(lines(section)).toEqual([['10', expect.closeTo(33.33, 1)], ['20', expect.closeTo(66.67, 1)], ['30', expect.closeTo(100, 1)]])
      expect(parseFloat(section.querySelector<HTMLElement>('.gym-hours__usual')!.style.height)).toBeCloseTo((average / 30) * 100, 1)
    }
  })

  it('draws a line every 5 people when the limit is under 20', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, max: 12 }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    fireEvent.click(await within(section).findByRole('button', { name: 'Lun' }))
    await within(section).findByRole('list', { name: t.dayChart(es.schedule.weekdays[1]) })
    // Monday's tallest bar is 1, so the top is the limit of 12: lines at 5 and 10.
    expect(lines(section)).toEqual([['5', expect.closeTo(41.67, 1)], ['10', expect.closeTo(83.33, 1)]])
  })

  it('draws no line when the limit and the tallest bar are under 5 people', async () => {
    answer = async () => new Response(JSON.stringify({ ...stats, max: 4 }))
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    fireEvent.click(await within(section).findByRole('button', { name: 'Lun' }))
    await within(section).findByRole('list', { name: t.dayChart(es.schedule.weekdays[1]) })
    // Monday's tallest bar is 1.
    expect(section.querySelector('.gym-hours__grid')).toBeNull()
  })

  it('asks again every minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await open()

    await screen.findByRole('list', { name: t.todayChart })
    const asked = () => vi.mocked(fetch).mock.calls.filter(([path]) => String(path).endsWith('/user/statistics')).length
    const before = asked()
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    await waitFor(() => expect(asked()).toBe(before + 1))
  })

  it('shows a placeholder until the numbers arrive', async () => {
    answer = () => new Promise(() => {})
    await open()

    expect(await screen.findByRole('region', { name: t.byHour })).toHaveAttribute('aria-busy', 'true')
  })

  it('says when the numbers could not load', async () => {
    answer = async () => new Response(JSON.stringify({ error: { code: 'server_error' } }), { status: 500 })
    await open()

    const section = await screen.findByRole('region', { name: t.byHour })
    expect(await within(section).findByText(t.failed)).toBeInTheDocument()
  })

  it('leaves the chart out when it opens with no connection, since the card above says so', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await open()

    expect(await screen.findByRole('heading', { level: 1, name: es.user.gym })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: t.byHour })).not.toBeInTheDocument()
  })

  it('shows the chart in English', async () => {
    profile = { ...member, locale: 'en' }
    await open()

    const section = await screen.findByRole('region', { name: en.gym.byHour })
    expect(await within(section).findByRole('button', { name: 'Today Thu' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(section).getByText(en.gym.hourToday(hour(7, 'en'), en.gym.low, en.gym.moderate))).toBeInTheDocument()
  })
})

// Vitest empties CSS files, so the rules are read from disk.
describe('Occupancy by hour room on a closed day', () => {
  const rules = [...readFileSync('src/user/gym.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => ({ selector: selector.trim(), body }))
  const rule = (selector: string) => rules.find((item) => item.selector === selector)?.body ?? ''

  it('draws the key as round dots, with the switches a touch target tall but not pills', () => {
    expect(rule('.gym-hours__swatch')).toContain('border-radius: 50%')
    const toggle = rule('.gym-hours__toggle')
    expect(toggle).toContain('min-height: var(--user-touch)')
    expect(toggle).toContain('border: 0')
    expect(toggle).toContain('background: transparent')
    expect(toggle).not.toContain('999rem')
  })

  it('draws Hoy and Promedio switches as check boxes, with a check that stands out on each box and an outline when off', () => {
    const box = rule('.gym-hours__toggle .gym-hours__swatch')
    expect(box).toContain('width: 1rem')
    expect(box).toContain('height: 1rem')
    expect(box).toContain('border-radius: 3px')
    const check = rule(".gym-hours__toggle[aria-pressed='true'] .gym-hours__swatch::after")
    expect(check).toContain('border: solid var(--primary-foreground)')
    expect(check).toContain('transform: rotate(45deg)')
    expect(rule(".gym-hours__toggle[aria-pressed='true'] .gym-hours__swatch--usual::after")).toContain('border-color: var(--hero)')
    const off = rule(".gym-hours__toggle[aria-pressed='false'] .gym-hours__swatch")
    expect(off).toContain('background: transparent')
    expect(off).toContain('box-shadow: inset 0 0 0 2px var(--muted-foreground)')
  })

  it('lays the days out as one bar that shares its width and never scrolls sideways', () => {
    expect(rule('.gym-hours__days')).not.toMatch(/overflow/)
    const day = rule('.gym-hours__days button')
    expect(day).toContain('flex: 1 1 0')
    expect(day).toContain('min-width: 0')
    expect(day).toContain('min-height: var(--user-touch)')
  })

  it('keeps the lines over the bars\' room and behind them, with each number in a column of its own right of the bars', () => {
    const chart = rule('.gym-hours__chart')
    expect(chart).toMatch(/--gym-hours-scale: \d/)
    expect(chart).toContain('padding-right: var(--gym-hours-scale)')
    const grid = rule('.gym-hours__grid')
    expect(grid).toContain('right: var(--gym-hours-scale)')
    expect(grid).toContain('pointer-events: none')
    expect(rule('.gym-hours__grid > span')).toContain('dashed')
    expect(rule('.gym-hours__grid > span')).not.toContain('z-index')
    const number = rule('.gym-hours__grid > span > span')
    expect(number).toContain('left: calc(100% + ')
    expect(number).toContain('translateY(50%)')
    expect(number).not.toContain('background')
  })

  it('keeps the note as tall as the chart, with the note in its middle', () => {
    expect(rule('.gym-hours__chart ol')).toContain('height: var(--gym-chart-height)')
    expect(rule('.gym-hours__key')).toContain('min-height: var(--user-touch)')
    const note = rule('.gym-hours__note--room')
    expect(note).toContain('min-height: calc(var(--user-body-line) + var(--gym-chart-height) + var(--user-space-6) + var(--user-caption-line) + var(--user-touch) + 2 * var(--spacing-8))')
    expect(rule('.gym-hours__panel')).toContain('gap: var(--spacing-8)')
    expect(note).toContain('align-items: center')
    expect(note).toContain('justify-content: center')
  })
})
