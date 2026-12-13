import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { ApiError, apiRequest } from '../api/client'
import type { Locale } from '../i18n'
import { useConnection } from '../user/useConnection'

// What the gym tells its members (#200): the notices (C-03) and the facility information (C-04), read by every
// signed-in role. The texts are plain text: the screens show them as text, never as HTML.

export type Notice = {
  id: number
  text_es: string
  text_en: string | null
  /** The first and last day it shows, as YYYY-MM-DD; no last day means it stays until it is deleted. */
  shown_from: string
  shown_until: string | null
}

export type ManagedNotice = Notice & { status: 'current' | 'upcoming' | 'past' }

/** An information topic the Administrator wrote (#349); a topic from before #349 may have no text yet. */
export type Topic = { id: number; title_es: string; title_en: string | null; text_es: string | null; text_en: string | null }
export type FacilityInformation = { topics: Topic[]; contact_number: string; contact_email: string | null }
export type GymSettings = { contact_number: string; store_url: string | null; contact_email: string | null }

/** The topic's title in the person's language, falling back to Spanish like the texts (REQ-F-58). */
export function titleFor(locale: Locale, topic: { title_es: string; title_en: string | null }): string {
  return locale === 'en' && topic.title_en ? topic.title_en : topic.title_es
}

/** The English text when the person reads in English and there is one; otherwise the Spanish one (REQ-F-58). */
export function textFor(locale: Locale, item: { text_es: string | null; text_en: string | null }): string | null {
  return locale === 'en' && item.text_en ? item.text_en : item.text_es
}

export type ContentLoad<T> = {
  /** What the screen last loaded; it stays on screen without a connection, marked as not current. */
  data: T | null
  status: 'loading' | 'ready' | 'error' | 'offline'
  /** When the data on screen was loaded. */
  loadedAt: Date | null
  /** True when the data on screen may be old: no connection now, or the last reload failed. */
  stale: boolean
  online: boolean
  retry: () => void
}

/**
 * Loads one content route, again when the connection comes back, and keeps what it had when a reload fails.
 * report passes each error on, so an ended sign-in goes back to its sign-in screen.
 */
export function useContent<T>(path: string, report: (error: unknown) => void, reload = 0): ContentLoad<T> {
  const online = useConnection()
  const [data, setData] = useState<T | null>(null)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)
  const [status, setStatus] = useState<ContentLoad<T>['status']>('loading')
  const [attempt, setAttempt] = useState(0)
  const onError = useEffectEvent(report)

  useEffect(() => {
    if (!online) return
    let current = true
    apiRequest<T>(path).then(
      (body) => {
        if (!current) return
        setData(body)
        setLoadedAt(new Date())
        setStatus('ready')
      },
      (error: unknown) => {
        if (!current) return
        onError(error)
        setStatus(error instanceof ApiError && error.code === 'offline' ? 'offline' : 'error')
      },
    )
    return () => {
      current = false
    }
  }, [path, online, attempt, reload])

  const retry = useCallback(() => {
    setStatus('loading')
    setAttempt((n) => n + 1)
  }, [])

  const shownStatus = !online && data === null ? 'offline' : status
  return { data, status: shownStatus, loadedAt, stale: data !== null && (!online || status === 'error' || status === 'offline'), online, retry }
}
