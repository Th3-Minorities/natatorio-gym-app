import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../../i18n'
import { en } from '../../i18n/en'
import { es } from '../../i18n/es'
import { StaffStatistics } from './StaffStatistics'

describe('StaffStatistics', () => {
  it('marks the sample week and displays consistent totals and breakdowns', () => {
    render(<StaffStatistics shell={{ account: { name: 'Demo', role: 'staff' }, onSignOut: vi.fn(), notice: null }} />)
    const t = es.statistics
    expect(screen.getByText(t.demo)).toBeInTheDocument()
    expect(screen.getByText(t.includesManual)).toBeInTheDocument()
    expect(screen.getByText(t.visits, { selector: 'dt' }).nextElementSibling).toHaveTextContent('120')
    expect(screen.getByText(t.uniquePeople).nextElementSibling).toHaveTextContent('75')
    expect(screen.getByText(t.maximumOccupancy, { selector: 'dt' }).nextElementSibling).toHaveTextContent('28')
    expect(within(screen.getByRole('table', { name: t.visitsByGroup })).getByText(t.noAccount)).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: t.visitsBySport })).getByText(t.volleyball)).toBeInTheDocument()
  })

  it('offers an HTML table of exact values for each chart and uses the account language', () => {
    render(
      <I18nProvider locale="en">
        <StaffStatistics shell={{ account: { name: 'Demo', role: 'admin' }, onSignOut: vi.fn(), notice: null }} />
      </I18nProvider>,
    )
    const t = en.statistics
    expect(screen.getByRole('heading', { name: en.dashboard.generalItems.statistics })).toBeInTheDocument()
    const visits = screen.getByRole('region', { name: t.visitsByDay })
    const occupancy = screen.getByRole('region', { name: t.occupancyOverTime })
    for (const chart of [visits, occupancy]) {
      const summary = within(chart).getByText(t.viewData, { selector: 'summary' })
      expect(summary.parentElement?.tagName).toBe('DETAILS')
      summary.parentElement?.setAttribute('open', '')
    }
    expect(within(visits).getByRole('table', { name: t.visitsByDay })).toHaveTextContent('30')
    expect(within(occupancy).getByRole('table', { name: t.occupancyOverTime })).toHaveTextContent('28')
  })
})
