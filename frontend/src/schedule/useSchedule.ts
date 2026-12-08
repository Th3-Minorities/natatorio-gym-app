import { useEffect, useState } from 'react'
import { ApiError, apiRequest } from '../api/client'
import type { Locale } from '../i18n'
import { useConnection } from '../user/useConnection'

// C-02 Schedules, for Users on Gimnasio and for Staff and Administrators on the dashboard (REQ-F-55, #199).

export type SlotType = 'regular_hours' | 'special_hours' | 'closure' | 'athletes_only'

export type WeeklySlot = {
  id: number
  type: 'regular_hours' | 'athletes_only'
  /** 0 is Sunday, as in JavaScript and Carbon. */
  weekday: number
  start_time: string
  end_time: string
  text_es: string | null
  text_en: string | null
}

export type DatedSlot = {
  id: number
  type: SlotType
  starts_at: string
  ends_at: string
  text_es: string | null
  text_en: string | null
}

export type Schedule = {
  state: 'open' | 'athletes_only' | 'closed'
  updated_at: string
  weekly: WeeklySlot[]
  dated: DatedSlot[]
}

/** Monday first, Sunday last, as people read a week. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

/** The text in the reader's language; with no English, the Spanish text shows (REQ-F-58). */
export function slotText(slot: { text_es: string | null; text_en: string | null }, locale: Locale): string | null {
  return (locale === 'en' && slot.text_en) || slot.text_es
}

/** A weekly time ("06:00") as a moment in Puerto Rico, which has no daylight saving time, for the time formats. */
export function weeklyMoment(time: string): string {
  return `2026-01-05T${time}:00-04:00`
}

/**
 * Loads the schedule from path, again when the connection comes back. A schedule changes rarely, so there is no
 * polling. ended says whether an error ended the sign-in; that screen then leaves, so the error is not shown here.
 */
export function useSchedule(path: string, ended: (error: unknown) => boolean) {
  const online = useConnection()
  const [data, setData] = useState<Schedule | null>(null)
  const [problem, setProblem] = useState<'offline' | 'error' | null>(null)
  const [asked, setAsked] = useState(0)

  useEffect(() => {
    if (!online) return
    let current = true
    apiRequest<Schedule>(path).then(
      (next) => {
        if (!current) return
        setData(next)
        setProblem(null)
      },
      (error: unknown) => {
        if (!current || ended(error)) return
        setProblem(error instanceof ApiError && error.code === 'offline' ? 'offline' : 'error')
      },
    )
    return () => {
      current = false
    }
  }, [online, ended, path, asked])

  return {
    data,
    problem,
    online,
    offline: !online || problem === 'offline',
    refresh: () => {
      setProblem(null)
      setAsked((n) => n + 1)
    },
  }
}
