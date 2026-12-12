import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '../i18n'
import { formatDate, formatDateRange, formatDateTime, formatDayMonth, formatHour, formatNumber, formatShortTime, formatTime, formatTimeRange, useDateFormat } from './dateTime'

// REQ-NF-38 (E-152): the short form of each language, as in the Figma wireframes.
// REQ-NF-37: in Puerto Rico time. The API sends UTC (docs/design/api-conventions.md).

const NOV_5_830_AM = '2026-11-05T12:30:00Z'
const LATER_DAY = new Date('2026-11-09T15:00:00Z')

describe('formatDateTime', () => {
  it('writes a past day as in Figma, in Spanish and in English', () => {
    expect(formatDateTime(NOV_5_830_AM, 'es', LATER_DAY)).toBe('5 nov 2026, 8:30 a. m.')
    expect(formatDateTime(NOV_5_830_AM, 'en', LATER_DAY)).toBe('Nov 5, 2026, 8:30 AM')
  })

  it('writes a time from today as "Hoy" or "Today"', () => {
    const now = new Date('2026-11-05T15:00:00Z')

    expect(formatDateTime('2026-11-05T14:42:00Z', 'es', now)).toBe('Hoy, 10:42 a. m.')
    expect(formatDateTime('2026-11-05T14:42:00Z', 'en', now)).toBe('Today, 10:42 AM')
  })

  it('decides "today" in Puerto Rico, not in UTC, between 8 PM and midnight', () => {
    // 9:30 PM on November 5 in Puerto Rico is already November 6 in UTC.
    const visit = '2026-11-06T01:30:00Z'

    expect(formatDateTime(visit, 'es', new Date('2026-11-06T02:00:00Z'))).toBe('Hoy, 9:30 p. m.')
    expect(formatDateTime(visit, 'es', new Date('2026-11-06T12:00:00Z'))).toBe('5 nov 2026, 9:30 p. m.')
  })

  it("reads Laravel's dates with six decimals", () => {
    expect(formatDateTime('2026-11-05T12:30:00.000000Z', 'es', LATER_DAY)).toBe('5 nov 2026, 8:30 a. m.')
  })

  it('accepts a Date', () => {
    expect(formatDateTime(new Date(NOV_5_830_AM), 'en', LATER_DAY)).toBe('Nov 5, 2026, 8:30 AM')
  })

  it('refuses a value that is not a date, instead of showing "Invalid Date"', () => {
    expect(() => formatDateTime('not a date', 'es')).toThrow(RangeError)
  })
})

describe('formatHour', () => {
  it('writes an hour of the day in 12-hour form, midnight included', () => {
    expect(formatHour(7, 'es')).toBe('7 a. m.')
    expect(formatHour(19, 'es')).toBe('7 p. m.')
    expect(formatHour(0, 'es')).toBe('12 a. m.')
    expect(formatHour(24, 'en')).toBe('12 AM')
    expect(formatHour(19, 'en')).toBe('7 PM')
  })
})

describe('formatDateRange', () => {
  it('joins two short dates, or gives one when both ends are the same day', () => {
    expect(formatDateRange('2026-12-07', '2026-12-13', 'es')).toBe('7 dic 2026 – 13 dic 2026')
    expect(formatDateRange('2026-12-07', '2027-01-03', 'en')).toBe('Dec 7, 2026 – Jan 3, 2027')
    expect(formatDateRange('2026-12-10', '2026-12-10', 'es')).toBe('10 dic 2026')
  })
})

describe('formatTimeRange', () => {
  it('drops ":00", writes AM or PM on both ends and joins with a hyphen, in both languages', () => {
    expect(formatTimeRange('2026-12-08T18:00:00Z', '2026-12-08T20:00:00Z', 'es')).toBe('2:00 PM - 4:00 PM')
    expect(formatTimeRange('2026-12-08T10:00:00Z', '2026-12-09T02:00:00Z', 'es')).toBe('6:00 AM - 10:00 PM')
    expect(formatTimeRange('2026-12-08T21:30:00Z', '2026-12-08T23:00:00Z', 'es')).toBe('5:30 PM - 7:00 PM')
    expect(formatTimeRange('2026-12-08T18:00:00Z', '2026-12-08T20:00:00Z', 'en')).toBe('2:00 PM - 4:00 PM')
  })
})

describe('formatShortTime', () => {
  it('drops ":00" only on the hour', () => {
    expect(formatShortTime('2026-12-08T17:30:00Z', 'es')).toBe('1:30 PM')
    expect(formatShortTime('2026-12-08T17:00:00Z', 'en')).toBe('1:00 PM')
  })
})

describe('formatNumber', () => {
  it('writes numbers the Puerto Rico way in both languages', () => {
    expect(formatNumber(12345.257, 'es')).toBe('12,345.26')
    expect(formatNumber(1234, 'es')).toBe('1,234')
    expect(formatNumber(12345.5, 'en')).toBe('12,345.5')
  })
})

describe('formatDate and formatTime', () => {
  it('includes seconds for live status update times in both languages', () => {
    expect(formatTime('2026-11-07T17:07:24Z', 'es', true)).toBe('1:07:24 p. m.')
    expect(formatTime('2026-11-07T17:07:24Z', 'en', true)).toBe('1:07:24 PM')
  })
  it('keeps a date-only value on its calendar day in Puerto Rico', () => {
    expect(formatDate('2026-11-05', 'es')).toBe('5 nov 2026')
    expect(formatDate('2026-11-05', 'en')).toBe('Nov 5, 2026')
  })

  it('give the date or the time alone, as in Figma', () => {
    expect(formatDate('2026-08-12T16:00:00Z', 'es')).toBe('12 ago 2026')
    expect(formatDate('2026-08-12T16:00:00Z', 'en')).toBe('Aug 12, 2026')
    expect(formatTime('2026-11-05T13:28:00Z', 'es')).toBe('9:28 a. m.')
    expect(formatTime('2026-11-05T13:28:00Z', 'en')).toBe('9:28 AM')
  })

  it('writes midnight and noon as 12', () => {
    expect(formatTime('2026-11-05T04:00:00Z', 'es')).toBe('12:00 a. m.')
    expect(formatTime('2026-11-05T16:00:00Z', 'en')).toBe('12:00 PM')
  })

  it('uses plain spaces, so every browser shows the same text', () => {
    // Some browsers put a narrow no-break space before AM/PM.
    expect(formatDateTime(NOV_5_830_AM, 'en', LATER_DAY)).not.toMatch(/[  ]/)
    expect(formatTime(NOV_5_830_AM, 'es')).not.toMatch(/[  ]/)
  })
})

function Probe({ value }: { value: string }) {
  const dates = useDateFormat()
  return <p>{dates.dateTime(value, LATER_DAY)}</p>
}

describe('useDateFormat', () => {
  it('formats in the account language', () => {
    render(
      <I18nProvider locale="en">
        <Probe value={NOV_5_830_AM} />
      </I18nProvider>,
    )

    expect(screen.getByText('Nov 5, 2026, 8:30 AM')).toBeInTheDocument()
  })

  it('is Spanish by default', () => {
    render(<Probe value={NOV_5_830_AM} />)

    expect(screen.getByText('5 nov 2026, 8:30 a. m.')).toBeInTheDocument()
  })
})

describe('formatDayMonth', () => {
  it('gives the day and month as the A-13 table draws them', () => {
    expect(formatDayMonth(NOV_5_830_AM, 'es')).toBe('05 nov')
    expect(formatDayMonth(NOV_5_830_AM, 'en')).toBe('Nov 05')
  })
})
