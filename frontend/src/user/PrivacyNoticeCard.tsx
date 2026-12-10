import { Button } from '../components'
import { useMessages } from '../i18n'
import { UserNotice } from './ui'
import './registration.css'

/** The N-08 notice card, drawn the same in registration and in My account. */
export function PrivacyNoticeCard({ draft, linked = false }: { draft: boolean; linked?: boolean }) {
  const t = useMessages().registration
  return <section className="registration-notice" aria-label={t.privacy}>
    <div className="registration-notice-heading"><h2>{linked ? <a href="/privacy">{t.privacy}</a> : t.privacy}</h2>{draft && <span>{t.draft}</span>}</div>
    <p>{t.provisional}</p><p>{t.pendingNotice}</p><p>{t.pendingApproval}</p>
  </section>
}

/** The red "No pudimos mostrar el aviso" card with Reintentar and Volver, shown when the notice cannot be loaded. */
export function PrivacyNoticeError({ onRetry, back }: { onRetry: () => void; back: string }) {
  const { registration: t, user: u } = useMessages()
  return <>
    <UserNotice title={t.errorTitle} danger>{t.errorDetail}</UserNotice>
    <Button className="user-action" onClick={onRetry}>{u.retry}</Button>
    <a href={back} className="button button--secondary user-action">{u.back}</a>
  </>
}
