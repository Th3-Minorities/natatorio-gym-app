import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { UserApp } from './UserApp'

const account = {
  name: 'María Rodríguez', email: 'm***z@upr.edu', locale: 'es', account_type: null, authorization: null,
  updated_at: '2026-11-07T14:00:00Z',
}
const contact = { emergency_contact_name: 'Ana Rodríguez', emergency_contact_phone: '787 555 0100' }
let answer: (path: string, init?: RequestInit) => Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  answer = async (path) => json(path.endsWith('/me') ? account : contact)
  vi.stubGlobal('fetch', vi.fn((path: string, init?: RequestInit) => answer(path, init)))
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  document.cookie = 'XSRF-TOKEN=test'
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function open(path = '/account/emergency-contact') {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

it('opens from the My account row', async () => {
  open('/account')
  fireEvent.click(await screen.findByRole('link', { name: /Contacto de emergencia/ }))
  expect(window.location.pathname).toBe('/account/emergency-contact')
  expect(await screen.findByLabelText('Nombre completo')).toHaveValue('Ana Rodríguez')
})

it('shows the loading text, then the saved contact with the Figma copy', async () => {
  open()
  expect(screen.getByRole('status')).toHaveTextContent('Cargando tu contacto…')
  expect(await screen.findByLabelText('Teléfono')).toHaveValue('787 555 0100')
  expect(screen.getByRole('heading', { name: 'Contacto de emergencia' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Volver a Mi cuenta' })).toHaveAttribute('href', '/account')
  expect(screen.getByText('Puedes consultar y editar tu contacto en cualquier momento.')).toBeInTheDocument()
  expect(screen.getByText('El personal del gimnasio verá el contacto actualizado.')).toBeInTheDocument()
})

it('saves the typed contact', async () => {
  open()
  fireEvent.change(await screen.findByLabelText('Nombre completo'), { target: { value: 'Luis Pérez' } })
  answer = async (_path, init) => json(init?.method === 'PUT' ? JSON.parse(String(init.body)) : account)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/user/emergency-contact', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ emergency_contact_name: 'Luis Pérez', emergency_contact_phone: '787 555 0100' }),
  })))
  expect(screen.getByLabelText('Nombre completo')).toHaveValue('Luis Pérez')
})

it('marks each field the server refused', async () => {
  open()
  await screen.findByLabelText('Nombre completo')
  answer = async () => json({ error: { code: 'validation_failed', details: { emergency_contact_name: ['required'], emergency_contact_phone: ['regex'] } } }, 422)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByText('Escribe un nombre válido.')).toBeInTheDocument()
  expect(screen.getByText('Escribe un teléfono válido.')).toBeInTheDocument()
  expect(screen.getByLabelText('Nombre completo')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Nombre completo')).toHaveFocus()
})

it('keeps the typed data and blocks saving offline', async () => {
  open()
  fireEvent.change(await screen.findByLabelText('Teléfono'), { target: { value: '939 555 0100' } })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  act(() => { window.dispatchEvent(new Event('offline')) })
  expect(screen.getByText('Sin conexión · Datos no actualizados')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
  expect(screen.getByText('Conéctate para guardar. Los datos ingresados se conservan en esta pantalla.')).toBeInTheDocument()
  expect(screen.getByLabelText('Teléfono')).toHaveValue('939 555 0100')
})

it('shows a script as plain text in the field', async () => {
  answer = async (path) => json(path.endsWith('/me') ? account : { ...contact, emergency_contact_name: '<img src=x onerror=alert(1)>' })
  open()
  expect(await screen.findByLabelText('Nombre completo')).toHaveValue('<img src=x onerror=alert(1)>')
  expect(document.querySelector('img[src="x"]')).toBeNull()
})
