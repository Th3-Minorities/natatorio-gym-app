import { Download } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useState } from 'react'
import { ApiError, apiDownload, apiRequest } from '../../api/client'
import { Button, ErrorState, LoadingState, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { useLocale, useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import { save } from '../saveFile'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import './statistics.css'

/** The query for the period on screen: any date inside it picks the same period, and a custom range names its days. */
function periodQuery(data: PeriodStatistics) {
  const params = new URLSearchParams({ period: data.period, date: data.start_date })
  if (data.period === 'custom') {
    params.set('start_date', data.start_date)
    params.set('end_date', data.end_date)
  }
  if (!data.paper) params.set('paper', '0')
  return params
}

const periods = ['day', 'week', 'month', 'term', 'year', 'custom'] as const
type Period = typeof periods[number]

function todayInPuertoRico() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'America/Puerto_Rico', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

type PeriodStatistics = {
  period: Period
  start_date: string
  end_date: string
  visits: number
  /** Null when part of the period is older than 5 years: the daily totals do not count people across days (E-133). */
  unique_people: number | null
  average_occupancy: number
  maximum_occupancy: number
  days: { date: string; visits: number; peak_occupancy: number }[]
  /** Visits by the local hour of their Check In, over the gym's opening hours. */
  hours: { hour: number; visits: number }[]
  member_visits: { student: number; employee: number; athlete: number; unclassified: number }
  sports: { sport: string; visits: number }[]
  /** Counted only over days that ended with the gym open; null until one has. Ties are all listed. */
  quietest_hour: { hours: number[]; visits: number } | null
  quietest_day: { dates: string[]; visits: number } | null
  /** Whether the paper-log entries are in the numbers (REQ-F-95); how many there are, in or left out. */
  paper: boolean
  paper_visits: number
}

type Row = { label: string; value: number }

function CountTable({ heading, rows, labelHeading, valueHeading, bars = false }: {
  heading: string
  rows: readonly Row[]
  labelHeading: string
  valueHeading: string
  bars?: boolean
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  const { number } = useDateFormat()
  return (
    <table className={bars ? "statistics-table statistics-table--bars" : "statistics-table"}>
      <caption className="visually-hidden">{heading}</caption>
      <thead>
        <tr><th scope="col">{labelHeading}</th><th scope="col">{valueHeading}</th></tr>
      </thead>
      <tbody>
        {rows.map(({ label, value }) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>
              {bars && (
                <span className="statistics-table__track" aria-hidden="true">
                  <span style={{ width: total > 0 ? `${value / total * 100}%` : '0%' }} />
                </span>
              )}
              <span>{number(value)}{bars && <small className="statistics-table__percent"> · {total ? Math.round(value / total * 100) : 0}%</small>}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type Bucket = 'day' | 'month' | 'hour'

function PeriodChart({ title, description, kind, rows, axisLabels, valueHeading, unit, bucket = 'day', wide = false }: {
  title: string
  description?: string
  kind: 'bars' | 'line'
  rows: readonly Row[]
  axisLabels: readonly string[]
  valueHeading: string
  unit: string
  /** What one bar or point stands for. */
  bucket?: Bucket
  /** A chart alone in its tab takes the full width, so it draws more columns before it gets crowded. */
  wide?: boolean
}) {
  const headingId = useId()
  const helpId = useId()
  const t = useMessages().statistics
  const { number } = useDateFormat()
  const [selection, setSelection] = useState<{ index: number; label: string } | null>(null)
  const selectedIndex = selection && rows[selection.index]?.label === selection.label ? selection.index : -1
  const selected = rows[selectedIndex]
  const sliderPoint = selected ?? rows[0]
  const bucketName = { day: t.day, month: t.month, hour: t.hour }[bucket]
  const tied = { day: t.tiedDays, month: t.tiedMonths, hour: t.tiedHours }[bucket]
  const crowded = rows.length > (wide ? 24 : 7)
  const width = wide ? 912 : 456
  const left = 45
  const right = width - 11
  const top = 24
  const bottom = 165
  const column = (right - left) / rows.length
  const maximum = Math.max(0, ...rows.map(({ value }) => value))
  const peakDays = kind === 'bars' && maximum > 0 ? rows.filter(({ value }) => value === maximum) : []
  const step = Math.max(1, Math.ceil(maximum / 5))
  const ticks = Array.from({ length: 6 }, (_, index) => index * step)
  const x = (index: number) => left + column * (index + 0.5)
  const y = (value: number) => bottom - (value / (step * 5)) * (bottom - top)
  const barWidth = column * 0.58
  const trend = rows.map(({ value }, index) => `${x(index)},${y(value)}`).join(" ")


  function select(index: number) {
    const point = rows[index]
    if (point) setSelection({ index, label: point.label })
  }

  return (
    <section className="statistics-card statistics-chart" aria-labelledby={headingId}>
      <div className="statistics-chart__heading">
        <h2 id={headingId}>{title}</h2>
        {peakDays.length > 0 && (
          <p className="statistics-chart__peak">
            <strong>{t.mostVisits}: {number(maximum)}</strong>
            <span aria-hidden="true">·</span>
            <span>{peakDays.length === 1 ? peakDays[0].label : `${number(peakDays.length)} ${tied}`}</span>
          </p>
        )}
      </div>
      {description && <p className="statistics-muted">{description}</p>}
      <p className="visually-hidden" id={helpId}>{t.chartKeyboardHelp}</p>
      <div className="statistics-chart__plot" role="slider" tabIndex={0} aria-labelledby={headingId}
        aria-describedby={helpId} aria-orientation="horizontal" aria-valuemin={1} aria-valuemax={rows.length}
        aria-valuenow={Math.max(1, selectedIndex + 1)}
        aria-valuetext={sliderPoint ? `${sliderPoint.label}: ${number(sliderPoint.value)}` : undefined}
        onFocus={() => { if (selectedIndex < 0) select(0) }}
        onBlur={() => setSelection(null)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setSelection(null)
            return
          }
          let next: number
          switch (event.key) {
            case 'Home': next = 0; break
            case 'End': next = rows.length - 1; break
            case 'ArrowDown':
            case 'ArrowLeft': next = selectedIndex < 0 ? 0 : Math.max(0, selectedIndex - 1); break
            case 'ArrowUp':
            case 'ArrowRight': next = Math.min(rows.length - 1, selectedIndex + 1); break
            default: return
          }
          event.preventDefault()
          select(next)
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setSelection(null)
        }}>
        <p className="statistics-chart__unit">{unit}</p>
        <div className="statistics-chart__readout" role="status" aria-atomic="true">
          {selected && (
            <span className="statistics-chart__tooltip">
              {selected.label} <span aria-hidden="true">·</span> <strong>{valueHeading}: {number(selected.value)}</strong>
            </span>
          )}
        </div>
        <svg className="statistics-chart__drawing" viewBox={`0 0 ${width} 190`} aria-hidden="true" focusable="false">
          {ticks.map((value) => (
            <g key={value}>
              <line className="statistics-chart__grid" x1={left} x2={right} y1={y(value)} y2={y(value)} />
              <text x={left - 8} y={y(value)} textAnchor="end" dominantBaseline="middle">{number(value)}</text>
            </g>
          ))}
          <path className="statistics-chart__axes" d={`M ${left} ${top} V ${bottom} H ${right}`} />
          {selected && (
            <rect className="statistics-chart__highlight" x={left + column * selectedIndex} y={top}
              width={column} height={bottom - top} />
          )}
          {axisLabels.map((label, index) => label && (
            <text key={index} x={x(index)} y={185} textAnchor="middle">{label}</text>
          ))}
          {kind === 'bars' ? rows.map(({ label, value }, index) => (
            <rect className={maximum > 0 && value === maximum
              ? 'statistics-chart__bar statistics-chart__bar--peak' : 'statistics-chart__bar'}
              key={label} x={x(index) - barWidth / 2} y={y(value)}
              width={barWidth} height={bottom - y(value)} rx={3} />
          )) : (
            <>
              <polyline className="statistics-chart__trend" points={trend} />
              {rows.map(({ label, value }, index) => (
                <circle key={label} className={maximum > 0 && value === maximum
                  ? 'statistics-chart__dot statistics-chart__dot--peak' : 'statistics-chart__dot'}
                  cx={x(index)} cy={y(value)} r={crowded ? 3 : 5} />
              ))}
            </>
          )}
          {!crowded && rows.map(({ label, value }, index) => (
            <text className="statistics-chart__value" key={label} x={x(index)} y={y(value) - 9}
              textAnchor="middle">{number(value)}</text>
          ))}
          {rows.map(({ label }, index) => (
            <rect className="statistics-chart__hit" key={label}
              x={left + column * index} y={top} width={column} height={bottom - top + 24}
              onPointerEnter={(event) => { if (event.pointerType === 'mouse') select(index) }}
              onPointerDown={(event) => { if (event.pointerType !== 'mouse') select(index) }} />
          ))}
        </svg>
        <p className="statistics-chart__axis-label">{bucketName}</p>
      </div>
      <details className="statistics-chart__details">
        <summary>{t.viewData}</summary>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Scrollable data must be keyboard accessible. */}
        <div className="statistics-chart__data" role="region" aria-label={`${t.viewData}: ${title}`} tabIndex={0}>
          <CountTable heading={title} labelHeading={bucketName} valueHeading={valueHeading} rows={rows} />
        </div>
      </details>
    </section>
  )
}

export function StaffStatistics({ shell }: { shell: ShellProps }) {
  const messages = useMessages()
  const title = messages.dashboard.generalItems.statistics
  const { notice, ...shellProps } = shell
  const session = useStaffSession()
  const reportError = useEffectEvent((error: unknown) => session.reportError(error))
  const [today] = useState(todayInPuertoRico)
  const [period, setPeriod] = useState<Period>('week')
  const [date, setDate] = useState(today)
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(today)
  // A custom range loads only once Apply names its days.
  const [range, setRange] = useState<{ start: string; end: string } | null>(null)
  const [paper, setPaper] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const downloadId = useId()
  const dates = useDateFormat()
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error' | 'offline' | 'noTerm'
    data?: PeriodStatistics
    /** When the figures on screen arrived, for the stale notice. */
    updatedAt?: string
  }>({ status: 'loading' })
  const online = useConnection()
  const [download, setDownload] = useState<{ status: 'idle' | 'preparing' | 'done' } | { status: 'error'; problem: ApiError }>({ status: 'idle' })
  const waitingForRange = period === 'custom' && !range
  const shown = state.status === 'ready' && !waitingForRange ? state.data : undefined
  useDocumentTitle(title)

  // REQ-F-101: the file has the period on screen, so it waits until that period has loaded.
  async function downloadFile(format: 'pdf' | 'xlsx') {
    if (!shown || !online || download.status === 'preparing') return
    setDownload({ status: 'preparing' })
    const params = periodQuery(shown)
    params.set('format', format)
    try {
      const { blob, filename } = await apiDownload(`/staff/statistics/download?${params}`)
      save(blob, filename)
      setDownload({ status: 'done' })
    } catch (error) {
      session.reportError(error)
      setDownload({ status: 'error', problem: error instanceof ApiError ? error : new ApiError('server_error', 500) })
    }
  }

  useEffect(() => {
    if (period === 'custom' && !range) return
    let current = true
    const params = new URLSearchParams({ period, date })
    if (period === 'custom' && range) {
      params.set('start_date', range.start)
      params.set('end_date', range.end)
    }
    if (!paper) params.set('paper', '0')
    void apiRequest<PeriodStatistics>(`/staff/statistics?${params}`).then((data) => {
      if (current) setState({ status: 'ready', data, updatedAt: new Date().toISOString() })
    }).catch((error: unknown) => {
      if (!current) return
      // A date between terms is not a failure: a retry would give the same answer, so ask for another date.
      if (error instanceof ApiError && error.code === 'statistics_no_term') {
        setState({ status: 'noTerm' })
        return
      }
      // Without a connection the figures already on screen stay, marked as not current (SM-6).
      if (error instanceof ApiError && error.code === 'offline') {
        setState((previous) => ({ ...previous, status: 'offline' }))
        return
      }
      reportError(error)
      setState((previous) => ({ ...previous, status: 'error' }))
    })
    return () => { current = false }
  }, [attempt, date, online, paper, period, range])

  function updatePeriod(nextPeriod: Period, nextDate: string) {
    setDownload({ status: 'idle' })
    // A custom range starts over each time it is picked, so nothing loads before Apply.
    if (nextPeriod === 'custom') setRange(null)
    else setState((previous) => ({ ...previous, status: 'loading' }))
    setPeriod(nextPeriod)
    setDate(nextDate)
  }

  const offline = !online || state.status === 'offline'
  const updatedAt = state.updatedAt ? dates.time(state.updatedAt) : ''
  const freshness = offline || state.status === 'error' ? messages.statistics.stale(updatedAt) : undefined

  return (
    <DashboardShell {...shellProps} title={title}>
      {notice}
      <div className="statistics-card statistics-filters">
        <label className="statistics-filters__date">
          {messages.statistics.periodLabel}
          <select value={period} onChange={(event) => updatePeriod(event.currentTarget.value as Period, date)}>
            {periods.map((option) => (
              <option key={option} value={option}>{messages.statistics[option]}</option>
            ))}
          </select>
        </label>
        {period !== 'custom' ? <label className="statistics-filters__date">
          {messages.statistics.referenceDate}
          <input type="date" min="2000-01-01" max={today} value={date} onChange={(event) => {
            const next = event.currentTarget.value
            if (next && next !== date && event.currentTarget.validity.valid) updatePeriod(period, next)
          }} />
        </label> : <form className="statistics-filters__range" onSubmit={(event) => {
          event.preventDefault()
          setState((previous) => ({ ...previous, status: 'loading' }))
          setDownload({ status: 'idle' })
          setRange({ start: startDate, end: endDate })
        }}>
          <label className="statistics-filters__date">{messages.statistics.startDate}
            <input type="date" required min="2000-01-01" max={endDate || today} value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          </label>
          <label className="statistics-filters__date">{messages.statistics.endDate}
            <input type="date" required min={startDate || '2000-01-01'} max={today} value={endDate} onChange={(event) => setEndDate(event.target.value)} />
          </label>
          <button type="submit">{messages.statistics.applyRange}</button>
        </form>}
        <label className="statistics-filters__paper">
          <input type="checkbox" checked={paper} onChange={(event) => {
            setDownload({ status: 'idle' })
            if (!waitingForRange) setState((previous) => ({ ...previous, status: 'loading' }))
            setPaper(event.currentTarget.checked)
          }} />
          {messages.statistics.includePaper}
        </label>
        {shellProps.account.role === 'admin' && (
          <div className="statistics-download" role="group" aria-labelledby={downloadId}>
            <p className="statistics-download__label" id={downloadId}>{messages.statistics.download}</p>
            <div className="statistics-download__buttons">
              {(['pdf', 'xlsx'] as const).map((format) => (
                <Button key={format} variant="secondary" aria-disabled={!shown || !online || download.status === 'preparing' || undefined}
                  onClick={() => void downloadFile(format)}>
                  <Download size={16} strokeWidth={2} aria-hidden="true" />
                  {format === 'pdf' ? messages.statistics.downloadPdf : messages.statistics.downloadExcel}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
      {/* Always on the page, so the result is announced (WCAG 4.1.3). */}
      <div role="status" className="statistics-download__status">
        {download.status === 'preparing' && <p className="statistics-card statistics-muted">{messages.statistics.preparing}</p>}
        {download.status === 'done' && <SavedCard text={messages.statistics.downloaded} onClose={() => setDownload({ status: 'idle' })} />}
      </div>
      {download.status === 'error' && <ProblemNotice problem={download.problem} tone="error" />}
      {waitingForRange && <p className="statistics-card statistics-muted" role="status">{messages.statistics.pickRange}</p>}
      {state.data && <StatisticsContent data={state.data} updating={state.status === 'loading'} freshness={freshness} />}
      {!state.data && state.status === 'loading' && !waitingForRange && <LoadingState />}
      {!state.data && state.status === 'offline' && (
        <OfflineState online={online} onRetry={() => {
          setState((previous) => ({ ...previous, status: 'loading' }))
          setAttempt((previous) => previous + 1)
        }} />
      )}
      {state.status === 'noTerm' && (
        <p className="statistics-card statistics-muted" role="status">{messages.errors.statistics_no_term}</p>
      )}
      {state.status === 'error' && (
        <>
          {state.data && <p className="statistics-card statistics-muted">{messages.statistics.previousPeriod}</p>}
          <ErrorState onRetry={() => {
            setState((previous) => ({ ...previous, status: 'loading' }))
            setAttempt((previous) => previous + 1)
          }} />
        </>
      )}
    </DashboardShell>
  )
}

type Highlight = { value: number; labels: string[] }

/** The highest positive value and every row that has it; none when nothing was counted. */
function peakOf(rows: readonly Row[]): Highlight {
  const value = Math.max(0, ...rows.map((row) => row.value))
  return { value, labels: value > 0 ? rows.filter((row) => row.value === value).map((row) => row.label) : [] }
}

function StatisticsContent({ data, updating, freshness }: { data: PeriodStatistics; updating: boolean; freshness?: string }) {
  const t = useMessages().statistics
  const dates = useDateFormat()
  const locale = useLocale() === 'en' ? 'en-US' : 'es-PR'
  const groupHeadingId = useId()
  const sportHeadingId = useId()
  const localDate = (day: string) => new Date(`${day}T12:00:00-04:00`)
  const dateOptions = { timeZone: 'America/Puerto_Rico' }
  const shortDay = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: 'short' })
  // Group long periods by calendar month so the plots stay readable.
  const monthly = data.days.length > 31
  const buckets = new Map<string, { label: string; visits: number; peak_occupancy: number }>()
  const monthFormat = new Intl.DateTimeFormat(locale, { ...dateOptions, month: 'short', year: 'numeric' })
  for (const day of data.days) {
    const key = monthly ? day.date.slice(0, 7) : day.date
    const bucket = buckets.get(key) ?? {
      label: monthly ? monthFormat.format(localDate(day.date)) : dates.date(day.date),
      visits: 0, peak_occupancy: 0,
    }
    bucket.visits += day.visits
    bucket.peak_occupancy = Math.max(bucket.peak_occupancy, day.peak_occupancy)
    buckets.set(key, bucket)
  }
  const chartDays = [...buckets.values()]
  const axisLabels = [...buckets.keys()].map((key, index) => {
    if (monthly) return index % Math.max(1, Math.ceil(chartDays.length / 6)) === 0 ? key.slice(5) + '/' + key.slice(2, 4) : ''
    if (data.period === 'week') return shortDay.format(localDate(key))
    return index === 0 || (index + 1) % 5 === 0 ? key.slice(8) : ''
  })
  const rowsByDay = (metric: 'visits' | 'peak_occupancy') =>
    chartDays.map((day) => ({ label: day.label, value: day[metric] }))
  const metrics = [
    { label: t.visits, value: data.visits, featured: true },
    { label: t.uniquePeople, value: data.unique_people },
    { label: t.averageOccupancy, value: data.average_occupancy },
    { label: t.maximumOccupancy, value: data.maximum_occupancy },
  ]
  const members = [
    { label: t.studentMembers, value: data.member_visits.student },
    { label: t.employeeMembers, value: data.member_visits.employee },
    { label: t.athletes, value: data.member_visits.athlete },
    ...(data.member_visits.unclassified ? [{ label: t.unclassified, value: data.member_visits.unclassified }] : []),
  ]
  const sports = data.sports.map(({ sport, visits }) => ({ label: sport, value: visits }))
  const hourLabel = dates.hour
  const hourRows = data.hours.map(({ hour, visits }) => ({ label: hourLabel(hour), value: visits }))
  const hourAxis = hourRows.map(({ label }, index) => index % Math.max(1, Math.ceil(hourRows.length / 12)) === 0 ? label : '')
  const dayLabel = dates.date
  const highlights: { label: string; peak: Highlight; tied: string; empty: string }[] = [
    { label: t.peakHour, peak: peakOf(hourRows), tied: t.tiedHours, empty: t.noPeak },
    { label: t.busiestDay, peak: peakOf(data.days.map((day) => ({ label: dayLabel(day.date), value: day.visits }))), tied: t.tiedDays, empty: t.noPeak },
    {
      label: t.quietestHour, tied: t.tiedHours, empty: t.noQuiet,
      peak: { value: data.quietest_hour?.visits ?? 0, labels: data.quietest_hour?.hours.map(hourLabel) ?? [] },
    },
    {
      label: t.quietestDay, tied: t.tiedDays, empty: t.noQuiet,
      peak: { value: data.quietest_day?.visits ?? 0, labels: data.quietest_day?.dates.map(dayLabel) ?? [] },
    },
  ]

  return (
    <div className="statistics" aria-busy={updating}>
      <div className="statistics-card statistics-period">
        <div className="statistics-period__range">
          <span className="statistics-period__badge">{t[data.period]}</span>
          <strong>{dates.dateRange(data.start_date, data.end_date)}</strong>
        </div>
        <div className="statistics-period__notes">
          <span className="statistics-period__scope">{data.paper ? t.withPaper(data.paper_visits) : t.withoutPaper(data.paper_visits)}</span>
          {freshness && <span className="statistics-period__updated" role="status">{freshness}</span>}
        </div>
      </div>

      {data.visits === 0 && <p className="statistics-card statistics-muted">{data.paper ? t.noVisits : t.noCheckIns}</p>}

      <dl className="statistics-metrics">
        {metrics.map(({ label, value, featured }) => (
          <div className={`statistics-card statistics-metric${featured ? ' statistics-metric--featured' : ''}`} key={label}>
            <dt>{label}</dt>
            <dd>{value === null ? t.notAvailable : dates.number(value)}</dd>
            {featured && (
              <svg className="statistics-metric__art" viewBox="0 0 74 70" aria-hidden="true" focusable="false">
                {[12, 23, 35, 50, 65].map((height, index) => (
                  <rect key={height} x={2 + index * 15} y={68 - height} width={7} height={height} rx={3.5} />
                ))}
              </svg>
            )}
          </div>
        ))}
      </dl>

      <dl className="statistics-highlights">
        {highlights.map(({ label, peak, tied, empty }) => (
          <div className="statistics-card statistics-highlight" key={label}>
            <dt>{label}</dt>
            <dd>
              <strong>{peak.labels[0] ?? empty}</strong>
              {peak.labels.length > 0 && (
                <span className="statistics-muted">
                  {t.visits}: {dates.number(peak.value)}
                  {peak.labels.length > 1 && ` · ${dates.number(peak.labels.length)} ${tied}`}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>

      <div className="statistics-grid">
        <PeriodChart title={monthly ? t.visitsByMonth : t.visitsByDay} bucket={monthly ? 'month' : 'day'} kind="bars"
          rows={rowsByDay('visits')} axisLabels={axisLabels} valueHeading={t.visits} unit={t.visits} />
        <PeriodChart title={t.occupancyOverTime} description={monthly ? t.monthlyPeak : t.dailyPeak}
          bucket={monthly ? 'month' : 'day'} kind="line" rows={rowsByDay('peak_occupancy')} axisLabels={axisLabels}
          valueHeading={t.maximumOccupancy} unit={t.peopleInside} />
      </div>

      <PeriodChart wide title={t.visitsByHour} description={t.hourBasis} bucket="hour" kind="bars"
        rows={hourRows} axisLabels={hourAxis} valueHeading={t.visits} unit={t.visits} />

      <div className="statistics-grid">
        <section className="statistics-card" aria-labelledby={groupHeadingId}>
          <h2 id={groupHeadingId}>{t.visitsByGroup}</h2>
          <CountTable heading={t.visitsByGroup} rows={members} labelHeading={t.memberGroup} valueHeading={t.visits} />
        </section>
        <section className="statistics-card" aria-labelledby={sportHeadingId}>
          <h2 id={sportHeadingId}>{t.visitsBySport}</h2>
          {sports.length > 0 ? (
            <CountTable heading={t.visitsBySport} rows={sports} labelHeading={t.sport} valueHeading={t.visits} />
          ) : <p className="statistics-muted">{t.noSports}</p>}
        </section>
      </div>

      <p className="statistics-footer">
        {t.timeZone} · {t.averageBasis} {t.quietBasis}{data.paper && data.paper_visits > 0 && ` ${t.paperBasis}`}{data.unique_people === null && ` ${t.oldTotals}`}
      </p>
    </div>
  )
}
