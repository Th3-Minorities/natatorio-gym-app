import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../i18n'
import { en } from '../i18n/en'
import { es } from '../i18n/es'
import { apiError, callsTo, fakeApi, json, offline } from '../staff/team/fakeTeamApi'
import { DashboardShell, type StaffAccount } from './DashboardShell'

// Figma MOCKUPS-GYM, "Dashboard / Shell" (node 98:5). The sign-in that supplies the account is #16.

const admin: StaffAccount = { name: 'Lorena Ortiz', email: 'lorena.ortiz@uprm.example.edu', role: 'admin' }
const staff: StaffAccount = { name: 'Rafael Colón', email: 'rafael.colon@uprm.example.edu', role: 'staff' }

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
  // The change-password request is a POST, which sends this token back.
  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=token; path=/'
  })
  afterEach(() => { vi.unstubAllGlobals() })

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
    expect(within(menu).getByText('LO')).toBeInTheDocument()
    expect(within(menu).getByText(es.dashboard.roles.admin)).toBeInTheDocument()
  })

  it.each([
    ['Staff', staff, es.dashboard.roles.staff],
    ['an Administrator', admin, es.dashboard.roles.admin],
  ])('opens Mi cuenta for %s from the name and role (4828:21773, 4822:2522)', (_kind, account, role) => {
    renderShell(account)

    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: `${account.name} · ${role}` }))
    const dialog = screen.getByRole('dialog', { name: es.dashboard.myAccount.title })
    expect(within(dialog).getByText(account.name)).toBeInTheDocument()
    expect(within(dialog).getByText(role)).toHaveClass(`my-account__role--${account.role}`)
    expect(within(dialog).getByText(es.dashboard.myAccount.email).nextElementSibling).toHaveTextContent(account.email)
    const row = within(dialog).getByRole('button', { name: es.dashboard.myAccount.changePassword })
    expect(row).toHaveAccessibleDescription(es.dashboard.myAccount.changePasswordHint)
    // Cerrar takes focus, so Enter on opening never sends an email.
    expect(within(dialog).getByRole('button', { name: es.dashboard.myAccount.close })).toHaveFocus()

    fireEvent.click(within(dialog).getByRole('button', { name: es.dashboard.myAccount.close }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sends the change-password link to your own email and says where it went (4828:21796)', async () => {
    let answer!: (response: Response) => void
    const fetchMock = fakeApi({ 'POST /api/staff/password/email': () => new Promise<Response>((resolve) => (answer = resolve)) })
    renderShell(staff)

    fireEvent.click(screen.getByRole('button', { name: `${staff.name} · ${es.dashboard.roles.staff}` }))
    const row = screen.getByRole('button', { name: es.dashboard.myAccount.changePassword })
    fireEvent.click(row)
    // While it is sent, a second press and Esc do nothing.
    expect(row).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(row)
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(callsTo(fetchMock, '/api/staff/password/email')).toEqual([['POST', { email: staff.email }]])

    answer(json({ status: 'received' }))
    const dialog = await screen.findByRole('dialog', { name: es.staffAccess.checkEmailTitle })
    expect(within(dialog).getByText(es.dashboard.myAccount.sentText(staff.email))).toBeInTheDocument()
    expect(within(dialog).getByText(es.staffAccess.checkSpam)).toBeInTheDocument()
    // The title takes focus in an effect after the confirmation renders.
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: es.staffAccess.checkEmailTitle })).toHaveFocus())

    fireEvent.click(within(dialog).getByRole('button', { name: es.dashboard.myAccount.close }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps Mi cuenta open with the reason when the link cannot be sent', async () => {
    fakeApi({ 'POST /api/staff/password/email': () => apiError('too_many_requests', 429) })
    renderShell(admin)

    fireEvent.click(screen.getByRole('button', { name: `${admin.name} · ${es.dashboard.roles.admin}` }))
    const row = screen.getByRole('button', { name: es.dashboard.myAccount.changePassword })
    row.focus()
    fireEvent.click(row)

    expect(await screen.findByRole('alert')).toHaveTextContent(es.errors.too_many_requests)
    expect(screen.getByRole('dialog', { name: es.dashboard.myAccount.title })).toBeInTheDocument()
    expect(row).not.toHaveAttribute('aria-disabled')
    expect(row).toHaveFocus()
  })

  it('says there is no connection when the link cannot leave', async () => {
    fakeApi({ 'POST /api/staff/password/email': offline })
    renderShell(staff)

    fireEvent.click(screen.getByRole('button', { name: `${staff.name} · ${es.dashboard.roles.staff}` }))
    fireEvent.click(screen.getByRole('button', { name: es.dashboard.myAccount.changePassword }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(es.signIn.offlineTitle)
    expect(alert).toHaveTextContent(es.states.offlineRetryText)
  })

  it('closes Mi cuenta with Esc and says in English what it shows', async () => {
    fakeApi({ 'POST /api/staff/password/email': () => json({ status: 'received' }) })
    render(
      <I18nProvider locale="en">
        <DashboardShell account={staff} onSignOut={() => {}} title="Page title">
          <p>Content</p>
        </DashboardShell>
      </I18nProvider>,
    )

    const name = screen.getByRole('button', { name: `Rafael Colón · ${en.dashboard.roles.staff}` })
    fireEvent.click(name)
    let dialog = screen.getByRole('dialog', { name: en.dashboard.myAccount.title })
    expect(within(dialog).getByText(en.dashboard.myAccount.email)).toBeInTheDocument()
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(name)
    fireEvent.click(screen.getByRole('button', { name: en.dashboard.myAccount.changePassword }))
    dialog = await screen.findByRole('dialog', { name: en.staffAccess.checkEmailTitle })
    expect(within(dialog).getByText(`We sent a link to ${staff.email} to change your password.`)).toBeInTheDocument()
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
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
    // The initials open Mi cuenta, with the name and Mi cuenta as the hover and focus label (4847:5028).
    expect(screen.getByText(`Lorena Ortiz · ${es.dashboard.myAccount.title}`)).toHaveClass('person__account-tip')
    fireEvent.click(screen.getByRole('button', { name: `Lorena Ortiz · ${es.dashboard.roles.admin}` }))
    expect(screen.getByRole('dialog', { name: es.dashboard.myAccount.title })).toBeInTheDocument()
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

  it('tells the collapsed labels how far the menu scrolled, so each one stays next to its item', () => {
    renderShell(admin)
    const menu = screen.getByRole('navigation', { name: es.dashboard.menu })
    menu.scrollTop = 120
    fireEvent.scroll(menu)

    expect(menu.style.getPropertyValue('--nav-scroll')).toBe('120px')
  })

  it('tells the page how tall the confirmation is, so it keeps room under it, and lets go when the screen leaves', () => {
    let notify: () => void = () => {}
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notify = callback }
      observe = observe
      disconnect = disconnect
    })
    renderShell(admin)
    const region = document.querySelector('.toast-region') as HTMLElement
    expect(observe).toHaveBeenCalledWith(region)
    vi.spyOn(region, 'getBoundingClientRect').mockReturnValue({ height: 146 } as DOMRect)

    notify()

    expect(document.documentElement.style.getPropertyValue('--toast-height')).toBe('146px')
    expect(disconnect).not.toHaveBeenCalled()
    cleanup()
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(document.documentElement.style.getPropertyValue('--toast-height')).toBe('')
  })

  it('shows the account name as text, never as HTML', () => {
    renderShell({ name: '<img src=x onerror="alert(1)">', email: 'x@example.edu', role: 'staff' })

    expect(document.querySelector('img')).toBeNull()
  })
})
