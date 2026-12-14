import { Calendar, Info, Megaphone, TriangleAlert, Users, WifiOff } from 'lucide-react'
import { type CSSProperties, useState } from 'react'
import { useDateFormat } from '../format/dateTime'
import { useMessages } from '../i18n'
import { occupancyLevel, occupancyPercent, useOccupancy } from '../occupancy/useOccupancy'
import { UserPage } from './ui'
import { isoWeekday, MIN_WEEKS, useUserStatistics } from './userStatisticsData'
import cableMachine from './assets/cable-machine.svg'
import './gym.css'

/** athlete: the User may Check In in athletes-only hours too. */
export function Gym({ ended, athlete = false }: { ended: (error: unknown) => boolean; athlete?: boolean }) {
  const t = useMessages().gym
  const user = useMessages().user
  // The same word as the team's menu item for C-04.
  const { information, machines } = useMessages().dashboard.generalItems
  const dates = useDateFormat()
  const { data, problem, online, offline, available } = useOccupancy('/user/occupancy', ended)

  return <UserPage header={false} current="gym" offline={offline} className="gym">
    <h1 tabIndex={-1}>{user.gym}</h1>
    <section className="gym-occupancy" aria-labelledby="occupancy-heading" aria-busy={!data && !problem && online}>
      <div className="gym-occupancy__heading"><h2 id="occupancy-heading">{t.title}</h2>{available && <Users aria-hidden="true" />}</div>
      {available && data ? <>
        <p className="gym-occupancy__count"><strong>{data.count}</strong><span>{t.people}</span><span className="gym-occupancy__badge">{t[occupancyLevel(data)]}</span></p>
        <div className="gym-occupancy__bar" aria-hidden="true"><div style={{ width: `${occupancyPercent(data)}%` }} /></div>
        <p className="gym-caption">{t.updated(dates.time(data.updated_at))}</p>
      </> : offline || problem ? <>
        {offline ? <WifiOff aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
        <p className="gym-occupancy__problem" role="status">{offline ? t.offline : t.failed}</p>
        <p className="gym-caption">{t.stale(data ? dates.time(data.updated_at) : undefined)}</p>
      </> : <><div className="gym-occupancy__skeleton" aria-hidden="true" /><p role="status">{t.loading}</p></>}
      <ByHour ended={ended} athlete={athlete} />
    </section>
    {/* Horarios opens C-02 (#199). */}
    <div className="gym-shortcuts">
      <a href="/schedule"><Calendar aria-hidden="true" /><span>{t.schedules}</span></a>
      {/* C-03 (#200). */}
      <a href="/gym/notices"><Megaphone aria-hidden="true" /><span>{t.notices}</span></a>
      {/* C-04 (#349). */}
      <a href="/gym/information"><Info aria-hidden="true" /><span>{information}</span></a>
      {/* On a short screen the guide card below folds into this fourth shortcut (gym.css). */}
      <a className="gym-shortcuts__machines" href="/gym/machines"><img src={cableMachine} alt="" /><span>{machines}</span></a>
    </div>
    {/* The machine guide (#201): one card with the drawing, as in the team's design B (2026-12-11). */}
    {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label */}
    <a className="gym-guide" href="/gym/machines">
      <img src={cableMachine} alt="" width={96} height={112} />
      <span className="gym-guide__text">
        <span className="gym-guide__title">{t.guide}</span>
        <span className="gym-guide__lead">{t.guideLead}</span>
      </span>
    </a>
  </UserPage>
}


/** One hour of the chart: the usual value behind, and today's in front when the day shown is today. */
type Hour = { hour: number; usual?: number; today?: number }

/**
 * C-05 on Gimnasio itself, inside the occupancy card (team's design, 2026-12-12). One chip per weekday, Monday to Sunday
 * (2026-12-13), with "Hoy" over today's; a day the gym does not open says so in the chart's room. Every day shows its
 * usual people inside per hour; today's chip also shows today's in front, so a glance says whether now is quieter or busier than usual. On today's chip either one can be turned off. The busiest hour is marked; the hour now is orange.
 */
function ByHour({ ended, athlete }: { ended: (error: unknown) => boolean; athlete: boolean }) {
  const t = useMessages().gym
  const weekdays = useMessages().schedule.weekdays
  const dates = useDateFormat()
  const { data, problem, offline } = useUserStatistics(ended)
  const [chosen, setChosen] = useState<number | null>(null)
  // On today's chip either layer can be turned off, to read today alone or the usual day alone. One always stays on.
  const [showUsual, setShowUsual] = useState(true)
  const [showToday, setShowToday] = useState(true)

  // Offline the card above already says so, so nothing here repeats it.
  if (!data && offline) return null
  const heading = <h3 className="gym-hours__title" id="gym-hours-title"><span>{t.byHour}</span></h3>
  if (!data) {
    return <section className="gym-hours" aria-labelledby="gym-hours-title" aria-busy={!problem}>
      {heading}
      <div className="gym-hours__panel">{problem ? <p className="gym-hours__note">{t.failed}</p> : <div className="gym-hours__skeleton" aria-hidden="true" />}</div>
    </section>
  }

  const todayWeekday = isoWeekday(data.today.date)
  const usualDays = data.pattern.weeks < MIN_WEEKS ? [] : data.pattern.days.filter((day) => day.enough && day.hours.length > 0 && day.open !== false)
  // All seven days in a fixed order, whatever the schedule. Under 2 weeks there is no usual day yet, so today is all there is.
  const chips = data.pattern.weeks < MIN_WEEKS ? [todayWeekday] : [1, 2, 3, 4, 5, 6, 7]
  const weekday = chosen ?? todayWeekday
  const isToday = weekday === todayWeekday
  const usualDay = usualDays.find((day) => day.weekday === weekday)
  const usual = usualDay?.hours ?? []
  const patternDay = data.pattern.days.find((day) => day.weekday === weekday)
  // A day the gym does not open, or one an Administrator closed, shows the note instead of the chart.
  const closedToday = isToday && (data.today.closed || patternDay?.open === false)
  // One column for each usual hour of the day, filled or not; none on a day the gym does not open, so it shows the note.
  const columns = patternDay?.open === false ? [] : patternDay?.hours ?? []
  // With no usual day behind, today is all there is, so it always shows.
  const front = isToday && (showToday || usual.length === 0)
  const behind = !isToday || showUsual || !front
  // While the gym is closed there is no hour now (hour is null), so no bar is marked as now.
  const nowHour = data.today.hours.some(({ hour }) => hour === data.today.hour) ? data.today.hour ?? undefined : undefined

  // Today runs to closing time: later hours show only what is usual, so the next hours can be read ahead.
  const byHour = new Map<number, Hour>(columns.map(({ hour }) => [hour, { hour }]))
  for (const { hour, average } of usual) byHour.set(hour, { hour, usual: average })
  if (front) for (const { hour, inside } of data.today.hours) byHour.set(hour, { ...byHour.get(hour), hour, today: inside })
  const hours = [...byHour.values()].sort((x, y) => x.hour - y.hour)
  // Every day uses one scale up to the gym's limit, so days compare bar for bar; only a day that passes the limit goes up to its tallest bar.
  // The scale stays the same with the usual day off, so turning it off does not make today look busier.
  const top = Math.max(data.max, ...hours.flatMap((row) => [row.usual ?? 0, row.today ?? 0]))
  // The peak is today's busiest hour so far on today's chip, and the usual busiest hour on another day.
  const value = (row: Hour) => (front ? row.today : row.usual) ?? 0
  // A member cannot Check In in athletes-only hours (today's, or the weekly ones of another day), so none of them is their peak; the bars keep it.
  const athletesOnly = athlete ? [] : (isToday ? data.today.athletes_only : usualDay?.athletes_only) ?? []
  const peakValue = Math.max(0, ...hours.filter((row) => !athletesOnly.includes(row.hour)).map(value))
  const peak = peakValue > 0 ? hours.find((row) => !athletesOnly.includes(row.hour) && value(row) === peakValue) : undefined
  const level = (count: number) => t[occupancyLevel({ count, max: data.max, updated_at: '' })]
  // Dashed lines at round counts up to the chart's top: every 10 people, or every 5 when the top is under 20 (a small limit).
  const step = top < 20 ? 5 : 10
  const marks = Array.from({ length: Math.floor(top / step) }, (_, index) => (index + 1) * step)
  const height = (count?: number) => `${Math.max(3, top ? ((count ?? 0) / top) * 100 : 0)}%`
  const describe = (row: Hour) => row.today === undefined
    ? behind && row.usual !== undefined ? t.hourUsual(dates.hour(row.hour), level(row.usual ?? 0)) : dates.hour(row.hour)
    : t.hourToday(dates.hour(row.hour), level(row.today), row.usual === undefined || !behind ? undefined : level(row.usual))
  // The today layer is worth naming and switching only when it draws something: a bar with people, or the hour now.
  const todayDrawn = data.today.hours.some(({ hour, inside }) => inside > 0 || hour === nowHour)
  const dayName = (value: number) => weekdays[value % 7]
  // Turning a layer off when the other is already off turns the other back on, so the chart is never empty.
  const toggleToday = () => { if (front && !behind) setShowUsual(true); setShowToday(!front) }
  const toggleUsual = () => { if (behind && !front) setShowToday(true); setShowUsual(!behind) }

  return <section className="gym-hours" aria-labelledby="gym-hours-title">
    {heading}
    <div className="gym-hours__panel">
      {/* A single chip is today alone, with nothing to choose. */}
      {chips.length > 1 && <div className="gym-hours__days" role="group" aria-label={t.dayGroup}>
        {chips.map((item) => <button key={item} type="button" aria-pressed={weekday === item} onClick={() => setChosen(item)}
          className={item === todayWeekday ? 'is-today' : undefined}>
          {item === todayWeekday && <><span className="gym-hours__today">{t.today}</span>{' '}</>}
          {t.days[item - 1]}
        </button>)}
      </div>}
      {closedToday ? <p className="gym-hours__note gym-hours__note--room">{t.closedToday}</p>
        : hours.length === 0 ? <p className="gym-hours__note gym-hours__note--room">{isToday ? t.noHoursToday : t.closedDay}</p> : <>
          {peak && <p className="gym-hours__peak"><span className="gym-hours__peak-mark" aria-hidden="true" />{t.peak} <strong>{dates.hour(peak.hour)}</strong></p>}
          <figure className={front ? 'gym-hours__chart' : 'gym-hours__chart is-usual-only'}>
            {marks.length > 0 && <div className="gym-hours__grid" aria-hidden="true">
              {/* Each line stays behind the bars; its number sits in the column right of the bars. */}
              {marks.map((at) => <span key={at} style={{ bottom: `${(at / top) * 100}%` }}><span>{at}</span></span>)}
            </div>}
            <ol aria-label={front ? t.todayChart : t.dayChart(dayName(weekday))}>
              {hours.map((row) => <li key={row.hour} className={[isToday && row.hour === nowHour && 'is-now', row === peak && 'is-peak'].filter(Boolean).join(' ') || undefined}
                style={row === peak ? { '--peak': height(Math.max(behind ? row.usual ?? 0 : 0, row.today ?? 0)) } as CSSProperties : undefined}>
                {/* An hour with nobody stays an empty column. */}
                {behind && !!row.usual && <span className="gym-hours__usual" aria-hidden="true" style={{ height: height(row.usual) }} />}
                {(!!row.today || (front && row.hour === nowHour)) && <span className="gym-hours__bar" aria-hidden="true" style={{ height: height(row.today) }} />}
                <span className="visually-hidden">{describe(row)}</span>
              </li>)}
            </ol>
            <div className="gym-hours__axis" aria-hidden="true">
              <span>{dates.hour(hours[0].hour)}</span>
              {hours.length > 2 && <span>{dates.hour(hours[Math.floor((hours.length - 1) / 2)].hour)}</span>}
              {hours.length > 1 && <span>{dates.hour(hours[hours.length - 1].hour)}</span>}
            </div>
          </figure>
          <div className="gym-hours__key">
            {isToday && todayDrawn && (usual.length > 0
              ? <button type="button" className="gym-hours__toggle" aria-pressed={front} onClick={toggleToday}>
                <span className="gym-hours__swatch gym-hours__swatch--today" aria-hidden="true" />{t.today}
              </button>
              : <span><span className="gym-hours__swatch gym-hours__swatch--today" aria-hidden="true" />{t.today}</span>)}
            {usual.length > 0 && (isToday && todayDrawn
              ? <button type="button" className="gym-hours__toggle" aria-pressed={behind} onClick={toggleUsual}>
                <span className="gym-hours__swatch gym-hours__swatch--usual" aria-hidden="true" />{t.usual}
              </button>
              : <span><span className="gym-hours__swatch gym-hours__swatch--usual" aria-hidden="true" />{t.usual}</span>)}
            {isToday && front && nowHour !== undefined && <span><span className="gym-hours__swatch gym-hours__swatch--now" aria-hidden="true" />{t.now}</span>}
          </div>
        </>}
    </div>
  </section>
}
