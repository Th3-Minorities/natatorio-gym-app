import { Flag } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, LoadingState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import { minutesBetween } from '../people/personText'
import { ConfirmDialog, StaffLink } from '../people/StaffParts'
import { PersonCard, type Person } from '../people/PersonCard'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { STAFF_PATH } from '../staffPath'
import { useStaffSession } from '../useStaffSession'
import '../team/staffTeam.css'
import './activeSessions.css'

// S-02 "Persona y sesión" (Figma 121:3142 and its states, #26): who the visit belongs to, what Staff may see
// (REQ-NF-19), and the corrections on an active visit (REQ-F-48) and the photo-pending mark (REQ-F-94).

type SessionStatus = 'active' | 'checked_out' | 'ended_early' | 'void' | 'expired' | 'closed'

type Detail = {
  session: { id: number; started_at: string; status: SessionStatus; ended_at: string | null }
  person: Person & { emergency_contact: { name: string; phone: string } | null; observations: string | null }
}

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; detail: Detail }

type Action = 'check-out' | 'end-early' | 'void' | 'pending' | 'approve'

const DONE: Record<Exclude<Action, 'pending' | 'approve'>, 'checked_out' | 'ended_early' | 'void'> = {
  'check-out': 'checked_out',
  'end-early': 'ended_early',
  void: 'void',
}

export function SessionDetail({ shell, sessionId }: { shell: ShellProps; sessionId: number }) {
  const { notice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.sessionDetail
  const dates = useDateFormat()
  useDocumentTitle(t.title)
  const online = useConnection()
  const session = useStaffSession()
  const report = useEffectEvent((error: unknown) => session.reportError(error))
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [asking, setAsking] = useState<Action | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [changed, setChanged] = useState(false)
  const [message, setMessage] = useState('')
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)
  const sessionTitleId = useId()
  const changedId = useId()
  const pendingId = useId()
  // The button that was pressed is gone once the data reloads: focus goes to what replaced it (WCAG 2.4.3).
  const sessionTitle = useRef<HTMLHeadingElement>(null)
  const pendingTitle = useRef<HTMLHeadingElement>(null)
  // After an approval the pending heading is gone: focus goes to "Marcar foto pendiente" under the photo.
  const flagButton = useRef<HTMLButtonElement>(null)
  const focusAfter = useRef<'session' | 'pending' | 'approved' | null>(null)

  useEffect(() => {
    if (!focusAfter.current || load.status !== 'ready') return
    const { session: visit, person } = load.detail
    const ready = { pending: person.photo_pending, approved: !person.photo_pending, session: visit.status !== 'active' }
    if (ready[focusAfter.current]) {
      ;(focusAfter.current === 'session' ? sessionTitle.current : (pendingTitle.current ?? flagButton.current))?.focus()
      focusAfter.current = null
    }
  }, [load])

  useEffect(() => {
    let current = true
    apiRequest<Detail>(`/staff/sessions/${sessionId}`).then(
      (detail) => {
        if (!current) return
        setUpdatedAt(new Date().toISOString())
        setLoad({ status: 'ready', detail })
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        // A reload behind the page keeps what is shown; only a first load shows the error.
        setLoad((before) => (before.status === 'ready' ? before : { status: 'error' }))
      },
    )
    return () => {
      current = false
    }
  }, [sessionId, attempt])

  async function act() {
    if (!asking || busy || load.status !== 'ready') return
    const { detail } = load
    setBusy(true)
    setProblem(null)
    try {
      if (asking === 'pending') {
        await apiRequest(`/staff/people/${detail.person.user_id}/photo-pending`, { method: 'POST' })
        setMessage(t.done.pending)
      } else if (asking === 'approve') {
        // The id says which photo Staff saw; a newer upload answers 409 and the reload shows it (#178).
        await apiRequest(`/staff/people/${detail.person.user_id}/new-photo/approve`, {
          method: 'POST',
          body: { new_photo_id: detail.person.new_photo_id },
        })
      } else {
        await apiRequest(`/staff/sessions/${detail.session.id}/${asking}`, { method: 'POST' })
        setMessage(t.done[DONE[asking]])
      }
      setChanged(false)
      focusAfter.current = asking === 'pending' ? 'pending' : asking === 'approve' ? 'approved' : 'session'
      setAsking(null)
    } catch (error) {
      session.reportError(error)
      const apiError = error instanceof ApiError ? error : new ApiError('server_error', 500)
      if (apiError.status === 409 && asking !== 'pending' && asking !== 'approve') {
        // Ended or changed elsewhere (122:3141): say so on the page, not in the dialog.
        setChanged(true)
        setAsking(null)
      } else {
        setProblem(apiError)
      }
    } finally {
      setBusy(false)
      setAttempt((n) => n + 1)
    }
  }

  return (
    <DashboardShell {...shellProps} title={t.title}>
      {notice}
      {dialog()}
      {/* One live region that stays on the page, so a new message is read out (WCAG 4.1.3). */}
      <div role="status" className="sessions-live">
        {message && <SavedCard text={message} onClose={() => setMessage('')} />}
        {!online && load.status === 'ready' && updatedAt && <p className="sessions-message">{t.offlineText(dates.timeBeforePeriod(updatedAt))}</p>}
      </div>
      {changed && (
        <section className="notice notice--error" aria-labelledby={changedId}>
          <h2 className="notice__title" id={changedId}>
            {t.changedTitle}
          </h2>
          <p className="notice__text">{t.changedText}</p>
          <p className="notice__text">{t.changedHint}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setChanged(false)
              setAttempt((n) => n + 1)
            }}
          >
            {t.refresh}
          </Button>
        </section>
      )}
      {content()}
    </DashboardShell>
  )

  function content() {
    if (load.status === 'loading') {
      return (
        <>
          <LoadingState title={t.loadingTitle} detail={t.loadingText} />
          <div className="sessions-skeleton" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <p className="sessions-panel__hint">{t.loadingHint}</p>
        </>
      )
    }
    if (load.status === 'error') {
      return (
        <section className="state state--error" role="alert">
          <h2 className="state__title">{t.errorTitle}</h2>
          <p className="state__detail">{t.errorText}</p>
          <Button
            className="state__button"
            onClick={() => {
              setLoad({ status: 'loading' })
              setAttempt((n) => n + 1)
            }}
          >
            {texts.states.retry}
          </Button>
          <StaffLink href={STAFF_PATH} navigate={shellProps.navigation?.onNavigate} className="button button--secondary find-link">
            {t.backToSessions}
          </StaffLink>
          <p className="state__detail">{t.loadingHint}</p>
        </section>
      )
    }

    const { session: visit, person } = load.detail
    const active = visit.status === 'active'
    const emergency = person.emergency_contact
    const newPhotoId = person.photo_pending ? person.new_photo_id : null

    return (
      <>
        <PersonCard
          person={person}
          photo={person.has_photo ? `/api/staff/sessions/${visit.id}/photo?v=${person.photo_id ?? ''}` : null}
          newPhoto={newPhotoId ? `/api/staff/people/${person.user_id}/new-photo?id=${newPhotoId}` : undefined}
          photoAction={
            !person.photo_pending && person.authorization.current && (
              <button ref={flagButton} type="button" className="photo-flag" aria-disabled={!online || undefined} onClick={() => online && open('pending')}>
                <Flag size={14} aria-hidden="true" />
                {t.markPending}
              </button>
            )
          }
          extra={
            (emergency || person.observations) && (
              <>
                {emergency && <>
                  <p className="person-card__label">{t.emergency}</p>
                  <p className="person-card__line">{`${emergency.name} · ${emergency.phone}`}</p>
                </>}
                {/* E-195: what the person wrote on the waiver, as plain text. */}
                {person.observations && <>
                  <p className="person-card__label">{t.observations}</p>
                  <p className="person-card__line person-card__line--text">{person.observations}</p>
                </>}
              </>
            )
          }
        />

        <section className="session-card" aria-labelledby={sessionTitleId}>
          <div className="session-card__head">
            <h2 className="session-card__title" id={sessionTitleId} ref={sessionTitle} tabIndex={-1}>
              {active ? t.currentSession : t.endedSession}
            </h2>
            <span className={active ? 'team-chip team-chip--active' : 'team-chip team-chip--deactivated'}>
              {active ? t.activeChip : t.ended[visit.status as keyof typeof t.ended]}
            </span>
          </div>
          <dl className="session-card__facts">
            <div>
              <dt>{t.checkIn}</dt>
              <dd>{dates.dateTime(visit.started_at)}</dd>
            </div>
            {active ? (
              <div>
                <dt>{t.inside}</dt>
                <dd>{texts.activeSessions.minutes(minutesBetween(visit.started_at))}</dd>
              </div>
            ) : (
              visit.ended_at && (
                <div>
                  <dt>{t.exit}</dt>
                  <dd>{dates.dateTime(visit.ended_at)}</dd>
                </div>
              )
            )}
          </dl>
          {active && (
            <>
              <div className="session-card__actions">
                {(['check-out', 'end-early', 'void'] as const).map((action, index) => (
                  <Button
                    key={action}
                    variant={index === 0 ? 'primary' : 'secondary'}
                    aria-disabled={!online || undefined}
                    onClick={() => online && open(action)}
                  >
                    {{ 'check-out': t.checkOut, 'end-early': t.endEarly, void: t.void }[action]}
                  </Button>
                ))}
              </div>
            </>
          )}
        </section>

        {newPhotoId ? (
          <section className="photo-question photo-question--new" aria-labelledby={pendingId}>
            <div>
              <h2 className="photo-question__title" id={pendingId} ref={pendingTitle} tabIndex={-1}>
                {t.newPhotoTitle}
              </h2>
              <p className="photo-question__text">{t.newPhotoText}</p>
            </div>
            <Button aria-disabled={!online || undefined} onClick={() => online && open('approve')}>
              {t.approveNewPhoto}
            </Button>
          </section>
        ) : person.photo_pending ? (
          <section className="photo-question photo-question--pending" aria-labelledby={pendingId}>
            <h2 className="photo-question__title" id={pendingId} ref={pendingTitle} tabIndex={-1}>
              {t.pendingTitle}
            </h2>
            <p className="photo-question__text">{t.pendingText}</p>
          </section>
        ) : null}
      </>
    )
  }

  function open(action: Action) {
    setMessage('')
    setProblem(null)
    setAsking(action)
  }

  function dialog() {
    if (!asking || load.status !== 'ready') return null
    const name = load.detail.person.name ?? ''
    const meta = load.detail.person.student_number ? t.studentNumber(load.detail.person.student_number) : undefined
    const common = {
      meta,
      busy,
      problem: <ProblemNotice problem={problem} tone="error" />,
      onConfirm: () => void act(),
      onClose: () => setAsking(null),
    }
    switch (asking) {
      case 'check-out':
        return (
          <ConfirmDialog {...common} title={t.checkOutHeading} question={t.checkOutTitle(name)} text={t.checkOutText} confirm={t.checkOutConfirm} />
        )
      case 'end-early':
        return (
          <ConfirmDialog {...common} title={t.endEarlyHeading} question={t.endEarlyTitle(name)} text={t.endEarlyText} confirm={t.endEarlyConfirm} />
        )
      case 'void':
        return <ConfirmDialog {...common} title={t.voidHeading} question={t.voidTitle(name)} text={t.voidText} confirm={t.voidConfirm} danger />
      case 'pending':
        return (
          <ConfirmDialog
            {...common}
            title={t.pendingHeading}
            question={t.pendingConfirmTitle(name)}
            text={t.pendingConfirmText}
            note={t.pendingConfirmNote}
            confirm={t.pendingConfirm}
            danger
          />
        )
      case 'approve':
        // Figma 4816:17932 draws no student number line and a green button.
        return <ConfirmDialog {...common} meta={undefined} title={t.approveHeading} text={t.approveText(name)} confirm={t.approveConfirm} />
    }
  }
}
