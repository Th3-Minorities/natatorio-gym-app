import { useId } from 'react'
import { Button } from '../components'
import { useDateFormat } from '../format/dateTime'
import { useLocale, useMessages } from '../i18n'
import { slotText, weeklyMoment, WEEK_ORDER, type DatedSlot, type Schedule, type WeeklySlot } from './useSchedule'
import './schedule.css'

export type Slot = WeeklySlot | DatedSlot

/** Edit and delete on each slot, for the Administrator's editor (A-10). Without it the view only reads (C-02). */
export type SlotActions = { onEdit: (slot: Slot) => void; onDelete: (slot: Slot) => void; disabled?: boolean }

/** The schedule as two lists: the weekly hours by day, and the dated changes that are not over yet. */
export function ScheduleView({ schedule, actions }: { schedule: Schedule; actions?: SlotActions }) {
  const t = useMessages().schedule
  const locale = useLocale()
  const format = useDateFormat()
  const weeklyId = useId()

  const weekly = [...schedule.weekly].sort((a, b) => WEEK_ORDER.indexOf(a.weekday) - WEEK_ORDER.indexOf(b.weekday) || a.start_time.localeCompare(b.start_time))

  return (
    <div className="schedule">
      <p className={`schedule-state schedule-state--${schedule.state}`}>{t.state[schedule.state]}</p>

      <section aria-labelledby={weeklyId}>
        <h2 className="schedule-title" id={weeklyId}>{t.weeklyTitle}</h2>
        {weekly.length === 0 ? <p className="schedule-empty">{t.emptyText}</p> : (
          <ul className="schedule-list">
            {weekly.map((slot) => (
              <li key={slot.id} className={`schedule-item schedule-item--${slot.type}`}>
                <div className="schedule-item__main">
                  <span className="schedule-item__day">{t.weekdays[slot.weekday]}</span>
                  <span>{format.timeRange(weeklyMoment(slot.start_time), weeklyMoment(slot.end_time))}</span>
                  {slot.type !== 'regular_hours' && <span className="schedule-item__type">{t.types[slot.type]}</span>}
                  {slotText(slot, locale) && <span className="schedule-item__text">{slotText(slot, locale)}</span>}
                </div>
                {actions && <SlotButtons slot={slot} label={`${t.weekdays[slot.weekday]}, ${t.types[slot.type]}`} actions={actions} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <DatedSection schedule={schedule} actions={actions} />
    </div>
  )
}

/** The dated changes that are not over yet, shared by C-02's phone timeline and the editor. */
export function DatedSection({ schedule, actions }: { schedule: Schedule; actions?: SlotActions }) {
  const t = useMessages().schedule
  const locale = useLocale()
  const format = useDateFormat()
  const datedId = useId()
  const sameDay = (slot: DatedSlot) => format.date(slot.starts_at) === format.date(slot.ends_at)
  const when = (slot: DatedSlot) => sameDay(slot)
    ? `${format.date(slot.starts_at)}, ${format.timeRange(slot.starts_at, slot.ends_at)}`
    : t.range(`${format.date(slot.starts_at)}, ${format.time(slot.starts_at)}`, `${format.date(slot.ends_at)}, ${format.time(slot.ends_at)}`)

  return (
    <section aria-labelledby={datedId}>
      <h2 className="schedule-title" id={datedId}>{t.datedTitle}</h2>
      {schedule.dated.length === 0 ? <p className="schedule-empty">{t.noDated}</p> : (
        <ul className="schedule-list">
          {schedule.dated.map((slot) => (
            <li key={slot.id} className={`schedule-item schedule-item--${slot.type}`}>
              <div className="schedule-item__main">
                <span className="schedule-item__day">{t.types[slot.type]}</span>
                <span>{when(slot)}</span>
                {slotText(slot, locale) && <span className="schedule-item__text">{slotText(slot, locale)}</span>}
              </div>
              {actions && <SlotButtons slot={slot} label={`${t.types[slot.type]}, ${format.date(slot.starts_at)}`} actions={actions} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function SlotButtons({ slot, label, actions }: { slot: Slot; label: string; actions: SlotActions }) {
  const t = useMessages().schedule
  return (
    <div className="schedule-item__actions">
      {/* The visible text comes first in the name; the rest tells the rows apart (WCAG 2.5.3). */}
      <Button variant="link" aria-label={`${t.edit}, ${label}`} aria-disabled={actions.disabled || undefined} onClick={() => actions.onEdit(slot)}>
        {t.edit}
      </Button>
      <Button variant="link" aria-label={`${t.delete}, ${label}`} aria-disabled={actions.disabled || undefined} onClick={() => actions.onDelete(slot)}>
        {t.delete}
      </Button>
    </div>
  )
}
