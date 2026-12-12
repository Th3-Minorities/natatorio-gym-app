import { Fragment, useEffect, useId, useState } from 'react'
import { useDateFormat } from '../format/dateTime'
import { useLocale, useMessages } from '../i18n'
import { DatedSection } from '../schedule/ScheduleView'
import { slotText, weeklyMoment, WEEK_ORDER, type Schedule, type WeeklySlot } from '../schedule/useSchedule'
import '../schedule/schedule.css'

// C-02 on the phone (team, 2026-12-11): one day at a time, picked with a button per weekday that has hours,
// as a timeline with the time now on today.

type Segment = { start: string; end: string; slot: WeeklySlot; first: boolean }

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const clock = (total: number) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`

/** A day's slots as back-to-back pieces: athletes-only wins where it sits inside the regular hours. */
function segments(slots: WeeklySlot[]): Segment[] {
  const points = [...new Set(slots.flatMap((s) => [minutes(s.start_time), minutes(s.end_time)]))].sort((a, b) => a - b)
  const result: Segment[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i], points[i + 1]]
    const covering = slots.filter((s) => minutes(s.start_time) <= from && minutes(s.end_time) >= to)
    const slot = covering.find((s) => s.type === 'athletes_only') ?? covering[0]
    if (!slot) continue
    const last = result.at(-1)
    if (last && last.slot === slot && last.end === clock(from)) last.end = clock(to)
    else result.push({ start: clock(from), end: clock(to), slot, first: !result.some((s) => s.slot === slot) })
  }
  return result
}

const PR_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Puerto_Rico', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The weekday, calendar day and minute of the day in Puerto Rico. */
function puertoRicoNow(now: Date) {
  const part = Object.fromEntries(PR_PARTS.formatToParts(now).map((p) => [p.type, p.value]))
  return { weekday: WEEKDAYS.indexOf(part.weekday), day: `${part.year}-${part.month}-${part.day}`, minute: Number(part.hour) * 60 + Number(part.minute) }
}

/**
 * Whether the gym is closed at now, as the server's GymSchedule::status decides it: a closure, or no regular hours,
 * special hours or athletes-only period, closes it; special hours replace that day's regular hours. Worked out here
 * every minute from the weekly and dated slots, since the screen loads the schedule (and its state) only once.
 */
function closedAt(schedule: Schedule, now: Date): boolean {
  const today = puertoRicoNow(now)
  const special = schedule.dated.some((s) => s.type === 'special_hours' && puertoRicoNow(new Date(s.starts_at)).day === today.day)
  const periods = [
    ...schedule.weekly
      .filter((s) => s.weekday === today.weekday && !(special && s.type === 'regular_hours'))
      .map((s) => ({ type: s.type as string, starts_at: `${today.day}T${s.start_time}:00-04:00`, ends_at: `${today.day}T${s.end_time}:00-04:00` })),
    ...schedule.dated,
  ]
  const covering = (...types: string[]) => periods.some((p) => types.includes(p.type) && Date.parse(p.starts_at) <= now.getTime() && now.getTime() < Date.parse(p.ends_at))
  return covering('closure') || !covering('athletes_only', 'regular_hours', 'special_hours')
}

export function ScheduleTimeline({ schedule }: { schedule: Schedule }) {
  const t = useMessages().schedule
  const today = useMessages().dates.today
  const { weekdays: shortDays, dayGroup } = useMessages().userStatistics
  const weeklyId = useId()
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const { weekday, minute } = puertoRicoNow(now)
  const days = WEEK_ORDER
    .map((day) => ({ day, parts: segments(schedule.weekly.filter((s) => s.weekday === day)) }))
    .filter((d) => d.parts.length > 0)
  // Today when it has hours, otherwise the next day that has them.
  const first = [0, 1, 2, 3, 4, 5, 6].map((i) => (weekday + i) % 7).find((day) => days.some((d) => d.day === day))
  const [picked, setPicked] = useState<number | undefined>(undefined)
  const shown = days.find((d) => d.day === picked) ?? days.find((d) => d.day === first)

  return (
    <div className="schedule">
      <section aria-labelledby={weeklyId}>
        <h2 className="visually-hidden" id={weeklyId}>{t.weeklyTitle}</h2>
        {!shown ? <p className="schedule-empty">{t.emptyText}</p> : <>
          <div className="timeline-days" role="group" aria-label={dayGroup}>
            {days.map(({ day }) => (
              <button key={day} type="button" aria-pressed={day === shown.day} onClick={() => setPicked(day)}>
                <small>{day === weekday ? today : ''}</small>{' '}
                <span aria-hidden="true">{shortDays[WEEK_ORDER.indexOf(day)]}</span>
                <span className="visually-hidden">{t.weekdays[day]}</span>
              </button>
            ))}
          </div>
          <TimelineDay day={shown.day} parts={shown.parts} now={shown.day === weekday ? { time: now, minute, closed: closedAt(schedule, now) } : null} />
        </>}
      </section>

      <DatedSection schedule={schedule} />
    </div>
  )
}

/** One day's card; with now, the time now sits above the piece it falls in, or grey with "Cerrado" when the gym is closed. */
function TimelineDay({ day, parts, now }: { day: number; parts: Segment[]; now: { time: Date; minute: number; closed: boolean } | null }) {
  const t = useMessages().schedule
  const locale = useLocale()
  const format = useDateFormat()
  // The time sits right above the piece it falls in, or where it falls between pieces. Open or closed comes from the
  // whole schedule (closures and special hours included), not from the pieces.
  const inside = now ? parts.findIndex((p) => minutes(p.start) <= now.minute && now.minute < minutes(p.end)) : -1
  const nowAt = !now ? -2 : inside !== -1 ? inside : parts.findIndex((p) => minutes(p.start) > now.minute)
  const nowMark = now && <li className={`timeline-now${now.closed ? ' timeline-now--closed' : ''}`}><span className="timeline-now__dot" aria-hidden="true" />{(now.closed ? t.nowClosed : t.now)(format.time(now.time))}<span className="timeline-now__line" aria-hidden="true" /></li>

  return (
    <div className="timeline-day">
      <h3 className="timeline-day__name">{t.weekdays[day]}</h3>
      <ul className="timeline">
        {parts.map((part, i) => (
          <Fragment key={part.start}>
            {nowAt === i && nowMark}
            <li className={`timeline-item timeline-item--${part.slot.type}`}>
              <span className="timeline-item__time">{format.timeRange(weeklyMoment(part.start), weeklyMoment(part.end))}</span>
              {part.slot.type === 'athletes_only' && <span className="timeline-item__type">{t.types.athletes_only}</span>}
              {part.first && slotText(part.slot, locale) && <span className="timeline-item__text">{slotText(part.slot, locale)}</span>}
            </li>
          </Fragment>
        ))}
        {nowAt === -1 && nowMark}
      </ul>
    </div>
  )
}
