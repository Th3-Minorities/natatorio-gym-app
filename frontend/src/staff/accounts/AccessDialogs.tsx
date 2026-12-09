import { useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, Modal } from '../../components'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { TermChip } from '../team/TermStatus'
import type { Account, AccountAuthorization } from './UserAccounts'

// "Revocar autorización" (Figma 107:1791, 107:1813) and "Confirmar eliminación" (107:1863, 107:1851) on A-08, #27.

type DialogProps = {
  account: Account
  onClose: () => void
  /** Passes API errors to the staff session, so an ended sign-in goes back to N-11. */
  onError: (error: unknown) => void
}

const MIN_REASON = 10

export function RevokeDialog({
  account,
  authorization,
  onClose,
  onDone,
  onError,
}: DialogProps & { authorization: AccountAuthorization; onDone: (account: Account) => void }) {
  const t = useMessages().userAccounts
  const online = useConnection()
  const titleId = useId()
  const reasonId = useId()
  const hintId = `${reasonId}-hint`
  const [reason, setReason] = useState('')
  const [tooShort, setTooShort] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const busy = useRef(false)
  const reasonRef = useRef<HTMLInputElement>(null)
  const length = reason.trim().length
  const short = tooShort && length < MIN_REASON

  async function revoke(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online) return
    if (length < MIN_REASON) {
      setTooShort(true)
      reasonRef.current?.focus()
      return
    }
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      const result = await apiRequest<{ account: Account }>(`/staff/authorizations/${authorization.id}/revoke`, {
        method: 'POST',
        body: { reason: reason.trim() },
      })
      onDone(result.account)
    } catch (error) {
      onError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form className="modal__body" noValidate onSubmit={revoke}>
        <TermChip className="roster-modal-chip" />
        {/* Live, because after a short reason sent with Enter focus stays in the field. */}
        <h2 className="modal__title" id={titleId} aria-live="polite">
          {short ? t.shortTitle : t.revokeTitle}
        </h2>
        <p className="accounts-modal-who">
          {account.name ?? account.email}
          <br />
          {authorization.term}
        </p>
        <ProblemNotice problem={problem} tone="error" />
        <div className="field">
          <label className="field__label" htmlFor={reasonId}>
            {t.reason}
          </label>
          <input
            ref={reasonRef}
            id={reasonId}
            className="field__input"
            autoComplete="off"
            required
            maxLength={1000}
            value={reason}
            aria-invalid={short || undefined}
            aria-describedby={hintId}
            onChange={(event) => setReason(event.target.value)}
          />
          <p id={hintId} className={short ? 'roster-reason-hint roster-reason-hint--short' : 'roster-reason-hint'}>
            {short ? t.shortText(length) : t.revokeHint}
          </p>
        </div>
        <p className="modal__text">{t.revokeEffect}</p>
        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || short || !online || undefined}>
            {t.revokeConfirm}
          </Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function DeleteDialog({ account, onClose, onDone, onError }: DialogProps & { onDone: () => void }) {
  const t = useMessages().userAccounts
  const online = useConnection()
  const titleId = useId()
  const [checked, setChecked] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [blocked, setBlocked] = useState(false)
  const busy = useRef(false)
  const blockedRef = useRef<HTMLHeadingElement>(null)

  async function remove() {
    if (busy.current || !online || !checked) return
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      await apiRequest(`/staff/users/${account.id}`, { method: 'DELETE' })
      onDone()
    } catch (error) {
      onError(error)
      if (error instanceof ApiError && error.code === 'user_authorization_active') {
        setBlocked(true)
        requestAnimationFrame(() => blockedRef.current?.focus())
      } else {
        setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      }
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  if (blocked) {
    return (
      <Modal labelledBy={titleId} onClose={onClose}>
        <div className="modal__body">
          <TermChip className="roster-modal-chip" />
          <h2 className="modal__title" id={titleId} ref={blockedRef} tabIndex={-1}>
            {t.blockedTitle}
          </h2>
          <p className="accounts-modal-who">{t.blockedLead}</p>
          <p className="modal__text">{t.blockedText}</p>
          <div className="modal__actions">
            <Button variant="secondary" onClick={onClose}>
              {t.cancel}
            </Button>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <div className="modal__body">
        <TermChip className="roster-modal-chip" />
        <h2 className="modal__title" id={titleId}>
          {t.deleteTitle}
        </h2>
        <p className="accounts-modal-lines">
          {account.name && (
            <>
              {account.name}
              <br />
            </>
          )}
          {account.email}
          <br />
          {t.noActive}
        </p>
        <p className="accounts-modal-lines">
          {t.confirmLead}
          <br />
          {t.confirmRequested}
          <br />
          {t.confirmIdentity}
        </p>
        <label className="accounts-confirm">
          <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
          {t.confirmCheck}
        </label>
        <ProblemNotice problem={problem} tone="error" />
        <div className="modal__actions">
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
          <Button aria-disabled={sending || !checked || !online || undefined} onClick={() => void remove()}>
            {t.deleteAccount}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
