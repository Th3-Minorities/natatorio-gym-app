import {
  Activity,
  Calendar,
  ChartColumn,
  ClipboardList,
  Clock,
  Database,
  Dumbbell,
  Info,
  LogOut,
  Megaphone,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { useMessages } from '../i18n'
import { Brand } from './Brand'
import { ConfirmationRegion } from './confirmationRegion'
import { MyAccountDialog } from './MyAccountDialog'
import './dashboard.css'

// Figma MOCKUPS-GYM, "Dashboard / Shell" (98:5): "Swap Content slot for screen content; override page title,
// description and action. Sidebar is shared."

export type StaffAccount = { name: string; email: string; role: 'staff' | 'admin' }

type Icon = { icon: LucideIcon; accent?: boolean; strokeWidth?: number }

type Item = Icon & { label: string; href?: string }

/** Moves between dashboard screens without reloading. Items with an href are links; the rest are plain text. */
export type DashboardNavigation = {
  currentPath: string
  onNavigate: (path: string, options?: { state?: unknown }) => void
  /** S-01, the dashboard home (#26). */
  activeSessions: string
  /** S-03, find a person and the assisted Check In (#26). */
  findPerson: string
  /** S-05, the read-only athlete roster (#26). */
  athleteRoster: string
  staffAccounts: string
  terms: string
  roster: string
  /** A-16 (#86). */
  backups: string
  /** A-07 (#25). */
  storeSync?: string
  /** A-17, for both roles (#87, E-218). */
  manualEntries?: string
  statistics: string
  /** A-08 (#27). */
  accounts: string
  /** A-13 (#69). */
  auditLog: string
  /** C-02 and A-10 (#199). */
  schedules?: string
  /** C-03 and A-11, C-04 and A-12 (#200). */
  notices: string
  information: string
  /** The machine guide (#201). */
  machines?: string
}

/** Icons as drawn: 18px, line 1.5 (2 for Información and Cuentas del staff), orange only for the first two. */
function NavIcon({ icon: Icon, accent, strokeWidth = 1.5 }: Icon) {
  return <Icon size={18} strokeWidth={strokeWidth} className={accent ? 'nav__icon nav__icon--accent' : 'nav__icon'} />
}

function NavLink({ label, href, icon, navigation }: { label: string; href: string; icon: Icon; navigation: DashboardNavigation }) {
  const current = navigation.currentPath === href
  return (
    <a
      className={current ? 'nav__item nav__item--link nav__item--current' : 'nav__item nav__item--link'}
      href={href}
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        // Ctrl, Cmd, Shift or a middle click opens a new tab or window, as the browser would.
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        navigation.onNavigate(href)
      }}
    >
      <NavIcon {...icon} />
      <span className="nav__text">{label}</span>
    </a>
  )
}

function NavSection({
  label,
  items,
  admin = false,
  navigation,
}: {
  label: string
  items: Item[]
  admin?: boolean
  navigation?: DashboardNavigation
}) {
  const labelId = useId()
  return (
    <div className={admin ? 'nav__section nav__section--admin' : 'nav__section'}>
      <p className="nav__label" id={labelId}>
        {label}
      </p>
      <ul className="nav__list" aria-labelledby={labelId}>
        {items.map(({ label: text, href, ...icon }) => (
          // Plain text until the issue that builds the screen connects it (#97: no pages beyond Figma).
          <li key={text}>
            {href && navigation ? (
              <NavLink label={text} href={href} icon={icon} navigation={navigation} />
            ) : (
              <span className="nav__item">
                <NavIcon {...icon} />
                <span className="nav__text">{text}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The menu stays as each browser left it (Figma 4837:3830 expanded, 4837:4317 collapsed). */
const COLLAPSED_KEY = 'dashboard-menu-collapsed'

function readCollapsed() {
  try { return localStorage.getItem(COLLAPSED_KEY) === '1' } catch { return false }
}

function saveCollapsed(collapsed: boolean) {
  try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0') } catch { /* The choice still applies until the page reloads. */ }
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()
}

type DashboardShellProps = {
  account: StaffAccount
  onSignOut: () => void
  /** Without it, every menu item is plain text. */
  navigation?: DashboardNavigation
  /** Without a title (no screen built yet), the page still has a heading for screen readers, hidden on screen. */
  title?: string
  description?: string
  /** Shown under the title, such as A-05's numbers. The buttons then line up with the title's top. */
  summary?: ReactNode
  /** The page's main button, top right. */
  action?: ReactNode
  /** A link back to the screen this page opened from, above the title. */
  back?: ReactNode
  children: ReactNode
}

export function DashboardShell({
  account,
  onSignOut,
  navigation,
  title,
  description,
  summary,
  action,
  back,
  children,
}: DashboardShellProps) {
  const texts = useMessages().dashboard
  const staff = texts.staffItems
  const general = texts.generalItems
  const admin = texts.adminItems
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const toggle = () => {
    saveCollapsed(!collapsed)
    setCollapsed(!collapsed)
  }
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose
  const navId = useId()
  const [viewingAccount, setViewingAccount] = useState(false)
  // Made outside React so Modal can move it into an open dialog: there it shows above the dialog and is not inert
  // (a modal dialog makes the rest of the page inert, which would hide the text from screen readers and block Cerrar).
  const [confirmations] = useState(() => {
    const region = document.createElement('div')
    region.className = 'toast-region'
    region.setAttribute('role', 'status')
    return region
  })
  // The page keeps room under the confirmation by its real height (dashboard.css, --toast-height): a detail line or a
  // narrow screen makes it taller than any fixed number.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const observer = new ResizeObserver(() => root.style.setProperty('--toast-height', `${confirmations.getBoundingClientRect().height}px`))
    observer.observe(confirmations)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--toast-height')
    }
  }, [confirmations])

  return (
    <div className={collapsed ? 'shell shell--collapsed' : 'shell'}>
      <a className="shell__skip" href="#dashboard-content">
        {texts.skipToContent}
      </a>

      <aside className="sidebar">
        <Brand />
        <button type="button" className="sidebar__toggle" onClick={toggle}
          aria-label={collapsed ? texts.expandMenu : texts.collapseMenu}
          aria-expanded={!collapsed}
          aria-controls={navId}
        >
          <ToggleIcon size={18} strokeWidth={1.5} aria-hidden="true" />
        </button>

        {/* The rail's fixed labels do not follow this scroll by themselves; dashboard.css moves them back by it. */}
        <nav className="nav" id={navId} aria-label={texts.menu}
          onScroll={(event) => event.currentTarget.style.setProperty('--nav-scroll', `${event.currentTarget.scrollTop}px`)}
        >
          <NavSection
            label={texts.staffSection}
            navigation={navigation}
            items={[
              { label: staff.activeSessions, icon: Activity, accent: true, href: navigation?.activeSessions },
              { label: staff.searchPerson, icon: Search, accent: true, href: navigation?.findPerson },
              { label: staff.athleteRoster, icon: Users, href: navigation?.athleteRoster },
              // A-17: Staff and Administrators enter the paper log after an outage (E-218).
              { label: staff.manualEntries, icon: NotebookPen, href: navigation?.manualEntries },
            ]}
          />
          <NavSection
            label={texts.generalSection}
            navigation={navigation}
            items={[
              { label: general.schedules, icon: Clock, href: navigation?.schedules },
              { label: general.notices, icon: Megaphone, href: navigation?.notices },
              { label: general.information, icon: Info, strokeWidth: 2, href: navigation?.information },
              { label: general.machines, icon: Dumbbell, href: navigation?.machines },
              { label: general.statistics, icon: ChartColumn, href: navigation?.statistics },
            ]}
          />
          {/* Only Administrators see these (REQ-NF-10). The backend still checks every action (REQ-F-52). */}
          {account.role === 'admin' && (
            <NavSection
              admin
              navigation={navigation}
              label={texts.adminSection}
              items={[
                { label: admin.terms, icon: Calendar, href: navigation?.terms },
                { label: admin.manageAthletes, icon: ClipboardList, href: navigation?.roster },
                { label: admin.storeSync, icon: RefreshCw, href: navigation?.storeSync },
                { label: admin.accounts, icon: UserCog, href: navigation?.accounts },
                { label: admin.staffAccounts, icon: ShieldCheck, strokeWidth: 2, href: navigation?.staffAccounts },
                { label: admin.backups, icon: Database, href: navigation?.backups },
                { label: admin.auditLog, icon: ScrollText, href: navigation?.auditLog },
              ]}
            />
          )}
        </nav>

        <div className="person">
          {/* Opens Mi cuenta (#208). Expanded: the initials, name and role (4847:4868); collapsed: the initials (4847:5028). */}
          <button
            type="button"
            className="person__account"
            aria-haspopup="dialog"
            onClick={(event) => {
              // Safari does not focus a clicked button, so the dialog could not give focus back to it.
              event.currentTarget.focus()
              setViewingAccount(true)
            }}
          >
            {/* Named "Nombre · Rol" by its own text, as on main; no aria-label, so the name never hides what shows (WCAG 2.5.3). */}
            <span className="person__initials" aria-hidden="true">
              {initials(account.name)}
            </span>
            <span className="visually-hidden">{`${account.name} · ${texts.roles[account.role]}`}</span>
            <span className="person__text" aria-hidden="true">
              <span className="person__name">{account.name}</span>
              <span className="person__role">{texts.roles[account.role]}</span>
            </span>
            <span className="person__account-tip" aria-hidden="true">
              {collapsed ? `${account.name} · ${texts.myAccount.title}` : texts.myAccount.title}
            </span>
          </button>
          <button type="button" className="person__sign-out" onClick={onSignOut}>
            <LogOut size={18} strokeWidth={1.5} aria-hidden="true" />
            {/* The button's name; on the collapsed rail it also shows as the hover and focus label. */}
            <span className="person__sign-out-text">{texts.signOut}</span>
          </button>
        </div>
      </aside>
      {viewingAccount && <MyAccountDialog account={account} onClose={() => setViewingAccount(false)} />}

      <main className="page" id="dashboard-content" tabIndex={-1}>
        {/* Confirmations float here (SavedCard). On the page before any text, so the text is announced (WCAG 4.1.3). */}
        <div className="toast-home" ref={(home) => { if (home && !confirmations.isConnected) home.append(confirmations) }} />
        {title ? (
          <div className={summary ? 'page__top page__top--summary' : 'page__top'}>
            <div className="page__heading">
              {back}
              <h1 className="page__title" tabIndex={-1}>
                {title}
              </h1>
              {description && <p className="page__description">{description}</p>}
              {summary}
            </div>
            {action && <div className="page__action">{action}</div>}
          </div>
        ) : (
          <h1 className="visually-hidden" tabIndex={-1}>
            {texts.brandName}
          </h1>
        )}
        <div className="page__content">
          <ConfirmationRegion.Provider value={confirmations}>{children}</ConfirmationRegion.Provider>
        </div>
      </main>
    </div>
  )
}
