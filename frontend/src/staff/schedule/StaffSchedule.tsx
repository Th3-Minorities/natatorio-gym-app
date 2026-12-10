import { useCallback, useState } from 'react'
import { Button, ErrorState, LoadingState, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useMessages } from '../../i18n'
import { ScheduleView, type Slot } from '../../schedule/ScheduleView'
import { useSchedule } from '../../schedule/useSchedule'
import { SavedCard } from '../SavedCard'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import type { ShellProps } from '../team/StaffTeam'
import { DeleteSlotDialog, ScheduleDialog } from './ScheduleDialogs'
import '../team/staffTeam.css'

// C-02 Schedules on the dashboard for Staff and Administrators, and A-10, the Administrator's editor, on the same
// screen (REQ-F-55, #199). Staff only read it. No Figma frame yet: it reuses the A-04 layout and dialogs.

export function StaffSchedule({ shell, admin }: { shell: ShellProps; admin: boolean }) {
  const { notice, ...shellProps } = shell
  const t = useMessages().schedule
  const session = useStaffSession()
  useDocumentTitle(t.title)
  // An ended sign-in goes back to N-11; the hook then hides its own error.
  const ended = useCallback((error: unknown) => {
    session.reportError(error)
    return false
  }, [session])
  const { data, problem, online, offline, refresh } = useSchedule('/staff/schedule', ended)
  const [editing, setEditing] = useState<{ slot: Slot | null } | null>(null)
  const [deleting, setDeleting] = useState<Slot | null>(null)
  const [saved, setSaved] = useState('')

  function open(slot: Slot | null) {
    if (!online) return
    setSaved('')
    setEditing({ slot })
  }

  function remove(slot: Slot) {
    if (!online) return
    setSaved('')
    setDeleting(slot)
  }

  const action = admin && (
    <Button aria-disabled={!online || undefined} onClick={() => open(null)}>{t.add}</Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.title} description={t.description} action={action || undefined}>
      {notice}
      {editing && (
        <ScheduleDialog slot={editing.slot} onClose={() => setEditing(null)} onError={(error) => session.reportError(error)}
          onSaved={() => { setEditing(null); setSaved(t.saved); refresh() }} />
      )}
      {deleting && (
        <DeleteSlotDialog slot={deleting} onClose={() => setDeleting(null)} onError={(error) => session.reportError(error)}
          onDeleted={() => { setDeleting(null); setSaved(t.deleted); refresh() }} />
      )}
      {/* One live region that is always on the page (WCAG 4.1.3). */}
      <div className="team-live" role="status">{saved && <SavedCard text={saved} />}</div>
      {data ? <ScheduleView schedule={data} actions={admin ? { onEdit: open, onDelete: remove, disabled: !online } : undefined} />
        : problem === 'error' ? <ErrorState onRetry={refresh} />
        : offline ? <OfflineState online={online} onRetry={refresh} />
        : <LoadingState title={t.loadingTitle} detail={t.loadingText} />}
    </DashboardShell>
  )
}
