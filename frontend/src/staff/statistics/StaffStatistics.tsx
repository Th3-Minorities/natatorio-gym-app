import { useEffect, useEffectEvent, useId, useState } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { ErrorState, LoadingState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useLocale, useMessages } from '../../i18n'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import './statistics.css'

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
  unique_people: number
  average_occupancy: number
  maximum_occupancy: number
  days: { date: string; visits: number; peak_occupancy: number }[]
  member_visits: { student: number; employee: number; athlete: number; unclassified: number }
  sports: { sport: string; visits: number }[]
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
              <span>{value}{bars && <small className="statistics-table__percent"> · {total ? Math.round(value / total * 100) : 0}%</small>}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function PeriodChart({ title, description, kind, rows, axisLabels, valueHeading, unit, monthly = false }: {
  title: string
  description?: string
  kind: 'bars' | 'line'
  rows: readonly Row[]
  axisLabels: readonly string[]
  valueHeading: string
  unit: string
  monthly?: boolean
}) {
  const headingId = useId()
  const helpId = useId()
  const t = useMessages().statistics
  const locale = useLocale()
  const [selection, setSelection] = useState<{ index: number; label: string } | null>(null)
  const selectedIndex = selection && rows[selection.index]?.label === selection.label ? selection.index : -1
  const selected = rows[selectedIndex]
  const sliderPoint = selected ?? rows[0]
  const number = new Intl.NumberFormat(locale)
  const left = 45
  const right = 445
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
            <strong>{t.mostVisits}: {number.format(maximum)}</strong>
            <span aria-hidden="true">·</span>
            <span>{peakDays.length === 1 ? peakDays[0].label : `${number.format(peakDays.length)} ${(monthly ? t.tiedMonths : t.tiedDays)}`}</span>
          </p>
        )}
      </div>
      {description && <p className="statistics-muted">{description}</p>}
      <p className="visually-hidden" id={helpId}>{t.chartKeyboardHelp}</p>
      <div className="statistics-chart__plot" role="slider" tabIndex={0} aria-labelledby={headingId}
        aria-describedby={helpId} aria-orientation="horizontal" aria-valuemin={1} aria-valuemax={rows.length}
        aria-valuenow={Math.max(1, selectedIndex + 1)}
        aria-valuetext={sliderPoint ? `${sliderPoint.label}: ${sliderPoint.value}` : undefined}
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
              {selected.label} <span aria-hidden="true">·</span> <strong>{valueHeading}: {number.format(selected.value)}</strong>
            </span>
          )}
        </div>
        <svg className="statistics-chart__drawing" viewBox="0 0 456 190" aria-hidden="true" focusable="false">
          {ticks.map((value) => (
            <g key={value}>
              <line className="statistics-chart__grid" x1={left} x2={right} y1={y(value)} y2={y(value)} />
              <text x={left - 8} y={y(value)} textAnchor="end" dominantBaseline="middle">{number.format(value)}</text>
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
                  cx={x(index)} cy={y(value)} r={rows.length > 7 ? 3 : 5} />
              ))}
            </>
          )}
          {rows.length <= 7 && rows.map(({ label, value }, index) => (
            <text className="statistics-chart__value" key={label} x={x(index)} y={y(value) - 9}
              textAnchor="middle">{number.format(value)}</text>
          ))}
          {rows.map(({ label }, index) => (
            <rect className="statistics-chart__hit" key={label}
              x={left + column * index} y={top} width={column} height={bottom - top + 24}
              onPointerEnter={(event) => { if (event.pointerType === 'mouse') select(index) }}
              onPointerDown={(event) => { if (event.pointerType !== 'mouse') select(index) }} />
          ))}
        </svg>
        <p className="statistics-chart__axis-label">{monthly ? t.month : t.day}</p>
      </div>
      <details className="statistics-chart__details">
        <summary>{t.viewData}</summary>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Scrollable data must be keyboard accessible. */}
        <div className="statistics-chart__data" role="region" aria-label={`${t.viewData}: ${title}`} tabIndex={0}>
          <CountTable heading={title} labelHeading={monthly ? t.month : t.day} valueHeading={valueHeading} rows={rows} />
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
  const [range, setRange] = useState({ start: today, end: today })
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error' | 'noTerm'; data?: PeriodStatistics }>({ status: 'loading' })
  useDocumentTitle(title)

  useEffect(() => {
    let current = true
    const params = new URLSearchParams({ period, date })
    if (period === 'custom') {
      params.set('start_date', range.start)
      params.set('end_date', range.end)
    }
    void apiRequest<PeriodStatistics>(`/staff/statistics?${params}`).then((data) => {
      if (current) setState({ status: 'ready', data })
    }).catch((error: unknown) => {
      if (!current) return
      // A date between terms is not a failure: a retry would give the same answer, so ask for another date.
      if (error instanceof ApiError && error.code === 'statistics_no_term') {
        setState({ status: 'noTerm' })
        return
      }
      reportError(error)
      setState((previous) => ({ ...previous, status: 'error' }))
    })
    return () => { current = false }
  }, [attempt, date, period, range])

  function updatePeriod(nextPeriod: Period, nextDate: string) {
    setState((previous) => ({ ...previous, status: 'loading' }))
    setPeriod(nextPeriod)
    setDate(nextDate)
  }

  return (
    <DashboardShell {...shellProps} title={title} description={messages.statistics.description}>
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
      </div>
      {state.data && <StatisticsContent data={state.data} updating={state.status === 'loading'} />}
      {!state.data && state.status === 'loading' && <LoadingState />}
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

function StatisticsContent({ data, updating }: { data: PeriodStatistics; updating: boolean }) {
  const t = useMessages().statistics
  const locale = useLocale() === 'en' ? 'en-PR' : 'es-PR'
  const groupHeadingId = useId()
  const sportHeadingId = useId()
  const localDate = (day: string) => new Date(`${day}T12:00:00-04:00`)
  const dateOptions = { timeZone: 'America/Puerto_Rico' }
  const rangeFormat = new Intl.DateTimeFormat(locale, { ...dateOptions, day: 'numeric', month: 'short', year: 'numeric' })
  const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const shortDay = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: 'short' })
  const fullDay = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
  // Group long periods by calendar month so the plots stay readable.
  const monthly = data.days.length > 31
  const buckets = new Map<string, { label: string; visits: number; peak_occupancy: number }>()
  const monthFormat = new Intl.DateTimeFormat(locale, { ...dateOptions, month: 'short', year: 'numeric' })
  for (const day of data.days) {
    const key = monthly ? day.date.slice(0, 7) : day.date
    const bucket = buckets.get(key) ?? {
      label: monthly ? monthFormat.format(localDate(day.date)) : fullDay.format(localDate(day.date)),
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

  return (
    <div className="statistics" aria-busy={updating}>
      <div className="statistics-card statistics-period">
        <div className="statistics-period__range">
          <span className="statistics-period__badge">{t[data.period]}</span>
          <strong>{rangeFormat.formatRange(localDate(data.start_date), localDate(data.end_date))}</strong>
        </div>
        <div className="statistics-period__notes">
          <span className="statistics-period__scope">{t.checkInsOnly}</span>
        </div>
      </div>

      {data.visits === 0 && <p className="statistics-card statistics-muted">{t.noCheckIns}</p>}

      <dl className="statistics-metrics">
        {metrics.map(({ label, value, featured }) => (
          <div className={`statistics-card statistics-metric${featured ? ' statistics-metric--featured' : ''}`} key={label}>
            <dt>{label}</dt>
            <dd>{numberFormat.format(value)}</dd>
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

      <div className="statistics-grid">
        <PeriodChart title={monthly ? t.visitsByMonth : t.visitsByDay} monthly={monthly} kind="bars" rows={rowsByDay('visits')}
          axisLabels={axisLabels} valueHeading={t.visits} unit={t.visits} />
        <PeriodChart title={t.occupancyOverTime} description={monthly ? t.monthlyPeak : t.dailyPeak} monthly={monthly} kind="line" rows={rowsByDay('peak_occupancy')}
          axisLabels={axisLabels} valueHeading={t.maximumOccupancy} unit={t.peopleInside} />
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

      <p className="statistics-footer">{t.timeZone} · {t.averageBasis}</p>
    </div>
  )
}
