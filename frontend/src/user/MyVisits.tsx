import { useEffect, useState } from 'react'
import { Calendar, Clock } from 'lucide-react'
import { ApiError, apiRequest } from '../api/client'
import { Button } from '../components'
import { useDateFormat } from '../format/dateTime'
import { useMessages } from '../i18n'
import { AccountHeading, UserNotice, UserPage } from './ui'
import { useConnection } from './useConnection'
import type { UserProfile } from './UserApp'
import athleteWaves from './assets/visits-waves-athlete.svg'
import memberWaves from './assets/visits-waves-member.svg'

type Visit = { started_at: string; ended_at: string }
type Loaded = { visits: Visit[]; at: string }

/**
 * U-09 My visits: history (Figma 4099:1272, member 4303:1978), loading (4099:1315), no visits (4099:1350, 4303:2015),
 * error (4099:1396), offline with history (4099:1436) and offline with no data (4099:1483). The history is not kept on
 * the device: what was loaded stays on screen when the connection drops.
 */
export function MyVisits({ profile, ended }: { profile: UserProfile | null; ended: (error: unknown) => boolean }) {
  const { user: t, checkIn } = useMessages()
  const dates = useDateFormat()
  const online = useConnection()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [settled, setSettled] = useState(false)
  const [failed, setFailed] = useState(false)
  const [networkFailed, setNetworkFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const offline = !online || networkFailed
  const member = profile?.account_type !== 'athlete'

  useEffect(() => {
    if (!online) return
    let current = true
    apiRequest<Visit[]>('/user/visits').then((visits) => {
      if (!current) return
      setLoaded({ visits, at: new Date().toISOString() })
      setFailed(false)
      setNetworkFailed(false)
    }).catch((error: unknown) => {
      if (!current || ended(error)) return
      if (error instanceof ApiError && error.code === 'offline') setNetworkFailed(true)
      else setFailed(true)
    }).finally(() => { if (current) setSettled(true) })
    return () => { current = false }
  }, [online, attempt, ended])

  const retry = () => { setFailed(false); setNetworkFailed(false); setSettled(false); setAttempt(attempt + 1) }
  let content
  if (loaded && loaded.visits.length === 0) content = <>
    <UserNotice title={t.noVisits} icon={Calendar} informational>{t.noVisitsText}</UserNotice>
    <a className="button button--primary user-action" href="/check-in">{t.goToCheckIn}</a>
  </>
  else if (loaded) content = <>
    <p>{t.visitsIntro}</p>
    {offline && <p className="user-caption">{t.stale(dates.time(loaded.at))}</p>}
    {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari with VoiceOver drops list semantics under list-style: none */}
    <ul className="user-visits__list" role="list">
      {loaded.visits.map((visit) => <li key={visit.started_at} className="user-visit">
        <div className="user-visit__top">
          <h2>{dates.day(visit.started_at)}</h2>
          <span className="user-visit__duration"><Clock aria-hidden="true" size={14} absoluteStrokeWidth />{duration(visit, t.duration)}</span>
        </div>
        <dl>
          <div><dt>{checkIn.entry}</dt><dd>{dates.time(visit.started_at)}</dd></div>
          <div><dt>{checkIn.exit}</dt><dd>{dates.time(visit.ended_at)}</dd></div>
        </dl>
      </li>)}
    </ul>
  </>
  else if (offline) content = <>
    <UserNotice title={t.noLoadedHistory}>{t.noLoadedHistoryText}</UserNotice>
    <Button className="user-action" disabled={!online} onClick={retry}>{t.retry}</Button>
  </>
  else if (failed) content = <>
    <UserNotice title={t.visitsError}>{t.visitsErrorText}</UserNotice>
    <Button className="user-action" onClick={retry}>{t.retry}</Button>
  </>
  else if (!settled) content = <>
    <p role="status">{t.loadingVisits}</p>
    {[1, 2, 3, 4].map((card) => <div key={card} className="user-visit user-visit--loading" aria-hidden="true">
      <span /><span /><span /><span />
    </div>)}
  </>

  return <UserPage header={false} offline={offline} className={`user-visits ${member ? 'user-visits--member' : ''}`}>
    <img className="user-visits__waves" src={member ? memberWaves : athleteWaves} width={390} height={660} alt="" />
    <AccountHeading title={t.visits} back="/account" backLabel={t.returnToAccount} />
    {content}
  </UserPage>
}

function duration(visit: Visit, format: (hours: number, minutes: number) => string) {
  const minutes = Math.max(0, Math.round((Date.parse(visit.ended_at) - Date.parse(visit.started_at)) / 60_000))
  return format(Math.floor(minutes / 60), minutes % 60)
}
