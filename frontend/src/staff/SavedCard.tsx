import { Check, X } from 'lucide-react'
import { useContext } from 'react'
import { createPortal } from 'react-dom'
import { ConfirmationRegion } from '../dashboard/confirmationRegion'
import { useMessages } from '../i18n'
import { TermChip } from './team/TermStatus'

/**
 * The confirmation after a change on a dashboard screen: a notification at the bottom center of the content area, above an open dialog, that stays
 * until it is closed or the screen changes. It goes into the shell's live region, so screen readers announce it
 * without moving focus (WCAG 4.1.3). A new text replaces the old one. term: show the active term chip, only on the
 * screens where the term matters. detail: a second line under the text. onClose: the screen clears its confirmation.
 */
export function SavedCard({ text, detail, term = false, onClose }: { text: string; detail?: string; term?: boolean; onClose: () => void }) {
  const region = useContext(ConfirmationRegion)
  const close = useMessages().dashboard.myAccount.close
  const toast = (
    <div className="toast">
      <span className="toast__icon" aria-hidden="true">
        <Check size={18} strokeWidth={3} />
      </span>
      <div className="toast__body">
        {term && <TermChip />}
        <p className="toast__text">{text}</p>
        {detail && <p className="toast__detail">{detail}</p>}
      </div>
      <button type="button" className="toast__close" aria-label={close} onClick={onClose}
        // The close button is the only thing in it that takes focus, so Escape there closes it.
        onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}>
        <X size={18} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  )
  return region ? createPortal(toast, region) : toast
}
