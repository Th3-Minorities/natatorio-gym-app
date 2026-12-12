import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DashboardShell, type StaffAccount } from '../dashboard/DashboardShell'
import { es } from '../i18n/es'
import { SavedCard } from './SavedCard'

const account: StaffAccount = { name: 'Lorena Ortiz', email: 'lorena.ortiz@uprm.example.edu', role: 'admin' }
const close = es.dashboard.myAccount.close

// A screen that saves, as the dashboard screens do: the confirmation is its own state, cleared by the close button.
function Screen({ onLeave }: { onLeave: () => void }) {
  const [saved, setSaved] = useState('')
  return (
    <DashboardShell account={account} onSignOut={() => {}} title="Pantalla">
      <button type="button" onClick={() => setSaved('Se guardó el horario.')}>Guardar</button>
      <button type="button" onClick={() => setSaved('Se eliminó el horario.')}>Eliminar</button>
      <button type="button" onClick={onLeave}>Salir</button>
      {saved && <SavedCard text={saved} onClose={() => setSaved('')} />}
    </DashboardShell>
  )
}

// Each screen renders its own shell, as StaffApp does, so moving to another screen gives a new shell.
function App() {
  const [other, setOther] = useState(false)
  return other ? (
    <DashboardShell account={account} onSignOut={() => {}} title="Otra pantalla"><p>Otra</p></DashboardShell>
  ) : (
    <Screen onLeave={() => setOther(true)} />
  )
}

const region = () => document.querySelector('.toast-region') as HTMLElement

describe('SavedCard, the confirmation notification', () => {
  afterEach(() => vi.useRealTimers())

  it('goes into a status region that was on the page before the text, without moving focus', () => {
    render(<App />)
    expect(screen.getByRole('status')).toBe(region())
    expect(region()).toBeEmptyDOMElement()

    const button = screen.getByRole('button', { name: 'Guardar' })
    button.focus()
    fireEvent.click(button)

    expect(screen.getByRole('status')).toHaveTextContent('Se guardó el horario.')
    expect(button).toHaveFocus()
  })

  it('stays until the close button is pressed', () => {
    vi.useFakeTimers()
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.getByText('Se guardó el horario.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: close }))
    expect(screen.queryByText('Se guardó el horario.')).not.toBeInTheDocument()
    expect(region()).toBeEmptyDOMElement()
  })

  it('closes with Escape while focus is inside it', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    const closeButton = screen.getByRole('button', { name: close })
    closeButton.focus()
    fireEvent.keyDown(closeButton, { key: 'Escape' })
    expect(screen.queryByText('Se guardó el horario.')).not.toBeInTheDocument()
  })

  it('is replaced by a new confirmation', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))

    expect(screen.queryByText('Se guardó el horario.')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Se eliminó el horario.')
    expect(screen.getAllByRole('button', { name: close })).toHaveLength(1)
  })

  it('is gone after moving to another screen', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salir' }))

    expect(screen.getByRole('heading', { name: 'Otra pantalla' })).toBeInTheDocument()
    expect(screen.queryByText('Se guardó el horario.')).not.toBeInTheDocument()
    expect(region()).toBeEmptyDOMElement()
  })
})
