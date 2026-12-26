import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, Notice } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { errorText, useMessages, type Messages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { useDocumentTitle } from '../useDocumentTitle'
import type { ShellProps } from '../team/StaffTeam'
import type { Athlete } from './AthleteRoster'
import { SportsNotReady } from './SportParts'
import type { Sport, SportsLoad } from './sports'

// The list option that opens the field for a sport that is not on the list yet; Añadir puts it on the list (#346).
const ADD = '\u0000add'

// A-05 "Pegar roster", concept 2 (Figma 4850:5442, 4850:6265, 4850:7088, #207): the pasted rows on the left, what
// saving them would do on the right, grouped and updated as the text changes. Athletes whose data match are never shown.

type Field = 'name' | 'sport' | 'student_number' | 'institutional_email'

export type PastedRow = {
  line: number
  name: string | null
  student_number: string | null
  institutional_email: string | null
  result: 'new' | 'different' | 'repeated' | 'error'
  errors: string[]
  same_as?: number
  athlete_id?: number
  differences?: Partial<Record<Field, { list: string; app: string | null }>>
  /** A row with different data: a withdrawn athlete is reinstated on save. */
  status?: 'active' | 'withdrawn'
}

type Counts = { new: number; different: number; repeated: number; error: number }
type Review = { rows: PastedRow[]; counts: Counts }

/** Waits this long after the last key before it reviews the rows, so typing sends one request. */
const REVIEW_DELAY = 400

/** The row codes of the review (api-conventions, Roster paste) as the shared field texts. */
function rowError(texts: Messages, code: string): string {
  const v = texts.validation
  const known: Record<string, string> = {
    email_not_institutional: texts.roster.pasteEmailDomain,
    email_invalid: v.email,
    email_missing: v.required,
    name_missing: v.required,
    student_number_missing: v.required,
    student_number_digits: v.digits,
    name_invalid: v.max,
  }
  return known[code] ?? v.invalid
}

type RosterPasteProps = {
  shell: ShellProps
  onBack: () => void
  onSaved: (added: number, updated: number) => void
  onError: (error: unknown) => void
  /** The list of sports, loaded by the roster (#346). */
  sports: SportsLoad
  onRetrySports: () => void
  onSportAdded: () => void
}

export function RosterPaste({ shell, onBack, onSaved, onError, sports, onRetrySports, onSportAdded }: RosterPasteProps) {
  const { notice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.roster
  useDocumentTitle(t.paste)
  const online = useConnection()
  const [sport, setSport] = useState('')
  const [text, setText] = useState('')
  // "Añadir deporte" turns the list into a text field until Añadir or Cancelar (approved design A, #207).
  const [newSport, setNewSport] = useState<string | null>(null)
  // The review with the sport and text it was made for: until the newest one arrives, the older groups stay on screen.
  const [review, setReview] = useState<(Review & { sport: string; text: string }) | null>(null)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [saveProblem, setSaveProblem] = useState<ApiError | null>(null)
  // Rows with different data are marked "Actualizar" until the Administrator unmarks them (B2). Kept by athlete, not by
  // line, so adding or deleting a line above does not move a mark to another athlete.
  const [skipped, setSkipped] = useState<Set<number>>(new Set())
  const [sending, setSending] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const busy = useRef(false)
  const sportId = useId()
  const rowsId = useId()
  const hintId = useId()
  const report = useEffectEvent((error: unknown) => onError(error))
  const newSportField = useRef<HTMLInputElement>(null)
  const adding = newSport !== null
  useEffect(() => {
    if (adding) newSportField.current?.focus()
  }, [adding])
  const chooseSport = (name: string) => {
    setSport(name)
    setNewSport(null)
    setSaveProblem(null)
  }
  // The same POST as the Deportes window; a sport already on the list, maybe written another way, is picked instead.
  const addSport = (name: string) =>
    apiRequest<{ sport: Sport }>('/staff/sports', { method: 'POST', body: { name } }).then(
      ({ sport: added }) => {
        onSportAdded()
        chooseSport(added.name)
      },
      (error: unknown) => {
        const taken = error instanceof ApiError && error.code === 'sport_taken' ? (error.details?.sport as unknown as { name?: string } | undefined)?.name : undefined
        if (taken) chooseSport(taken)
        else onError(error)
      },
    )

  useEffect(() => {
    document.querySelector<HTMLElement>('#dashboard-content h1')?.focus()
  }, [])

  // Nothing is reviewed until there is a sport and some text; an older review then stops showing.
  const ready = sport.trim() !== '' && text.trim() !== ''

  useEffect(() => {
    if (!ready) return
    let current = true
    const timer = window.setTimeout(() => {
      apiRequest<Review>('/staff/roster/paste/review', { method: 'POST', body: { sport, rows: text } }).then(
        (answer) => {
          if (!current) return
          setProblem(null)
          setReview({ ...answer, sport, text })
        },
        (error: unknown) => {
          if (!current) return
          report(error)
          setReview(null)
          setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
        },
      )
    }, REVIEW_DELAY)
    // A late answer, for older text, is dropped.
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [ready, sport, text, attempt])

  // A refused save names the athlete on the list that stopped it (E-233).
  const refused = saveProblem?.code === 'roster_reinstate_active_authorization' ? (saveProblem.details?.athlete as unknown as { name?: string } | undefined)?.name : undefined

  const shown = ready ? review : null
  const rows = shown?.rows ?? []
  const groups = {
    new: rows.filter((row) => row.result === 'new'),
    different: rows.filter((row) => row.result === 'different'),
    repeated: rows.filter((row) => row.result === 'repeated'),
    error: rows.filter((row) => row.result === 'error'),
  }
  const update = groups.different.filter((row) => !skipped.has(row.athlete_id!)).map((row) => row.line)
  const summary = t.pasteWillSave(groups.new.length, update.length)
  // Saving sends the counts of the review on screen, so it waits for the review of the text as it is now.
  const fresh = shown !== null && shown.sport === sport && shown.text === text
  const canSave = online && fresh && summary !== '' && !sending

  // "Filas 1 y 6": each first row with the rows that repeat it.
  const repeats = new Map<number, number[]>()
  for (const row of groups.repeated) repeats.set(row.same_as!, [...(repeats.get(row.same_as!) ?? []), row.line])

  const lines = text.split(/\r\n|\r|\n/)
  const marks = new Map(rows.filter((row) => row.result === 'repeated' || row.result === 'error').map((row) => [row.line, row.result]))

  function toggle(athlete: number) {
    setSkipped((current) => {
      const next = new Set(current)
      if (next.has(athlete)) next.delete(athlete)
      else next.add(athlete)
      return next
    })
  }

  async function save() {
    if (busy.current || !canSave || !shown) return
    busy.current = true
    setSending(true)
    setSaveProblem(null)
    try {
      const answer = await apiRequest<{ saved: Athlete[]; updated: Athlete[] }>('/staff/roster/paste', {
        method: 'POST',
        body: { sport, rows: text, counts: shown.counts, update },
      })
      onSaved(answer.saved.length, answer.updated.length)
    } catch (error) {
      onError(error)
      setSaveProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      // The roster changed since the review: show what the rows do now.
      if (error instanceof ApiError && error.code === 'roster_paste_changed') setAttempt((n) => n + 1)
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  const back = (
    <Button variant="link" className="paste-back" onClick={onBack}>
      <ChevronLeft size={16} aria-hidden="true" />
      {t.title}
    </Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.paste} back={back}>
      {notice}
      <div className="paste">
        <div className="paste__input">
          <div className="field">
            <label className="field__label" htmlFor={sportId}>
              {t.sport}
            </label>
            {sports.status !== 'ready' ? (
              <SportsNotReady load={sports} onRetry={onRetrySports} />
            ) : newSport === null ? (
              <select
                id={sportId}
                className="field__input"
                value={sport}
                onChange={(event) => {
                  if (event.target.value === ADD) setNewSport('')
                  else chooseSport(event.target.value)
                }}
              >
                <option value="" disabled hidden>
                  {t.sport}
                </option>
                {[...new Set([...sports.list.sports.map((item) => item.name), sport].filter(Boolean))].map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value={ADD}>+ {t.addSport}</option>
              </select>
            ) : (
              <div className="paste__new-sport">
                <input
                  id={sportId}
                  className="field__input"
                  autoComplete="off"
                  maxLength={50}
                  ref={newSportField}
                  value={newSport}
                  onChange={(event) => setNewSport(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && newSport.trim() !== '') void addSport(newSport.trim())
                  }}
                />
                <Button disabled={newSport.trim() === ''} onClick={() => void addSport(newSport.trim())}>
                  {t.addSportConfirm}
                </Button>
                <Button variant="secondary" onClick={() => setNewSport(null)}>
                  {t.cancel}
                </Button>
              </div>
            )}
          </div>
          <div className="field paste__field">
            <label className="field__label" htmlFor={rowsId}>
              {t.pasteRows}
            </label>
            <p className="paste__hint" id={hintId}>
              {[t.columns.name, t.columns.studentNumber, t.columns.email].join(' · ')}
            </p>
            <div className="paste__area">
              <div className="paste__lines" aria-hidden="true" style={{ transform: `translateY(${-scrollTop}px)` }}>
                {lines.map((_, index) => (
                  <div key={index} className={`paste__line paste__line--${marks.get(index + 1) ?? 'plain'}`}>
                    <span className="paste__number">{index + 1}</span>
                  </div>
                ))}
              </div>
              <textarea
                id={rowsId}
                className="paste__text"
                aria-describedby={hintId}
                wrap="off"
                spellCheck={false}
                value={text}
                onChange={(event) => {
                  setText(event.target.value)
                  setSaveProblem(null)
                }}
                onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
              />
            </div>
          </div>
        </div>

        <section className="paste__changes" aria-label={t.paste}>
          <div className="paste__groups">
            {/* One live region that is always on the page, so each new review is read (WCAG 4.1.3). */}
            <p className="visually-hidden" role="status">
              {shown &&
                [
                  [t.pasteNew, groups.new.length],
                  [t.pasteDifferent, groups.different.length],
                  [t.pasteRepeated, groups.repeated.length],
                  [t.pasteErrors, groups.error.length],
                ]
                  .filter(([, count]) => count)
                  .map(([title, count]) => `${title} ${count}`)
                  .join(', ')}
            </p>
            {refused ? (
              <Notice tone="error" title={errorText(texts, saveProblem!.code, saveProblem!.status)}>{refused}</Notice>
            ) : (
              <ProblemNotice problem={saveProblem ?? (ready ? problem : null)} tone="error" />
            )}
            {group(t.pasteNew, groups.new.length, groups.new.map((row) => (
              <li key={row.line} className="paste__row">
                <span className="paste__name">{row.name}</span>
                <span className="paste__number-cell">{row.student_number}</span>
                <span className="paste__muted">{row.institutional_email}</span>
              </li>
            )))}
            {group(t.pasteDifferent, groups.different.length, groups.different.map((row) => (
              <li key={row.line} className="paste__row">
                <span className="paste__athlete">
                  <span className="paste__name">{row.name}</span>
                  <span className="paste__muted">{row.student_number}</span>
                </span>
                <span className="paste__values">
                  {Object.entries(row.differences ?? {}).map(([field, difference]) => (
                    <span key={field} className="paste__difference">
                      {/* The list's sport joins the ones the athlete has; every other value takes the place of the app's. */}
                      <span className="paste__name">{field === 'sport' ? t.pasteAddsSport(difference.list) : t.pasteList(difference.list)}</span>
                      <span className="paste__muted">{t.pasteApp(difference.app ?? t.noSport)}</span>
                    </span>
                  ))}
                  {/* A withdrawn athlete on the list is reinstated on save, shown as one more difference (E-233). */}
                  {row.status === 'withdrawn' && (
                    <span className="paste__difference">
                      <span className="paste__name">{t.pasteList(t.status.active)}</span>
                      <span className="paste__muted">{t.pasteApp(t.status.withdrawn)}</span>
                    </span>
                  )}
                </span>
                <label className="paste__update">
                  <input
                    type="checkbox"
                    checked={!skipped.has(row.athlete_id!)}
                    onChange={() => toggle(row.athlete_id!)}
                    aria-label={`${t.pasteUpdate}, ${row.name}`}
                  />
                  <span aria-hidden="true">{t.pasteUpdate}</span>
                </label>
              </li>
            )))}
            {group(t.pasteRepeated, groups.repeated.length, [...repeats].map(([first, others]) => (
              <li key={first} className="paste__row">
                <span className="paste__name">{rows.find((row) => row.same_as === first)?.name}</span>
                <span className="paste__muted">{t.pasteLines([first, ...others])}</span>
              </li>
            )))}
            {group(t.pasteErrors, groups.error.length, groups.error.map((row) => (
              <li key={row.line} className="paste__row">
                <span className="paste__name">{row.name}</span>
                <span className="paste__number-cell paste__muted">{t.pasteLines([row.line])}</span>
                <span className="paste__error">{[...new Set(row.errors.map((code) => rowError(texts, code)))].join(' ')}</span>
              </li>
            )))}
          </div>
          <div className="paste__footer">
            <p className="paste__summary">{summary}</p>
            <Button className="paste__save" aria-disabled={!canSave || undefined} onClick={save}>
              {t.saveChanges}
            </Button>
          </div>
        </section>
      </div>
    </DashboardShell>
  )

  function group(title: string, count: number, items: ReactNode[]) {
    if (count === 0) return null
    return (
      <section className="paste__group" aria-label={title}>
        <h2 className="paste__group-title">
          {title} <span className="paste__count">{count}</span>
        </h2>
        <ul className="paste__list">{items}</ul>
      </section>
    )
  }
}
