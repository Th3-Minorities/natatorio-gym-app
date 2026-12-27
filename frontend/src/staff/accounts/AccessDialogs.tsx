import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, Modal, Notice } from '../../components'
import { useDateFormat } from '../../format/dateTime'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { TermChip } from '../team/TermStatus'
import type { Account, AccountAuthorization } from './UserAccounts'

// "Dar acceso manual" (Figma 107:1761, 107:1813, 107:1833, 107:1845), "Revocar autorización" (107:1791, 107:1813) and
// "Confirmar eliminación" (107:1863, 107:1851) on A-08, #27.

type DialogProps = {
  account: Account
  onClose: () => void
  /** Passes API errors to the staff session, so an ended sign-in goes back to N-11. */
  onError: (error: unknown) => void
}

const MIN_REASON = 10

type Term = { id: number; name: string; starts_on: string; ends_on: string; status: 'past' | 'active' | 'upcoming' }

type MemberGroup = 'student' | 'employee'

export function GrantDialog({ account, onClose, onDone, onError }: DialogProps & { onDone: (account: Account) => void }) {
  const t = useMessages().userAccounts
  const online = useConnection()
  const dates = useDateFormat()
  const titleId = useId()
  const termId = useId()
  const reasonId = useId()
  const hintId = `${reasonId}-hint`
  const [terms, setTerms] = useState<Term[]>([])
  const [termsAttempt, setTermsAttempt] = useState(0)
  const [term, setTerm] = useState<number | null>(null)
  const [group, setGroup] = useState<MemberGroup | null>(null)
  const [reason, setReason] = useState('')
  const [tooShort, setTooShort] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  // The server refused: the term ended meanwhile (107:1833) or the account already has access in it (107:1845).
  const [refused, setRefused] = useState<{ code: 'term_ended' | 'grant_authorization_active'; term: Term } | null>(null)
  const busy = useRef(false)
  const reasonRef = useRef<HTMLInputElement>(null)
  const refusedRef = useRef<HTMLHeadingElement>(null)
  const report = useEffectEvent(onError)
  const length = reason.trim().length
  const short = tooShort && length < MIN_REASON
  const chosen = terms.find((option) => option.id === term)

  // Only terms that have not ended, the current one first.
  useEffect(() => {
    let current = true
    apiRequest<{ terms: Term[] }>('/staff/terms').then(
      (answer) => {
        if (!current) return
        const open = answer.terms.filter((option) => option.status !== 'past').sort((a, b) => a.starts_on.localeCompare(b.starts_on))
        setTerms(open)
        setTerm((picked) => (open.some((option) => option.id === picked) ? picked : (open[0]?.id ?? null)))
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      },
    )
    return () => {
      current = false
    }
  }, [termsAttempt])

  async function grant(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online || !chosen || !group) return
    if (length < MIN_REASON) {
      setTooShort(true)
      reasonRef.current?.focus()
      return
    }
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      const result = await apiRequest<{ account: Account }>(`/staff/users/${account.id}/authorizations`, {
        method: 'POST',
        body: { academic_term_id: chosen.id, member_group: group, reason: reason.trim() },
      })
      onDone(result.account)
    } catch (error) {
      onError(error)
      if (error instanceof ApiError && (error.code === 'term_ended' || error.code === 'grant_authorization_active')) {
        setRefused({ code: error.code, term: chosen })
        requestAnimationFrame(() => refusedRef.current?.focus())
      } else {
        setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      }
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  function changeTerm() {
    setRefused(null)
    setTermsAttempt((n) => n + 1)
  }

  if (refused) {
    const ended = refused.code === 'term_ended'
    return (
      <Modal labelledBy={titleId} onClose={onClose}>
        <div className="modal__body">
          <TermChip className="roster-modal-chip" />
          {/* The title stays; the refusal is the error under it (D3). */}
          <h2 className="modal__title" id={titleId} ref={refusedRef} tabIndex={-1}>
            {t.grant}
          </h2>
          <Notice tone="error" title={ended ? t.endedTitle : t.activeTitle}>
            {ended ? t.endedLead : t.activeLead(refused.term.name)}
            <br />
            {ended ? t.endedText(refused.term.name, dates.date(`${refused.term.ends_on}T12:00:00-04:00`)) : t.activeText}
          </Notice>
          <div className="modal__actions">
            {ended && <Button onClick={changeTerm}>{t.changeTerm}</Button>}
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
      <form className="modal__body" noValidate onSubmit={grant}>
        <TermChip className="roster-modal-chip" />
        {/* The title never changes; a short reason is the error under it, read out by its alert role (D3). */}
        <h2 className="modal__title" id={titleId}>
          {t.grant}
        </h2>
        {short && <Notice tone="error" title={t.shortTitle} />}
        <ProblemNotice problem={problem} offline={!online} tone="error" />
        <p className="accounts-modal-who">{account.name ?? account.email}</p>
        <div className="field">
          <label className="field__label" htmlFor={termId}>
            {t.grantTerm}
          </label>
          <select
            id={termId}
            className="field__input"
            required
            value={term ?? ''}
            onChange={(event) => setTerm(Number(event.target.value))}
          >
            {terms.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </div>
        {/* Student or employee for statistics (E-148). Plain radios until a frame draws them. */}
        <fieldset className="accounts-group" aria-label={t.columns.origin}>
          {(['student', 'employee'] as const).map((option) => (
            <label key={option} className="accounts-group__option">
              <input type="radio" name="member-group" value={option} checked={group === option} onChange={() => setGroup(option)} />
              {t.memberGroup[option]}
            </label>
          ))}
        </fieldset>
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
            {short ? t.shortText(length) : t.grantHint}
          </p>
        </div>
        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || short || !online || !chosen || !group || undefined}>
            {t.grant}
          </Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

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
        {/* The title never changes; a short reason is the error under it, read out by its alert role (D3). */}
        <h2 className="modal__title" id={titleId}>
          {t.revokeTitle}
        </h2>
        {short && <Notice tone="error" title={t.shortTitle} />}
        <ProblemNotice problem={problem} offline={!online} tone="error" />
        <p className="accounts-modal-who">
          {account.name ?? account.email}
          <br />
          {authorization.term}
        </p>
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
          <Button type="submit" className="button--danger" aria-disabled={sending || short || !online || undefined}>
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
            {t.deleteTitle}
          </h2>
          <Notice tone="error" title={t.blockedTitle}>
            {t.blockedLead}
            <br />
            {t.blockedText}
          </Notice>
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
        <ProblemNotice problem={problem} offline={!online} tone="error" />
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
        <div className="modal__actions">
          <Button className="button--danger" aria-disabled={sending || !checked || !online || undefined} onClick={() => void remove()}>
            {t.deleteAccount}
          </Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
