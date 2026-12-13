import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { es } from '../i18n/es'
import { forgetGuide } from './Machines'
import { UserApp } from './UserApp'
import { readFileSync } from 'node:fs'

const styles = readFileSync('src/user/machines.css', 'utf8')

// The machine guide on the phone (#201): the list with a search and body zones, and one page per machine.

const t = es.machineGuide
const account = {
  name: 'María Rodríguez', email: 'm***z@upr.edu', locale: 'es', account_type: null, authorization: null,
  updated_at: '2026-11-07T14:00:00Z',
}
const extension = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Machine Leg Extension', body_parts: ['upper legs'],
  target_muscles: ['quadriceps'], secondary_muscles: ['hamstrings'],
  steps_en: ['Set the seat to fit your body.', 'Straighten your knees to lift the pad.'],
  steps_es: ['Ajusta el asiento a tu cuerpo.', 'Estira las rodillas para subir la almohadilla.'],
}
const row = {
  id: '22222222-2222-4222-8222-222222222222', name: 'Machine Seated Row', body_parts: ['back'],
  target_muscles: ['upper back'], secondary_muscles: ['biceps'], steps_en: ['Pull the handles.'], steps_es: ['Hala las agarraderas.'],
}
const elliptical = {
  id: '33333333-3333-4333-8333-333333333333', name: 'Walk elliptical cross trainer', body_parts: ['cardio'],
  target_muscles: ['cardiovascular system'], secondary_muscles: [], steps_en: [], steps_es: [],
}
type Answer = (path: string) => Promise<Response>
let answer: Answer
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const guide = (machines: object[]) => async (path: string) => path.endsWith('/me') ? json(account)
  : path.endsWith('/user/machines') ? json({ machines }) : new Response(null, { status: 204 })

beforeEach(() => {
  answer = guide([extension, row, elliptical])
  vi.stubGlobal('fetch', vi.fn((path: string) => answer(path)))
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  document.cookie = 'XSRF-TOKEN=test'
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function open(path: string) {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

function cards() {
  return within(screen.getByRole('list', { name: t.list })).queryAllByRole('link')
}

describe('the machine list', () => {
  it('shows each machine as its GIF and name, linked to its page, with a way back to Gimnasio', async () => {
    open('/gym/machines')

    expect(await screen.findByRole('heading', { level: 1, name: t.title })).toBeInTheDocument()
    await screen.findByText('Machine Leg Extension')
    expect(cards()).toHaveLength(3)
    expect(cards()[0]).toHaveAttribute('href', `/gym/machine?id=${extension.id}`)
    expect(cards()[0].querySelector('img')).toHaveAttribute('src', `/api/user/machines/${extension.id}/gif`)
    expect(screen.getByRole('link', { name: es.user.back })).toHaveAttribute('href', '/gym')
    expect(cards()[0].querySelector('img')).toHaveAttribute('alt', '')
  })

  it('loads the first row right away, the rest when near the screen, and the still frame for reduced motion', async () => {
    open('/gym/machines')

    await screen.findByText('Machine Leg Extension')
    expect(cards().map((card) => card.querySelector('img')!.getAttribute('loading'))).toEqual(['eager', 'eager', 'lazy'])
    const still = cards()[0].querySelector('source')
    expect(still).toHaveAttribute('media', '(prefers-reduced-motion: reduce)')
    expect(still).toHaveAttribute('srcset', `/api/user/machines/${extension.id}/still`)
  })

  it('offers only the body zones the machines have, and filters by one', async () => {
    open('/gym/machines')
    await screen.findByText('Machine Leg Extension')
    const zones = screen.getByRole('group', { name: t.zones })

    expect(within(zones).getAllByRole('button').map((button) => button.textContent)).toEqual([t.all, 'Piernas', 'Espalda', 'Cardio'])
    expect(within(zones).getByRole('button', { name: t.all })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(zones).getByRole('button', { name: 'Espalda' }))

    expect(within(zones).getByRole('button', { name: 'Espalda' })).toHaveAttribute('aria-pressed', 'true')
    expect(cards().map((card) => card.textContent)).toEqual(['Machine Seated Row'])
    expect(screen.getByText(t.count(1))).toBeInTheDocument()

    fireEvent.click(within(zones).getByRole('button', { name: 'Espalda' }))

    expect(cards()).toHaveLength(3)
  })

  it('searches by name, with the zone too, and says when nothing matches', async () => {
    open('/gym/machines')
    await screen.findByText('Machine Leg Extension')
    const search = screen.getByRole('searchbox', { name: t.search })

    fireEvent.change(search, { target: { value: 'ROW' } })
    expect(cards().map((card) => card.textContent)).toEqual(['Machine Seated Row'])

    fireEvent.click(screen.getByRole('button', { name: 'Piernas' }))
    expect(screen.getByText(t.noMatch)).toBeInTheDocument()
  })

  it('says when the guide has no machines', async () => {
    answer = guide([])
    open('/gym/machines')

    expect(await screen.findByText(t.empty)).toBeInTheDocument()
  })

  it('offers to retry when the list does not load', async () => {
    answer = async (path) => path.endsWith('/me') ? json(account) : json({ error: { code: 'server_error' } }, 500)
    open('/gym/machines')

    expect(await screen.findByText(t.failed)).toBeInTheDocument()
    answer = guide([row])
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))

    expect(await screen.findByText('Machine Seated Row')).toBeInTheDocument()
  })
})

describe('one machine', () => {
  it('shows the GIF, the numbered steps and the muscles in Spanish, with a way back to the list', async () => {
    open(`/gym/machine?id=${extension.id}`)

    expect(await screen.findByRole('heading', { level: 1, name: 'Machine Leg Extension' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: es.user.back })).toHaveAttribute('href', '/gym/machines')
    const steps = within(screen.getByRole('region', { name: t.howTo })).getAllByRole('listitem')
    expect(steps.map((step) => step.textContent)).toEqual(['1Ajusta el asiento a tu cuerpo.', '2Estira las rodillas para subir la almohadilla.'])
    const muscles = screen.getByRole('region', { name: t.muscles })
    expect(within(muscles).getByText('Cuádriceps')).toHaveClass('machine-guide__muscle-names--main')
    expect(within(muscles).getByText('Isquiotibiales')).toBeInTheDocument()
    // The drawing repeats the names, so screen readers skip it.
    expect(muscles.querySelector('.machine-guide__body')).toHaveAttribute('aria-hidden', 'true')
  })

  it('names the machine in the large GIF, while the GIFs in the list stay decorative next to their names', async () => {
    open(`/gym/machine?id=${extension.id}`)

    const large = await screen.findByRole('img', { name: 'Machine Leg Extension' })
    expect(large).toHaveAttribute('src', `/api/user/machines/${extension.id}/gif`)
    expect(large).toHaveAttribute('loading', 'eager')
  })

  it('shows the English steps and muscles to a User who reads in English', async () => {
    answer = async (path) => path.endsWith('/me') ? json({ ...account, locale: 'en' }) : guide([extension])(path)
    open(`/gym/machine?id=${extension.id}`)

    expect(await screen.findByText('Set the seat to fit your body.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: en.machineGuide.howTo })).toBeInTheDocument()
    expect(screen.getByText('Quadriceps')).toBeInTheDocument()
  })

  it('leaves out the steps and the drawing when the machine has none to show', async () => {
    open(`/gym/machine?id=${elliptical.id}`)

    expect(await screen.findByRole('heading', { level: 1, name: 'Walk elliptical cross trainer' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: t.howTo })).not.toBeInTheDocument()
    expect(screen.getByText('Sistema cardiovascular')).toBeInTheDocument()
    expect(document.querySelector('.machine-guide__body')).toBeNull()
  })

  it('says so when the machine left the guide', async () => {
    open('/gym/machine?id=44444444-4444-4444-8444-444444444444')

    expect(await screen.findByText(t.notFoundTitle)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.backToList })).toHaveAttribute('href', '/gym/machines')
  })

  it('opens from the list', async () => {
    open('/gym/machines')

    fireEvent.click(await screen.findByRole('link', { name: 'Machine Seated Row' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Machine Seated Row' })).toBeInTheDocument()
    expect(window.location.search).toBe(`?id=${row.id}`)
  })

  it('opens from the list without connection, with the guide the list loaded marked as not current', async () => {
    open('/gym/machines')
    await screen.findByText('Machine Leg Extension')
    const calls = vi.mocked(fetch).mock.calls.length

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    act(() => { window.dispatchEvent(new Event('offline')) })
    expect(screen.getByText('Machine Seated Row')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Machine Seated Row' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Machine Seated Row' })).toBeInTheDocument()
    expect(screen.getByText('Hala las agarraderas.')).toBeInTheDocument()
    expect(document.querySelector('.gym-caption')).toHaveTextContent(t.stale('').split('.')[0])
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls)
  })
})

describe('forgetting the guide', () => {
  it('drops the remembered guide, so the next User offline sees no stale machines', async () => {
    window.history.replaceState({}, '', '/gym/machines')
    const first = render(<UserApp />)
    await screen.findByText('Machine Leg Extension')
    first.unmount()

    forgetGuide()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    render(<UserApp />)
    await screen.findByRole('heading', { level: 1, name: t.title })
    expect(screen.queryByText('Machine Leg Extension')).not.toBeInTheDocument()
  })
})

it('keeps the large animation at most 240 px wide, centered, and the list thumbnails at 180 px', () => {
  expect(styles).toMatch(/\.machine-guide__gif--large \{[^}]*max-width: 240px;[^}]*margin-inline: auto;/)
  expect(styles).toMatch(/\.machine-guide__gif \{[^}]*max-width: 180px;[^}]*aspect-ratio: 1;/)
})
