import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '../components'
import { DashboardShell, type DashboardNavigation } from '../dashboard/DashboardShell'
import { I18nProvider } from '../i18n'
import * as paths from '../staff/staffPath'
import '../styles/base.css'

// Development only: entry of dashboard-preview.html, the shell as drawn in Figma (98:5) with its sample texts.
// ?role=staff shows the Staff view, ?lang=en shows English.
// The sample texts stand in for a real screen, which passes its own translated title and content.
const sample = {
  es: {
    title: 'Título de página',
    description: 'Descripción de la página',
    action: 'Acción principal',
    content: 'Contenido de la página',
  },
  en: { title: 'Page title', description: 'Page description', action: 'Main action', content: 'Page content' },
}

// The menu items are links, as on every real screen; here they go nowhere.
const navigation: DashboardNavigation = {
  currentPath: '',
  onNavigate: () => {},
  activeSessions: paths.STAFF_PATH,
  findPerson: paths.STAFF_FIND_PATH,
  athleteRoster: paths.STAFF_ROSTER_VIEW_PATH,
  staffAccounts: paths.STAFF_TEAM_PATH,
  terms: paths.STAFF_TERMS_PATH,
  roster: paths.STAFF_ROSTER_PATH,
  backups: paths.STAFF_BACKUPS_PATH,
  storeSync: paths.STAFF_STORE_SYNC_PATH,
  manualEntries: paths.STAFF_MANUAL_PATH,
  statistics: paths.STAFF_STATISTICS_PATH,
  accounts: paths.STAFF_ACCOUNTS_PATH,
  auditLog: paths.STAFF_AUDIT_PATH,
  schedules: paths.STAFF_SCHEDULE_PATH,
  notices: paths.STAFF_NOTICES_PATH,
  information: paths.STAFF_INFORMATION_PATH,
  machines: paths.STAFF_MACHINES_PATH,
}

const params = new URLSearchParams(window.location.search)
const role = params.get('role') === 'staff' ? 'staff' : 'admin'
const lang = params.get('lang') === 'en' ? 'en' : 'es'
const texts = sample[lang]

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider locale={lang}>
      <DashboardShell
        account={{ name: 'Lorena Ortiz', email: 'lorena.ortiz@uprm.example.edu', role }}
        onSignOut={() => {}}
        navigation={navigation}
        title={texts.title}
        description={texts.description}
        action={<Button style={{ width: 216 }}>{texts.action}</Button>}
      >
        <p style={{ margin: 0, color: 'var(--muted-foreground)', fontSize: 15, lineHeight: '22px' }}>
          {texts.content}
        </p>
      </DashboardShell>
    </I18nProvider>
  </StrictMode>,
)
