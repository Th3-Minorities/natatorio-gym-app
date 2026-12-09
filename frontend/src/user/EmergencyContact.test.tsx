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

it('marks only the phone when the server refuses only the phone', async () => {
  open()
  await screen.findByLabelText('Nombre completo')
  answer = async () => json({ error: { code: 'validation_failed', details: { emergency_contact_phone: ['regex'] } } }, 422)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByText('Escribe un teléfono válido.')).toBeInTheDocument()
  expect(screen.getByLabelText('Teléfono')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Teléfono')).toHaveFocus()
  expect(screen.getByLabelText('Nombre completo')).not.toHaveAttribute('aria-invalid', 'true')
})

it('shows the server error and keeps the typed values when saving fails with a 500', async () => {
  open()
  fireEvent.change(await screen.findByLabelText('Nombre completo'), { target: { value: 'Luis Pérez' } })
  answer = async () => json({ error: { code: 'server_error' } }, 500)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Algo salió mal de nuestro lado. Intenta más tarde.')
  expect(screen.getByLabelText('Nombre completo')).toHaveValue('Luis Pérez')
  expect(screen.getByLabelText('Teléfono')).toHaveValue('787 555 0100')
})

it.each([
  ['an unreachable API while the device reports online', () => new Response('<html>Bad Gateway</html>', { status: 502 })],
  ['a 500', () => json({ error: { code: 'server_error' } }, 500)],
])('shows the load error with Retry, never an empty form, after %s', async (_name, failure) => {
  let fail = true
  answer = async (path) => path.endsWith('/me') ? json(account) : fail ? failure() : json(contact)
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('Algo salió mal de nuestro lado. Intenta más tarde.')
  expect(screen.queryByLabelText('Nombre completo')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull()
  fail = false
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  expect(await screen.findByLabelText('Nombre completo')).toHaveValue('Ana Rodríguez')
  expect(screen.getByLabelText('Teléfono')).toHaveValue('787 555 0100')
})

it('fills only the untouched field when the contact arrives after offline typing', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  open()
  fireEvent.change(await screen.findByLabelText('Nombre completo'), { target: { value: 'Luis Pérez' } })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  act(() => { window.dispatchEvent(new Event('online')) })
  await waitFor(() => expect(screen.getByLabelText('Teléfono')).toHaveValue('787 555 0100'))
  expect(screen.getByLabelText('Nombre completo')).toHaveValue('Luis Pérez')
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

it('announces the saved notice under Save changes and hides it on the next edit', async () => {
  open()
  fireEvent.change(await screen.findByLabelText('Nombre completo'), { target: { value: 'Luis Pérez' } })
  expect(screen.queryByText('Contacto guardado')).toBeNull()
  answer = async (_path, init) => json(init?.method === 'PUT' ? JSON.parse(String(init.body)) : account)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  const notice = await screen.findByRole('status')
  expect(notice).toHaveTextContent('Contacto guardado')
  expect(notice).toHaveTextContent('El personal del gimnasio ya puede ver el contacto actualizado.')
  expect(screen.getByRole('button', { name: 'Guardar cambios' }).compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Teléfono'), { target: { value: '939 555 0100' } })
  expect(screen.queryByText('Contacto guardado')).toBeNull()
})

it('shows no saved notice when the save fails', async () => {
  open()
  await screen.findByLabelText('Nombre completo')
  answer = async () => json({ error: { code: 'server_error' } }, 500)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await screen.findByRole('alert')
  expect(screen.queryByText('Contacto guardado')).toBeNull()
})
