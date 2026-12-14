import { useEffect, useEffectEvent, useId, useState } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, ErrorState, LoadingState, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { useLocale, useMessages, type Locale } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession, type ActiveTerm } from '../useStaffSession'
import { ReplaceKeyDialog } from './ReplaceKeyDialog'
import '../team/staffTeam.css'
import './storeSync.css'

// A-07 "Sincronización de la tienda" (Figma 4869:3446, variant 6, and the modal 4864:4867, #25). Only Administrators
// reach it; the API checks the role too. The API sends the last sync, its skipped orders and the key's last 7 characters.

export type SyncStatus = {
  last_sync: {
    kind: 'scheduled' | 'sync_now'
    ran_at: string
    created: number
    updated: number
    revoked: number
    skipped: number
    skipped_orders: { order_reference: string; reason: string }[]
  } | null
  key: { last7: string; saved_by: string | null; saved_at: string } | null
  last_error: { code: string; at: string } | null
}

type Load = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | { status: 'ready'; data: SyncStatus }

/** "Ago a dic 2026", or "Dic 2026 a may 2027" across two years. */
function termLabel(term: ActiveTerm, locale: Locale, join: (from: string, to: string) => string): string {
  const month = (date: string) =>
    new Intl.DateTimeFormat(locale === 'es' ? 'es-PR' : 'en-US', { month: 'short', timeZone: 'UTC' })
      .format(new Date(`${date}T00:00:00Z`))
      .replace('.', '')
  const [startYear, endYear] = [term.starts_on.slice(0, 4), term.ends_on.slice(0, 4)]
  const first = `${month(term.starts_on)}${startYear === endYear ? '' : ` ${startYear}`}`
  return join(`${first.charAt(0).toLocaleUpperCase(locale)}${first.slice(1)}`, `${month(term.ends_on)} ${endYear}`)
}

export function StoreSync({ shell }: { shell: ShellProps }) {
  const { notice, ...shellProps } = shell
  const t = useMessages().storeSync
  const locale = useLocale()
  const session = useStaffSession()
  const format = useDateFormat()
  const online = useConnection()
  useDocumentTitle(t.title)
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [open, setOpen] = useState<'skipped' | 'details' | null>(null)
  const panelId = useId()

  const report = useEffectEvent((error: unknown) => session.reportError(error))

  useEffect(() => {
    let current = true
    apiRequest<SyncStatus>('/staff/store-sync').then(
      (data) => current && setLoad({ status: 'ready', data }),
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

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  async function syncNow() {
    if (!online || syncing) return
    setSyncing(true)
    setProblem(null)
    try {
      setLoad({ status: 'ready', data: await apiRequest<SyncStatus>('/staff/store-sync', { method: 'POST' }) })
    } catch (error) {
      session.reportError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
    }
    setSyncing(false)
  }

  const data = load.status === 'ready' ? load.data : null
  const last = data?.last_sync ?? null
  const term = session.state.status === 'signedIn' ? session.state.account.active_term : null
  const none = '—'
  const toggle = (panel: 'skipped' | 'details') => setOpen((shown) => (shown === panel ? null : panel))

  const link = (label: string, panel: 'skipped' | 'details') => (
    <button type="button" className="sync-link" aria-expanded={open === panel} aria-controls={panelId} onClick={() => toggle(panel)}>
      {label}
    </button>
  )

  const strip = data && (
    <dl className="sync-strip">
      {last && (
        <div className="sync-strip__item">
          <dt className="sync-strip__label">{last.skipped > 0 ? link(t.omitted, 'skipped') : t.omitted}</dt>
          <dd className="sync-strip__count">{last.skipped}</dd>
        </div>
      )}
      <div className="sync-strip__item">
        <dt className="sync-strip__label">
          {t.lastSync} {last && link(t.details, 'details')}
        </dt>
        <dd className="sync-strip__value">{last ? `${format.date(last.ran_at)}, ${format.time(last.ran_at)}` : none}</dd>
      </div>
      <div className="sync-strip__item">
        <dt className="sync-strip__label">{t.term}</dt>
        <dd className="sync-strip__value">{term ? termLabel(term, locale, t.termRange) : none}</dd>
      </div>
      <div className="sync-strip__item">
        <dt className="sync-strip__label">
          {t.storeKey}{' '}
          <button type="button" className="sync-link" aria-haspopup="dialog" onClick={() => setReplacing(true)}>
            {t.replace}
          </button>
        </dt>
        <dd className="sync-strip__value">{data.key ? `***${data.key.last7}` : none}</dd>
      </div>
    </dl>
  )

  const action = (
    <Button aria-disabled={!online || syncing || undefined} onClick={() => void syncNow()}>
      {t.syncNow}
    </Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.title} summary={strip || undefined} action={action}>
      {notice}
      {replacing && (
        <ReplaceKeyDialog
          onClose={() => setReplacing(false)}
          onSaved={(saved) => {
            setLoad({ status: 'ready', data: saved })
            setProblem(null)
            setReplacing(false)
          }}
          onError={(error) => session.reportError(error)}
        />
      )}
      <ProblemNotice problem={problem} tone="error" />
      {data?.last_error && !problem && <ProblemNotice problem={new ApiError(data.last_error.code, 422)} tone="error" />}
      {(!online || load.status === 'offline') && <OfflineState online={online} onRetry={retry} />}
      {load.status === 'loading' && <LoadingState />}
      {load.status === 'error' && <ErrorState onRetry={retry} />}
      {last && open === 'details' && (
        <p className="sync-note" id={panelId}>
          {t.detailsText(last.created, last.updated, last.revoked)}
        </p>
      )}
      {last && open === 'skipped' && last.skipped_orders.length > 0 && (
        <section id={panelId} aria-labelledby={`${panelId}-title`}>
          <h2 className="sync-title" id={`${panelId}-title`}>
            {t.skippedTitle}
          </h2>
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div className="team-table" role="region" aria-labelledby={`${panelId}-title`} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{t.columns.order}</th>
                  <th scope="col">{t.columns.reason}</th>
                </tr>
              </thead>
              <tbody>
                {last.skipped_orders.map((order) => (
                  <tr key={order.order_reference}>
                    <td>#{order.order_reference}</td>
                    <td>{t.reasons[order.reason] ?? none}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </DashboardShell>
  )
}
