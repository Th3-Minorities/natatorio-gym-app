import { TriangleAlert, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../components'
import { useDateFormat } from '../format/dateTime'
import { useLocale, useMessages } from '../i18n'
import { occupancyLevel, type OccupancyLevel, useOccupancy } from '../occupancy/useOccupancy'
import { isoWeekday, MIN_WEEKS, useUserStatistics } from './userStatisticsData'
import { AccountHeading, UserPage } from './ui'
import './gym.css'
import './userStatistics.css'

// C-05 for Users (E-208, #29): today's Check Ins per hour and, for each day
// of the week, the usual occupancy per opening hour. Quiet and busy use the levels of the C-01 badge.

/** Hours that share the highest (or lowest) value; none when every value is 0 for the highest. */
function extreme(rows: { hour: number; value: number }[], pick: 'max' | 'min'): number[] {
  if (rows.length === 0) return []
  const value = pick === 'max' ? Math.max(...rows.map((row) => row.value)) : Math.min(...rows.map((row) => row.value))
  if (pick === 'max' && value === 0) return []
  return rows.filter((row) => row.value === value).map((row) => row.hour)
}

export function UserStatistics({ ended }: { ended: (error: unknown) => boolean }) {
  const t = useMessages().userStatistics
  const gym = useMessages().gym
  const states = useMessages().states
  const weekdays = useMessages().schedule.weekdays
  const locale = useLocale()
  const { data, problem, offline, online, refresh } = useUserStatistics(ended)
  const occupancy = useOccupancy('/user/occupancy', ended)
  const [chosen, setChosen] = useState<number | null>(null)

  const dates = useDateFormat()
  const hourLabel = dates.hour
  const hourList = (hours: number[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(hours.map(hourLabel))
  /** schedule.weekdays starts on Sunday; the pattern counts Monday as 1. */
  const dayName = (weekday: number) => weekdays[weekday % 7]
  const heading = <AccountHeading title={t.title} back="/gym" backLabel={t.back} />

  if (!data) {
    return <UserPage header={false} current="gym" offline={offline} className="gym">
      {heading}
      {offline || problem ? <section className="state" role="status">
        {offline ? <WifiOff aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
        <h2 className="state__title">{offline ? states.offlineTitle : states.errorTitle}</h2>
        <p className="state__detail">{offline ? states.offlineRetryText : states.errorDetail}</p>
        <Button aria-disabled={!online || undefined} onClick={() => online && refresh()}>{states.retry}</Button>
      </section> : <section className="state" role="status"><h2 className="state__title">{t.loadingTitle}</h2><p className="state__detail">{t.loadingText}</p></section>}
    </UserPage>
  }

  const level = (value: number): OccupancyLevel => occupancyLevel({ count: value, max: data.max, updated_at: '' })
  const todayWeekday = isoWeekday(data.today.date)
  const weekday = chosen ?? todayWeekday
  const day = data.pattern.days.find((item) => item.weekday === weekday)
  const enough = data.pattern.weeks >= MIN_WEEKS
  // After closing, today's last hour has ended, so no hour is running.
  const nowHour = data.today.hours.some(({ hour }) => hour === data.today.hour) ? data.today.hour : undefined
  const todayRows = data.today.hours.map(({ hour, visits }) => ({ hour, value: visits }))
  const peak = extreme(todayRows, 'max')
  // The current hour is still running, so it cannot be the quietest yet.
  const quiet = extreme(todayRows.filter(({ hour }) => hour !== nowHour), 'min')
  const weekTop = Math.max(0, ...data.pattern.days.flatMap((item) => item.hours.map((hour) => hour.average)))
  // Runs of hours at the same level, as "6 a. m. a 9 a. m.", for the text under the chart.
  const runs: Record<OccupancyLevel, string[]> = { low: [], moderate: [], high: [] }
  for (const [index, hour] of (day?.hours ?? []).entries()) {
    const current = level(hour.average)
    const previous = index > 0 ? level(day!.hours[index - 1].average) : null
    const next = day!.hours[index + 1]
    if (current !== previous) runs[current].push(hourLabel(hour.hour))
    if (!next || level(next.average) !== current) {
      const last = runs[current].length - 1
      runs[current][last] = t.range(runs[current][last], hourLabel(hour.hour + 1))
    }
  }

  return <UserPage header={false} current="gym" offline={offline} className="gym user-statistics">
    {heading}
    <p>{t.lead}</p>
    <p className="gym-caption" role="status">
      {offline || problem ? gym.stale(dates.time(data.updated_at)) : gym.updated(dates.time(data.updated_at, true))}
    </p>

    <section className="user-statistics__card" aria-labelledby="statistics-today">
      <h2 id="statistics-today">{t.today}</h2>
      {data.today.closed ? <p>{t.closedToday}</p> : <>
        {occupancy.available && occupancy.data && <div className="user-statistics__now">
          <p>{t.now}</p>
          <p className="gym-occupancy__count"><strong>{occupancy.data.count}</strong><span>{gym.people}</span><span className="gym-occupancy__badge">{gym[occupancyLevel(occupancy.data)]}</span></p>
        </div>}
        {/* With no Check In yet the chart would be all zeros, so today shows only the occupancy now. */}
        {todayRows.length === 0 ? <p>{t.noHoursToday}</p> : peak.length > 0 && <>
          <Bars label={t.todayChart} rows={todayRows} top={Math.max(1, ...todayRows.map((row) => row.value))} now={nowHour}
            describe={(row) => `${hourLabel(row.hour)}: ${t.entries(row.value)}`} hourLabel={hourLabel} />
          <dl className="user-statistics__facts">
            <div><dt>{t.peakHour}</dt><dd>{hourList(peak)}</dd></div>
            {quiet.length > 0 && <div><dt>{t.quietHour}</dt><dd>{hourList(quiet)}</dd></div>}
          </dl>
        </>}
      </>}
    </section>

    <section className="user-statistics__card" aria-labelledby="statistics-week">
      <h2 id="statistics-week">{t.week}</h2>
      {!enough ? <p>{t.notEnough}</p> : <>
        {/* The short names are the buttons' names too, so voice control finds them by what they show. */}
        <div className="user-statistics__days" role="group" aria-label={t.dayGroup}>
          {t.weekdays.map((short, index) => <button key={short} type="button" aria-pressed={weekday === index + 1}
            onClick={() => setChosen(index + 1)}>{short}</button>)}
        </div>
        {day && !day.enough ? <p>{t.notEnoughDay}</p> : !day || day.hours.length === 0 ? <p>{t.closed}</p> : <>
          <Bars label={t.weekChart(dayName(weekday))} rows={day.hours.map(({ hour, average }) => ({ hour, value: average }))}
            top={weekTop || 1} now={weekday === todayWeekday ? nowHour : undefined}
            describe={(row) => `${hourLabel(row.hour)}: ${gym[level(row.value)]}`} hourLabel={hourLabel} />
          <h3 className="user-statistics__usual">{t.usual}</h3>
          <dl className="user-statistics__facts">
            {(['low', 'moderate', 'high'] as const).filter((name) => runs[name].length > 0).map((name) =>
              <div key={name}><dt>{gym[name]}</dt><dd>{runs[name].join(', ')}</dd></div>)}
          </dl>
        </>}
        <p className="gym-caption">{t.basis(data.pattern.weeks)}</p>
      </>}
    </section>
  </UserPage>
}

/** Bars for one day. The bars are drawn for the eye; the list gives the same values to a screen reader. */
export function Bars({ label, rows, top, now, describe, hourLabel, ends = false }: {
  label: string
  /** In a narrow card only the first and last hours are written under the bars. */
  ends?: boolean
  rows: { hour: number; value: number }[]
  top: number
  now?: number
  describe: (row: { hour: number; value: number }) => string
  hourLabel: (hour: number) => string
}) {
  const step = Math.max(1, Math.ceil(rows.length / 4))
  return <figure className="user-statistics__chart">
    <ol aria-label={label}>
      {rows.map((row) => <li key={row.hour} className={row.hour === now ? 'is-now' : undefined}>
        <span className="user-statistics__bar" aria-hidden="true" style={{ height: `${Math.max(4, (row.value / top) * 100)}%` }} />
        <span className="visually-hidden">{describe(row)}</span>
      </li>)}
    </ol>
    {ends ? <div className="user-statistics__axis user-statistics__axis--ends" aria-hidden="true">
      <span>{hourLabel(rows[0].hour)}</span>{rows.length > 1 && <span>{hourLabel(rows[rows.length - 1].hour)}</span>}
    </div> : <div className="user-statistics__axis" aria-hidden="true">
      {rows.map((row, index) => <span key={row.hour}>{index % step === 0 ? hourLabel(row.hour) : ''}</span>)}
    </div>}
  </figure>
}
