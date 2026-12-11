import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../i18n'
import { en } from '../i18n/en'
import { es } from '../i18n/es'
import { DashboardShell, type StaffAccount } from './DashboardShell'

// Figma MOCKUPS-GYM, "Dashboard / Shell" (node 98:5). The sign-in that supplies the account is #16.

const admin: StaffAccount = { name: 'Lorena Ortiz', role: 'admin' }
const staff: StaffAccount = { name: 'Luis Ortiz', role: 'staff' }

function renderShell(account: StaffAccount, onSignOut = vi.fn()) {
  render(
    <DashboardShell
      account={account}
      onSignOut={onSignOut}
      title="Título de página"
      description="Descripción de la página"
      action={<button type="button">Acción principal</button>}
    >
      <p>Contenido de la página</p>
    </DashboardShell>,
  )
  return onSignOut
}

describe('DashboardShell', () => {
  it('shows the Staff and General menu items to everyone', () => {
    renderShell(staff)

    const menu = screen.getByRole('navigation', { name: es.dashboard.menu })
    for (const item of [...Object.values(es.dashboard.staffItems), ...Object.values(es.dashboard.generalItems)]) {
      expect(within(menu).getByText(item)).toBeInTheDocument()
    }
  })

  it('hides the Administration items from Staff (REQ-NF-10)', () => {
    renderShell(staff)

    expect(screen.queryByText(es.dashboard.adminSection)).not.toBeInTheDocument()
    for (const item of Object.values(es.dashboard.adminItems)) {
      expect(screen.queryByText(item)).not.toBeInTheDocument()
    }
  })

  it('shows the Administration items to Administrators', () => {
    renderShell(admin)

    expect(screen.getByText(es.dashboard.adminSection)).toBeInTheDocument()
    for (const item of Object.values(es.dashboard.adminItems)) {
      expect(screen.getByText(item)).toBeInTheDocument()
    }
  })

  it('shows who is signed in, their initials and their role on the user card', () => {
    renderShell(admin)

    const menu = screen.getByRole('complementary')
    expect(within(menu).getByText('Lorena Ortiz')).toBeInTheDocument()
    expect(within(menu).getByText('LO')).toHaveAttribute('aria-hidden', 'true')
    expect(within(menu).getByText(es.dashboard.roles.admin)).toBeInTheDocument()
  })

  it('signs out from the icon button on the user card', () => {
    const onSignOut = renderShell(staff)

    fireEvent.click(screen.getByRole('button', { name: es.dashboard.signOut }))

    expect(onSignOut).toHaveBeenCalledOnce()
  })

  it('collapses the menu to an icon rail and back, and remembers the choice in this browser', () => {
    const { unmount } = render(
      <DashboardShell account={admin} onSignOut={() => {}} title="Horarios">
        <p>Contenido</p>
      </DashboardShell>,
    )
    const shell = document.querySelector('.shell')

    const toggle = screen.getByRole('button', { name: es.dashboard.collapseMenu })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('aria-controls', screen.getByRole('navigation').id)
    fireEvent.click(toggle)

    expect(shell).toHaveClass('shell--collapsed')
    expect(localStorage.getItem('dashboard-menu-collapsed')).toBe('1')
    unmount()

    render(
      <DashboardShell account={admin} onSignOut={() => {}} title="Horarios">
        <p>Contenido</p>
      </DashboardShell>,
    )
    expect(document.querySelector('.shell')).toHaveClass('shell--collapsed')

    const expand = screen.getByRole('button', { name: es.dashboard.expandMenu })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(expand)

    expect(document.querySelector('.shell')).not.toHaveClass('shell--collapsed')
    expect(localStorage.getItem('dashboard-menu-collapsed')).toBe('0')
  })

  it('signs out from the collapsed icon rail too', () => {
    localStorage.setItem('dashboard-menu-collapsed', '1')
    const onSignOut = renderShell(admin)
    expect(document.querySelector('.shell')).toHaveClass('shell--collapsed')

    const signOut = screen.getByRole('button', { name: es.dashboard.signOut })
    signOut.focus()
    expect(signOut).toHaveFocus()
    fireEvent.click(signOut)

    expect(onSignOut).toHaveBeenCalledOnce()
  })

  it('keeps page names, current page, sections and the person as accessible names in the icon rail', () => {
    localStorage.setItem('dashboard-menu-collapsed', '1')
    render(
      <DashboardShell
        account={admin}
        onSignOut={() => {}}
        title="Horarios"
        navigation={{
          currentPath: '/schedules',
          onNavigate: () => {},
          activeSessions: '/',
          findPerson: '/find',
          athleteRoster: '/athletes',
          staffAccounts: '/staff',
          terms: '/terms',
          roster: '/roster',
          backups: '/backups',
          accounts: '/accounts',
          auditLog: '/audit',
          schedules: '/schedules',
          notices: '/notices',
          information: '/information',
          statistics: '/statistics',
        }}
      >
        <p>Contenido</p>
      </DashboardShell>,
    )

    const menu = screen.getByRole('navigation', { name: es.dashboard.menu })
    expect(within(menu).getByRole('link', { name: es.dashboard.generalItems.schedules })).toHaveAttribute('aria-current', 'page')
    // The hover and focus label is the item's own name, so it never repeats.
    const backups = within(menu).getByRole('link', { name: es.dashboard.adminItems.backups })
    expect(within(backups).getByText(es.dashboard.adminItems.backups)).toHaveClass('nav__text')
    const statistics = within(menu).getByRole('link', { name: es.dashboard.generalItems.statistics })
    expect(within(statistics).getByText(es.dashboard.generalItems.statistics)).toHaveClass('nav__text')
    expect(within(menu).getByRole('list', { name: es.dashboard.adminSection })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: es.dashboard.skipToContent })).toBeInTheDocument()
    expect(screen.getByText('Lorena Ortiz')).toBeInTheDocument()
  })

  it('puts the page title, description, action and content in the main area', () => {
    renderShell(staff)

    const main = screen.getByRole('main')
    expect(within(main).getByRole('heading', { level: 1, name: 'Título de página' })).toBeInTheDocument()
    expect(within(main).getByText('Descripción de la página')).toBeInTheDocument()
    expect(within(main).getByRole('button', { name: 'Acción principal' })).toBeInTheDocument()
    expect(within(main).getByText('Contenido de la página')).toBeInTheDocument()
  })

  it('lets keyboard users skip the menu (WCAG 2.4.1)', () => {
    renderShell(staff)

    const skip = screen.getByRole('link', { name: es.dashboard.skipToContent })
    expect(skip).toHaveAttribute('href', '#dashboard-content')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'dashboard-content')
  })

  it('menu items that no screen has connected yet are plain text, not dead links', () => {
    renderShell(admin)

    expect(within(screen.getByRole('navigation')).queryAllByRole('link')).toEqual([])
  })

  it('follows the account language', () => {
    render(
      <I18nProvider locale="en">
        <DashboardShell account={admin} onSignOut={() => {}} title="Page title">
          <p>Content</p>
        </DashboardShell>
      </I18nProvider>,
    )

    expect(screen.getByText(en.dashboard.staffItems.activeSessions)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.dashboard.signOut })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.dashboard.collapseMenu })).toBeInTheDocument()
  })

  it('shows the account name as text, never as HTML', () => {
    renderShell({ name: '<img src=x onerror="alert(1)">', role: 'staff' })

    expect(document.querySelector('img')).toBeNull()
  })
})
