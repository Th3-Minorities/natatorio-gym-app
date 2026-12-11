import { lazy } from 'react'

// Its own file in the build, so phones never download the desktop dashboard (E-171).
export const StaffApp = lazy(() => import('./StaffApp').then((module) => ({ default: module.StaffApp })))
