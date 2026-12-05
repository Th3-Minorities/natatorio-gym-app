import { useId } from 'react'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useLocale, useMessages } from '../../i18n'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import './statistics.css'

// One explicitly fictional week for the visual review, not reporting data.
// Per-day occupancy values are peaks, not the number of visits or a daily average.
const demo = {
  start: '2026-12-07T12:00:00-04:00',
  visits: [16, 25, 18, 30, 20, 11, 0],
  occupancy: [12, 20, 17, 28, 18, 10, 0],
  uniquePeople: 75,
  averageOccupancy: 12,
  memberVisits: { student: 68, employee: 20, athlete: 30, noAccount: 2 },
  sports: { volleyball: 18, basketball: 12 },
} as const

type Row = { label: string; value: number }

function CountTable({ heading, rows, labelHeading, valueHeading }: {
  heading: string
  rows: readonly Row[]
  labelHeading: string
  valueHeading: string
}) {
  return (
    <table className="statistics-table">
      <caption className="visually-hidden">{heading}</caption>
      <thead>
        <tr><th scope="col">{labelHeading}</th><th scope="col">{valueHeading}</th></tr>
      </thead>
      <tbody>
        {rows.map(({ label, value }) => (
          <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>
        ))}
      </tbody>
    </table>
  )
}

function WeeklyChart({ title, description, kind, rows, axisLabels, valueHeading }: {
  title: string
  description?: string
  kind: 'bars' | 'steps'
  rows: readonly Row[]
  axisLabels: readonly string[]
  valueHeading: string
}) {
  const headingId = useId()
  const t = useMessages().statistics
  const left = 36
  const right = 446
  const top = 14
  const bottom = 166
  const column = (right - left) / rows.length
  const ticks = [0, 5, 10, 15, 20, 25, 30]
  const x = (index: number) => left + column * (index + 0.5)
  const y = (value: number) => bottom - (value / 30) * (bottom - top)
  const barWidth = column * 0.55
  const steps = rows
    .map(({ value }, index) => `${index === 0 ? `M ${left}` : 'V'} ${y(value)} H ${left + column * (index + 1)}`)
    .join(' ')

  return (
    <section className="statistics-card statistics-chart" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {description && <p className="statistics-muted">{description}</p>}
      <svg className="statistics-chart__drawing" viewBox="0 0 456 196" aria-hidden="true" focusable="false">
        {ticks.map((value) => (
          <g key={value}>
            <line className="statistics-chart__grid" x1={left} x2={right} y1={y(value)} y2={y(value)} />
            <text x={left - 9} y={y(value)} textAnchor="end" dominantBaseline="middle">{value}</text>
          </g>
        ))}
        {axisLabels.map((label, index) => (
          <text key={index} x={x(index)} y={188} textAnchor="middle">{label}</text>
        ))}
        {kind === 'bars' ? rows.map(({ label, value }, index) => (
          <rect className="statistics-chart__bar" key={label} x={x(index) - barWidth / 2}
            y={y(value)} width={barWidth} height={bottom - y(value)} rx={3} />
        )) : <path className="statistics-chart__step" d={steps} />}
      </svg>
      <details className="statistics-chart__details">
        <summary>{t.viewData}</summary>
        <CountTable heading={title} labelHeading={t.day} valueHeading={valueHeading} rows={rows} />
      </details>
    </section>
  )
}

export function StaffStatistics({ shell }: { shell: ShellProps }) {
  const messages = useMessages()
  const t = messages.statistics
  const title = messages.dashboard.generalItems.statistics
  const locale = useLocale() === 'en' ? 'en-PR' : 'es-PR'
  const groupHeadingId = useId()
  const sportHeadingId = useId()
  useDocumentTitle(title)

  const dayMs = 86_400_000
  const firstDay = new Date(demo.start)
  const days = demo.visits.map((_, index) => new Date(firstDay.getTime() + index * dayMs))
  const dateOptions = { timeZone: 'America/Puerto_Rico' }
  const rangeFormat = new Intl.DateTimeFormat(locale, { ...dateOptions, day: 'numeric', month: 'short', year: 'numeric' })
  const shortDay = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: 'short' })
  const fullDay = new Intl.DateTimeFormat(locale, { ...dateOptions, weekday: 'long', day: 'numeric', month: 'short' })
  const axisLabels = days.map((day) => shortDay.format(day))
  const rowsByDay = (series: readonly number[]) => days.map((day, index) => ({ label: fullDay.format(day), value: series[index] }))
  const metrics = [
    { label: t.visits, value: demo.visits.reduce<number>((total, visits) => total + visits, 0) },
    { label: t.uniquePeople, value: demo.uniquePeople },
    { label: t.averageOccupancy, value: demo.averageOccupancy },
    { label: t.maximumOccupancy, value: Math.max(...demo.occupancy) },
  ]
  const members = [
    { label: t.studentMembers, value: demo.memberVisits.student },
    { label: t.employeeMembers, value: demo.memberVisits.employee },
    { label: t.athletes, value: demo.memberVisits.athlete },
    { label: t.noAccount, value: demo.memberVisits.noAccount },
  ]
  const sports = [
    { label: t.volleyball, value: demo.sports.volleyball },
    { label: t.basketball, value: demo.sports.basketball },
  ]
  const { notice, ...shellProps } = shell

  return (
    <DashboardShell {...shellProps} title={title} description={t.description}>
      {notice}
      <div className="statistics">
        <div className="statistics-card statistics-period">
          <div className="statistics-period__range">
            <span className="statistics-period__badge">{t.week}</span>
            <strong>{rangeFormat.formatRange(firstDay, days[days.length - 1])}</strong>
          </div>
          <div className="statistics-period__notes">
            <span className="statistics-period__demo">{t.demo}</span>
            <span>{t.includesManual}</span>
          </div>
        </div>

        <dl className="statistics-metrics">
          {metrics.map(({ label, value }) => (
            <div className="statistics-card statistics-metric" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <div className="statistics-grid">
          <WeeklyChart title={t.visitsByDay} kind="bars" rows={rowsByDay(demo.visits)}
            axisLabels={axisLabels} valueHeading={t.visits} />
          <WeeklyChart title={t.occupancyOverTime} description={t.dailyPeak} kind="steps" rows={rowsByDay(demo.occupancy)}
            axisLabels={axisLabels} valueHeading={t.maximumOccupancy} />
          <section className="statistics-card" aria-labelledby={groupHeadingId}>
            <h2 id={groupHeadingId}>{t.visitsByGroup}</h2>
            <CountTable heading={t.visitsByGroup} rows={members} labelHeading={t.memberGroup} valueHeading={t.visits} />
          </section>
          <section className="statistics-card" aria-labelledby={sportHeadingId}>
            <h2 id={sportHeadingId}>{t.visitsBySport}</h2>
            <CountTable heading={t.visitsBySport} rows={sports} labelHeading={t.sport} valueHeading={t.visits} />
          </section>
        </div>

        <p className="statistics-footer">{t.timeZone}</p>
      </div>
    </DashboardShell>
  )
}
