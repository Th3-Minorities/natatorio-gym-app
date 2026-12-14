import { Download } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useState, type ReactNode } from 'react'
import { ApiError, apiDownload, apiRequest } from '../../api/client'
import { Button, Modal, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import { save } from '../saveFile'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import '../team/staffTeam.css'
import './audit.css'

// A-13 "Registro de auditoría" (Figma 115:2088 and the states in section 170:2222, #69). Only Administrators reach
// it; the API checks the role too. Read only: nothing here edits or deletes an entry (E-108).

type Values = Record<string, unknown> | null

type Entry = {
  id: number
  occurred_at: string
  account: { name: string; email: string } | null
  action: string
  subject: { name: string; student_number?: string } | null
  ip_address: string | null
  user_agent: string | null
  before_values: Values
  after_values: Values
  reason: string | null
}

type Data = { total: number; entries: Entry[]; accounts: { id: number; name: string }[]; actions: string[] }

type Filters = { from: string; to: string; action: string; account: string }

type Load = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | { status: 'ready'; data: Data }

const NO_FILTERS: Filters = { from: '', to: '', action: '', account: '' }

/** The action filter value for every roster.* action; the server reads it the same way. */
const ROSTER_CHANGES = 'roster'

/** A range that ends before it starts: typed dates skip the inputs' min and max, and the server would refuse it. */
const backwards = (filters: Filters) => filters.from !== '' && filters.to !== '' && filters.from > filters.to

/** The filters in the address, only those that are set: "?from=2026-11-01&action=roster.add". */
function query(filters: Filters): string {
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== '')).toString()
  return params ? `?${params}` : ''
}

/** The browser and system in a user agent, like Chrome 130 on Windows; null parts when it is not one we know. */
function device(userAgent: string): { browser: string | null; version: string; os: string | null } {
  const browser = (
    [
      ['Edge', /Edg(?:A|iOS)?\/(\d+)/],
      ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
      ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
      ['Safari', /Version\/(\d+).*Safari/],
    ] as const
  )
    .map(([name, pattern]) => [name, pattern.exec(userAgent)?.[1]] as const)
    .find(([, version]) => version !== undefined)
  const os = (
    [
      ['Windows', /Windows/],
      ['iOS', /iPhone|iPad/],
      ['Android', /Android/],
      ['macOS', /Mac OS X/],
      ['ChromeOS', /CrOS/],
      ['Linux', /Linux/],
    ] as const
  ).find(([, pattern]) => pattern.test(userAgent))?.[0]
  return { browser: browser?.[0] ?? null, version: browser?.[1] ?? '', os: os ?? null }
}

/** A value from before or after a change, as plain text. */
function shown(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value)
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

export function AuditLog({ shell }: { shell: ShellProps }) {
  const { notice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.auditLog
  const states = texts.states
  const session = useStaffSession()
  const format = useDateFormat()
  useDocumentTitle(t.title)
  const online = useConnection()
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [attempt, setAttempt] = useState(0)
  // The answer for one request: filters and attempt. Until the answer for the current ones arrives, it is loading.
  const [answer, setAnswer] = useState<{ key: string; load: Load } | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState(false)
  const listId = useId()
  const detailId = useId()

  const report = useEffectEvent((error: unknown) => session.reportError(error))

  const key = `${query(filters)}#${attempt}`
  const rangeIsBackwards = backwards(filters)
  useEffect(() => {
    if (rangeIsBackwards) return
    let current = true
    apiRequest<Data>(`/staff/audit-log${query(filters)}`).then(
      (data) => current && setAnswer({ key, load: { status: 'ready', data } }),
      (error: unknown) => {
        if (!current) return
        report(error)
        setAnswer({ key, load: { status: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'error' } })
      },
    )
    return () => {
      current = false
    }
  }, [filters, key, rangeIsBackwards])

  // A backwards range sends nothing: what is on screen stays until the dates make sense.
  const load: Load = answer && (rangeIsBackwards || answer.key === key) ? answer.load : { status: 'loading' }
  const data = load.status === 'ready' ? load.data : null
  const canExport = online && data !== null && data.total > 0 && !rangeIsBackwards
  const set = (field: keyof Filters) => (value: string) => setFilters((shown) => ({ ...shown, [field]: value }))
  const actionName = (action: string) => t.actions[action] ?? action
  const selected = data ? (data.entries.find((entry) => entry.id === selectedId) ?? data.entries[0]) : undefined

  const action = (
    <Button aria-disabled={!canExport || undefined} onClick={() => canExport && setExporting(true)}>
      {t.export}
    </Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.title} action={action}>
      {notice}
      {exporting && data && (
        <ExportDialog filters={filters} total={data.total} onClose={() => setExporting(false)}
          onDone={() => {
            setExporting(false)
            setExported(true)
          }} />
      )}
      {exported && <SavedCard text={texts.statistics.downloaded} onClose={() => setExported(false)} />}
      {/* The entries on screen stay, marked as maybe out of date (Figma 132:3796). */}
      {!online && load.status === 'ready' && <OfflineState online={online} />}

      <div className="audit-split">
        <div className="audit-box">
          <div className="audit-filters">
            <div className="field audit-filters__date">
              <label className="field__label" htmlFor={`${listId}-from`}>
                {t.from}
              </label>
              <input
                id={`${listId}-from`}
                className="field__input"
                type="date"
                value={filters.from}
                max={filters.to || undefined}
                onChange={(event) => set('from')(event.target.value)}
              />
            </div>
            <div className="field audit-filters__date">
              <label className="field__label" htmlFor={`${listId}-to`}>
                {t.to}
              </label>
              <input
                id={`${listId}-to`}
                className="field__input"
                type="date"
                value={filters.to}
                min={filters.from || undefined}
                onChange={(event) => set('to')(event.target.value)}
              />
            </div>
            <SelectField label={t.action} value={filters.action} onChange={set('action')}>
              <option value="">{t.allActions}</option>
              <option value={ROSTER_CHANGES}>{t.rosterChanges}</option>
              {data?.actions.map((code) => (
                <option key={code} value={code}>
                  {code === 'registration_lookup_slow_mode' ? t.lookupAlerts : actionName(code)}
                </option>
              ))}
              {/* The chosen action stays listed while the list reloads. */}
              {!data && filters.action && filters.action !== ROSTER_CHANGES && <option value={filters.action}>{actionName(filters.action)}</option>}
            </SelectField>
            <SelectField label={t.account} value={filters.account} onChange={set('account')}>
              <option value="">{t.allAccounts}</option>
              <option value="system">{t.system}</option>
              {data?.accounts.map((account) => (
                <option key={account.id} value={String(account.id)}>
                  {account.name}
                </option>
              ))}
              {!data && filters.account && filters.account !== 'system' && <option value={filters.account}>{filters.account}</option>}
            </SelectField>
            {data && data.entries.length > 0 && (
              <p className="audit-filters__count" role="status">
                {t.count(data.total)}
              </p>
            )}
          </div>
          {content()}
        </div>
        {selected && <Detail id={detailId} entry={selected} actionName={actionName} />}
      </div>
    </DashboardShell>
  )

  function content() {
    switch (load.status) {
      case 'loading':
        return (
          <section className="state" role="status">
            <h2 className="state__title">{states.loading}</h2>
            <p className="state__lead">{t.loadingLead}</p>
            <p className="state__detail">{t.loadingText}</p>
          </section>
        )
      case 'offline':
        return <OfflineState online={online} onRetry={() => setAttempt((n) => n + 1)} />
      case 'error':
        return (
          <section className="state state--error" role="alert">
            <h2 className="state__title">{states.errorTitle}</h2>
            <p className="state__detail">{t.errorText}</p>
            <div className="state__action">
              <Button className="state__button" onClick={() => setAttempt((n) => n + 1)}>
                {states.retry}
              </Button>
            </div>
          </section>
        )
    }

    const { entries } = load.data
    if (entries.length === 0 || !selected) {
      return (
        <section className="state" role="status">
          <h2 className="state__title">{t.emptyTitle}</h2>
          <p className="state__detail">{t.emptyText}</p>
          <div className="state__action">
            <Button variant="secondary" className="state__button" onClick={() => setFilters(NO_FILTERS)}>
              {t.clearFilters}
            </Button>
          </div>
        </section>
      )
    }

    return (
      // Scrolls sideways only at high zoom; tabIndex lets the keyboard scroll it too (WCAG 2.1.1).
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      <div className="audit-scroll" role="region" aria-labelledby={listId} tabIndex={0}>
        <table className="audit-table">
          <caption className="visually-hidden" id={listId}>
            {t.title}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t.columns.date}</th>
              <th scope="col">{t.columns.action}</th>
              <th scope="col">{t.columns.subject}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const isSelected = entry.id === selected.id
              return (
                <tr key={entry.id} className={isSelected ? 'audit-row audit-row--selected' : 'audit-row'}>
                  <td>
                    {/* The button selects the row for the detail beside it; its text is the date and time, and it covers the whole row. */}
                    <button
                      type="button"
                      className="audit-row__select"
                      aria-current={isSelected || undefined}
                      aria-controls={detailId}
                      onClick={() => setSelectedId(entry.id)}
                    >
                      {format.dayMonth(entry.occurred_at)} · {format.time(entry.occurred_at)}
                    </button>
                  </td>
                  <td className="audit-row__action">{actionName(entry.action)}</td>
                  <td>{entry.subject?.name}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }
}

/** "Detalle": what, to whom, by whom, when, each field before and after, and where from. */
function Detail({ id, entry, actionName }: { id: string; entry: Entry; actionName: (action: string) => string }) {
  const t = useMessages().auditLog
  const format = useDateFormat()
  const titleId = useId()
  const before = entry.before_values ?? {}
  const after = entry.after_values ?? {}
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])]
  const parsed = entry.user_agent ? device(entry.user_agent) : null
  const system = !entry.account

  return (
    <section className="audit-detail" id={id} aria-labelledby={titleId}>
      <h2 className="audit-detail__title" id={titleId}>
        {t.detailTitle}
      </h2>
      <dl className="audit-detail__list">
        <div>
          <dt>{t.action}</dt>
          <dd>{actionName(entry.action)}</dd>
        </div>
        {entry.subject && (
          <div>
            <dt>{t.person}</dt>
            <dd>{entry.subject.name}</dd>
            {entry.subject.student_number && <dd className="audit-detail__muted">{t.studentNumber(entry.subject.student_number)}</dd>}
          </div>
        )}
        <div>
          <dt>{t.doneBy}</dt>
          <dd>{entry.account?.name ?? t.system}</dd>
          {entry.account?.email && <dd className="audit-detail__muted">{entry.account.email}</dd>}
        </div>
        <div>
          <dt>{t.when}</dt>
          <dd>{`${format.date(entry.occurred_at)}, ${format.time(entry.occurred_at)}`}</dd>
        </div>
        {entry.reason && (
          <div>
            <dt>{t.reason}</dt>
            <dd>{entry.reason}</dd>
          </div>
        )}
      </dl>
      {fields.map((field) => {
        const old = shown(before[field])
        const now = shown(after[field])
        return (
          <div className="audit-change" key={field}>
            <p className="audit-change__field">{t.fields[field] ?? field}</p>
            <p className="audit-change__values">
              {old && (
                <del>
                  <span className="visually-hidden">{`${t.before}: `}</span>
                  {old}
                </del>
              )}
              {now && (
                <span className="audit-change__new">
                  {old && (
                    <span className="audit-change__arrow" aria-hidden="true">
                      {'\u2192\u00a0'}
                    </span>
                  )}
                  <ins>
                    {old && <span className="visually-hidden">{`${t.after}: `}</span>}
                    {now}
                  </ins>
                </span>
              )}
            </p>
          </div>
        )
      })}
      <p className="audit-detail__where">
        {t.where(
          entry.ip_address ?? t.notApplicable,
          system ? t.systemService : (parsed?.os ?? entry.user_agent ?? t.notApplicable),
          system ? t.notApplicable : parsed?.browser ? `${parsed.browser} ${parsed.version}` : (entry.user_agent ?? t.notApplicable),
        )}
      </p>
    </section>
  )
}

/** "Exportar entradas" (Figma 115:2330): every entry the current filters match, as a CSV file. */
function ExportDialog({ filters, total, onClose, onDone }: { filters: Filters; total: number; onClose: () => void; onDone: () => void }) {
  const texts = useMessages()
  const t = texts.auditLog
  const session = useStaffSession()
  const online = useConnection()
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)

  async function download() {
    if (busy || !online) return
    setBusy(true)
    setProblem(null)
    try {
      const { blob, filename } = await apiDownload(`/staff/audit-log/export${query(filters)}`)
      save(blob, filename)
      onDone()
    } catch (error) {
      session.reportError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      setBusy(false)
    }
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy && onClose()}>
      <div className="modal__body">
        <h2 className="modal__title" id={titleId}>
          {t.exportTitle}
        </h2>
        <ProblemNotice problem={problem} tone="error" />
        <p className="modal__text">{t.exportText(total)}</p>
        <div className="modal__actions">
          <Button aria-disabled={busy || !online || undefined} onClick={() => void download()}>
            <Download size={16} strokeWidth={2} aria-hidden="true" />
            {t.downloadCsv}
          </Button>
          <Button variant="secondary" onClick={() => !busy && onClose()}>
            {texts.sessionDetail.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
