import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserApp } from './UserApp'
import styles from './checkIn.css?raw'
/** The name is split so its last word stays with the badge; match the whole name on its paragraph. */
const fullName = (name: string) => (_: string, element: Element | null) => element?.tagName === 'P' && element.textContent === name

const member = {
  name: 'Daniel Rivera', email: 'daniel@email.com', locale: 'es',
  authorization: { type: 'paid', term: '[Período actual]' }, updated_at: '2026-11-07T14:00:00Z',
}
const athlete = { ...member, name: 'Valeria Ramos', email: 'valeria@upr.edu', authorization: { type: 'athlete', term: '[Período actual]' } }
const period = { starts_at: '2026-11-07T18:00:00Z', ends_at: '2026-11-07T20:00:00Z' }
const session = { id: 1, started_at: '2026-11-07T16:42:00Z', status: 'active' }
const idle = { session: null, athletes_period: null, account_type: 'member' }

type Answer = (path: string, init?: RequestInit) => Promise<Response>
let status: object
let account: object | undefined
let post: Answer
let position: (success: PositionCallback, failure: PositionErrorCallback, options?: PositionOptions) => void
const json = (body: unknown, code = 200) => new Response(JSON.stringify(body), { status: code })
const refuse = (code: string, details?: object, httpStatus = 422) => json({ error: { code, details } }, httpStatus)

beforeEach(() => {
  status = idle
  account = undefined
  post = async () => json({ ...idle, session }, 201)
  position = (success) => success({ coords: { latitude: 18.2101, longitude: -67.1408, accuracy: 12 } } as GeolocationPosition)
  vi.stubGlobal('fetch', vi.fn((path: string, init?: RequestInit) => {
    if (path.endsWith('/me')) return Promise.resolve(json(account ?? ((status as { account_type: string }).account_type === 'athlete' ? athlete : member)))
    if (path.endsWith('/check-in') && init?.method === 'POST') return post(path, init)
    if (path.endsWith('/check-in')) return Promise.resolve(json(status))
    return Promise.resolve(new Response(null, { status: 204 }))
  }))
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true, value: { getCurrentPosition: vi.fn((s: PositionCallback, f: PositionErrorCallback, o?: PositionOptions) => position(s, f, o)) },
  })
  document.cookie = 'XSRF-TOKEN=test'
  localStorage.clear()
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

async function open() {
  window.history.replaceState({}, '', '/check-in')
  render(<UserApp />)
  return screen.findByRole('heading', { name: 'Check-in', level: 1 })
}

function hold(milliseconds = 1000) {
  vi.useFakeTimers()
  const button = screen.getByRole('button', { name: 'Mantén presionado para entrar' })
  fireEvent.keyDown(button, { key: ' ' })
  act(() => { vi.advanceTimersByTime(milliseconds) })
  vi.useRealTimers()
  return button
}

const geolocation = () => navigator.geolocation.getCurrentPosition as ReturnType<typeof vi.fn>

describe('U-01 Check In', () => {
  it('keeps the offline retry when the mount profile fails and the status succeeds', async () => {
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation() as Answer
    let resolveStatus!: (response: Response) => void
    const pendingStatus = new Promise<Response>((resolve) => { resolveStatus = resolve })
    let offline = true
    fetchMock.mockImplementation((path, init) => {
      if (String(path).endsWith('/me') && offline) return Promise.reject(new TypeError('network'))
      if (String(path).endsWith('/check-in')) return pendingStatus
      return original(String(path), init)
    })
    await open()
    await screen.findByRole('heading', { name: 'Necesitas conexión' })

    await act(async () => { resolveStatus(json(idle)) })

    expect(screen.getByRole('heading', { name: 'Necesitas conexión' })).toBeInTheDocument()
    expect(screen.getAllByRole('status').some((region) => region.textContent?.includes('Necesitas conexión'))).toBe(true)
    expect(screen.getByRole('button', { name: 'Reintentar conexión' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()

    offline = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar conexión' }))
    expect(await screen.findByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
  })

  it('shows the existing error and retries the profile and status after a mount profile failure', async () => {
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation() as Answer
    let failing = true
    let resolveProfile!: (response: Response) => void
    const pendingProfile = new Promise<Response>((resolve) => { resolveProfile = resolve })
    fetchMock.mockImplementation((path, init) => {
      if (String(path).endsWith('/me')) return failing ? Promise.resolve(refuse('server_error', undefined, 500)) : pendingProfile
      return original(String(path), init)
    })
    await open()

    expect(await screen.findByRole('heading', { name: 'No pudimos enviar la solicitud' })).toBeInTheDocument()
    expect(screen.getByText('Algo salió mal de nuestro lado. Intenta más tarde.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('No pudimos enviar la solicitud')
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
    const profileRequests = fetchMock.mock.calls.filter(([path]) => String(path).endsWith('/me')).length
    const statusRequests = fetchMock.mock.calls.filter(([path]) => String(path).endsWith('/check-in')).length
    failing = false
    fireEvent.click(screen.getByRole('button', { name: 'Intentar de nuevo' }))

    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => String(path).endsWith('/me'))).toHaveLength(profileRequests + 1))
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
    resolveProfile(json(member))
    expect(await screen.findByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => String(path).endsWith('/check-in'))).toHaveLength(statusRequests + 1))
    expect(screen.queryByRole('heading', { name: 'No pudimos enviar la solicitud' })).not.toBeInTheDocument()
    expect(geolocation()).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'POST' }))
  })

  it('reloads the profile on opening Check In before offering the hold button', async () => {
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation() as Answer
    let resolveProfile!: (response: Response) => void
    const pendingProfile = new Promise<Response>((resolve) => { resolveProfile = resolve })
    let profileRequests = 0
    fetchMock.mockImplementation((path, init) => {
      if (String(path).endsWith('/me')) {
        profileRequests += 1
        return profileRequests === 1 ? Promise.resolve(json({ ...athlete, authorization: null })) : pendingProfile
      }
      return original(String(path), init)
    })
    status = { ...idle, account_type: 'athlete' }
    window.history.replaceState({}, '', '/account')
    render(<UserApp />)
    await screen.findByText(athlete.name)

    fireEvent.click(screen.getByRole('link', { name: 'Check-in' }))
    await screen.findByRole('heading', { name: 'Check-in', level: 1 })
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
    resolveProfile(json(athlete))
    expect(await screen.findByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
  })

  it.each(['paid', 'manual', 'athlete', null])('shows no access before a press when the %s account has no current authorization', async (type) => {
    account = { ...(type === 'athlete' ? athlete : member), account_type: type, authorization: null }
    status = { ...idle, account_type: type === 'athlete' ? 'athlete' : 'member', athletes_period: { ...period, state: 'active' } }
    await open()

    expect(await screen.findByRole('heading', { name: type === 'athlete' ? 'Tu acceso de atleta no está vigente' : 'Tu acceso no está vigente' })).toBeInTheDocument()
    expect(screen.getByText(type === 'athlete' ? 'Ver información de contacto' : 'Revisar mi acceso')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Autorización activa' })).not.toBeInTheDocument()
    expect(geolocation()).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'POST' }))
  })

  it('keeps an open visit visible without current authorization', async () => {
    account = { ...athlete, account_type: 'athlete', authorization: null }
    status = { ...idle, account_type: 'athlete', session }
    await open()

    expect(await screen.findByText('Sesión activa', { selector: '.check-in-id__state span' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tu acceso de atleta no está vigente' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
    expect(geolocation()).not.toHaveBeenCalled()
  })

  it('does not offer Check In until the status has loaded', async () => {
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation() as Answer
    let resolveStatus!: (response: Response) => void
    const pendingStatus = new Promise<Response>((resolve) => { resolveStatus = resolve })
    fetchMock.mockImplementation((path, init) => String(path).endsWith('/check-in') ? pendingStatus : original(String(path), init))
    await open()

    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
    resolveStatus(json(idle))
    expect(await screen.findByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
  })

  it.each([999, 1001])('advances the duration one second at a time with %i ms timer jitter (999 reproduces GI-07, 1001 is a regression guard)', async (interval) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.parse(session.started_at) + 500))
    status = { ...idle, session }

    window.history.replaceState({}, '', '/check-in')
    await act(async () => { render(<UserApp />) })
    expect(screen.getByText('00:00:00')).toBeInTheDocument()

    for (let second = 1; second <= 6; second += 1) {
      await act(async () => { vi.advanceTimersByTime(interval) })
      expect(screen.getByText(`00:00:0${second}`)).toBeInTheDocument()
    }
  })

  it('shows every second from 00:00:01 to 00:00:06 when the clock sits 10 ms before a boundary and ticks alternate 1005 and 995 ms', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.parse(session.started_at) + 990))
    status = { ...idle, session }

    window.history.replaceState({}, '', '/check-in')
    await act(async () => { render(<UserApp />) })
    expect(screen.getByText('00:00:00')).toBeInTheDocument()

    for (let second = 1; second <= 6; second += 1) {
      await act(async () => { vi.advanceTimersByTime(second % 2 === 1 ? 1005 : 995) })
      expect(screen.getByText(`00:00:0${second}`)).toBeInTheDocument()
    }
  })

  it.each([1000, 2000])('keeps the duration monotonic when a server sync is %i ms behind', async (lag) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.parse(session.started_at) + 4000))
    status = { ...idle, session }
    window.history.replaceState({}, '', '/check-in')
    await act(async () => { render(<UserApp />) })
    expect(screen.getByText('00:00:04')).toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(1030) })
    expect(screen.getByText('00:00:05')).toBeInTheDocument()

    const fetchMock = fetch as ReturnType<typeof vi.fn>
    const original = fetchMock.getMockImplementation() as Answer
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      const response = await original(path, init)
      if (path.endsWith('/check-in')) response.headers.set('Date', new Date(Date.now() - lag).toUTCString())
      return response
    })
    await act(async () => { vi.advanceTimersByTime(100) })
    const requests = fetchMock.mock.calls.length
    await act(async () => { fireEvent(document, new Event('visibilitychange')) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(requests)
    expect(screen.getByText('00:00:05')).toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(900) })
    expect(screen.getByText(lag === 1000 ? '00:00:06' : '00:00:05')).toBeInTheDocument()
  })

  it.each([false, true])('only reloads the status when retrying an offline load (active visit: %s)', async (active) => {
    const fetchMock = fetch as ReturnType<typeof vi.fn>
    const original = fetchMock.getMockImplementation() as Answer
    let connected = false
    fetchMock.mockImplementation((path: string, init?: RequestInit) =>
      path.endsWith('/check-in') && !connected ? Promise.reject(new TypeError('network')) : original(path, init))
    await open()
    const retry = await screen.findByRole('button', { name: 'Reintentar conexión' })
    status = active ? { ...idle, session } : idle
    connected = true
    fireEvent.click(retry)

    if (active) await screen.findByText('Sesión activa', { selector: '.check-in-id__state span' })
    else await screen.findByRole('button', { name: 'Mantén presionado para entrar' })
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/check-in'), expect.anything())
    expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'POST' }))
    expect(geolocation()).not.toHaveBeenCalled()

    if (!active) {
      hold()
      await screen.findByText('¡Tu entrada quedó registrada!', { selector: '.check-in-lead' })
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/check-in'), expect.objectContaining({ method: 'POST' }))
      expect(geolocation()).toHaveBeenCalledTimes(1)
    }
  })

  it('mounts offline, shows Necesitas conexión and loads when reconnected', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await open()
    expect(await screen.findByRole('heading', { name: 'Necesitas conexión' })).toBeInTheDocument()
    expect(screen.getByText('Conéctate a internet para verificar y registrar tu entrada.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar conexión' })).toBeInTheDocument()

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    fireEvent(window, new Event('online'))
    expect(await screen.findByRole('heading', { name: 'Registra tu entrada' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Necesitas conexión' })).not.toBeInTheDocument()
  })

  it('recovers without a tap when it mounts offline, the profile load fails and the connection returns', async () => {
    const fetchMock = fetch as ReturnType<typeof vi.fn>
    const original = fetchMock.getMockImplementation() as Answer
    let connected = false
    fetchMock.mockImplementation((path: string, init?: RequestInit) =>
      !connected ? Promise.reject(new TypeError('network')) : original(path, init))
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await open()
    await screen.findByRole('heading', { name: 'Necesitas conexión' })

    connected = true
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    fireEvent(window, new Event('online'))

    expect(await screen.findByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Necesitas conexión' })).not.toBeInTheDocument()
  })

  it('shows the no-access panel, never the hold button, when it recovers offline with no authorization', async () => {
    account = { ...member, authorization: null }
    const fetchMock = fetch as ReturnType<typeof vi.fn>
    const original = fetchMock.getMockImplementation() as Answer
    let connected = false
    fetchMock.mockImplementation((path: string, init?: RequestInit) =>
      !connected ? Promise.reject(new TypeError('network')) : original(path, init))
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await open()
    await screen.findByRole('heading', { name: 'Necesitas conexión' })
    let holdShown = false
    const watcher = new MutationObserver(() => { if (screen.queryByRole('button', { name: 'Mantén presionado para entrar' })) holdShown = true })
    watcher.observe(document.body, { childList: true, subtree: true, attributes: true })

    connected = true
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    fireEvent(window, new Event('online'))

    expect(await screen.findByRole('heading', { name: 'Tu acceso no está vigente' })).toBeInTheDocument()
    watcher.disconnect()
    expect(holdShown).toBe(false)
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Necesitas conexión' })).not.toBeInTheDocument()
  })

  it('shows the offline problem when disconnected before the first status loads', async () => {
    const fetchMock = fetch as ReturnType<typeof vi.fn>
    const original = fetchMock.getMockImplementation() as Answer
    fetchMock.mockImplementation((path: string, init?: RequestInit) =>
      path.endsWith('/check-in') ? new Promise<Response>(() => {}) : original(path, init))
    await open()
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/check-in'), expect.anything()))

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    fireEvent(window, new Event('offline'))
    expect(await screen.findByRole('heading', { name: 'Necesitas conexión' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar conexión' })).toBeInTheDocument()

    fetchMock.mockImplementation(original)
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    fireEvent(window, new Event('online'))
    expect(await screen.findByRole('heading', { name: 'Registra tu entrada' })).toBeInTheDocument()
  })

  it('keeps the loaded ready screen when the connection drops', async () => {
    await open()
    await screen.findByText('¿Listo para entrenar?')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    fireEvent(window, new Event('offline'))
    await act(async () => {})
    expect(screen.queryByRole('heading', { name: 'Necesitas conexión' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
  })

  it('keeps an existing refusal when the connection drops and returns', async () => {
    post = async () => refuse('check_in_no_authorization')
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: 'Tu acceso no está vigente' })).toBeInTheDocument()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    fireEvent(window, new Event('offline'))
    await act(async () => {})
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    fireEvent(window, new Event('online'))
    await act(async () => {})
    expect(screen.getByRole('heading', { name: 'Tu acceso no está vigente' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Necesitas conexión' })).not.toBeInTheDocument()
  })

  it('shows the member initial state (4104:95)', async () => {
    await open()
    expect(await screen.findByText('¿Listo para entrenar?')).toBeInTheDocument()
    expect(await screen.findByText(fullName('Daniel Rivera'))).toBeInTheDocument()
    expect(screen.getByText('Miembro')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Autorización activa' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Registra tu entrada' })).toBeInTheDocument()
    expect(screen.getByText('Confirma tu llegada al gimnasio.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
    expect(screen.getByText('Necesitaremos verificar tu ubicación.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Check-in' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Mi cuenta' })).not.toHaveAttribute('aria-current')
  })

  it('keeps the visit-ended screen dismissed after the app is reopened', async () => {
    status = { ...idle, last_session: { id: 7, started_at: '2026-11-07T16:42:00Z', ended_at: '2026-11-07T18:00:00Z', end_reason: 'checked_out' } }
    window.history.replaceState({}, '', '/check-in')
    const view = render(<UserApp />)
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }))
    expect(await screen.findByText('¿Listo para entrenar?')).toBeInTheDocument()
    view.unmount()
    render(<UserApp />)
    expect(await screen.findByText('¿Listo para entrenar?')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continuar' })).not.toBeInTheDocument()
  })

  it('shows one date line on the visit-ended screen when the visit was on another day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-09T15:00:00Z'))
    status = { ...idle, last_session: { id: 7, started_at: '2026-11-07T16:42:00Z', ended_at: '2026-11-07T18:00:00Z', end_reason: 'checked_out' } }
    await open()
    expect(await screen.findByText('7 nov 2026', { selector: '.check-in-id__small' })).toBeInTheDocument()
    vi.useRealTimers()
  })

  it('shows no date line on the visit-ended screen when the visit was today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-07T19:00:00Z'))
    status = { ...idle, last_session: { id: 7, started_at: '2026-11-07T16:42:00Z', ended_at: '2026-11-07T18:00:00Z', end_reason: 'checked_out' } }
    await open()
    expect(await screen.findByRole('button', { name: 'Continuar' })).toBeInTheDocument()
    expect(screen.queryByText('7 nov 2026')).not.toBeInTheDocument()
    expect(screen.queryByText('Hoy')).not.toBeInTheDocument()
    vi.useRealTimers()
  })

  it('shows the athlete initial state (4104:173)', async () => {
    status = { ...idle, account_type: 'athlete' }
    await open()
    expect(await screen.findByText('Atleta')).toBeInTheDocument()
    expect(await screen.findByText(fullName('Valeria Ramos'))).toBeInTheDocument()
    expect(document.querySelector('.check-in--athlete')).not.toBeNull()
  })

  it('cancels when the press ends before one second (4104:251)', async () => {
    await open()
    await screen.findByText('¿Listo para entrenar?')
    vi.useFakeTimers()
    const button = screen.getByRole('button', { name: 'Mantén presionado para entrar' })
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 })
    act(() => { vi.advanceTimersByTime(600) })
    expect(button).toHaveAccessibleName('Mantén presionado…')
    fireEvent.pointerUp(button, { pointerId: 1 })
    act(() => { vi.advanceTimersByTime(1000) })
    vi.useRealTimers()
    expect(button).toHaveAccessibleName('Mantén presionado para entrar')
    expect(geolocation()).not.toHaveBeenCalled()
  })

  it('asks for a precise location after one second and shows the drawn confirmation (4104:719)', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByText('¡Tu entrada quedó registrada!', { selector: '.check-in-lead' })).toBeInTheDocument()
    expect(geolocation().mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 })
    const request = (fetch as ReturnType<typeof vi.fn>).mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(JSON.parse(request[1].body)).toEqual({ latitude: 18.2101, longitude: -67.1408, accuracy: 12 })
    expect(screen.getByText('Sesión activa')).toBeInTheDocument()
    expect(screen.getByText('12:42 PM')).toBeInTheDocument()
    expect(screen.getByText('Duración')).toBeInTheDocument()
    expect(screen.getByText('Muestra esta tarjeta al personal.')).toBeInTheDocument()
    expect(screen.getByText('El personal registra tu salida.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('¡Tu entrada quedó registrada!')
    status = { ...idle, session }
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    fireEvent(window, new Event('offline'))
    expect(document.querySelector('.visually-hidden[role="status"]')).toBeEmptyDOMElement()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    fireEvent(window, new Event('online'))
    await waitFor(() => expect(screen.getByText('Sesión activa')).toBeInTheDocument())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(storage).not.toHaveBeenCalled()
  })

  it('shows and announces the locating and registering states (4363:4027, 4363:4121)', async () => {
    let found!: PositionCallback
    let saved!: () => void
    position = (success) => { found = success }
    post = () => new Promise((resolve) => { saved = () => resolve(json({ ...idle, session }, 201)) })
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByText('Estamos procesando tu Check-in')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Obteniendo ubicación…' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('heading', { name: 'Obteniendo ubicación' })).toBeInTheDocument()
    expect(screen.getByText('Confirmamos tu llegada al gimnasio.')).toBeInTheDocument()
    expect(screen.getByText('Permite la ubicación si el navegador lo solicita.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Obteniendo ubicación')
    expect(screen.getByText(fullName('Daniel Rivera'))).toBeInTheDocument()

    act(() => { found({ coords: { latitude: 18.2101, longitude: -67.1408, accuracy: 12 } } as GeolocationPosition) })
    expect(await screen.findByRole('button', { name: 'Registrando entrada…' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Registrando entrada' })).toBeInTheDocument()
    expect(screen.getByText('Guardamos la hora de tu entrada.')).toBeInTheDocument()
    expect(screen.getByText('Espera la confirmación antes de entrar.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Registrando entrada')

    act(() => { saved() })
    expect(await screen.findByText('¡Tu entrada quedó registrada!', { selector: '.check-in-lead' })).toBeInTheDocument()
  })

  it('registers on a click from assistive technology but not on a quick tap', async () => {
    await open()
    await screen.findByText('¿Listo para entrenar?')
    const button = screen.getByRole('button', { name: 'Mantén presionado para entrar' })
    fireEvent.click(button, { detail: 1 })
    expect(geolocation()).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(await screen.findByText('¡Tu entrada quedó registrada!', { selector: '.check-in-lead' })).toBeInTheDocument()
    expect(geolocation()).toHaveBeenCalledTimes(1)
  })

  it('shows the athletes-only notice on the confirmation (REQ-F-83)', async () => {
    status = { ...idle, session, athletes_period: { state: 'upcoming', ...period } }
    await open()
    const notice = (await screen.findByText(/Próximo horario exclusivo de atletas/)).closest('p')!
    expect(notice).toHaveTextContent(/· 2:00 PM - 4:00 PM$/)
    expect(screen.getByText('Sesión activa')).toBeInTheDocument()
  })

  it('shows the athletes-only notice that comes with a new Check In (REQ-F-83)', async () => {
    post = async () => json({ ...idle, session, athletes_period: { state: 'upcoming', ...period } }, 201)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByText(/Próximo horario exclusivo de atletas/)).toBeInTheDocument()
  })

  it('opens the confirmation without asking for location when a session is active (4199:3403)', async () => {
    status = { ...idle, account_type: 'athlete', session }
    await open()
    expect(await screen.findByText('Sesión activa', { selector: '.check-in-id__state span' })).toBeInTheDocument()
    expect(document.querySelector('.check-in--confirmed.check-in--athlete')).not.toBeNull()
    expect(geolocation()).not.toHaveBeenCalled()
  })

  it.each([
    ['check_in_no_authorization', 'Tu acceso no está vigente', 'No encontramos una autorización vigente para registrar tu entrada.', 'Revisar mi acceso'],
    ['check_in_gym_closed', 'El gimnasio está cerrado', 'Consulta los horarios y los avisos antes de tu próxima visita.', 'Ver horarios'],
    ['check_in_photo_required', 'Necesitamos una foto nueva', 'Actualiza tu foto para el nuevo término antes de registrar tu entrada.', 'Actualizar foto'],
    ['check_in_photo_pending', 'Tu foto necesita actualizarse', 'El personal marcó tu foto como pendiente. Carga una foto nueva desde tu teléfono.', 'Actualizar foto'],
    ['location_required', 'No pudimos obtener tu ubicación', 'Espera un momento y vuelve a intentarlo desde el gimnasio.', 'Intentar de nuevo'],
    ['check_in_low_accuracy', 'Necesitamos mayor precisión', 'La ubicación recibida no tiene suficiente precisión para confirmar tu llegada.', 'Intentar de nuevo'],
    ['check_in_outside_boundary', 'Acércate al gimnasio', 'Debes estar dentro del área del gimnasio para registrar tu entrada.', 'Intentar de nuevo'],
  ])('shows the drawn refusal for %s', async (code, title, text, action) => {
    post = async () => refuse(code)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
    // The problem card says what is wrong, so no line above it repeats that something needs a look.
    expect(document.querySelector('.check-in-lead')).toBeNull()
    expect(screen.getByText(action)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(title)
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Check-in', level: 1 })))
  })

  it('hides the authorization mark and links to the renewal screen when access is not current (4106:1284, #24)', async () => {
    post = async () => refuse('check_in_no_authorization')
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('link', { name: 'Revisar mi acceso' })).toHaveAttribute('href', '/access')
    expect(screen.queryByRole('img', { name: 'Autorización activa' })).toBeNull()
  })

  it('shows the athlete authorization text (4199:4067)', async () => {
    status = { ...idle, account_type: 'athlete' }
    post = async () => refuse('check_in_no_authorization')
    await open()
    await screen.findByText('Atleta')
    hold()
    expect(await screen.findByRole('heading', { name: 'Tu acceso de atleta no está vigente' })).toBeInTheDocument()
    expect(screen.getByText('No encontramos una autorización de atleta vigente. Consulta con el personal para revisar tu acceso.')).toBeInTheDocument()
    // It opens C-04, the facility information with the gym's contact number (#200).
    expect(screen.getByRole('link', { name: 'Ver información de contacto' })).toHaveAttribute('href', '/gym/information')
  })

  it('shows a denied location permission with retry and help (4433:4364)', async () => {
    position = (_, failure) => failure({ code: 1 } as GeolocationPositionError)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: 'Activa el permiso de ubicación' })).toBeInTheDocument()
    // The problem card says what is wrong, so no line above it repeats that something needs a look.
    expect(document.querySelector('.check-in-lead')).toBeNull()
    expect(screen.getByText('Activa el permiso de ubicación en los ajustes del navegador. Luego pulsa Reintentar para continuar con tu Check-in.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver cómo activar ubicación' })).toBeInTheDocument()
    expect(screen.getByText('En la PWA, abre los ajustes del sitio desde el navegador.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'POST' }))
  })

  it('asks for location again and continues the Check In from the denied screen', async () => {
    position = (_, failure) => failure({ code: 1 } as GeolocationPositionError)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    const retry = await screen.findByRole('button', { name: 'Reintentar' })
    position = (success) => success({ coords: { latitude: 18.2101, longitude: -67.1408, accuracy: 12 } } as GeolocationPosition)
    fireEvent.click(retry)
    expect(await screen.findByText('¡Tu entrada quedó registrada!', { selector: '.check-in-lead' })).toBeInTheDocument()
  })

  it('opens the location help as a modal dialog, traps Tab, closes with Escape and returns focus (4459:4335)', async () => {
    position = (_, failure) => failure({ code: 1 } as GeolocationPositionError)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    const opener = await screen.findByRole('button', { name: 'Ver cómo activar ubicación' })
    opener.focus()
    fireEvent.click(opener)

    const dialog = screen.getByRole('dialog', { name: 'Activa tu ubicación' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveFocus()
    expect(within(dialog).getByText('Sigue los pasos de tu navegador y vuelve para reintentar.')).toBeInTheDocument()
    expect(within(dialog).getAllByRole('heading').map((heading) => [heading.tagName, heading.textContent])).toEqual([
      ['H2', 'Activa tu ubicación'], ['H3', 'iPhone · Safari'], ['H3', 'Android · Chrome'],
    ])
    const lists = within(dialog).getAllByRole('list')
    expect(lists.map((list) => list.tagName)).toEqual(['OL', 'OL'])
    expect(within(lists[0]).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Abre este sitio en Safari.', 'Menú de página → Configuración del sitio web.', 'Ubicación → Permitir.',
    ])
    expect(within(lists[1]).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Abre este sitio en Chrome.', 'Información del sitio → Permisos.', 'Ubicación → Permitir.',
    ])
    expect(within(dialog).getByText('Activa también la ubicación del dispositivo. Si usas la app instalada, revisa el permiso desde el navegador.')).toBeInTheDocument()

    const close = within(dialog).getByRole('button', { name: 'Cerrar ayuda' })
    close.focus()
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(dialog).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(close).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()

    fireEvent.click(opener)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ayuda' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it.each(['button', 'Escape'])('returns focus to the unfocused location help opener after closing with %s', async (closeWith) => {
    position = (_, failure) => failure({ code: 1 } as GeolocationPositionError)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    const opener = await screen.findByRole('button', { name: 'Ver cómo activar ubicación' })
    ;(document.activeElement as HTMLElement).blur()
    expect(document.body).toHaveFocus()
    fireEvent.click(opener)
    expect(screen.getByRole('dialog')).toHaveFocus()

    if (closeWith === 'Escape') fireEvent.keyDown(document, { key: 'Escape' })
    else fireEvent.click(screen.getByRole('button', { name: 'Cerrar ayuda' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it.each([[2], [3]])('shows an unavailable location for geolocation error %i (4106:1597)', async (code) => {
    position = (_, failure) => failure({ code } as GeolocationPositionError)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: 'No pudimos obtener tu ubicación' })).toBeInTheDocument()
  })

  it('shows no connection when registering and checks the session before retrying (4106:1789)', async () => {
    post = async () => { throw new TypeError('network') }
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: 'Necesitas conexión' })).toBeInTheDocument()
    expect(screen.getByText('Sin conexión · Datos no actualizados')).toBeInTheDocument()
    expect(screen.getByText('Conéctate a internet para verificar y registrar tu entrada.')).toBeInTheDocument()
    status = { ...idle, session }
    geolocation().mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar conexión' }))
    expect(await screen.findByText('Sesión activa', { selector: '.check-in-id__state span' })).toBeInTheDocument()
    expect(geolocation()).not.toHaveBeenCalled()
  })

  it('retries the location causes with a new location', async () => {
    post = async () => refuse('check_in_outside_boundary')
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    await screen.findByRole('heading', { name: 'Acércate al gimnasio' })
    post = async () => json({ ...idle, session }, 201)
    fireEvent.click(screen.getByRole('button', { name: 'Intentar de nuevo' }))
    expect(await screen.findByText('¡Tu entrada quedó registrada!', { selector: '.check-in-lead' })).toBeInTheDocument()
    expect(geolocation()).toHaveBeenCalledTimes(2)
  })

  it('shows the athletes notice an hour before the exclusive period (4105:554)', async () => {
    status = { ...idle, athletes_period: { state: 'upcoming', ...period } }
    await open()
    const notice = (await screen.findByText(/Próximo horario exclusivo de atletas/)).closest('p')!
    expect(notice).toHaveTextContent(/· 2:00 PM - 4:00 PM$/)
    expect(screen.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
  })

  it.each(['check_in_photo_required', 'check_in_photo_pending'])('links Actualizar foto to the photo screen for %s (#24)', async (code) => {
    post = async () => refuse(code)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('link', { name: 'Actualizar foto' })).toHaveAttribute('href', '/account/photo')
  })

  it('asks an athlete still on the roster in a new term for the term photo, not the no-access panel (#24)', async () => {
    account = { ...athlete, account_type: 'athlete', authorization: null, photo_update: 'term' }
    status = { ...idle, account_type: 'athlete' }
    await open()

    expect(await screen.findByRole('heading', { name: 'Necesitamos una foto nueva' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Actualizar foto' })).toHaveAttribute('href', '/account/photo')
    expect(screen.queryByRole('heading', { name: 'Tu acceso de atleta no está vigente' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).not.toBeInTheDocument()
  })

  it('links Ver horarios to the schedules screen when the gym is closed (#199)', async () => {
    post = async () => refuse('check_in_gym_closed')
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('link', { name: 'Ver horarios' })).toHaveAttribute('href', '/schedule')
  })

  it('shows members when they can enter during the exclusive period (4105:639)', async () => {
    status = { ...idle, athletes_period: { state: 'active', ...period } }
    await open()
    expect(await screen.findByText('Consulta tu próximo acceso')).toBeInTheDocument()
    const panel = screen.getByRole('heading', { name: 'Ahora entrenan los atletas' }).parentElement!
    for (const text of ['Horario exclusivo · 2:00 PM - 4:00 PM', 'Podrás registrar tu entrada', 'A partir de las 4:00 PM', 'Tu membresía sigue vigente.', 'Ver horarios']) {
      expect(within(panel).getByText(text)).toBeInTheDocument()
    }
    expect(within(panel).getByRole('link', { name: 'Ver horarios' })).toHaveAttribute('href', '/schedule')
    expect(screen.getByText('Check-in disponible al terminar este periodo.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mantén presionado para entrar' })).toBeNull()
  })

  it('keeps the entry action for athletes during the exclusive period (4105:704)', async () => {
    status = { ...idle, account_type: 'athlete', athletes_period: { state: 'active', ...period } }
    await open()
    expect(await screen.findByText(/^Horario exclusivo de atletas/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mantén presionado para entrar' })).toBeInTheDocument()
  })

  it('shows the exclusive period when the server refuses a member with athletes_only', async () => {
    post = async () => refuse('check_in_athletes_only', period, 409)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: 'Ahora entrenan los atletas' })).toBeInTheDocument()
    expect(screen.getByText('A partir de las 4:00 PM')).toBeInTheDocument()
  })

  it('shows the exclusive period from the refusal when the first status request failed', async () => {
    const fetchMock = fetch as ReturnType<typeof vi.fn>
    const original = fetchMock.getMockImplementation() as (path: string, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation((path: string, init?: RequestInit) =>
      path.endsWith('/check-in') && !init?.method ? Promise.resolve(refuse('server_error', undefined, 500)) : original(path, init))
    post = async () => refuse('check_in_athletes_only', period, 409)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: 'Ahora entrenan los atletas' })).toBeInTheDocument()
    expect(screen.getByText('A partir de las 4:00 PM')).toBeInTheDocument()
  })

  it.each([
    ['a server error', () => refuse('server_error', undefined, 500), 'No pudimos enviar la solicitud', 'Algo salió mal de nuestro lado. Intenta más tarde.'],
    ['a validation error', () => refuse('validation_failed'), 'No pudimos enviar la solicitud', 'Algunos campos necesitan corrección.'],
    ['an unknown 5xx code', () => refuse('some_new_code', undefined, 503), 'No pudimos enviar la solicitud', 'Algo salió mal de nuestro lado. Intenta más tarde.'],
  ])('reuses the existing failure texts for %s', async (_, answer, title, text) => {
    post = async () => answer()
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(title)
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeInTheDocument()
  })

  it('reuses the sign-in wait texts after too many tries', async () => {
    post = async () => new Response(JSON.stringify({ error: { code: 'too_many_requests' } }), { status: 429, headers: { 'Retry-After': '60' } })
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('heading', { name: 'Espera antes de intentar de nuevo' })).toBeInTheDocument()
    expect(screen.getByText(/^Intenta de nuevo a las /)).toBeInTheDocument()
  })

  it.each([
    [{ account_type: 'member', member_group: 'student' }, 'Estudiante'],
    [{ account_type: 'athlete', sports: ['Voleibol'] }, 'Voleibol'],
    [{ account_type: 'athlete', sports: ['Judo', 'Natación'] }, 'Judo, Natación'],
  ])('shows the group or sport under the category on the confirmation', async (extra, line) => {
    status = { ...idle, ...extra, session }
    await open()
    expect(await screen.findByText(line)).toBeInTheDocument()
  })

  it.each([
    { member_group: 'employee' },
    { account_type: 'athlete', sports: [] },
  ])('shows no line for employees, which no frame draws, or for an athlete with no sport', async (extra) => {
    status = { ...idle, ...extra, session }
    await open()
    await screen.findByText('Sesión activa')
    expect(document.querySelectorAll('.check-in-id__small')).toHaveLength(2)
  })

  it('returns to sign-in when the session is rejected', async () => {
    post = async () => refuse('unauthenticated', undefined, 401)
    await open()
    await screen.findByText('¿Listo para entrenar?')
    hold()
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument()
  })
})

describe('U-01 Check In motion', () => {
  const reduced = styles.split('@media (prefers-reduced-motion: reduce)').slice(1).join(' ')

  it('flows the card waves one way with transform only and stops every animation under reduced motion', () => {
    expect(styles).toMatch(/\.check-in-id__waves \{[^}]*width: 200%[^}]*animation: check-in-flow 6s linear infinite, check-in-swell/)
    expect(styles).toMatch(/@keyframes check-in-flow \{ to \{ translate: -50% 0; \} \}/)
    expect(reduced).toMatch(/\.check-in-id__waves \{[^}]*animation: none/)
    expect(reduced).toMatch(/\.check-in-hold__progress \{[^}]*animation: none/)
  })
})
