import { useEffect, useState } from 'react'
import { ApiError, apiRequest } from '../api/client'
import { useConnection } from './useConnection'

// The data of C-05 for Users (E-208, #29), shown by hour on Gimnasio.

export type Stats = {
  max: number
  updated_at: string
  /** closed: the Administrator closed the gym today in Horarios. hour: the hour now, 0 to 23, or null while the gym is
   * closed. inside: people inside in that hour, measured like the pattern's average. athletes_only: the hours today when
   * only athletes may Check In. */
  today: { date: string; hour: number | null; closed: boolean; hours: { hour: number; inside: number }[]; athletes_only?: number[] }
  /** weekday: 1 is Monday, 7 is Sunday. open: the gym opens that weekday in the weekly hours. enough: at least 2 open
   * dates of that day in the window. athletes_only: the hours that day when only athletes may Check In, every week.
   * hours: one per usual hour of that day, even when it is not enough. */
  pattern: { weeks: number; days: { weekday: number; open?: boolean; enough: boolean; athletes_only?: number[]; hours: { hour: number; average: number }[] }[] }
}

/** Below 2 whole weeks the averages say little, so the pattern is not shown (E-208). */
export const MIN_WEEKS = 2

/** Today keeps moving, so Gimnasio asks again every minute while it is open and online. */
const REFRESH_MS = 60_000

export function useUserStatistics(ended: (error: unknown) => boolean) {
  const online = useConnection()
  const [data, setData] = useState<Stats | null>(null)
  const [problem, setProblem] = useState<'offline' | 'error' | null>(null)
  const [asked, setAsked] = useState(0)

  useEffect(() => {
    if (!online) return
    let current = true
    apiRequest<Stats>('/user/statistics').then(
      (next) => {
        if (!current) return
        // A wrong answer shows as a failure instead of breaking the screen around it.
        if (!next?.today || !next?.pattern) {
          setProblem('error')
          return
        }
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
  }, [online, ended, asked])

  useEffect(() => {
    if (!online) return
    const timer = window.setInterval(() => setAsked((n) => n + 1), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [online])

  return {
    data, problem, online,
    offline: !online || problem === 'offline',
    refresh: () => {
      setProblem(null)
      setAsked((n) => n + 1)
    },
  }
}

/** The ISO weekday (1 Monday to 7 Sunday) of a Puerto Rico date. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00-04:00`).getUTCDay()
  return day === 0 ? 7 : day
}

