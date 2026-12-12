import { TriangleAlert, WifiOff } from 'lucide-react'
import { Button } from '../components'
import { useDateFormat } from '../format/dateTime'
import { useMessages } from '../i18n'
import { ScheduleView } from '../schedule/ScheduleView'
import { useSchedule } from '../schedule/useSchedule'
import { AccountHeading, UserPage } from './ui'
import './gym.css'

// C-02 Schedules from Gimnasio (REQ-F-55, #199). Signed-in Users read it with or without a gym authorization
// (E-183). Without a connection a loaded schedule stays with "not current" (SM-6).

export function Schedule({ ended }: { ended: (error: unknown) => boolean }) {
  const messages = useMessages()
  const t = messages.schedule
  const states = useMessages().states
  const dates = useDateFormat()
  const { data, problem, offline, online, refresh } = useSchedule('/user/schedule', ended)
  const empty = data && data.weekly.length === 0 && data.dated.length === 0

  return <UserPage header={false} current="gym" offline={offline} className="gym">
    {/* Back to Gimnasio, as C-05 does, so the screen has a way out besides the tab bar. */}
    <AccountHeading title={t.title} back="/gym" backLabel={messages.userStatistics.back} />
    {data ? <>
      <p role="status">{offline || problem ? t.stale(dates.time(data.updated_at)) : t.updated(dates.time(data.updated_at, true))}</p>
      {empty ? <section className="state"><h2 className="state__title">{t.emptyTitle}</h2><p className="state__detail">{t.emptyText}</p></section>
        : <ScheduleView schedule={data} />}
    </> : offline || problem ? <section className="state" role="status">
      {offline ? <WifiOff aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
      <h2 className="state__title">{offline ? states.offlineTitle : states.errorTitle}</h2>
      <p className="state__detail">{offline ? states.offlineRetryText : states.errorDetail}</p>
      <Button aria-disabled={!online || undefined} onClick={() => online && refresh()}>{states.retry}</Button>
    </section> : <section className="state" role="status"><h2 className="state__title">{t.loadingTitle}</h2><p className="state__detail">{t.loadingText}</p></section>}
  </UserPage>
}
