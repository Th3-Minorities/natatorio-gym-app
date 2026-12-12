import { Fragment, useEffect, useId, useState } from 'react'
import { useDateFormat } from '../format/dateTime'
import { useLocale, useMessages } from '../i18n'
import { DatedSection } from '../schedule/ScheduleView'
import { slotText, weeklyMoment, type Schedule, type WeeklySlot } from '../schedule/useSchedule'
import '../schedule/schedule.css'

// C-02 on the phone (team, 2026-12-11): one card per weekday as a timeline, today first with the time now,
// grey with "Cerrado" when the gym is closed at that moment.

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

/** The weekday and minute of the day in Puerto Rico. */
function puertoRicoNow(now: Date) {
  const pr = new Date(now.toLocaleString('en-US', { timeZone: 'America/Puerto_Rico' }))
  return { weekday: pr.getDay(), minute: pr.getHours() * 60 + pr.getMinutes() }
}

export function ScheduleTimeline({ schedule }: { schedule: Schedule }) {
  const t = useMessages().schedule
  const today = useMessages().dates.today
  const locale = useLocale()
  const format = useDateFormat()
  const weeklyId = useId()
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const { weekday, minute } = puertoRicoNow(now)
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => (weekday + i) % 7)
    .map((day) => ({ day, parts: segments(schedule.weekly.filter((s) => s.weekday === day)) }))
    .filter((d) => d.parts.length > 0)

  return (
    <div className="schedule">
      <section aria-labelledby={weeklyId}>
        <h2 className="visually-hidden" id={weeklyId}>{t.weeklyTitle}</h2>
        {days.length === 0 ? <p className="schedule-empty">{t.emptyText}</p> : (
          <ul className="schedule-list">
            {days.map(({ day, parts }) => {
              const isToday = day === weekday
              const nowAt = isToday ? parts.findIndex((p) => minutes(p.start) > minute) : -2
              // Closed now: before the first piece, after the last, or in a gap between two.
              const closed = !parts.some((p) => minutes(p.start) <= minute && minute < minutes(p.end))
              const nowMark = <li className={`timeline-now${closed ? ' timeline-now--closed' : ''}`}><span className="timeline-now__dot" aria-hidden="true" />{(closed ? t.nowClosed : t.now)(format.shortTime(now))}<span className="timeline-now__line" aria-hidden="true" /></li>
              return (
                <li key={day} className="timeline-day">
                  <h3 className="timeline-day__name">{t.weekdays[day]}{isToday && <span className="timeline-day__today">{today}</span>}</h3>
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
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <DatedSection schedule={schedule} />
    </div>
  )
}
