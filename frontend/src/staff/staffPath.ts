import { useCallback, useEffect, useState } from 'react'

/**
 * The staff dashboard lives at /staff (team decision on E-124's open path name, 2026-11-06), on the same
 * name as the app and with no link from the User sign-in.
 */
export const STAFF_PATH = '/staff'

/** A-15, the Administrator's staff accounts screen (#84). The proxy serves the app for it, so it opens directly. */
export const STAFF_TEAM_PATH = '/staff/equipo'

/** S-03, find a person and the assisted Check In (#26). */
export const STAFF_FIND_PATH = '/staff/buscar'

/** S-02 for one visit (#26): /staff/sesiones/11. */
export const STAFF_SESSIONS_PATH = '/staff/sesiones'

export function staffSessionPath(id: number): string {
  return `${STAFF_SESSIONS_PATH}/${id}`
}

/** The visit id in an S-02 address, or null. */
export function sessionIdIn(pathname: string): number | null {
  const match = /^\/staff\/sesiones\/(\d{1,18})$/.exec(pathname)
  return match ? Number(match[1]) : null
}

/** A-04, the Administrator's academic terms screen (#21). */
export const STAFF_TERMS_PATH = '/staff/terminos'

/** A-05, the Administrator's athlete roster (#21). */
export const STAFF_ROSTER_PATH = '/staff/atletas'

/** A-08, the Administrator's User accounts screen (#27). */
export const STAFF_ACCOUNTS_PATH = '/staff/cuentas'

/** A-16, the Administrator's backups screen (#86). */
export const STAFF_BACKUPS_PATH = '/staff/respaldos'

/** A-07, the Administrator's store sync screen (#25). */
export const STAFF_STORE_SYNC_PATH = '/staff/tienda'

/** A-17, the manual entries from the paper log, for Staff and Administrators (#87, E-218). */
export const STAFF_MANUAL_PATH = '/staff/entradas-manuales'

/** C-05, the dashboard entry for utilization analytics (#29). */
export const STAFF_STATISTICS_PATH = '/staff/estadisticas'

/** A-13, the Administrator's audit log (#69). */
export const STAFF_AUDIT_PATH = '/staff/auditoria'

/** C-02 Schedules for both roles, with the A-10 editor for Administrators (#199). */
export const STAFF_SCHEDULE_PATH = '/staff/horarios'

/** C-03 notices for Staff, and A-11, the notices editor, for Administrators (#200). */
export const STAFF_NOTICES_PATH = '/staff/avisos'

/** C-04 facility information for Staff, and A-12, its editor with the contact and store link, for Administrators (#200). */
export const STAFF_INFORMATION_PATH = '/staff/informacion'

/** The machine guide for both roles, with the Administrator's edit mode (#201). */
export const STAFF_MACHINES_PATH = '/staff/maquinas'

/** A-09, release a claimed Authorization Number (#27). Not a menu item: it opens from A-08. */
export const STAFF_RELEASE_PATH = '/staff/cuentas/liberar'

/**
 * The number "Liberar número" on A-08 hands to A-09, kept in the history entry and not in the address: an address
 * reaches the access logs and the browser history. A-09 reads it once and searches.
 */
export function releaseState(number: string): { releaseNumber: string } {
  return { releaseNumber: number }
}

/** The number A-09 was opened with, or an empty string. */
export function releaseNumberFromHistory(): string {
  const state: unknown = window.history.state
  const number = typeof state === 'object' && state !== null && 'releaseNumber' in state ? state.releaseNumber : null
  return typeof number === 'string' ? number.trim().slice(0, 20) : ''
}

/** S-05, the read-only athlete roster for Staff and Administrators (#26). */
export const STAFF_ROSTER_VIEW_PATH = '/staff/roster'

/**
 * The student number "Check in" on S-05 hands to S-03, kept in the history entry and not in the address: an address
 * reaches the access logs and the browser history. S-03 reads it once and searches.
 */
export function findState(studentNumber: string): { findNumber: string } {
  return { findNumber: studentNumber }
}

/** The student number S-03 was opened with, or an empty string. */
export function findNumberFromHistory(): string {
  const state: unknown = window.history.state
  const number = typeof state === 'object' && state !== null && 'findNumber' in state ? state.findNumber : null
  return typeof number === 'string' ? number.trim().slice(0, 255) : ''
}

/** The N-11 pages for a forgotten password and the email links (#84). The emails link to the last two. */
export const STAFF_FORGOT_PATH = '/staff/recuperar'
export const STAFF_INVITE_PATH = '/staff/invitacion'
export const STAFF_RESET_PATH = '/staff/restablecer'

export function isStaffPath(pathname: string): boolean {
  return pathname === STAFF_PATH || pathname.startsWith(`${STAFF_PATH}/`)
}

/** Changes the page. replace swaps the current history entry, so Back does not reopen an email link. */
export type Navigate = (path: string, options?: { replace?: boolean; state?: unknown }) => void

/** The address bar's path, and a way to change it without reloading. The browser's back button works too. */
export function useStaffPath(): [string, Navigate] {
  const [path, setPath] = useState(() => window.location.pathname)

  useEffect(() => {
    const changed = () => setPath(window.location.pathname)
    window.addEventListener('popstate', changed)
    return () => window.removeEventListener('popstate', changed)
  }, [])

  const navigate = useCallback<Navigate>((next, options) => {
    const current = window.location.pathname + window.location.search
    if (options?.replace) window.history.replaceState(options.state ?? null, '', next)
    else if (next !== current) window.history.pushState(options?.state ?? null, '', next)
    setPath(new URL(next, window.location.origin).pathname)
  }, [])

  return [path, navigate]
}
