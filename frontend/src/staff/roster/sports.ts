import { useEffect, useEffectEvent, useState } from 'react'
import { apiRequest } from '../../api/client'

// The list of sports the roster uses (#346). Staff and Administrators read it; only Administrators change it.

export type Sport = {
  id: number
  name: string
  preset: boolean
  active_count: number
  /** Active athletes who have only this sport: removing it leaves them with none. */
  only_count: number
}

export type SportList = { sports: Sport[]; no_sport_count: number }

export type SportsLoad = { status: 'loading' } | { status: 'error' } | { status: 'ready'; list: SportList }

/** An athlete's sports in one line, "Judo, Natación", or the given text when there are none. */
export function joinSports(sports: string[] | undefined, none = ''): string {
  return sports?.join(', ') || none
}

/** Loads GET /staff/sports. reload() keeps the list on screen until the new one comes; retry() shows loading again. */
export function useSports(onError: (error: unknown) => void) {
  const [load, setLoad] = useState<SportsLoad>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const report = useEffectEvent(onError)

  useEffect(() => {
    let current = true
    apiRequest<SportList>('/staff/sports').then(
      (list) => {
        if (current) setLoad({ status: 'ready', list })
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        setLoad({ status: 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  return {
    load,
    reload: () => setAttempt((n) => n + 1),
    retry: () => {
      setLoad({ status: 'loading' })
      setAttempt((n) => n + 1)
    },
  }
}

/** The sport filter's value: every sport, athletes with none, or one sport by name. */
export type SportFilter = { kind: 'all' } | { kind: 'none' } | { kind: 'sport'; name: string }

export const ALL_SPORTS: SportFilter = { kind: 'all' }

/** What the roster search sends for the filter. */
export function sportBody(filter: SportFilter): { sport?: string; no_sport?: true } {
  if (filter.kind === 'none') return { no_sport: true }
  if (filter.kind === 'sport') return { sport: filter.name }
  return {}
}
