import { Plus } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, ErrorState, LoadingState, Modal, OfflineState, TextArea, TextField } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { errorText, useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import { TermStatus } from '../team/TermStatus'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import '../team/staffTeam.css'
import './manual.css'

// A-17 "Entradas manuales" (#87, REQ-F-95), layout A: the history of entries, and a "Nueva entrada" dialog. Staff and
// Administrators enter and void entries (E-218). A wrong entry is voided with a reason, never deleted (E-146).

type Kind = 'person' | 'count'
type Status = 'recorded' | 'void'

export type ManualEntry = {
  id: number
  kind: Kind
  starts_at: string
  ends_at: string
  /** Null for a count; a deleted account has no name or email left. */
  person: { name: string | null; email: string | null } | null
  visits: number | null
  status: Status
  entered_by: string | null
  void_reason: string | null
}

type Account = { id: number; name: string | null; email: string | null }
// A match from S-03's search, the same for Staff and Administrators.
type FoundPerson = { user_id: number; name: string | null; email: string | null }

type Filters = { range: '' | '7' | '30'; kind: '' | Kind; status: '' | Status }

type Load = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | { status: 'ready'; entries: ManualEntry[] }

const NO_FILTERS: Filters = { range: '', kind: '', status: '' }

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Puerto_Rico' })

/** The day in Puerto Rico, as 2026-12-10. */
const dayOf = (value: string | Date) => DAY.format(typeof value === 'string' ? new Date(value) : value)

/** The time now in Puerto Rico, as 14:05, to compare with a typed time. */
const timeNow = () =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Puerto_Rico', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())

function daysBefore(date: string, days: number): string {
  return dayOf(new Date(new Date(`${date}T12:00:00-04:00`).getTime() - days * 86_400_000))
}

function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  const id = useId()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="field__input" value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </div>
  )
}

export function ManualEntries({ shell }: { shell: ShellProps }) {
  const { notice, ...shellProps } = shell
  const t = useMessages().manualEntries
  const format = useDateFormat()
  const session = useStaffSession()
  const online = useConnection()
  useDocumentTitle(t.title)
  // Read again with each list, so a page left open past midnight moves on to the new day.
  const [today, setToday] = useState(() => dayOf(new Date()))
  const [attempt, setAttempt] = useState(0)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'void'; entry: ManualEntry } | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const tableTitleId = useId()
  const report = useEffectEvent((error: unknown) => session.reportError(error))

  useEffect(() => {
    let current = true
    apiRequest<{ entries: ManualEntry[] }>('/staff/manual-entries').then(
      ({ entries }) => {
        if (!current) return
        setToday(dayOf(new Date()))
        setLoad({ status: 'ready', entries })
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        setLoad({ status: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  // No connection: the list on screen stays, and adding or voiding waits (A-17 "actions disabled").
  const blocked = !online || load.status !== 'ready'
  const reload = () => setAttempt((n) => n + 1)
  const set = (field: keyof Filters) => (value: string) => setFilters((shown) => ({ ...shown, [field]: value }))
  const name = (entry: ManualEntry) => entry.person ? entry.person.name ?? entry.person.email ?? t.deletedAccount : t.visits(entry.visits ?? 0)
  const describe = (entry: ManualEntry) =>
    `${name(entry)}, ${format.date(entry.starts_at)}, ${format.timeRange(entry.starts_at, entry.ends_at)}`

  const action = (
    <Button aria-disabled={blocked || undefined} onClick={() => {
      if (blocked) return
      setDone(null)
      setDialog({ kind: 'new' })
    }}>
      <Plus size={16} aria-hidden="true" />
      {t.newEntry}
    </Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.title} description={t.description} action={action}>
      {notice}
      {dialog?.kind === 'new' && (
        <NewEntryDialog onClose={() => setDialog(null)} onSaved={() => {
          setDialog(null)
          setDone(t.saved)
          reload()
        }} />
      )}
      {dialog?.kind === 'void' && (
        <VoidDialog entry={dialog.entry} description={describe(dialog.entry)} onClose={() => setDialog(null)} onVoided={() => {
          setDialog(null)
          setDone(t.voided)
          reload()
        }} />
      )}
      <TermStatus text={t.activeTerm} noTermText={t.noTermText} />
      {!online && load.status === 'ready' && <OfflineState online={online} detail={t.offlineLoadedText} />}
      {/* Always on the page, so the result is announced (WCAG 4.1.3). */}
      <div role="status">{done && <SavedCard text={done} />}</div>
      {content()}
    </DashboardShell>
  )

  function content() {
    switch (load.status) {
      case 'loading':
        return <LoadingState title={t.loadingTitle} detail={t.loadingText} />
      case 'error':
        return <ErrorState onRetry={reload} />
      case 'offline':
        return <OfflineState detail={t.offlineText} online={online} onRetry={reload} />
    }

    const shown = load.entries
      .filter((entry) => !filters.range || dayOf(entry.starts_at) >= daysBefore(today, Number(filters.range)))
      .filter((entry) => !filters.kind || entry.kind === filters.kind)
      .filter((entry) => !filters.status || entry.status === filters.status)

    return (
      <section className="manual-history" aria-labelledby={tableTitleId}>
        <div className="manual-history__bar">
          <h2 className="manual-history__title" id={tableTitleId}>{t.tableTitle}</h2>
          <span className="manual-history__count">{t.count(shown.length)}</span>
        </div>
        <div className="manual-filters">
          <SelectField label={t.date} value={filters.range} onChange={set('range')}>
            <option value="">{t.allDates}</option>
            <option value="7">{t.last7}</option>
            <option value="30">{t.last30}</option>
          </SelectField>
          <SelectField label={t.type} value={filters.kind} onChange={set('kind')}>
            <option value="">{t.allTypes}</option>
            <option value="person">{t.kinds.person}</option>
            <option value="count">{t.kinds.count}</option>
          </SelectField>
          <SelectField label={t.status} value={filters.status} onChange={set('status')}>
            <option value="">{t.allStatuses}</option>
            <option value="recorded">{t.statuses.recorded}</option>
            <option value="void">{t.statuses.void}</option>
          </SelectField>
        </div>

        {load.entries.length === 0 ? (
          <section className="state" role="status">
            <h3 className="state__title">{t.emptyTitle}</h3>
            <p className="state__detail">{t.emptyText}</p>
          </section>
        ) : shown.length === 0 ? (
          <section className="state" role="status">
            <h3 className="state__title">{t.noMatchTitle}</h3>
            <div className="state__action">
              <Button variant="secondary" className="state__button" onClick={() => setFilters(NO_FILTERS)}>{t.clearFilters}</Button>
            </div>
          </section>
        ) : (
          // Scrolls sideways on a narrow window; tabIndex lets the keyboard scroll it too (WCAG 2.1.1).
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          <div className="team-table manual-table" role="region" aria-labelledby={tableTitleId} tabIndex={0}>
            <table aria-labelledby={tableTitleId}>
              <thead>
                <tr>
                  <th scope="col">{t.columns.date}</th>
                  <th scope="col">{t.columns.entry}</th>
                  <th scope="col">{t.columns.type}</th>
                  <th scope="col">{t.columns.time}</th>
                  <th scope="col">{t.columns.status}</th>
                  <th scope="col">{t.columns.by}</th>
                  <th scope="col">{t.columns.actions}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((entry) => (
                  <tr key={`${entry.kind}-${entry.id}`} className={entry.status === 'void' ? 'manual-row manual-row--void' : 'manual-row'}>
                    <td>{format.date(entry.starts_at)}</td>
                    <td>
                      <span className="manual-row__name">{name(entry)}</span>
                      {entry.person?.name && entry.person.email && <span className="manual-row__email">{entry.person.email}</span>}
                    </td>
                    <td>{t.kinds[entry.kind]}</td>
                    <td>{format.timeRange(entry.starts_at, entry.ends_at)}</td>
                    <td>
                      <span className={`team-chip manual-chip--${entry.status}`}>{t.statuses[entry.status]}</span>
                      {entry.void_reason && <span className="manual-row__reason">{t.voidReason(entry.void_reason)}</span>}
                    </td>
                    <td>{entry.entered_by}</td>
                    <td>
                      {entry.status === 'recorded' && (
                        <Button variant="link" className="team-action" aria-label={`${t.voidAction}, ${describe(entry)}`}
                          aria-disabled={blocked || undefined}
                          onClick={() => {
                            if (blocked) return
                            setDone(null)
                            setDialog({ kind: 'void', entry })
                          }}>
                          {t.voidAction}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    )
  }
}

type Field = 'person' | 'date' | 'start' | 'end' | 'visits'
type Errors = Partial<Record<Field, string>>

/** "Nueva entrada": one line of the paper log, for a person with an account or as a count without names. */
function NewEntryDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const texts = useMessages()
  const t = texts.manualEntries
  const session = useStaffSession()
  const online = useConnection()
  const titleId = useId()
  const [kind, setKind] = useState<Kind>('person')
  const [search, setSearch] = useState('')
  // accounts is null when the search failed: the notice says why, and "Buscando…" goes away.
  const [matches, setMatches] = useState<{ search: string; accounts: Account[] | null } | null>(null)
  const [person, setPerson] = useState<Account | null>(null)
  const [today] = useState(() => dayOf(new Date()))
  const [date, setDate] = useState(today)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [visits, setVisits] = useState('1')
  const [errors, setErrors] = useState<Errors>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [sending, setSending] = useState(false)
  // The guard against a second send; the button is aria-disabled, so it keeps keyboard focus.
  const busy = useRef(false)
  const report = useEffectEvent((error: unknown) => session.reportError(error))
  const needle = search.trim()
  const form = useRef<HTMLFormElement>(null)
  // Counts the refused saves: only a refusal moves focus, not picking a person or changing the kind.
  const [refusals, setRefusals] = useState(0)

  // After a refusal, focus goes to the first field with a problem, so the person hears it (WCAG 3.3.1), as on A-10.
  useEffect(() => {
    if (refusals > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refusals])

  function refuse(fields: Errors) {
    setErrors(fields)
    setRefusals((count) => count + 1)
  }

  // S-03's person search, open to Staff and Administrators, a moment after the typing stops. A POST, since the
  // search can be a student number.
  useEffect(() => {
    if (kind !== 'person' || person || !needle) return
    let current = true
    const timer = window.setTimeout(() => {
      apiRequest<{ people: FoundPerson[] }>('/staff/people/search', { method: 'POST', body: { search: needle } }).then(
        ({ people }) => current && setMatches({
          search: needle,
          accounts: people.map((found) => ({ id: found.user_id, name: found.name, email: found.email })),
        }),
        (error: unknown) => {
          if (!current) return
          report(error)
          setMatches({ search: needle, accounts: null })
          setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
        },
      )
    }, 250)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [kind, needle, person])

  const answer = matches?.search === needle ? matches : null
  const found = answer?.accounts ?? null

  function check(): Errors {
    const found: Errors = {}
    if (kind === 'person' && !person) found.person = t.errors.person
    if (!date) found.date = t.errors.date
    else if (date > today) found.date = t.errors.future
    if (!start) found.start = t.errors.time
    if (!end) found.end = t.errors.time
    else if (start && end <= start) found.end = kind === 'person' ? t.errors.exitBeforeEntry : t.errors.endBeforeStart
    else if (date === dayOf(new Date()) && end > timeNow()) found.end = t.errors.laterThanNow
    const count = Number(visits)
    if (kind === 'count' && count > 500) found.visits = t.errors.tooManyVisits
    else if (kind === 'count' && !(count >= 1 && Number.isInteger(count))) found.visits = t.errors.visits
    return found
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online) return
    const found = check()
    if (Object.keys(found).length > 0) refuse(found)
    else setErrors({})
    setProblem(null)
    if (Object.keys(found).length > 0) return
    busy.current = true
    setSending(true)
    try {
      await apiRequest('/staff/manual-entries', {
        method: 'POST',
        body: kind === 'person'
          ? { kind, user_id: person!.id, date, start, end }
          : { kind, visits: Number(visits), date, start, end },
      })
      onSaved()
    } catch (error) {
      session.reportError(error)
      refused(error instanceof ApiError ? error : new ApiError('server_error', 500))
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  /** The server's refusal next to the field it is about, or as a notice. */
  function refused(error: ApiError) {
    if (error.code === 'manual_entry_overlap') return refuse({ end: t.errors.overlap })
    if (error.code === 'manual_entry_no_authorization') return refuse({ person: errorText(texts, error.code, error.status) })
    const details = error.code === 'validation_failed' ? error.details ?? {} : {}
    const rule = (field: string) => details[field]?.[0]
    const fields: Errors = {}
    if (rule('end') === 'before_or_equal') fields.end = t.errors.laterThanNow
    else if (rule('end')) fields.end = kind === 'person' ? t.errors.exitBeforeEntry : t.errors.endBeforeStart
    if (rule('visits')) fields.visits = rule('visits') === 'max' ? t.errors.tooManyVisits : t.errors.visits
    if (rule('date')) fields.date = t.errors.date
    if (rule('start')) fields.start = t.errors.time
    if (rule('user_id')) fields.person = t.errors.person
    if (Object.keys(fields).length > 0) refuse(fields)
    else setProblem(error)
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form ref={form} className="modal__body manual-dialog" noValidate onSubmit={(event) => void save(event)}>
        <h2 className="modal__title" id={titleId}>{t.newTitle}</h2>
        <p className="modal__text">{t.newText}</p>
        <ProblemNotice problem={problem} tone="error" />
        <fieldset className="choice manual-kind">
          <legend className="field__label">{t.kind}</legend>
          <div className="choice__options">
            {(['person', 'count'] as const).map((option) => (
              <label key={option} className="choice__option">
                <input type="radio" name="kind" value={option} checked={kind === option}
                  onChange={() => { setKind(option); setErrors({}) }} />
                <span>{t.kinds[option]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind === 'person' && (person ? (
          <div className="field" role="group" aria-labelledby={`${titleId}-person`}>
            <p className="field__label" id={`${titleId}-person`}>{t.person}</p>
            <div className="manual-picked">
              <span><strong>{person.name ?? person.email}</strong>{person.name && person.email && ` · ${person.email}`}</span>
              <Button variant="link" className="team-action" onClick={() => { setPerson(null); setSearch('') }}>{t.change}</Button>
            </div>
            {errors.person && <p className="field__error" role="alert">{errors.person}</p>}
          </div>
        ) : (
          <div className="manual-search">
            <TextField label={t.person} type="search" placeholder={t.personSearch} autoComplete="off" maxLength={255}
              value={search} error={errors.person} onChange={(event) => setSearch(event.target.value)} />
            {/* A fixed height, so the dialog does not grow and shrink while the matches load. */}
            <div className="manual-results">
            {!needle || answer?.accounts === null ? (
              <p className="manual-people__none">{t.resultsHint}</p>
            ) : found === null ? (
              <p className="manual-people__none" role="status">{t.searching}</p>
            ) : found.length > 0 ? (
              <ul className="manual-people">
                {found.map((match) => (
                  <li key={match.id}>
                    <button type="button" className="manual-person" onClick={() => {
                      setPerson(match)
                      setErrors((shown) => ({ ...shown, person: undefined }))
                    }}>
                      <span>{match.name ?? match.email}</span>
                      {match.name && match.email && <small>{match.email}</small>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="manual-people__none" role="status">{t.noPeople}</p>}
            </div>
          </div>
        ))}

        <TextField label={t.date} type="date" min="2000-01-01" max={today} value={date} error={errors.date}
          onChange={(event) => setDate(event.target.value)} />
        <div className="manual-times">
          <TextField label={kind === 'person' ? t.entry : t.start} type="time" value={start} error={errors.start}
            onChange={(event) => setStart(event.target.value)} />
          <TextField label={kind === 'person' ? t.exit : t.end} type="time" value={end} error={errors.end}
            onChange={(event) => setEnd(event.target.value)} />
        </div>
        {kind === 'count' && (
          <>
            <TextField label={t.visitCount} type="number" inputMode="numeric" min={1} max={500} value={visits}
              error={errors.visits} aria-describedby={`${titleId}-count`} onChange={(event) => setVisits(event.target.value)} />
            <p className="manual-hint" id={`${titleId}-count`}>{t.countHint}</p>
          </>
        )}

        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || !online || undefined}>{t.save}</Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>{t.cancel}</Button>
        </div>
      </form>
    </Modal>
  )
}

/** "Anular entrada": a wrong entry is voided with a reason, never deleted (E-146). */
function VoidDialog({ entry, description, onClose, onVoided }: {
  entry: ManualEntry
  description: string
  onClose: () => void
  onVoided: () => void
}) {
  const t = useMessages().manualEntries
  const session = useStaffSession()
  const online = useConnection()
  const titleId = useId()
  const [reason, setReason] = useState('')
  // A new object on each refusal, so pressing again with the same problem moves focus back to the reason.
  const [error, setError] = useState<{ text: string } | null>(null)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  const form = useRef<HTMLFormElement>(null)

  // A refused reason takes focus, so the person hears the error (WCAG 3.3.1).
  useEffect(() => {
    if (error) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [error])

  async function send(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online) return
    setProblem(null)
    if (reason.trim().length < 10) {
      setError({ text: t.errors.reason })
      return
    }
    setError(null)
    busy.current = true
    setSending(true)
    try {
      await apiRequest(`/staff/manual-entries/${entry.kind === 'person' ? 'visits' : 'counts'}/${entry.id}/void`, {
        method: 'POST',
        body: { reason: reason.trim() },
      })
      onVoided()
    } catch (caught) {
      session.reportError(caught)
      const apiError = caught instanceof ApiError ? caught : new ApiError('server_error', 500)
      if (apiError.code === 'validation_failed') setError({ text: t.errors.reason })
      else setProblem(apiError)
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form ref={form} className="modal__body" noValidate onSubmit={(event) => void send(event)}>
        <h2 className="modal__title" id={titleId}>{t.voidTitle}</h2>
        <p className="modal__text">{t.voidText(description)}</p>
        <ProblemNotice problem={problem} tone="error" />
        <TextArea label={t.reason} rows={3} maxLength={1000} value={reason} error={error?.text}
          onChange={(event) => setReason(event.target.value)} />
        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || !online || undefined}>{t.confirmVoid}</Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>{t.cancel}</Button>
        </div>
      </form>
    </Modal>
  )
}
