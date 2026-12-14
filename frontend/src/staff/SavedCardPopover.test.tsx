import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Modal } from '../components'
import { DashboardShell, type StaffAccount } from '../dashboard/DashboardShell'
import { SavedCard } from './SavedCard'

// jsdom has no popover API. A browser's top layer stacks in call order, so the confirmation shows above a dialog only
// if the region is shown again after showModal(). Recorded before the shell is imported, which checks for the API.
const calls = vi.hoisted(() => {
  const calls: string[] = []
  HTMLElement.prototype.showPopover = function showPopover(this: HTMLElement) { calls.push(`show ${this.className}`) }
  HTMLElement.prototype.hidePopover = function hidePopover(this: HTMLElement) { calls.push(`hide ${this.className}`) }
  const showModal = HTMLDialogElement.prototype.showModal
  HTMLDialogElement.prototype.showModal = function record(this: HTMLDialogElement) {
    calls.push('modal')
    showModal.call(this)
  }
  return calls
})

const account: StaffAccount = { name: 'Lorena Ortiz', email: 'lorena.ortiz@uprm.example.edu', role: 'admin' }

function Screen() {
  const [open, setOpen] = useState(false)
  return (
    <DashboardShell account={account} onSignOut={() => {}} title="Pantalla">
      <button type="button" onClick={() => setOpen(true)}>Abrir</button>
      {open && (
        <Modal labelledBy="t" onClose={() => setOpen(false)}>
          <h2 id="t">Diálogo</h2>
        </Modal>
      )}
      <SavedCard text="Ana Rivera se guardó." onClose={() => {}} />
    </DashboardShell>
  )
}

describe('SavedCard above an open dialog (D1)', () => {
  it('puts the confirmation region in the top layer, and again after each dialog opens', () => {
    render(<Screen />)
    expect(document.querySelector('.toast-region')).toHaveAttribute('popover', 'manual')
    expect(calls).toEqual(['show toast-region'])

    calls.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(calls).toEqual(['modal', 'hide toast-region', 'show toast-region'])
  })
})
