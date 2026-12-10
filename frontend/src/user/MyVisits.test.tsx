import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { UserApp } from './UserApp'

const account = (type: string) => ({
  name: 'María Rodríguez', email: 'm***z@upr.edu', locale: 'es', account_type: type, authorization: null,
  updated_at: '2026-11-07T14:00:00Z',
})
const visits = [
  { started_at: '2026-11-06T12:42:00Z', ended_at: '2026-11-06T14:00:00Z' },
  { started_at: '2026-11-04T20:10:00Z', ended_at: '2026-11-04T21:05:00Z' },
]
let answer: (path: string) => Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  answer = async (path) => json(path.endsWith('/me') ? account('athlete') : visits)
  vi.stubGlobal('fetch', vi.fn((path: string) => answer(path)))
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function open(path = '/account/visits') {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

it('opens from the My account row and lists the visits newest first with entry, exit and duration', async () => {
  open('/account')
  fireEvent.click(await screen.findByRole('link', { name: /Mis visitas/ }))
  expect(window.location.pathname).toBe('/account/visits')
  expect(screen.getByRole('status')).toHaveTextContent('Cargando tus visitas…')
  const rows = await screen.findAllByRole('listitem')
  expect(screen.getByText('Tus visitas, de la más reciente a la más antigua.')).toBeInTheDocument()
  expect(rows[0]).toHaveTextContent('6 nov 2026')
  expect(within(rows[0]).getByText('1 h 18 min')).toBeInTheDocument()
  expect(within(rows[0]).getByText('8:42 a. m.')).toBeInTheDocument()
  expect(within(rows[0]).getByText('10:00 a. m.')).toBeInTheDocument()
  expect(within(rows[1]).getByText('55 min')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Volver a Mi cuenta' })).toHaveAttribute('href', '/account')
  expect(screen.getByRole('main').closest('.user-app')).not.toHaveClass('user-visits--member')
})

it('uses the member colors and offers Check In when there are no visits', async () => {
  answer = async (path) => json(path.endsWith('/me') ? account('paid') : [])
  open()
  expect(await screen.findByText('Todavía no tienes visitas')).toBeInTheDocument()
  expect(screen.getByText('Tus Check Ins aparecerán aquí cuando visites el gimnasio.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Ir a Check-in' })).toHaveAttribute('href', '/check-in')
  expect(screen.getByRole('main').closest('.user-app')).toHaveClass('user-visits--member')
})

it('keeps the empty state when the connection drops after loading no visits', async () => {
  answer = async (path) => json(path.endsWith('/me') ? account('athlete') : [])
  open()
  expect(await screen.findByText('Todavía no tienes visitas')).toBeInTheDocument()
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  act(() => { window.dispatchEvent(new Event('offline')) })
  expect(screen.getByText('Todavía no tienes visitas')).toBeInTheDocument()
  expect(screen.queryByText('Tus visitas, de la más reciente a la más antigua.')).not.toBeInTheDocument()
})

it('shows the error and loads again on Reintentar', async () => {
  answer = async (path) => path.endsWith('/me') ? json(account('athlete')) : json({ error: { code: 'server_error' } }, 500)
  open()
  expect(await screen.findByText('No pudimos cargar tus visitas')).toBeInTheDocument()
  expect(screen.getByText('Intenta de nuevo para consultar tu historial.')).toBeInTheDocument()
  answer = async (path) => json(path.endsWith('/me') ? account('athlete') : visits)
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  expect(await screen.findAllByRole('listitem')).toHaveLength(2)
})

it('keeps the loaded history offline with its update time', async () => {
  open()
  await screen.findAllByRole('listitem')
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  act(() => { window.dispatchEvent(new Event('offline')) })
  expect(screen.getByText('Sin conexión · Datos no actualizados')).toBeInTheDocument()
  expect(screen.getByText(/^No actualizado · Actualizado a las /)).toBeInTheDocument()
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
})

it('says no history is loaded when it opens offline', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  open()
  expect(await screen.findByText('No hay un historial cargado')).toBeInTheDocument()
  expect(screen.getByText('Conéctate para consultar tus visitas.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDisabled()
})
