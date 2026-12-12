import { Calendar, ChevronDown, Megaphone, TriangleAlert, Users, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { useDateFormat } from '../format/dateTime'
import { useMessages } from '../i18n'
import { occupancyLevel, occupancyPercent, useOccupancy } from '../occupancy/useOccupancy'
import { UserPage } from './ui'
import { Bars } from './UserStatistics'
import { isoWeekday, MIN_WEEKS, useUserStatistics } from './userStatisticsData'
import cableMachine from './assets/cable-machine.svg'
import './gym.css'

export function Gym({ ended }: { ended: (error: unknown) => boolean }) {
  const t = useMessages().gym
  const user = useMessages().user
  const dates = useDateFormat()
  const { data, problem, online, offline, available } = useOccupancy('/user/occupancy', ended)

  return <UserPage header={false} current="gym" offline={offline} className="gym">
    <h1 tabIndex={-1}>{user.gym}</h1>
    {!offline && <p>{t.lead}</p>}
    <section className="gym-occupancy" aria-labelledby="occupancy-heading" aria-busy={!data && !problem && online}>
      <div className="gym-occupancy__heading"><h2 id="occupancy-heading">{t.title}</h2>{available && <Users aria-hidden="true" />}</div>
      {available && data ? <>
        <p className="gym-occupancy__count"><strong>{data.count}</strong><span>{t.people}</span><span className="gym-occupancy__badge">{t[occupancyLevel(data)]}</span></p>
        <div className="gym-occupancy__bar" aria-hidden="true"><div style={{ width: `${occupancyPercent(data)}%` }} /></div>
        <p className="gym-caption">{t.updated(dates.time(data.updated_at, true))}</p>
      </> : offline || problem ? <>
        {offline ? <WifiOff aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
        <p className="gym-occupancy__problem" role="status">{offline ? t.offline : t.failed}</p>
        <p className="gym-caption">{t.stale(data ? dates.time(data.updated_at) : undefined)}</p>
      </> : <><div className="gym-occupancy__skeleton" aria-hidden="true" /><p role="status">{t.loading}</p></>}
    </section>
    <BestTime ended={ended} />
    {/* Horarios opens C-02 (#199). */}
    <div className="gym-shortcuts">
      <a href="/schedule"><Calendar aria-hidden="true" /><span>{t.schedules}</span></a>
      {/* C-03 (#200). */}
      <a href="/gym/notices"><Megaphone aria-hidden="true" /><span>{t.notices}</span></a>
    </div>
    {/* The machine guide (#201): one card with the drawing, as in the team's design B (2026-12-11). */}
    <a className="gym-guide" href="/gym/machines" aria-labelledby="gym-guide-title" aria-describedby="gym-guide-lead">
      <img src={cableMachine} alt="" width={96} height={112} />
      <span className="gym-guide__text">
        <span className="gym-guide__title" id="gym-guide-title">{t.guide}</span>
        <span className="gym-guide__lead" id="gym-guide-lead">{t.guideLead}</span>
      </span>
    </a>
  </UserPage>
}


/**
 * C-05 on Gimnasio itself (team's design B, 2026-12-11): today's entries per hour beside the usual occupancy of a
 * chosen day, as on the statistics screen but in two small cards.
 */
function BestTime({ ended }: { ended: (error: unknown) => boolean }) {
  const t = useMessages().gym
  const stats = useMessages().userStatistics
  const weekdays = useMessages().schedule.weekdays
  const dates = useDateFormat()
  const { data, problem, offline } = useUserStatistics(ended)
  const [chosen, setChosen] = useState<number | null>(null)

  const note = (text: string) => <p className="gym-best__note">{text}</p>
  // Offline the occupancy card above already says so; the cards here stay empty instead of repeating it.
  const waiting = offline ? null : problem ? note(t.failed) : <div className="gym-best__skeleton" aria-hidden="true" />
  const todayWeekday = data ? isoWeekday(data.today.date) : 1
  const weekday = chosen ?? todayWeekday
  const day = data?.pattern.days.find((item) => item.weekday === weekday)
  const nowHour = data?.today.hours.some(({ hour }) => hour === data.today.hour) ? data.today.hour : undefined
  const weekTop = data ? Math.max(0, ...data.pattern.days.flatMap((item) => item.hours.map((hour) => hour.average))) : 0
  /** schedule.weekdays starts on Sunday; the pattern counts Monday as 1. */
  const dayName = (value: number) => weekdays[value % 7]
  const level = (value: number) => data ? t[occupancyLevel({ count: value, max: data.max, updated_at: '' })] : ''

  return <section className="gym-best" aria-labelledby="gym-best-title" aria-busy={!data && !problem && !offline}>
    <h2 id="gym-best-title">{t.bestTime}</h2>
    <div className="gym-best__cards">
      <section className="gym-best__card" aria-labelledby="gym-best-today">
        <h3 id="gym-best-today">{stats.today}</h3>
        {!data ? waiting : data.today.closed ? note(stats.closedToday) : data.today.hours.length === 0 ? note(stats.noHoursToday)
          : <Bars ends label={stats.todayChart} rows={data.today.hours.map(({ hour, visits }) => ({ hour, value: visits }))}
            top={Math.max(1, ...data.today.hours.map((row) => row.visits))} now={nowHour} hourLabel={dates.hour}
            describe={(row) => `${dates.hour(row.hour)}: ${stats.entries(row.value)}`} />}
      </section>
      <section className="gym-best__card" aria-labelledby="gym-best-day">
        <h3 id="gym-best-day">{t.byDay}</h3>
        {!data ? waiting : data.pattern.weeks < MIN_WEEKS ? note(stats.notEnough) : <>
          <label className="gym-best__select">
            <span className="visually-hidden">{stats.dayGroup}</span>
            <select value={weekday} onChange={(event) => setChosen(Number(event.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map((value) => <option key={value} value={value}>{dayName(value)}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
          {day && !day.enough ? note(stats.notEnoughDay) : !day || day.hours.length === 0 ? note(stats.closed)
            : <Bars ends label={stats.weekChart(dayName(weekday))} rows={day.hours.map(({ hour, average }) => ({ hour, value: average }))}
              top={weekTop || 1} now={weekday === todayWeekday ? nowHour : undefined} hourLabel={dates.hour}
              describe={(row) => `${dates.hour(row.hour)}: ${level(row.value)}`} />}
        </>}
      </section>
    </div>
  </section>
}
