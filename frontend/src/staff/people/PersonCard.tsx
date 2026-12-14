import type { ReactNode } from 'react'
import { useDateFormat } from '../../format/dateTime'
import { useMessages } from '../../i18n'
import { joinSports } from '../roster/sports'
import { PersonPhoto } from './StaffParts'

// The identity block of S-02 and S-03 (Figma 121:3317, 4283:1139): photo, name, student number, type, sport and
// authorization, term and waiver. Only what Staff may see (REQ-NF-19); the emergency contact is S-02's extra.

export type Person = {
  user_id: number
  name: string | null
  student_number: string | null
  type: 'athlete' | 'student' | 'employee' | 'manual' | null
  /** Empty when the athlete has none, and for everyone else. */
  sports: string[]
  authorization: { current: boolean; term: string | null }
  waiver: { accepted_at: string; version: string } | null
  photo_pending: boolean
  /** Names the new photo that waits for Staff approval after the pending mark (#178), or null. */
  new_photo_id?: string | null
  has_photo: boolean
  /** Changes with the saved photo; the photo address carries it so an approved photo shows at once. */
  photo_id?: string | null
  active_session: { id: number; started_at: string } | null
  /** Only in a search's matches, in full (E-219). */
  email?: string | null
}

export function PersonCard({ person, photo, newPhoto, extra, photoAction, onPhotoSettled, showLoadingCaption }: {
  person: Person
  photo: string | null
  /** S-02 with a new photo to approve (Figma 4816:17795): the saved and the new photo side by side. */
  newPhoto?: string
  extra?: ReactNode
  /** S-02's "Marcar foto pendiente", right under the photo (Figma 4846:4664). */
  photoAction?: ReactNode
  onPhotoSettled?: (loaded: boolean) => void
  showLoadingCaption?: boolean
}) {
  const texts = useMessages()
  const t = texts.sessionDetail
  const dates = useDateFormat()
  const authorization = person.authorization.current ? t.authorizationActive : t.authorizationNone

  return (
    <section className="person-card" aria-label={person.name ?? t.photo}>
      {newPhoto ? (
        <div className="person-card__photos">
          {/* The labels stay under both photos, loaded or not (Carlos, 2026-12-09). */}
          <figure className="person-card__photo">
            <PersonPhoto key={photo} src={photo} name={person.name} size="large" caption={t.savedPhoto} />
            <figcaption className="person-card__muted">{t.savedPhoto}</figcaption>
          </figure>
          <figure className="person-card__photo">
            <PersonPhoto key={newPhoto} src={newPhoto} name={person.name} size="large" caption={t.newPhoto} fresh />
            <figcaption className="person-card__muted">{t.newPhoto}</figcaption>
          </figure>
        </div>
      ) : (
        <div className="person-card__photo-column">
          <PersonPhoto key={photo} src={photo} name={person.name} size="large" onSettled={onPhotoSettled} showLoadingCaption={showLoadingCaption} />
          {photoAction}
        </div>
      )}
      <div className="person-card__body">
        <h2 className="person-card__name">{person.name}</h2>
        {person.student_number && <p className="person-card__muted">{t.studentNumber(person.student_number)}</p>}
        {person.type && <span className="team-chip team-chip--invited-outline">{texts.activeSessions.types[person.type]}</span>}
        {newPhoto && <span className="team-chip person-card__pending">{t.pendingTitle}</span>}
        <p className="person-card__line person-card__line--strong">
          {/* An athlete with no sport left shows "Sin deporte" (#346); other people have none to show. */}
          {person.type === 'athlete'
            ? `${joinSports(person.sports, texts.roster.noSport)} · ${authorization}`
            : authorization}
        </p>
        {person.authorization.term && <p className="person-card__muted">{t.term(person.authorization.term)}</p>}
        {person.waiver && <p className="person-card__line">{t.waiver(dates.date(person.waiver.accepted_at))}</p>}
        {extra}
      </div>
    </section>
  )
}
