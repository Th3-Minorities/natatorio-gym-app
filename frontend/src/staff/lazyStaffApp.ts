import { lazy } from 'react'

// Its own file in the build, so phones never load or run the desktop dashboard (E-171). The service worker still
// precaches it with the rest of the build.
export const StaffApp = lazy(() => import('./StaffApp').then((module) => ({ default: module.StaffApp })))
