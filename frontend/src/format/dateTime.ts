import { messages, useLocale, type Locale } from '../i18n'

// REQ-NF-38 (E-152): dates and times in the short form of each language, as in the Figma wireframes.
// Spanish "5 nov 2026, 8:30 a. m.", English "Nov 5, 2026, 8:30 AM"; a time from today shows "Hoy" or "Today".
// REQ-NF-37: always in Puerto Rico time, whatever the device's time zone.

const TIME_ZONE = 'America/Puerto_Rico'

// Puerto Rico regional formats, which give exactly the forms drawn in Figma.
const INTL_LOCALE: Record<Locale, string> = { es: 'es-PR', en: 'en-US' }

type DateInput = string | Date

function toDate(value: DateInput): Date {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    value = `${value}T12:00:00-04:00`
  }
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Not a date: ${String(value)}`)
  }
  return date
}

/** Some browsers put a narrow no-break space before AM/PM; plain spaces look the same everywhere. */
function plainSpaces(text: string): string {
  return text.replace(/[  ]/g, ' ')
}

function format(value: DateInput, locale: Locale, options: Intl.DateTimeFormatOptions): string {
  return plainSpaces(new Intl.DateTimeFormat(INTL_LOCALE[locale], { ...options, timeZone: TIME_ZONE }).format(toDate(value)))
}

/** The calendar day in Puerto Rico, to compare days (2026-11-05). */
function puertoRicoDay(value: DateInput): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(toDate(value))
}

/** "5 nov 2026" or "Nov 5, 2026". */
export function formatDate(value: DateInput, locale: Locale): string {
  return format(value, locale, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** "05 nov" or "Nov 05", as A-13's table draws it (Figma 115:2088). */
export function formatDayMonth(value: DateInput, locale: Locale): string {
  // es-PR writes "05-nov"; the parts give the drawn "05 nov".
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { day: '2-digit', month: 'short', timeZone: TIME_ZONE })
    .formatToParts(toDate(value))
    .filter((part) => part.type === 'day' || part.type === 'month')
    .map((part) => part.value)
    .join(' ')
}

/** "9:28 a. m." or "9:28 AM". */
export function formatTime(value: DateInput, locale: Locale, seconds = false): string {
  return format(value, locale, { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hour12: true })
}

/** The hour of the day in Puerto Rico, 0 to 23, as "7 a. m." or "7 AM" (C-05, E-208). */
export function formatHour(hour: number, locale: Locale): string {
  return format(`2026-01-05T${String(hour % 24).padStart(2, '0')}:00:00-04:00`, locale, { hour: 'numeric', hour12: true })
}

/** Spanish "a. m." and "p. m." as "AM" and "PM", as in English (team, 2026-12-11), for the schedule times. */
function upperPeriod(text: string): string {
  return text.replace(/a\. m\./, 'AM').replace(/p\. m\./, 'PM')
}

/** A time without ":00" on the hour: "1:30 PM", "2 PM". For the "now" mark on C-02. */
export function formatShortTime(value: DateInput, locale: Locale): string {
  return upperPeriod(formatTime(value, locale)).replace(/:00(?= )/, '')
}

/** "2 PM - 4 PM", "5:30 PM - 7 PM" or "6 AM - 10 PM" in both languages: no ":00" on the hour, AM or PM on both ends (team, 2026-12-11). */
export function formatTimeRange(start: DateInput, end: DateInput, locale: Locale): string {
  return `${formatShortTime(start, locale)} - ${formatShortTime(end, locale)}`
}

/** "5 nov 2026 – 11 nov 2026", or one date when both ends are the same day. Intl's own range writes "5 – 11 de nov de 2026" in es-PR, not the short form. */
export function formatDateRange(start: DateInput, end: DateInput, locale: Locale): string {
  const [from, to] = [formatDate(start, locale), formatDate(end, locale)]
  return from === to ? from : `${from} – ${to}`
}

/** "12,345.25" in both languages, the Puerto Rico form. */
export function formatNumber(value: number, locale: Locale, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], { maximumFractionDigits }).format(value)
}

/** "Hoy" or "Today" for a time from today in Puerto Rico, otherwise the short date. */
export function formatDay(value: DateInput, locale: Locale, now: Date = new Date()): string {
  return puertoRicoDay(value) === puertoRicoDay(now) ? messages[locale].dates.today : formatDate(value, locale)
}

/** "5 nov 2026, 8:30 a. m.", or "Hoy, 10:42 a. m." for a time from today in Puerto Rico. */
export function formatDateTime(value: DateInput, locale: Locale, now: Date = new Date()): string {
  return `${formatDay(value, locale, now)}, ${formatTime(value, locale)}`
}

/** The three formats in the account language, for screens. */
export function useDateFormat() {
  const locale = useLocale()
  return {
    date: (value: DateInput) => formatDate(value, locale),
    dayMonth: (value: DateInput) => formatDayMonth(value, locale),
    time: (value: DateInput, seconds = false) => formatTime(value, locale, seconds),
    hour: (hour: number) => formatHour(hour, locale),
    dateTime: (value: DateInput, now?: Date) => formatDateTime(value, locale, now),
    day: (value: DateInput, now?: Date) => formatDay(value, locale, now),
    timeRange: (start: DateInput, end: DateInput) => formatTimeRange(start, end, locale),
    shortTime: (value: DateInput) => formatShortTime(value, locale),
    dateRange: (start: DateInput, end: DateInput) => formatDateRange(start, end, locale),
    number: (value: number) => formatNumber(value, locale),
    /** A time that ends a sentence: "2:04 a. m", so the sentence's own period does not make "a. m..". */
    timeBeforePeriod: (value: DateInput) => formatTime(value, locale).replace(/\.$/, ''),
  }
}
