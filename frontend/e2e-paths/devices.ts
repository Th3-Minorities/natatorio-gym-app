import { test } from '@playwright/test'

// Device guards for every path test. The desktop (Chrome) and android projects run every row. The other
// projects pick up only the rows tagged @main (playwright.paths.config.ts), so Edge, Firefox and Safari
// count as desktop only for those rows.

const MAIN_ONLY_DESKTOPS = ['desktop-edge', 'desktop-firefox', 'desktop-webkit']
const PHONES: Record<string, string> = { android: 'A', iphone: 'I' }

/** D desktop, A Android, I iPhone, or '' when this project does not run the row. */
export function deviceOf(): string {
  const { project, tags } = test.info()
  if (project.name === 'desktop') return 'D'
  if (MAIN_ONLY_DESKTOPS.includes(project.name)) return tags.includes('@main') ? 'D' : ''
  return PHONES[project.name] ?? ''
}

/** Limits a row to the devices listed (D desktop, A Android, I iPhone). */
export function only(devices: string) {
  const device = deviceOf()
  test.skip(device === '' || !devices.includes(device), `this path runs on ${devices}`)
}

/** The front desk dashboard is desktop only (E-171). */
export function onlyDesktop(reason = 'the front desk dashboard is desktop only (E-171)') {
  test.skip(deviceOf() !== 'D', reason)
}

/** Rows that start on the desktop and open their own phone. Firefox cannot act as a phone (no isMobile). */
export function onlyDesktopWithPhone() {
  onlyDesktop('these rows start on the desktop and open their own phone')
  test.skip(test.info().project.name === 'desktop-firefox', 'Firefox cannot act as a phone, so it cannot open the second device')
}
