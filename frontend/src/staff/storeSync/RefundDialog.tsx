import { useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, Modal, TextField } from '../../components'
import { fieldErrorText, useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import type { Membership } from './StoreSync'

const MIN_REASON = 10

/**
 * "Confirmar reembolso" (Figma 4007:6369): the same revoke as A-08's "Revocar" (POST /authorizations/{id}/revoke), with
 * the reason drawn already filled in. `refund` makes the server keep the refund reason, so the row shows under
 * "Reembolsos registrados"; the typed reason goes to the audit log.
 */
export function RefundDialog({
  membership,
  onClose,
  onDone,
  onError,
}: {
  membership: Membership
  onClose: () => void
  onDone: () => void
  /** Passes API errors to the staff session, so an ended sign-in goes back to N-11. */
  onError: (error: unknown) => void
}) {
  const texts = useMessages()
  const t = texts.storeSync
  const online = useConnection()
  const titleId = useId()
  const [reason, setReason] = useState<string>(t.refundReasonValue)
  const [tooShort, setTooShort] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)

  async function record(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online) return
    if (reason.trim().length < MIN_REASON) {
      setTooShort(true)
      return
    }
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      await apiRequest(`/staff/authorizations/${membership.authorization_id}/revoke`, {
        method: 'POST',
        body: { reason: reason.trim(), refund: true },
      })
      onDone()
    } catch (error) {
      onError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      busy.current = false
      setSending(false)
    }
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form className="modal__body sync-modal" noValidate onSubmit={(event) => void record(event)}>
        <h2 className="modal__title" id={titleId}>
          {t.refundTitle}
        </h2>
        <p className="modal__text">{t.refundText(membership.order_reference, membership.name)}</p>
        <ProblemNotice problem={problem} offline={!online} tone="error" />
        <TextField
          label={t.refundReason}
          autoComplete="off"
          required
          maxLength={1000}
          value={reason}
          error={tooShort && reason.trim().length < MIN_REASON ? fieldErrorText(texts, 'min') : undefined}
          onChange={(event) => setReason(event.target.value)}
        />
        <p className="sync-hint">{t.refundHint}</p>
        <p className="modal__text">{t.refundEffect}</p>
        <div className="sync-actions">
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
          <Button type="submit" className="button--danger" aria-disabled={sending || !online || undefined}>
            {t.refundConfirm}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
