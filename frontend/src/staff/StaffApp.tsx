import { useEffect, useRef, useState } from 'react'
import { Compass } from 'lucide-react'
import { Button, LoadingState, Notice } from '../components'
import { useMessages } from '../i18n'
import { SignInLayout } from './SignInLayout'
import { StaffSessionProvider } from './StaffSession'
import { StaffSignIn } from './StaffSignIn'
import { ForgotPasswordPage, SetPasswordPage } from './access/StaffAccessPages'
import { FindPerson } from './people/FindPerson'
import {
  sessionIdIn,
  STAFF_ACCOUNTS_PATH,
  STAFF_AUDIT_PATH,
  STAFF_STORE_SYNC_PATH,
  STAFF_BACKUPS_PATH,
  STAFF_MANUAL_PATH,
  STAFF_FIND_PATH,
  STAFF_FORGOT_PATH,
  STAFF_INFORMATION_PATH,
  STAFF_INVITE_PATH,
  STAFF_MACHINES_PATH,
  STAFF_NOTICES_PATH,
  STAFF_PATH,
  STAFF_RELEASE_PATH,
  STAFF_RESET_PATH,
  STAFF_ROSTER_PATH,
  STAFF_ROSTER_VIEW_PATH,
  STAFF_STATISTICS_PATH,
  STAFF_SCHEDULE_PATH,
  STAFF_TEAM_PATH,
  STAFF_TERMS_PATH,
  useStaffPath,
  type Navigate,
} from './staffPath'
import { ReleaseNumber } from './accounts/ReleaseNumber'
import { UserAccounts } from './accounts/UserAccounts'
import { AuditLog } from './audit/AuditLog'
import { Backups } from './backups/Backups'
import { StoreSync } from './storeSync/StoreSync'
import { ManualEntries } from './manual/ManualEntries'
import { InformationScreen } from './content/InformationScreen'
import { NoticesScreen } from './content/NoticesScreen'
import { MachinesScreen } from './machines/MachinesScreen'
import { AthleteRoster } from './roster/AthleteRoster'
import { StaffRoster } from './roster/StaffRoster'
import { ActiveSessions } from './sessions/ActiveSessions'
import { SessionDetail } from './sessions/SessionDetail'
import { StaffStatistics } from './statistics/StaffStatistics'
import { StaffTeam } from './team/StaffTeam'
import { StaffSchedule } from './schedule/StaffSchedule'
import { AcademicTerms } from './terms/AcademicTerms'
import { useDocumentTitle } from './useDocumentTitle'
import { useStaffSession, type StaffAccount } from './useStaffSession'
import './notFound.css'

// The staff part of the PWA, at /staff (#16): N-11 until someone signs in, then the dashboard shell.

function SignedIn({ account, path, navigate }: { account: StaffAccount; path: string; navigate: Navigate }) {
  const session = useStaffSession()
  const texts = useMessages().dashboard
  const [signOutFailed, setSignOutFailed] = useState(false)

  // After a menu click the page's h1 takes focus, so a screen reader starts from the new page. Done here, not in
  // the shell: the shell of each screen is a new one, so it never sees the path change.
  const shownPath = useRef(path)
  useEffect(() => {
    if (shownPath.current === path) return
    shownPath.current = path
    document.querySelector<HTMLElement>('#dashboard-content h1')?.focus()
  }, [path])

  const navigation = {
    currentPath: path,
    onNavigate: navigate,
    activeSessions: STAFF_PATH,
    findPerson: STAFF_FIND_PATH,
    athleteRoster: STAFF_ROSTER_VIEW_PATH,
    staffAccounts: STAFF_TEAM_PATH,
    terms: STAFF_TERMS_PATH,
    roster: STAFF_ROSTER_PATH,
    backups: STAFF_BACKUPS_PATH,
    storeSync: STAFF_STORE_SYNC_PATH,
    manualEntries: STAFF_MANUAL_PATH,
    statistics: STAFF_STATISTICS_PATH,
    accounts: STAFF_ACCOUNTS_PATH,
    auditLog: STAFF_AUDIT_PATH,
    schedules: STAFF_SCHEDULE_PATH,
    notices: STAFF_NOTICES_PATH,
    information: STAFF_INFORMATION_PATH,
    machines: STAFF_MACHINES_PATH,
  }
  const visitId = sessionIdIn(path)
  const admin = account.role === 'admin'

  async function signOut() {
    setSignOutFailed(false)
    try {
      await session.signOut()
    } catch {
      // No connection: still signed in on the server, so say so instead of pretending.
      setSignOutFailed(true)
    }
  }

  const shell = {
    account: { name: account.name, email: account.email, role: account.role },
    onSignOut: signOut,
    navigation,
    notice: signOutFailed ? <Notice tone="error" title={texts.signOutFailedTitle}>{texts.signOutFailedText}</Notice> : null,
  }

  if (admin && path === STAFF_TEAM_PATH) return <StaffTeam shell={shell} />
  if (admin && path === STAFF_TERMS_PATH) return <AcademicTerms shell={shell} />
  if (admin && path === STAFF_ROSTER_PATH) return <AthleteRoster shell={shell} />
  if (admin && path === STAFF_BACKUPS_PATH) return <Backups shell={shell} />
  if (admin && path === STAFF_STORE_SYNC_PATH) return <StoreSync shell={shell} />
  if (admin && path === STAFF_ACCOUNTS_PATH) return <UserAccounts shell={shell} />
  if (admin && path === STAFF_AUDIT_PATH) return <AuditLog shell={shell} />
  // A-09 is not a menu item: "Cuentas" stays marked, as 108:1782 draws it.
  if (admin && path === STAFF_RELEASE_PATH) {
    return <ReleaseNumber shell={{ ...shell, navigation: { ...navigation, currentPath: STAFF_ACCOUNTS_PATH } }} />
  }
  // S-01, the first screen after sign-in for both roles (#26).
  if (path === STAFF_PATH) return <ActiveSessions shell={shell} />
  // S-03 and S-02, for both roles (#26).
  if (path === STAFF_FIND_PATH) return <FindPerson shell={shell} />
  // S-05, the read-only roster, for both roles (#26).
  if (path === STAFF_ROSTER_VIEW_PATH) return <StaffRoster shell={shell} />
  // A-17, the paper log after an outage, for both roles (#87, E-218).
  if (path === STAFF_MANUAL_PATH) return <ManualEntries shell={shell} />
  // C-02 for both roles; Administrators also edit it there (A-10, #199).
  if (path === STAFF_SCHEDULE_PATH) return <StaffSchedule shell={shell} admin={admin} />
  // C-03 and C-04 for both roles; Administrators get the editors A-11 and A-12 on the same screens (#200).
  if (path === STAFF_NOTICES_PATH) return <NoticesScreen shell={shell} admin={admin} />
  if (path === STAFF_INFORMATION_PATH) return <InformationScreen shell={shell} admin={admin} />
  if (path === STAFF_MACHINES_PATH) return <MachinesScreen shell={shell} admin={admin} />
  if (visitId !== null) return <SessionDetail key={visitId} shell={shell} sessionId={visitId} />

  if (path === STAFF_STATISTICS_PATH) return <StaffStatistics shell={shell} />

  // An Administrator address opened by a Staff account, or /staff/: back to S-01. Any other address has no screen.
  if (ADMIN_PATHS.includes(path) || path === `${STAFF_PATH}/`) return <ToSessions navigate={navigate} />
  return <NotFound navigate={navigate} />
}

const ADMIN_PATHS = [STAFF_TEAM_PATH, STAFF_TERMS_PATH, STAFF_ROSTER_PATH, STAFF_BACKUPS_PATH, STAFF_STORE_SYNC_PATH, STAFF_ACCOUNTS_PATH, STAFF_AUDIT_PATH, STAFF_RELEASE_PATH]

/** N-00 in the dashboard (Figma 4874:5290): a full page with no menu. The id lets SignedIn focus its h1 after Back. */
function NotFound({ navigate }: { navigate: Navigate }) {
  const t = useMessages().notFound
  useDocumentTitle(t.title)
  return (
    <main className="not-found" id="dashboard-content">
      <span className="not-found__icon"><Compass size={32} aria-hidden="true" /></span>
      <h1 tabIndex={-1}>{t.title}</h1>
      <p>{t.text}</p>
      <Button className="not-found__home" onClick={() => navigate(STAFF_PATH)}>{t.home}</Button>
    </main>
  )
}

function ToSessions({ navigate }: { navigate: Navigate }) {
  useEffect(() => navigate(STAFF_PATH, { replace: true }), [navigate])
  return null
}

function StaffScreens() {
  const session = useStaffSession()
  const { state } = session
  const [path, navigate] = useStaffPath()
  // Set when a new password was saved from an email link, so N-11 says so once.
  const [saved, setSaved] = useState(false)

  function passwordSaved() {
    setSaved(true)
    // replace: Back does not reopen the used email link, and its token leaves the address bar.
    navigate(STAFF_PATH, { replace: true })
  }

  // The pages before sign-in (#84). They open from N-11 or an email link, signed in or not.
  if (path === STAFF_FORGOT_PATH) return <ForgotPasswordPage navigate={navigate} />
  if (path === STAFF_INVITE_PATH) return <SetPasswordPage kind="invite" navigate={navigate} onSaved={passwordSaved} />
  if (path === STAFF_RESET_PATH) return <SetPasswordPage kind="reset" navigate={navigate} onSaved={passwordSaved} />

  switch (state.status) {
    case 'checking':
      return (
        <SignInLayout>
          <LoadingState />
        </SignInLayout>
      )
    case 'offline':
      return <StaffSignIn onSignIn={session.signIn} startWith="offline" navigate={navigate} />
    case 'signedOut':
      // A new N-11 each time a sign-in ends, so an old notice never stays behind.
      return (
        <StaffSignIn
          key={state.reason ?? (saved ? 'saved' : 'signed-out')}
          onSignIn={session.signIn}
          startWith={state.reason ?? (saved ? 'saved' : null)}
          navigate={navigate}
        />
      )
    case 'signedIn':
      return <SignedIn account={state.account} path={path} navigate={navigate} />
  }
}

export function StaffApp() {
  return (
    <StaffSessionProvider>
      <StaffScreens />
    </StaffSessionProvider>
  )
}
