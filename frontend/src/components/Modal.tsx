import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { InModal } from './inModal'

type ModalProps = {
  /** id of the modal's heading, which names it for screen readers. */
  labelledBy: string
  /** Esc, Cancelar or the work being done: the parent stops rendering the modal. */
  onClose: () => void
  children: ReactNode
}

/**
 * A modal that "bloquea y oscurece el fondo", as Figma's A-15 modals say (100:1126, 100:1205). The native
 * <dialog> keeps keyboard focus inside, closes with Esc and gives focus back to what opened it.
 * Render it only while it is open.
 */
export function Modal({ labelledBy, onClose, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null)

  // A layout effect, so close() runs while the dialog is still on the page: the browser then gives focus back.
  useLayoutEffect(() => {
    const element = dialog.current
    // Chrome only scrolls a text box's caret into view, so a tall field could stay half below the dialog's edge.
    const reveal = (event: FocusEvent) => {
      if (event.target !== element && event.target instanceof Element) event.target.scrollIntoView?.({ block: 'nearest' })
    }
    element?.addEventListener('focusin', reveal)
    element?.showModal()
    // The confirmation region (SavedCard) moves into the dialog while it is open: the rest of the page is inert, so
    // outside it a confirmation would sit under the backdrop, unread by screen readers and with a Cerrar that does nothing.
    const region = document.querySelector<HTMLElement>('.toast-region')
    const home = region?.parentElement
    if (element && region) element.append(region)
    return () => {
      if (region && home?.isConnected) home.append(region)
      element?.removeEventListener('focusin', reveal)
      element?.close()
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        // Esc: the parent decides, so React's state and the dialog stay in step.
        event.preventDefault()
        onClose()
      }}
    >
      <InModal.Provider value>{children}</InModal.Provider>
    </dialog>
  )
}
