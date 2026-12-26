import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, ErrorState, LoadingState, Modal, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import { releaseNumberFromHistory, STAFF_ACCOUNTS_PATH } from '../staffPath'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import type { ShellProps } from '../team/StaffTeam'
import { TermChip, TermStatus } from '../team/TermStatus'
import '../team/staffTeam.css'
import '../roster/roster.css'
import './accounts.css'

// A-09 "Liberar número de autorización" (Figma 108:1782; states 108:1946, 108:1966, 132:3769, 132:3789, the modal 108:1987
// and the result 108:2027; #27). It opens from "Liberar número" on A-08. A release deletes only that authorization and its
// photos; the account stays (E-106).

type Claim = {
  id: number
  number: string
  term: string
  name: string | null
  email: string | null
  claimed_at: string
  /** False for a revoked or expired authorization: its number stays claimed (team decision 2026-12-09). */
  releasable: boolean
}

type View =
  | { kind: 'start' }
  | { kind: 'searching' }
  | { kind: 'unclaimed' }
  | { kind: 'failed' }
  | { kind: 'offline' }
  | { kind: 'claimed'; claim: Claim }

/** What "Autorización liberada" says after a release: the number and the account that kept it. */
type Released = { number: string; name: string }

export function ReleaseNumber({ shell }: { shell: ShellProps }) {
  const { notice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.releaseNumber
  const session = useStaffSession()
  const dates = useDateFormat()
  useDocumentTitle(t.title)
  const online = useConnection()
  // "Liberar número" on A-08 arrives with the number in the history entry, never in the address: it fills the box and
  // the search runs once.
  const [fromAccounts] = useState(releaseNumberFromHistory)
  const [text, setText] = useState(fromAccounts)
  const [view, setView] = useState<View>({ kind: 'start' })
  const [releasing, setReleasing] = useState(false)
  // "Autorización liberada" (108:2027) replaces the search after a release, until Buscar otro número.
  const [released, setReleased] = useState<Released | null>(null)
  const [toast, setToast] = useState(false)
  // "Confirmar liberación" (108:1987) is open: Liberar autorización only opens it.
  const [confirming, setConfirming] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const numberId = useId()
  const hintId = `${numberId}-hint`
  const input = useRef<HTMLInputElement>(null)
  const resultTitle = useRef<HTMLHeadingElement>(null)
  const releasedCard = useRef<HTMLElement>(null)
  const lastNumber = useRef('')
  const focusInput = useRef(false)
  const confirmActions = useRef<HTMLDivElement>(null)

  // Each new result says what it is first: focus goes to its title (WCAG 2.4.3).
  useEffect(() => {
    if (view.kind !== 'start' && view.kind !== 'searching') resultTitle.current?.focus()
  }, [view])
  // The toast says the title; focus goes to the card with what the release did (WCAG 2.4.3).
  useEffect(() => {
    if (released) releasedCard.current?.focus()
  }, [released])
  // Cancelar first when the confirmation opens: the other button releases the number (WAI-ARIA APG).
  useEffect(() => {
    if (confirming) confirmActions.current?.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
  }, [confirming])
  // The search box is hidden while the result stands, so the cursor goes back to it once it shows again.
  useEffect(() => {
    if (!released && focusInput.current) {
      focusInput.current = false
      input.current?.focus()
    }
  }, [released])

  async function run(number: string) {
    if (!number || view.kind === 'searching') return
    lastNumber.current = number
    setProblem(null)
    if (!online) {
      setView({ kind: 'offline' })
      return
    }
    setView({ kind: 'searching' })
    try {
      const { claim } = await apiRequest<{ claim: Claim }>('/staff/claims/lookup', { method: 'POST', body: { number } })
      setView({ kind: 'claimed', claim })
    } catch (error) {
      session.reportError(error)
      if (error instanceof ApiError && (error.code === 'number_not_claimed' || error.code === 'validation_failed')) {
        setView({ kind: 'unclaimed' })
      } else {
        setView({ kind: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'failed' })
      }
    }
  }

  function search(event: FormEvent) {
    event.preventDefault()
    void run(text.trim())
  }

  const searchFromAccounts = useEffectEvent(() => void run(fromAccounts))
  const prefilled = useRef(false)
  useEffect(() => {
    if (prefilled.current || !fromAccounts) return
    prefilled.current = true
    // Used once: Back or a reload does not search a number again.
    window.history.replaceState(null, '', window.location.href)
    searchFromAccounts()
  }, [fromAccounts])

  /** Starts over: an empty box, and the cursor in it. */
  function startOver() {
    setText('')
    setReleased(null)
    setToast(false)
    setConfirming(false)
    setProblem(null)
    setView({ kind: 'start' })
    focusInput.current = true
    input.current?.focus()
  }

  function closeConfirm() {
    setConfirming(false)
    setProblem(null)
  }

  async function release(claim: Claim) {
    if (releasing || !online) return
    setReleasing(true)
    setProblem(null)
    try {
      await apiRequest(`/staff/authorizations/${claim.id}`, { method: 'DELETE' })
      startOver()
      setReleased({ number: claim.number, name: claim.name ?? claim.email ?? '' })
      setToast(true)
    } catch (error) {
      session.reportError(error)
      // Someone released it meanwhile: the number is free now.
      if (error instanceof ApiError && error.code === 'number_not_claimed') {
        setConfirming(false)
        setView({ kind: 'unclaimed' })
      }
      // Revoked meanwhile: show the claim as it is now, with no release.
      else if (error instanceof ApiError && error.code === 'authorization_not_active') {
        setConfirming(false)
        void run(claim.number)
      } else setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
    } finally {
      setReleasing(false)
    }
  }

  const searching = view.kind === 'searching'

  return (
    <DashboardShell {...shellProps} title={t.title}>
      {notice}
      <a
        className="button button--link release-back"
        href={STAFF_ACCOUNTS_PATH}
        onClick={(event) => {
          if (!shell.navigation) return
          event.preventDefault()
          shell.navigation.onNavigate(STAFF_ACCOUNTS_PATH)
        }}
      >
        {t.back}
      </a>
      <p className="release-intro">{t.intro}</p>
      <TermStatus text={texts.userAccounts.termText} noTermText={texts.userAccounts.noTermText} />
      {released && toast && <SavedCard text={t.releasedTitle} onClose={() => setToast(false)} />}
      {/* The card is not a live region: the toast announces the title and focus moves here, so it is read once. */}
      {released && (
        <section className="accounts-card" ref={releasedCard} tabIndex={-1}>
          <TermChip />
          <p className="accounts-modal-who">{t.releasedLead(released.number)}</p>
          <p className="release-muted">{t.releasedText(released.name)}</p>
          <div>
            <Button variant="secondary" onClick={startOver}>
              {t.findAnother}
            </Button>
          </div>
        </section>
      )}
      <form className="release-search" noValidate hidden={released !== null} onSubmit={search}>
        <div className="field">
          <label className="field__label" htmlFor={numberId}>
            {t.number}
          </label>
          <input
            ref={input}
            id={numberId}
            className="field__input"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            value={text}
            aria-describedby={hintId}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <Button type="submit" aria-disabled={searching || undefined}>
          {searching ? t.finding : t.find}
        </Button>
        <p className="release-hint" id={hintId}>
          {t.hint}
          <br />
          {t.example}
        </p>
      </form>
      {!online && view.kind === 'claimed' && view.claim.releasable && <OfflineState online={online} />}
      {result()}
    </DashboardShell>
  )

  function result() {
    switch (view.kind) {
      case 'start':
        return null
      case 'searching':
        return <LoadingState title={t.loadingTitle} detail={t.loadingText} />
      case 'failed':
        return <ErrorState onRetry={() => void run(lastNumber.current)} />
      case 'offline':
        return <OfflineState online={online} onRetry={() => void run(lastNumber.current)} />
      case 'unclaimed':
        return (
          <section className="state" role="status" aria-labelledby={`${numberId}-result`}>
            <h2 className="state__title" id={`${numberId}-result`} ref={resultTitle} tabIndex={-1}>
              {t.unclaimedTitle}
            </h2>
            <p className="state__detail">{t.unclaimedText}</p>
            <div className="state__action">
              <Button variant="secondary" onClick={startOver}>
                {t.findAnother}
              </Button>
            </div>
          </section>
        )
    }
    const { claim } = view
    return (
      <>
        <section className="accounts-card" aria-labelledby={`${numberId}-result`}>
          <h2 className="accounts-card__name" id={`${numberId}-result`} ref={resultTitle} tabIndex={-1}>
            {t.claimedTitle}
          </h2>
          <p className="release-muted">{t.claimedText}</p>
          <div className="release-line">
            <span className="team-chip team-chip--invited-outline">{claim.number}</span>
            <span className="release-muted">{claim.term}</span>
          </div>
          <h3 className="accounts-card__name">{t.account(claim.name ?? '')}</h3>
          <p className="release-details">
            {claim.email && (
              <>
                {t.email(claim.email)}
                <br />
              </>
            )}
            {t.claimedAt(`${dates.date(claim.claimed_at)}, ${dates.time(claim.claimed_at)}`)}
          </p>
        </section>
        {claim.releasable && (
          <section className="accounts-card" aria-labelledby={`${numberId}-keeps`}>
            <h2 className="accounts-card__name" id={`${numberId}-keeps`}>
              {t.keepsTitle}
            </h2>
            <p className="release-muted">{t.keepsText}</p>
            <p className="release-muted">{t.freeText(claim.number)}</p>
            <div className="modal__actions release-actions">
              <Button variant="secondary" onClick={startOver}>
                {t.cancel}
              </Button>
              <Button aria-disabled={!online || undefined} onClick={() => online && setConfirming(true)}>
                {t.confirm}
              </Button>
            </div>
          </section>
        )}
        {confirming && claim.releasable && (
          <Modal labelledBy={`${numberId}-confirm`} onClose={() => !releasing && closeConfirm()}>
            <div className="modal__body">
              <TermChip className="roster-modal-chip" />
              <h2 className="modal__title release-title" id={`${numberId}-confirm`}>
                {t.confirmTitle}
              </h2>
              <ProblemNotice problem={problem} offline={!online} tone="error" />
              <p className="accounts-modal-lines">
                {t.confirmWho(claim.number, claim.name ?? '')}
                {claim.email && (
                  <>
                    <br />
                    {claim.email}
                  </>
                )}
                <br />
                {t.claimedAt(`${dates.date(claim.claimed_at)}, ${dates.time(claim.claimed_at)}`)}
              </p>
              <h3 className="accounts-modal-who">{t.confirmKeeps}</h3>
              <p className="modal__text">{t.confirmText}</p>
              <div className="modal__actions" ref={confirmActions}>
                <Button aria-disabled={releasing || !online || undefined} onClick={() => void release(claim)}>
                  {t.confirmButton}
                </Button>
                <Button variant="secondary" data-initial-focus onClick={() => !releasing && closeConfirm()}>
                  {t.cancel}
                </Button>
              </div>
            </div>
          </Modal>
        )}
      </>
    )
  }
}
