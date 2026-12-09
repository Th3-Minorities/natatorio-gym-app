import { useEffect, useEffectEvent, useId, useState } from 'react'
import { apiRequest } from '../../api/client'
import { ErrorState, LoadingState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useLocale, useMessages } from '../../i18n'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import './statistics.css'

type Period = 'week' | 'month'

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

function PeriodChart({ title, description, kind, rows, axisLabels, valueHeading, unit }: {
  title: string
  description?: string
  kind: 'bars' | 'line'
  rows: readonly Row[]
  axisLabels: readonly string[]
  valueHeading: string
  unit: string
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
            <span>{peakDays.length === 1 ? peakDays[0].label : `${number.format(peakDays.length)} ${t.tiedDays}`}</span>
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
        <p className="statistics-chart__axis-label">{t.day}</p>
      </div>
      <details className="statistics-chart__details">
        <summary>{t.viewData}</summary>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Scrollable data must be keyboard accessible. */}
        <div className="statistics-chart__data" role="region" aria-label={`${t.viewData}: ${title}`} tabIndex={0}>
          <CountTable heading={title} labelHeading={t.day} valueHeading={valueHeading} rows={rows} />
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
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; data?: PeriodStatistics }>({ status: 'loading' })
  useDocumentTitle(title)

  useEffect(() => {
    let current = true
    const params = new URLSearchParams({ period, date })
    void apiRequest<PeriodStatistics>(`/staff/statistics?${params}`).then((data) => {
      if (current) setState({ status: 'ready', data })
    }).catch((error: unknown) => {
      if (!current) return
      reportError(error)
      setState((previous) => ({ ...previous, status: 'error' }))
    })
    return () => { current = false }
  }, [attempt, date, period])

  function updatePeriod(nextPeriod: Period, nextDate: string) {
    setState((previous) => ({ ...previous, status: 'loading' }))
    setPeriod(nextPeriod)
    setDate(nextDate)
  }

  return (
    <DashboardShell {...shellProps} title={title} description={messages.statistics.description}>
      {notice}
      <div className="statistics-card statistics-filters">
        <div className="statistics-filters__period" role="group" aria-label={messages.statistics.periodLabel}>
          <button type="button" aria-pressed={period === 'week'} onClick={() => {
            if (period !== 'week') updatePeriod('week', date)
          }}>{messages.statistics.week}</button>
          <button type="button" aria-pressed={period === 'month'} onClick={() => {
            if (period !== 'month') updatePeriod('month', date)
          }}>{messages.statistics.month}</button>
        </div>
        <label className="statistics-filters__date">
          {messages.statistics.referenceDate}
          <input type="date" min="2000-01-01" max={today} value={date} onChange={(event) => {
            const next = event.currentTarget.value
            if (next && next !== date && event.currentTarget.validity.valid) updatePeriod(period, next)
          }} />
        </label>
      </div>
      {state.data && <StatisticsContent data={state.data} updating={state.status === 'loading'} />}
      {!state.data && state.status === 'loading' && <LoadingState />}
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
  const fullDay = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: 'long', day: 'numeric', month: 'short' })
  const axisLabels = data.days.map(({ date }, index) => {
    if (data.period === 'week') return shortDay.format(localDate(date))
    return index === 0 || (index + 1) % 5 === 0 || (index === data.days.length - 1 && data.days.length % 5 >= 3)
      ? String(index + 1)
      : ''
  })
  const rowsByDay = (metric: 'visits' | 'peak_occupancy') =>
    data.days.map((day) => ({ label: fullDay.format(localDate(day.date)), value: day[metric] }))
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
          <span className="statistics-period__badge">{data.period === 'month' ? t.month : t.week}</span>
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
        <PeriodChart title={t.visitsByDay} kind="bars" rows={rowsByDay('visits')}
          axisLabels={axisLabels} valueHeading={t.visits} unit={t.visits} />
        <PeriodChart title={t.occupancyOverTime} description={t.dailyPeak} kind="line" rows={rowsByDay('peak_occupancy')}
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
