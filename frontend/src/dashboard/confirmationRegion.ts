import { createContext } from 'react'

/** The dashboard's confirmation spot (DashboardShell): a live region that is on the page before any text goes in. */
export const ConfirmationRegion = createContext<HTMLElement | null>(null)
