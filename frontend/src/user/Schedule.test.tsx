import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../i18n/es'
import { en } from '../i18n/en'
import { UserApp } from './UserApp'

// C-02 Schedules from Gimnasio (REQ-F-55, REQ-F-58, #199).

const t = es.schedule
const member = { name: 'Daniel Rivera', email: 'daniel@email.com', locale: 'es', authorization: null, updated_at: '2026-12-07T14:00:00Z' }
const schedule = {
  state: 'closed', updated_at: '2026-12-07T14:00:00.000000Z',
  weekly: [{ id: 1, type: 'regular_hours', weekday: 1, start_time: '06:00', end_time: '22:00', text_es: null, text_en: null }],
  dated: [{ id: 2, type: 'closure', starts_at: '2026-12-24T04:00:00.000000Z', ends_at: '2026-12-26T04:00:00.000000Z', text_es: 'Cerrado por Navidad.', text_en: null }],
}

let answer: () => Promise<Response>
let profile: object

beforeEach(() => {
  profile = member
  answer = async () => new Response(JSON.stringify(schedule))
  vi.stubGlobal('fetch', vi.fn((path: string) => {
    if (path.endsWith('/user/me')) return Promise.resolve(new Response(JSON.stringify(profile)))
    if (path.endsWith('/user/schedule')) return answer()
    if (path.endsWith('/user/occupancy')) return Promise.resolve(new Response(JSON.stringify({ count: 3, max: 60, updated_at: '2026-12-07T14:00:00Z' })))
    return Promise.resolve(new Response(null, { status: 204 }))
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

async function open(path = '/schedule') {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

describe('C-02 Schedules', () => {
  it('opens from Horarios on Gimnasio', async () => {
    await open('/gym')

    fireEvent.click(await screen.findByRole('link', { name: es.gym.schedules }))

    expect(window.location.pathname).toBe('/schedule')
    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: es.userStatistics.back })).toHaveAttribute('href', '/gym')
  })

  it('shows the week and the coming closure, without the state chip, to a User without an authorization', async () => {
    await open()

    expect(within(await screen.findByRole('region', { name: t.weeklyTitle })).getByRole('heading', { level: 3, name: 'Lunes' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: t.datedTitle })).getByText('Cerrado por Navidad.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: new RegExp(`^${t.edit}`) })).not.toBeInTheDocument()
    expect(screen.queryByText(t.state.closed)).not.toBeInTheDocument()
  })

  const week = [
    { id: 1, type: 'regular_hours', weekday: 1, start_time: '06:00', end_time: '22:00', text_es: null, text_en: null },
    { id: 2, type: 'athletes_only', weekday: 1, start_time: '05:00', end_time: '06:00', text_es: null, text_en: null },
    { id: 3, type: 'regular_hours', weekday: 2, start_time: '06:00', end_time: '22:00', text_es: null, text_en: null },
    { id: 4, type: 'athletes_only', weekday: 2, start_time: '14:00', end_time: '16:00', text_es: 'Natación', text_en: null },
  ]
  const rows = () => [...document.querySelectorAll('.timeline > li')].map((row) => row.textContent)

  it('shows one day at a time, today first with the time now, and switches days with the buttons', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-08T17:30:00Z')) // Tuesday 1:30 PM in Puerto Rico
    answer = async () => new Response(JSON.stringify({ ...schedule, state: 'athletes_only', dated: [], weekly: week }))
    try {
      await open()

      const group = await screen.findByRole('group', { name: es.userStatistics.dayGroup })
      // Short names on screen, full names for screen readers.
      expect(within(group).getAllByRole('button').map((button) => button.querySelector('[aria-hidden]')?.textContent)).toEqual(['Lun', 'Mar'])
      expect(within(group).getAllByRole('button').map((button) => button.textContent?.trim())).toEqual(['LunLunes', 'Hoy MarMartes'])
      expect(within(group).getByRole('button', { name: 'Hoy Martes' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^Martes$/)
      expect(rows()).toEqual(['Ahora 1:30 PM', '6:00 AM - 2:00 PM', '2:00 PM - 4:00 PMSolo atletasNatación', '4:00 PM - 10:00 PM'])
      expect(document.querySelector('.timeline-now--closed')).toBeNull()
      expect(screen.queryByText(t.state.athletes_only)).not.toBeInTheDocument()
      expect(screen.queryByText(/Actualizado/)).not.toBeInTheDocument()

      fireEvent.click(within(group).getByRole('button', { name: 'Lunes' }))

      expect(within(group).getByRole('button', { name: 'Lunes' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^Lunes$/)
      expect(rows()).toEqual(['5:00 AM - 6:00 AMSolo atletas', '6:00 AM - 10:00 PM'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('puts the time now right above the athletes block it falls in', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-08T18:30:00Z')) // Tuesday 2:30 PM in Puerto Rico
    answer = async () => new Response(JSON.stringify({ ...schedule, dated: [], weekly: week }))
    try {
      await open()

      await screen.findByRole('group', { name: es.userStatistics.dayGroup })
      expect(rows()).toEqual(['6:00 AM - 2:00 PM', 'Ahora 2:30 PM', '2:00 PM - 4:00 PMSolo atletasNatación', '4:00 PM - 10:00 PM'])
      expect(document.querySelector('.timeline-now--closed')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens on the next day with hours when today has none, without the time now', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-12T14:00:00Z')) // Saturday 10:00 AM in Puerto Rico
    answer = async () => new Response(JSON.stringify({ ...schedule, dated: [], weekly: week }))
    try {
      await open()

      const group = await screen.findByRole('group', { name: es.userStatistics.dayGroup })
      expect(within(group).getByRole('button', { name: 'Lunes' })).toHaveAttribute('aria-pressed', 'true')
      expect(within(group).getByRole('button', { name: 'Martes' })).toBeInTheDocument()
      expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^Lunes$/)
      expect(screen.queryByText(/Ahora/)).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['2026-12-09T03:00:00Z', ['6:00 AM - 10:00 PM', 'Ahora 11:00 PM · Cerrado']], // after the last piece
    ['2026-12-08T09:00:00Z', ['Ahora 5:00 AM · Cerrado', '6:00 AM - 10:00 PM']], // before the first
    ['2026-12-08T18:30:00Z', ['6:00 AM - 2:00 PM', 'Ahora 2:30 PM · Cerrado', '3:00 PM - 10:00 PM']], // in a gap
  ])('marks the time now as closed, in grey, at %s', async (time, rows) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(time))
    const tuesday = time === '2026-12-08T18:30:00Z'
      ? [{ id: 3, type: 'regular_hours', weekday: 2, start_time: '06:00', end_time: '14:00', text_es: null, text_en: null },
        { id: 4, type: 'regular_hours', weekday: 2, start_time: '15:00', end_time: '22:00', text_es: null, text_en: null }]
      : [{ id: 3, type: 'regular_hours', weekday: 2, start_time: '06:00', end_time: '22:00', text_es: null, text_en: null }]
    answer = async () => new Response(JSON.stringify({ ...schedule, dated: [], weekly: tuesday }))
    try {
      await open()

      const today = (await screen.findByRole('heading', { level: 3, name: /Martes/ })).closest('.timeline-day') as HTMLElement
      expect([...today.querySelectorAll('.timeline > li')].map((row) => row.textContent)).toEqual(rows)
      expect(today.querySelector('.timeline-now--closed')).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('marks the time now as closed inside the weekly hours when a closure covers today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-08T17:30:00Z')) // Tuesday 1:30 PM in Puerto Rico
    const closure = { id: 9, type: 'closure', starts_at: '2026-12-08T04:00:00.000000Z', ends_at: '2026-12-09T04:00:00.000000Z', text_es: 'Mantenimiento.', text_en: null }
    answer = async () => new Response(JSON.stringify({ ...schedule, state: 'closed', dated: [closure], weekly: week }))
    try {
      await open()

      await screen.findByRole('group', { name: es.userStatistics.dayGroup })
      expect(rows()).toEqual(['Ahora 1:30 PM · Cerrado', '6:00 AM - 2:00 PM', '2:00 PM - 4:00 PMSolo atletasNatación', '4:00 PM - 10:00 PM'])
      expect(document.querySelector('.timeline-now--closed')).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['2026-12-08T13:00:00Z', 'Ahora 9:00 AM · Cerrado'], // regular hours, but today's special hours start at 10
    ['2026-12-08T15:00:00Z', 'Ahora 11:00 AM'], // inside the special hours
  ])('follows today\'s special hours instead of the weekly ones at %s', async (time, mark) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(time))
    const special = { id: 9, type: 'special_hours', starts_at: '2026-12-08T14:00:00.000000Z', ends_at: '2026-12-08T18:00:00.000000Z', text_es: null, text_en: null }
    answer = async () => new Response(JSON.stringify({ ...schedule, dated: [special], weekly: week }))
    try {
      await open()

      await screen.findByRole('group', { name: es.userStatistics.dayGroup })
      expect(rows()).toContain(mark)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the Spanish text to an English reader when there is no English text', async () => {
    profile = { ...member, locale: 'en' }
    await open()

    expect(await screen.findByRole('heading', { level: 1, name: en.schedule.title })).toBeInTheDocument()
    expect(await screen.findByText('Cerrado por Navidad.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Monday' })).toBeInTheDocument()
  })

  it('says when nothing is published', async () => {
    answer = async () => new Response(JSON.stringify({ ...schedule, weekly: [], dated: [] }))
    await open()

    expect(await screen.findByRole('heading', { name: t.emptyTitle })).toBeInTheDocument()
  })

  it('shows the error state with a retry', async () => {
    let fail = true
    answer = async () => fail ? new Response(JSON.stringify({ error: { code: 'server_error' } }), { status: 500 }) : new Response(JSON.stringify(schedule))
    await open()

    expect(await screen.findByRole('heading', { name: es.states.errorTitle })).toBeInTheDocument()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))

    expect(await screen.findByRole('region', { name: t.datedTitle })).toBeInTheDocument()
  })

  it('shows the no connection state when the first load cannot leave the phone', async () => {
    answer = async () => { throw new TypeError('Failed to fetch') }
    await open()

    expect(await screen.findByRole('heading', { name: es.states.offlineTitle })).toBeInTheDocument()
  })
})
