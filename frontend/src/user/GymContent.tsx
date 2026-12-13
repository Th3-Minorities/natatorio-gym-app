import { Megaphone, Phone, TriangleAlert } from 'lucide-react'
import { useCallback, type ReactNode } from 'react'
import { Button } from '../components'
import { textFor, titleFor, useContent, type FacilityInformation, type Notice } from '../content/content'
import { useDateFormat } from '../format/dateTime'
import { useLocale, useMessages } from '../i18n'
import { AccountHeading, UserLoading, UserPage } from './ui'
import './gym.css'

// C-03 Notices and C-04 Facility information on the phone (#200, #349), from Gimnasio. Every signed-in User reads them,
// also without a current authorization (REQ-F-55). Phone frames: C-03 4816:21468 and 4816:21513, C-04 4816:21940.

type Ended = (error: unknown) => boolean

/** The shared frame: back to Gimnasio, the title, and the states every content screen has. */
function ContentPage<T>({ title, loadingText, path, ended, children }: {
  title: string; loadingText: string; path: string; ended: Ended; children: (data: T) => ReactNode
}) {
  const texts = useMessages()
  const t = texts.content
  const dates = useDateFormat()
  const report = useCallback((error: unknown) => { ended(error) }, [ended])
  const { data, status, loadedAt, stale, online, retry } = useContent<T>(path, report)

  return <UserPage header={false} current="gym" offline={!online} className="gym gym-content">
    <AccountHeading title={title} back="/gym" backLabel={texts.user.back} />
    {stale && loadedAt && <p className="gym-caption" role="status">{t.stale(dates.time(loadedAt))}</p>}
    {data !== null ? children(data)
      : status === 'loading' ? <UserLoading detail={loadingText} />
      : <div className="gym-content__problem" role={status === 'error' ? 'alert' : 'status'}>
        <TriangleAlert aria-hidden="true" />
        <p>{status === 'offline' ? texts.states.offlineTitle : t.failed}</p>
        <Button variant="secondary" disabled={!online} onClick={retry}>{texts.states.retry}</Button>
      </div>}
  </UserPage>
}

export function GymNotices({ ended }: { ended: Ended }) {
  const t = useMessages().content
  const locale = useLocale()
  const dates = useDateFormat()

  return <ContentPage<{ notices: Notice[] }> title={t.noticesTitle} loadingText={t.noticesLoading}
    path="/user/notices" ended={ended}>
    {({ notices }) => notices.length === 0
      ? <section className="gym-content__card gym-content__card--empty"><h2>{t.noticesEmptyTitle}</h2><p>{t.noticesEmptyText}</p></section>
      : <ul className="gym-content__list">
        {notices.map((notice) => <li key={notice.id} className="gym-content__card">
          <Megaphone aria-hidden="true" />
          <div>
            <p className="gym-content__text">{textFor(locale, notice)}</p>
            <p className="gym-caption">{notice.shown_until
              ? t.range(dates.date(notice.shown_from), dates.date(notice.shown_until))
              : t.since(dates.date(notice.shown_from))}</p>
          </div>
        </li>)}
      </ul>}
  </ContentPage>
}

export function GymInformation({ ended }: { ended: Ended }) {
  const t = useMessages().content
  const locale = useLocale()

  return <ContentPage<FacilityInformation> title={t.informationTitle} loadingText={t.informationLoading}
    path="/user/facility-information" ended={ended}>
    {({ topics, contact_number, contact_email }) => <>
      {topics.length === 0 && <section className="gym-content__card gym-content__card--empty"><p>{t.topicEmpty}</p></section>}
      {topics.map((topic) => <section key={topic.id} className="gym-content__card gym-content__card--topic" aria-labelledby={`topic-${topic.id}`}>
        <h2 id={`topic-${topic.id}`}>{titleFor(locale, topic)}</h2>
        <p className={textFor(locale, topic) ? 'gym-content__text' : undefined}>{textFor(locale, topic) ?? t.topicEmpty}</p>
      </section>)}
      <section className="gym-content__card gym-content__card--contact" aria-labelledby="topic-contact">
        <h2 id="topic-contact"><Phone aria-hidden="true" />{t.contactTitle}</h2>
        <a className="button button--secondary gym-content__call" href={`tel:${contact_number.replace(/[^\d+]/g, '')}`}>{t.call(contact_number)}</a>
        {contact_email && <a className="button button--secondary gym-content__call" href={`mailto:${encodeURIComponent(contact_email).replace('%40', '@')}`}>{t.writeTo(contact_email)}</a>}
      </section>
    </>}
  </ContentPage>
}
