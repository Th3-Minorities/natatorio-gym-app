import { CircleAlert } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, LoadingState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { joinSports } from '../roster/sports'
import { findNumberFromHistory, STAFF_PATH, STAFF_ROSTER_VIEW_PATH, staffSessionPath } from '../staffPath'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import type { Person } from './PersonCard'
import { ConfirmDialog, PersonPhoto, StaffLink } from './StaffParts'
import '../team/staffTeam.css'
import '../sessions/activeSessions.css'
import './findPerson.css'

// S-03 "Buscar persona y Check in asistido" (Figma 4283:1011 and its states, REQ-F-46, #26): find a member by name or
// an athlete by student number, compare the photo, and record the entry with the same rules as their own Check In.

type Refusal = 'noAuthorization' | 'photoRequired' | 'photoPending' | 'gymClosed' | 'athletesOnly'

type View =
  | { kind: 'start' }
  | { kind: 'searching' }
  | { kind: 'notFound' }
  | { kind: 'failed' }
  | { kind: 'offline' }
  | { kind: 'select'; people: Person[] }
  | { kind: 'person'; person: Person; refusal?: Refusal; unconfirmed?: boolean }

const REFUSALS: Record<string, Refusal> = {
  check_in_no_authorization: 'noAuthorization',
  check_in_photo_required: 'photoRequired',
  check_in_photo_pending: 'photoPending',
  check_in_gym_closed: 'gymClosed',
  check_in_athletes_only: 'athletesOnly',
}

/** What stops the entry before Staff even try, from what the search answered. */
function refusalOf(person: Person): Refusal | undefined {
  if (!person.authorization.current) return 'noAuthorization'
  if (person.photo_pending) return 'photoPending'
  if (!person.has_photo) return 'photoRequired'
  return undefined
}

export function FindPerson({ shell }: { shell: ShellProps }) {
  const { notice, ...shellProps } = shell
  const navigate = shellProps.navigation?.onNavigate
  const texts = useMessages()
  const t = texts.findPerson
  const dates = useDateFormat()
  useDocumentTitle(t.title)
  const online = useConnection()
  const session = useStaffSession()
  // "Check in" on S-05 arrives with the student number in the history entry, never in the address: it fills the box
  // and the search runs once.
  const [fromRoster] = useState(findNumberFromHistory)
  const [text, setText] = useState(fromRoster)
  const [view, setView] = useState<View>({ kind: 'start' })
  const [photoReadyFor, setPhotoReadyFor] = useState<number | null>(null)
  const [photoFailedFor, setPhotoFailedFor] = useState<number | null>(null)
  const [photoAttempt, setPhotoAttempt] = useState(0)
  const [asking, setAsking] = useState<'confirm' | 'pending' | 'approve' | null>(null)
  const [busy, setBusy] = useState(false)
  // While the entry is being recorded (Figma 4288:1305).
  const [registering, setRegistering] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const searchId = useId()
  const resultTitle = useRef<HTMLHeadingElement>(null)
  const photoConfirmButton = useRef<HTMLButtonElement>(null)
  // What was searched last, so Reintentar and Actualizar datos ask the same thing even if the box changed.
  const lastQuery = useRef('')

  // Each new result says what it is first: focus goes to its title (WCAG 2.4.3).
  useEffect(() => {
    if (view.kind !== 'start') resultTitle.current?.focus()
  }, [view, photoReadyFor])

  // The question closed and its button is gone: focus goes to the title of "Registrando entrada".
  useEffect(() => {
    if (registering) resultTitle.current?.focus()
  }, [registering])

  function search(event: FormEvent) {
    event.preventDefault()
    void run(text.trim())
  }

  async function run(query: string) {
    if (!query || view.kind === 'searching') return
    lastQuery.current = query
    if (!online) {
      setView({ kind: 'offline' })
      return
    }
    setPhotoReadyFor(null)
    setPhotoFailedFor(null)
    setPhotoAttempt(0)
    setView({ kind: 'searching' })
    try {
      const { people } = await apiRequest<{ people: Person[] }>('/staff/people/search', { method: 'POST', body: { search: query } })
      if (people.length === 0) setView({ kind: 'notFound' })
      else if (people.length === 1) choose(people[0])
      else setView({ kind: 'select', people })
    } catch (error) {
      session.reportError(error)
      setView({ kind: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'failed' })
    }
  }

  const searchFromRoster = useEffectEvent(() => void run(fromRoster))
  const prefilled = useRef(false)
  useEffect(() => {
    // Once, on the first render: the number came from S-05, nobody typed it. Back or a reload does not search it again.
    if (prefilled.current || !fromRoster) return
    prefilled.current = true
    window.history.replaceState(null, '', window.location.href)
    searchFromRoster()
  }, [fromRoster])

  function choose(person: Person) {
    setView({ kind: 'person', person, refusal: refusalOf(person) })
  }

  /** The saved photo changed (approved here or elsewhere): load it fresh before the identity check. */
  function reloadPhoto() {
    setPhotoReadyFor(null)
    setPhotoFailedFor(null)
    setPhotoAttempt((attempt) => attempt + 1)
  }

  /** "Actualizar datos" (4288:1329): asks again for this person, who may have an open visit by now. */
  async function refresh(person: Person) {
    if (busy || !online) return
    setBusy(true)
    try {
      const { people } = await apiRequest<{ people: Person[] }>('/staff/people/search', { method: 'POST', body: { search: lastQuery.current } })
      const updated = people.find((other) => other.user_id === person.user_id)
      if (updated) choose(updated)
      else setView({ kind: 'notFound' })
    } catch (error) {
      session.reportError(error)
      setView({ kind: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'failed' })
    } finally {
      setBusy(false)
    }
  }

  async function checkIn(person: Person) {
    setBusy(true)
    setProblem(null)
    // The question closes and the screen says the entry is being recorded.
    setAsking(null)
    setRegistering(true)
    try {
      const { session: visit } = await apiRequest<{ session: { id: number } }>('/staff/check-in', {
        method: 'POST',
        body: { user_id: person.user_id },
      })
      setAsking(null)
      // Back to S-01, which welcomes the new visit and marks its row (4319:1662).
      navigate?.(`${STAFF_PATH}?registrado=${visit.id}`)
    } catch (error) {
      session.reportError(error)
      setAsking(null)
      const apiError = error instanceof ApiError ? error : new ApiError('server_error', 500)
      if (apiError.code === 'check_in_session_active') {
        const open = apiError.details?.session as unknown as { id: number; started_at: string } | undefined
        setView({ kind: 'person', person: { ...person, active_session: open ?? null } })
      } else if (REFUSALS[apiError.code]) {
        setView({ kind: 'person', person, refusal: REFUSALS[apiError.code] })
      } else {
        // No answer or a server error: the entry may or may not exist (4288:1329).
        setView({ kind: 'person', person, unconfirmed: true })
      }
    } finally {
      setBusy(false)
      setRegistering(false)
    }
  }

  /**
   * #178: Staff approve the new photo the person uploaded after the pending mark, as on S-02. The request names the
   * photo Staff saw; a newer upload answers 409, the dialog says so and the screen shows the newer photo.
   */
  async function approveNewPhoto(person: Person) {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      const { person: updated } = await apiRequest<{ person: Person }>(`/staff/people/${person.user_id}/new-photo/approve`, {
        method: 'POST',
        body: { new_photo_id: person.new_photo_id },
      })
      setAsking(null)
      reloadPhoto()
      choose(updated)
    } catch (error) {
      session.reportError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      try {
        const { people } = await apiRequest<{ people: Person[] }>('/staff/people/search', { method: 'POST', body: { search: lastQuery.current } })
        const updated = people.find((other) => other.user_id === person.user_id)
        if (updated) {
          choose(updated)
          // No new photo waits any more (approved elsewhere): the question has nothing left to approve.
          if (!(updated.photo_pending && updated.new_photo_id)) {
            setAsking(null)
            setProblem(null)
            reloadPhoto()
          }
        }
      } catch (reloadError) {
        session.reportError(reloadError)
      }
    } finally {
      setBusy(false)
    }
  }

  async function markPending(person: Person) {
    setBusy(true)
    setProblem(null)
    try {
      const { person: updated } = await apiRequest<{ person: Person }>(`/staff/people/${person.user_id}/photo-pending`, { method: 'POST' })
      setAsking(null)
      setView({ kind: 'person', person: updated, refusal: 'photoPending' })
    } catch (error) {
      session.reportError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DashboardShell
      {...shellProps}
      title={t.title}
      action={
        <StaffLink href={STAFF_ROSTER_VIEW_PATH} navigate={navigate} className="button button--secondary">
          {t.viewRoster}
        </StaffLink>
      }
    >
      {notice}
      {dialog()}
      <section className="find-panel">
        <form className="find-search" onSubmit={search} noValidate>
          <div className="field find-search__input">
            <label className="field__label" htmlFor={searchId}>
              {t.search}
            </label>
            <input
              id={searchId}
              className="field__input"
              autoComplete="off"
              maxLength={255}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" aria-disabled={view.kind === 'searching' || undefined}>
            {t.submit}
          </Button>
        </form>
        {result()}
      </section>
    </DashboardShell>
  )

  function heading(title: string) {
    return (
      <h2 className="state__title" ref={resultTitle} tabIndex={-1}>
        {title}
      </h2>
    )
  }

  function result() {
    switch (view.kind) {
      case 'start':
        // Before a search the panel is only the search strip (team, 2026-12-12).
        return null
      case 'searching':
        return (
          <div className="find-panel__body">
            <LoadingState title={t.searchingTitle} detail={t.searchingText} />
          </div>
        )
      case 'notFound':
        return (
          <div className="find-panel__body">
            <section className="state" role="status">
              {heading(t.notFoundTitle)}
              <p className="state__detail">{t.notFoundText}</p>
            </section>
          </div>
        )
      case 'failed':
      case 'offline':
        return (
          <div className="find-panel__body">
            <section className="state state--error" role="alert">
              {heading(view.kind === 'failed' ? t.failedTitle : t.offlineTitle)}
              <p className="state__detail">{view.kind === 'failed' ? t.failedText : t.offlineText}</p>
              <div className="find-verify__actions">
                {view.kind === 'failed' ? (
                  <Button variant="secondary" onClick={() => void run(lastQuery.current)}>
                    {texts.states.retry}
                  </Button>
                ) : (
                  // Offline (4288:1160): the entry cannot be confirmed.
                  <Button aria-disabled="true">{t.confirm}</Button>
                )}
              </div>
            </section>
          </div>
        )
      case 'select':
        return (
          <div className="find-panel__body">
            <section className="state find-select">
              {heading(t.selectTitle)}
              <p className="state__detail">{t.selectText}</p>
              <ul className="find-select__list">
                {view.people.map((person) => (
                  <li key={person.user_id} className="find-select__item">
                    <span>{[person.name, person.email].filter(Boolean).join(' · ')}</span>
                    <Button variant="secondary" aria-label={t.selectOne(person.name ?? '')} onClick={() => choose(person)}>
                      {t.select}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )
      case 'person':
        return personView(view)
    }
  }

  /** The person's data in three groups: who, the authorization, and the waiver and visit (team, 2026-12-12). */
  function facts(person: Person, showSession: boolean) {
    const open = person.active_session
    const groups: [string, string | null | false][][] = [
      [
        [texts.manualEntries.type, !!person.type && texts.activeSessions.types[person.type]],
        [texts.roster.columns.studentNumber, person.student_number],
      ],
      [
        [texts.roster.columns.sport, person.type === 'athlete' && joinSports(person.sports, texts.roster.noSport)],
        [texts.activeSessions.columns.authorization, person.authorization.current && texts.userAccounts.status.active],
        [texts.userAccounts.columns.term, person.authorization.term],
      ],
      [
        [t.waiver, !!person.waiver && dates.date(person.waiver.accepted_at)],
        [t.session, showSession && (open ? t.activeSince(dates.time(open.started_at)) : t.noSession)],
      ],
    ]
    return groups
      .map((rows) => rows.filter(([, value]) => value))
      .filter((rows) => rows.length > 0)
      .map((rows, index) => (
        <dl key={index} className="find-facts">
          {rows.map(([label, value]) => (
            <div key={label} className="find-facts__row">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ))
  }

  function personView(current: Extract<View, { kind: 'person' }>) {
    const { person, refusal, unconfirmed } = current
    const open = person.active_session
    const d = texts.sessionDetail
    const newPhotoId = person.photo_pending ? person.new_photo_id : null
    const approving = refusal === 'photoPending' && !!newPhotoId
    const blocked = refusal && !approving
    const photo = person.has_photo && person.authorization.current ? `/api/staff/people/${person.user_id}/photo?v=${person.photo_id ?? ''}${photoAttempt ? `&retry=${photoAttempt}` : ''}` : null
    const idPhoto = (
      <figure className="find-photo">
        <figcaption className="find-photo__label" aria-hidden="true">{d.photo}</figcaption>
        <PersonPhoto
          key={photo}
          src={photo}
          name={person.name}
          size="large"
          caption={d.photo}
          showLoadingCaption={false}
          onSettled={(loaded) => {
            setPhotoReadyFor(loaded ? person.user_id : null)
            setPhotoFailedFor(loaded ? null : person.user_id)
          }}
        />
      </figure>
    )

    return (
      <div className="find-panel__person" key={person.user_id}>
        {blocked && (
          <div className="notice notice--error find-notice" role="alert">
            <CircleAlert className="find-notice__icon" size={20} aria-hidden="true" />
            <div>
              <h2 className="notice__title" ref={resultTitle} tabIndex={-1}>
                {t.refusals[refusal].title}
              </h2>
              <p className="notice__text">{t.refusals[refusal].text}</p>
            </div>
          </div>
        )}
        <div className="find-person">
          <div className="find-person__who">
            {/* Focus lands here when no state title or notice says what comes next (WCAG 2.4.3). */}
            <h2 className="find-person__name" ref={(open || approving) && !blocked ? resultTitle : undefined} tabIndex={-1}>
              {person.name}
            </h2>
            <div className="find-person__groups">{facts(person, !blocked)}</div>
          </div>
          <div className="find-person__act">{action()}</div>
        </div>
      </div>
    )

    function action() {
      if (open) {
        return (
          <>
            {idPhoto}
            <StaffLink href={staffSessionPath(open.id)} navigate={navigate} className="button button--primary find-person__button">
              {t.openActive}
            </StaffLink>
          </>
        )
      }
      if (approving) {
        // The person uploaded a new photo after the mark (#178): Staff approve it here too, the same as on S-02.
        return (
          <>
            <div className="find-photo-pair">
              <figure className="find-photo">
                <figcaption className="find-photo__label" aria-hidden="true">{d.savedPhoto}</figcaption>
                <PersonPhoto key={photo} src={photo} name={person.name} size="large" caption={d.savedPhoto} />
              </figure>
              <figure className="find-photo">
                <figcaption className="find-photo__label" aria-hidden="true">{d.newPhoto}</figcaption>
                <PersonPhoto
                  key={newPhotoId}
                  src={`/api/staff/people/${person.user_id}/new-photo?id=${newPhotoId}`}
                  name={person.name}
                  size="large"
                  caption={d.newPhoto}
                  fresh
                />
              </figure>
            </div>
            <Button className="find-person__button" aria-disabled={!online || undefined} onClick={() => online && setAsking('approve')}>
              {d.approveNewPhoto}
            </Button>
          </>
        )
      }
      if (blocked) {
        return (
          <>
            {idPhoto}
            {(refusal === 'photoRequired' || refusal === 'photoPending') && (
              // These two frames (4288:1207, 4288:1232) draw only the disabled button.
              <Button className="find-person__button" aria-disabled="true">
                {t.confirm}
              </Button>
            )}
          </>
        )
      }
      if (photoReadyFor !== person.user_id) {
        return (
          <>
            {idPhoto}
            <section className="state find-photo-loading" role="status">
              <h2 className="state__title">{photoFailedFor === person.user_id ? t.photoFailedTitle : t.photoLoadingTitle}</h2>
              <p className="state__detail">{photoFailedFor === person.user_id ? t.photoFailedText : t.photoLoadingText}</p>
              <div className="find-verify__actions find-verify__actions--stack">
                <Button {...{ ref: photoConfirmButton }} variant="secondary" aria-disabled="true">{t.confirm}</Button>
                {photoFailedFor === person.user_id && (
                  <Button variant="secondary" onClick={() => {
                    photoConfirmButton.current?.focus()
                    setPhotoFailedFor(null)
                    setPhotoAttempt((attempt) => attempt + 1)
                  }}>{texts.states.retry}</Button>
                )}
              </div>
            </section>
          </>
        )
      }
      if (registering) {
        return (
          <>
            {idPhoto}
            <section className="state find-verify" role="status">
              {heading(t.registeringTitle)}
              <p className="state__detail">{t.registeringText}</p>
              <div className="find-verify__actions find-verify__actions--stack">
                <Button aria-disabled="true">{t.registeringButton}</Button>
              </div>
            </section>
          </>
        )
      }
      return (
        <>
          {idPhoto}
          <section className="state find-verify">
            {unconfirmed ? (
              <div role="alert">
                {heading(t.unconfirmedTitle)}
                <p className="state__detail">{t.unconfirmedText}</p>
              </div>
            ) : (
              <>
                {heading(t.verifyTitle)}
                <p className="state__detail">{t.verifyText}</p>
              </>
            )}
            <div className="find-verify__actions find-verify__actions--stack">
              {unconfirmed ? (
                // Figma's only action here (4288:1329).
                <Button variant="secondary" aria-disabled={busy || !online || undefined} onClick={() => void refresh(person)}>
                  {texts.sessionDetail.refresh}
                </Button>
              ) : (
                <>
                  <Button aria-disabled={!online || undefined} onClick={() => online && setAsking('confirm')}>
                    {t.photoMatches}
                  </Button>
                  <Button variant="secondary" className="find-button--danger" aria-disabled={!online || undefined} onClick={() => online && setAsking('pending')}>
                    {t.photoDiffers}
                  </Button>
                </>
              )}
            </div>
          </section>
        </>
      )
    }
  }

  function dialog() {
    if (!asking || view.kind !== 'person') return null
    const person = view.person
    const name = person.name ?? ''
    const common = {
      busy,
      problem: <ProblemNotice problem={problem} tone="error" />,
      onClose: () => {
        setAsking(null)
        setProblem(null)
      },
    }
    if (asking === 'approve') {
      // The same confirmation as on S-02 (4816:17932): no student number line and a green button.
      const d = texts.sessionDetail
      return (
        <ConfirmDialog
          {...common}
          title={d.approveHeading}
          text={d.approveText(name)}
          confirm={d.approveConfirm}
          onConfirm={() => void approveNewPhoto(person)}
        />
      )
    }
    return asking === 'confirm' ? (
      <ConfirmDialog
        {...common}
        title={t.confirmTitle}
        text={t.confirmText(name)}
        confirm={t.confirm}
        onConfirm={() => void checkIn(person)}
      />
    ) : (
      <ConfirmDialog
        {...common}
        title={t.pendingTitle}
        text={t.pendingText(name)}
        confirm={t.pendingConfirm}
        danger
        onConfirm={() => void markPending(person)}
      />
    )
  }
}
