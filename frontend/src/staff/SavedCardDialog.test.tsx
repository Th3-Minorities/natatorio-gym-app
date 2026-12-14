import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { Modal } from '../components'
import { DashboardShell, type StaffAccount } from '../dashboard/DashboardShell'
import { es } from '../i18n/es'
import { SavedCard } from './SavedCard'

const account: StaffAccount = { name: 'Lorena Ortiz', email: 'lorena.ortiz@uprm.example.edu', role: 'admin' }

// Like "Guardar y añadir otro": the dialog stays open and the confirmation appears while it is open.
function Screen() {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState('')
  return (
    <DashboardShell account={account} onSignOut={() => {}} title="Pantalla">
      <button type="button" onClick={() => setOpen(true)}>Abrir</button>
      {open && (
        <Modal labelledBy="t" onClose={() => setOpen(false)}>
          <h2 id="t">Diálogo</h2>
          <button type="button" onClick={() => setSaved('Ana Rivera se guardó.')}>Guardar</button>
          <button type="button" onClick={() => setOpen(false)}>Cerrar diálogo</button>
        </Modal>
      )}
      {saved && <SavedCard text={saved} onClose={() => setSaved('')} />}
    </DashboardShell>
  )
}

describe('SavedCard while a dialog is open (D1)', () => {
  it('shows inside the open dialog, where it is not inert, and goes back to the page when the dialog closes', () => {
    render(<Screen />)
    const region = document.querySelector('.toast-region[role="status"]') as HTMLElement

    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    const dialog = screen.getByRole('dialog')
    // A modal dialog makes the rest of the page inert: outside it the text would not be read and Cerrar would not work.
    expect(dialog).toContainElement(region)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(region).toHaveTextContent('Ana Rivera se guardó.')
    expect(within(dialog).getByRole('button', { name: es.dashboard.myAccount.close })).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar diálogo' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('main')).toContainElement(region)
    expect(region).toHaveTextContent('Ana Rivera se guardó.')
  })
})
