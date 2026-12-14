import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, EmptyState, ErrorState, LoadingState, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { useDocumentTitle } from '../useDocumentTitle'
import { SavedCard } from '../SavedCard'
import { useStaffSession } from '../useStaffSession'
import type { ShellProps } from '../team/StaffTeam'
import { TermStatus } from '../team/TermStatus'
import { AthleteDialog } from './AthleteDialog'
import { DownloadDialog } from './DownloadDialog'
import { RosterPaste } from './RosterPaste'
import { SportCell, SportFilterSelect } from './SportParts'
import { ALL_SPORTS, sportBody, useSports, type SportFilter } from './sports'
import { SportsDialog } from './SportsDialog'
import { ReinstateDialog, WithdrawDialog } from './StatusDialogs'
import '../team/staffTeam.css'
import './roster.css'

// A-05 "Roster de atletas" (Figma 4007:1535, 4007:1918, 4007:2301 and the states in section 170:1373, #21). Only
// Administrators reach it; the API checks the role too. Staff get their read-only roster in S-05 (#26).

export type Athlete = {
  id: number
  name: string
  /** Empty when every sport the athlete had was removed from the list (#346). */
  sports: string[]
  student_number: string
  institutional_email: string
  status: 'active' | 'withdrawn'
}

type Roster = {
  athletes: Athlete[]
  active_count: number
  total_count: number
  withdrawn_count: number
  sport_count: number
  /** Athletes with no sport, for the notice above the table (#346). */
  no_sport_count?: number
}

type Load = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | { status: 'ready'; roster: Roster; search: string }

/** Add, or edit one athlete. */
type Editing = { athlete: Athlete | null }

type StatusChange = { kind: 'withdraw' | 'reinstate'; athlete: Athlete }

/** Waits this long after the last key before it searches, so typing a number sends one request. */
const SEARCH_DELAY = 300

export function AthleteRoster({ shell }: { shell: ShellProps }) {
  const { notice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.roster
  const session = useStaffSession()
  useDocumentTitle(t.title)
  const online = useConnection()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // Layout K (team, 2026-12-11): Activos or Retirados, one at a time.
  const [status, setStatus] = useState<'active' | 'withdrawn'>('active')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [sportFilter, setSportFilter] = useState<SportFilter>(ALL_SPORTS)
  const [sportsOpen, setSportsOpen] = useState(false)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [statusChange, setStatusChange] = useState<StatusChange | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [saved, setSaved] = useState('')
  // "Pegar roster" (#207) takes the page until the Administrator saves or goes back.
  const [pasting, setPasting] = useState(false)
  const pasted = useRef(false)
  // The row whose first action gets focus once the list reloads, since the button pressed is gone.
  const focusRow = useRef<number | null>(null)
  const tableRef = useRef<HTMLDivElement>(null)
  const emptyId = useId()
  const searchId = useId()
  const sportFilterId = useId()
  const sportFilterRef = useRef<HTMLSelectElement>(null)
  const sports = useSports((error) => session.reportError(error))

  useEffect(() => {
    if (load.status !== 'ready' || focusRow.current === null) return
    const target = tableRef.current?.querySelector<HTMLElement>(`tr[data-athlete="${focusRow.current}"] button`)
    focusRow.current = null
    ;(target ?? tableRef.current)?.focus()
  }, [load])

  useEffect(() => {
    // Back from "Pegar roster": the roster's h1 takes focus, as after a menu click.
    if (pasting) pasted.current = true
    else if (pasted.current) document.querySelector<HTMLElement>('#dashboard-content h1')?.focus()
  }, [pasting])

  const report = useEffectEvent((error: unknown) => session.reportError(error))

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    let current = true
    // A POST with the search in the body: it can be a student number, which must stay out of the address.
    apiRequest<Roster>('/staff/roster/search', {
      method: 'POST',
      body: { status, ...(search ? { search } : {}), ...sportBody(sportFilter) },
    }).then(
      (roster) => {
        if (current) setLoad({ status: 'ready', roster, search })
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        setLoad({ status: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'error' })
      },
    )
    // A late answer, for an older filter or search, is dropped. The list on screen stays until the new one arrives.
    return () => {
      current = false
    }
  }, [status, search, sportFilter, attempt])

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  function open(athlete: Athlete | null) {
    if (!online) return
    setSaved('')
    setEditing({ athlete })
  }

  function openStatus(kind: StatusChange['kind'], athlete: Athlete) {
    if (!online) return
    setSaved('')
    setStatusChange({ kind, athlete })
  }

  function statusChanged(kind: StatusChange['kind'], athlete: Athlete) {
    setStatusChange(null)
    setSaved(kind === 'withdraw' ? t.withdrawn(athlete.name) : t.reinstated(athlete.name))
    focusRow.current = athlete.id
    setAttempt((n) => n + 1)
  }

  function edited(athlete: Athlete) {
    setEditing(null)
    setSaved(t.saved(athlete.name))
    setAttempt((n) => n + 1)
  }

  if (pasting) {
    return (
      <RosterPaste
        shell={shell}
        onBack={() => setPasting(false)}
        onSaved={(added, updated) => {
          setPasting(false)
          setSaved(t.pasteSaved(added, updated))
          setAttempt((n) => n + 1)
        }}
        onError={(error) => session.reportError(error)}
        sports={sports.load}
        onRetrySports={sports.retry}
        onSportAdded={sports.reload}
      />
    )
  }

  const addButton = (
    <Button aria-disabled={!online || undefined} onClick={() => open(null)}>
      {t.add}
    </Button>
  )

  const sportsButton = (
    <Button
      variant="secondary"
      aria-disabled={!online || undefined}
      onClick={() => {
        if (!online) return
        setSaved('')
        // An athlete may have changed sport since the list loaded; the window warns with these counts.
        sports.reload()
        setSportsOpen(true)
      }}
    >
      {t.sportsButton}
    </Button>
  )

  const downloadButton = (
    <Button
      variant="secondary"
      aria-disabled={!online || undefined}
      onClick={() => {
        if (!online) return
        setSaved('')
        setDownloading(true)
      }}
    >
      {t.download}
    </Button>
  )

  const pasteButton = (
    <Button
      variant="secondary"
      aria-disabled={!online || undefined}
      onClick={() => {
        if (!online) return
        setSaved('')
        setPasting(true)
      }}
    >
      {t.paste}
    </Button>
  )

  // The roster's numbers under the title, with no boxes (layout K); the first rule is green.
  const summary = load.status === 'ready' && (
    <dl className="roster-strip">
      {(
        [
          [t.filterActive, load.roster.active_count],
          [t.filterWithdrawn, load.roster.withdrawn_count],
          [t.sports, load.roster.sport_count],
        ] as const
      ).map(([label, count]) => (
        <div key={label} className="roster-strip__item">
          <dt className="roster-strip__label">{label}</dt>
          <dd className="roster-strip__count">{count}</dd>
        </div>
      ))}
    </dl>
  )

  return (
    <DashboardShell
      {...shellProps}
      title={t.title}
      summary={summary || undefined}
      action={
        <>
          {sportsButton}
          {downloadButton}
          {pasteButton}
          {addButton}
        </>
      }
    >
      {notice}
      {editing && (
        <AthleteDialog
          athlete={editing.athlete}
          sports={sports.load}
          onRetrySports={sports.retry}
          onClose={() => setEditing(null)}
          onAdded={(athlete) => {
            // The confirmation shows above the dialog, which stays open for the next athlete.
            setSaved(t.saved(athlete.name))
            setAttempt((n) => n + 1)
          }}
          onEdited={edited}
          onError={(error) => session.reportError(error)}
        />
      )}
      {statusChange &&
        (() => {
          const Change = statusChange.kind === 'withdraw' ? WithdrawDialog : ReinstateDialog
          return (
            <Change
              athlete={statusChange.athlete}
              onClose={() => setStatusChange(null)}
              onDone={(athlete) => statusChanged(statusChange.kind, athlete)}
              onError={(error) => {
                session.reportError(error)
                // Someone else changed the athlete: show what it is now, behind the modal.
                if (error instanceof ApiError && error.status === 409) setAttempt((n) => n + 1)
              }}
            />
          )
        })()}
      {sportsOpen && (
        <SportsDialog
          load={sports.load}
          onRetry={sports.retry}
          onClose={() => setSportsOpen(false)}
          onChanged={({ removed }) => {
            sports.reload()
            // The filter on a removed sport would show nobody: it goes back to every sport.
            if (removed && sportFilter.kind === 'sport' && sportFilter.name === removed) setSportFilter(ALL_SPORTS)
            setAttempt((n) => n + 1)
          }}
          onError={(error) => session.reportError(error)}
        />
      )}
      {downloading && (
        <DownloadDialog
          filters={{ status, search, sport: sportFilter, count: load.status === 'ready' ? load.roster.athletes.length : 0 }}
          onClose={() => setDownloading(false)}
          onDownloaded={() => {
            setDownloading(false)
            setSaved(t.downloaded)
          }}
          onError={(error) => session.reportError(error)}
        />
      )}
      <TermStatus noTermText={t.noTermText} />
      {/* One live region that is always on the page: a region added together with its text is often not read (WCAG 4.1.3). */}
      <div className="team-live" role="status">
        {saved && <SavedCard text={saved} onClose={() => setSaved('')} />}
        {load.status === 'ready' && !online && (
          <section className="state">
            <h2 className="state__title">{texts.states.offlineTitle}</h2>
            <p className="state__detail">{t.offlineText}</p>
          </section>
        )}
      </div>
      {content()}
    </DashboardShell>
  )

  function content() {
    switch (load.status) {
      case 'loading':
        return <LoadingState title={t.loadingTitle} detail={t.loadingText} />
      case 'error':
        return <ErrorState onRetry={retry} />
      case 'offline':
        return <OfflineState online={online} onRetry={retry} />
    }

    const { athletes } = load.roster
    const noSport = load.roster.no_sport_count ?? 0

    return (
      <>
        {noSport > 0 && (
          <div className="roster-notice">
            <p className="roster-notice__text">{t.noSportNotice(noSport)}</p>
            <Button
              variant="secondary"
              onClick={() => {
                setSportFilter({ kind: 'none' })
                // The filter now says "Sin deporte"; a screen reader hears it there.
                sportFilterRef.current?.focus()
              }}
            >
              {t.viewAthletes}
            </Button>
          </div>
        )}
        {/* Search, filter and table in one panel (layout K). */}
        <div className="roster-panel">
          <div className="roster-panel__tools">
            <div className="roster-find">
              {/* The mockup draws no label; screen readers still get "Buscar atleta". */}
              <label className="visually-hidden" htmlFor={searchId}>
                {t.search}
              </label>
              <Search className="roster-find__icon" size={16} strokeWidth={1.5} aria-hidden="true" />
              <input
                id={searchId}
                className="field__input roster-find__input"
                type="search"
                autoComplete="off"
                placeholder={t.searchHint}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="roster-sport">
              <label className="visually-hidden" htmlFor={sportFilterId}>
                {t.sportFilter}
              </label>
              <SportFilterSelect
                ref={sportFilterRef}
                id={sportFilterId}
                load={sports.load}
                value={sportFilter}
                onChange={setSportFilter}
              />
            </div>
            <div className="roster-segments" role="group" aria-label={t.columns.status}>
              {(['active', 'withdrawn'] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  className="roster-segment"
                  aria-pressed={status === filter}
                  onClick={() => setStatus(filter)}
                >
                  {filter === 'active' ? t.filterActive : t.filterWithdrawn}
                </button>
              ))}
            </div>
          </div>

          {athletes.length === 0 ? empty() : table(athletes)}
        </div>

      </>
    )
  }

  function empty() {
    if (load.status === 'ready' && load.search) {
      return <EmptyState lead={t.noMatch(load.search)} detail={t.noMatchText} />
    }
    // The roster has athletes and only the filters hide them: the shared "Sin resultados", with nothing to add.
    if (load.status === 'ready' && load.roster.total_count > 0) return <EmptyState />
    return (
      <section className="state" aria-labelledby={emptyId}>
        <h2 className="state__title" id={emptyId}>
          {t.emptyTitle}
        </h2>
        <p className="state__detail">{t.emptyText}</p>
        <div className="state__action">{addButton}</div>
      </section>
    )
  }

  /** Editar and Retirar for an active athlete, Restituir for a withdrawn one (4007:2301). */
  function actions(athlete: Athlete) {
    const action = (label: string, onClick: () => void) => (
      <Button
        key={label}
        variant="link"
        className="team-action"
        // The name tells the rows apart for screen readers; the visible text comes first (WCAG 2.5.3).
        aria-label={`${label}, ${athlete.name}`}
        aria-disabled={!online || undefined}
        onClick={onClick}
      >
        {label}
      </Button>
    )
    if (athlete.status === 'withdrawn') return action(t.reinstate, () => openStatus('reinstate', athlete))
    return [action(t.edit, () => open(athlete)), action(t.withdraw, () => openStatus('withdraw', athlete))]
  }

  function table(athletes: Athlete[]) {
    return (
      // Scrolls sideways on a narrow window; tabIndex lets the keyboard scroll it too (WCAG 2.1.1).
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      <div className="team-table" role="region" aria-label={t.tableTitle} tabIndex={0} ref={tableRef}>
        <table className="roster-table" aria-label={t.tableTitle}>
          <thead>
            <tr>
              <th scope="col">{t.columns.name}</th>
              <th scope="col">{t.columns.sport}</th>
              <th scope="col">{t.columns.studentNumber}</th>
              <th scope="col">{t.columns.email}</th>
              <th scope="col">{t.columns.status}</th>
              <th scope="col">{t.columns.actions}</th>
            </tr>
          </thead>
          <tbody>
            {athletes.map((athlete) => (
              <tr key={athlete.id} data-athlete={athlete.id}>
                <td>{athlete.name}</td>
                <td>
                  <SportCell sports={athlete.sports} />
                </td>
                <td>{athlete.student_number}</td>
                <td>{athlete.institutional_email}</td>
                <td>
                  <span className={`team-chip roster-chip--${athlete.status}`}>{t.status[athlete.status]}</span>
                </td>
                <td>
                  <div className="team-actions">{actions(athlete)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
}
