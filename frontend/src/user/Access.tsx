import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../api/client'
import { Button, TextField } from '../components'
import { errorText, fieldErrorText, useLocale, useMessages } from '../i18n'
import { PhotoPicker, type PhotoProblem } from './PhotoPicker'
import { UserLoading, UserPage } from './ui'
import { useConnection } from './useConnection'
import weightBench from './assets/weight-bench.svg'
import './checkIn.css'
import './registration.css'

// U-07 No-authorization home, with U-08 renewal and U-06 "Soy atleta" (diagrams 6 and 7, REQ-F-20, REQ-F-23, #24).
// Figma: U-07 4631:4458 and 4672:10003, U-08 4643:4618 and 4647:8469, U-06 4658:4972 and 4672:5581.

type Access = { status: 'active' | 'expired' | 'none'; contact_number: string }
type Renewal = { number: string; masked_email: string; term: string }
type Load = { state: 'loading' } | { state: 'failed'; offline: boolean } | { state: 'ready'; access: Access }

/** The text for a refused lookup, with the gym's phone when the server sends it (REQ-F-73). */
function useProblemText() {
  const texts = useMessages()
  return (error: unknown) => {
    const failure = error instanceof ApiError ? error : new ApiError('server_error', 500)
    const phone = failure.details?.contact_number?.[0]
    if (phone && failure.code === 'registration_number_unavailable') return texts.registration.numberUnavailable(phone)
    if (phone && failure.code === 'student_not_on_roster') return texts.registration.student.notOnRoster(phone)
    if (failure.code === 'roster_record_claimed') return texts.access.linkErrors.claimed
    return errorText(texts, failure.code, failure.status)
  }
}

/** "Ayuda: 265-3866" calls the gym (4631:4579). */
function HelpLink({ phone }: { phone: string }) {
  const help = useMessages().registration.unavailable.help
  return phone ? <a className="button button--link user-action" href={`tel:${phone}`}>{help(phone)}</a> : null
}

/** "Motivo de acceso" card: gold for an expired authorization, red for any other cause (4631:4525, 4631:4658). */
function Reason({ title, text, kind }: { title: string; text?: string; kind: 'expired' | 'none' }) {
  return <div className={`access-reason access-reason--${kind}`}>
    <p className="access-reason__title">{title}</p>{text && <p>{text}</p>}
  </div>
}

// 4672:10459 "Sin conexión" with no status known yet: the neutral reason, the field and Continuar disabled.
const UNKNOWN: Access = { status: 'none', contact_number: '' }

export function Access({ path, navigate, ended, reloadProfile }: {
  path: string
  navigate: (path: string) => void
  ended: (error: unknown) => boolean
  reloadProfile: () => Promise<void>
}) {
  const texts = useMessages()
  const t = texts.access
  const online = useConnection()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!online) return
    let current = true
    apiRequest<Access>('/user/access').then(
      (access) => { if (current) setLoad({ state: 'ready', access }) },
      (error: unknown) => {
        if (!current || ended(error)) return
        setLoad({ state: 'failed', offline: error instanceof ApiError && error.code === 'offline' })
      },
    )
    return () => { current = false }
  }, [online, ended, attempt])

  const offline = !online || (load.state === 'failed' && load.offline)
  const access = load.state === 'ready' ? load.access : null
  return <UserPage header={false} current="check-in" offline={offline} className="registration registration--step access">
    {access?.status === 'active' ? <>
      <h1 tabIndex={-1}>{t.activeTitle}</h1>
      <a className="button button--primary user-action" href="/check-in">{t.goCheckIn}</a>
    </>
      : access && path === '/access/athlete' ? <AthleteStep access={access} offline={offline} ended={ended} />
        : access || offline ? <Home access={access ?? UNKNOWN} unverified={!access} offline={offline} ended={ended} navigate={navigate} reloadProfile={reloadProfile} />
          : load.state === 'loading' ? <UserLoading detail={t.loading} />
            : <>
              <h1 tabIndex={-1}>{texts.user.checkIn}</h1>
              <Reason title={texts.states.errorTitle} text={texts.states.errorDetail} kind="none" />
              <Button className="user-action" onClick={() => { setLoad({ state: 'loading' }); setAttempt((n) => n + 1) }}>{texts.states.retry}</Button>
            </>}
  </UserPage>
}

function Home({ access, unverified, offline, ended, navigate, reloadProfile }: {
  access: Access; unverified: boolean; offline: boolean; ended: (error: unknown) => boolean; navigate: (path: string) => void; reloadProfile: () => Promise<void>
}) {
  const texts = useMessages()
  const t = texts.access
  const problemText = useProblemText()
  const [number, setNumber] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [busy, setBusy] = useState(false)
  const [renewal, setRenewal] = useState<Renewal | null>(null)
  const sending = useRef(false)

  async function lookup(event: FormEvent) {
    event.preventDefault()
    if (sending.current || offline) return
    if (!number.trim()) { setFieldError(texts.validation.required); return }
    sending.current = true
    setBusy(true)
    setFieldError('')
    try {
      const found = await apiRequest<{ masked_email: string; term: string }>('/user/renewal/lookup', { method: 'POST', body: { authorization_number: number.trim() } })
      setRenewal({ number: number.trim(), ...found })
    } catch (error) {
      if (ended(error)) return
      const rule = error instanceof ApiError && error.code === 'validation_failed' ? error.details?.authorization_number?.[0] : undefined
      // 4672:10148: a refused number shows under the field.
      setFieldError(rule ? fieldErrorText(texts, rule) : problemText(error))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  if (renewal) return <RenewStep renewal={renewal} offline={offline} ended={ended} reloadProfile={reloadProfile} navigate={navigate} />

  const expired = access.status === 'expired'
  return <>
    <h1 tabIndex={-1}>{texts.user.checkIn}</h1>
    <div className="check-in-panel access-panel">
      <div><h2>{t.unavailableTitle}</h2></div>
      <div className="check-in-panel__art"><img src={weightBench} alt="" width="142.2" height="146.062" /></div>
    </div>
    {unverified ? <Reason title={t.offlineTitle} kind="none" />
      : <Reason title={expired ? t.expiredTitle : t.noneTitle} kind={expired ? 'expired' : 'none'}
        text={expired ? t.expiredText : undefined} />}
    <form className="registration-form" noValidate onSubmit={(event) => void lookup(event)}>
      <TextField label={texts.registration.unavailable.label} placeholder={t.numberPlaceholder} value={number} maxLength={20} autoComplete="off" required
        disabled={offline} error={fieldError || undefined} aria-describedby="access-number-help" onChange={(event) => { setNumber(event.target.value); setFieldError('') }} />
      <p id="access-number-help" className="registration-caption">{t.numberHelp}</p>
      <Button className="user-action" type="submit" disabled={offline || busy}>{t.lookup}</Button>
      <a className="button button--secondary user-action" href="/access/athlete">{t.athleteAction}</a>
      <HelpLink phone={access.contact_number} />
    </form>
  </>
}

function RenewStep({ renewal, offline, ended, reloadProfile, navigate }: {
  renewal: Renewal; offline: boolean; ended: (error: unknown) => boolean; reloadProfile: () => Promise<void>; navigate: (path: string) => void
}) {
  const t = useMessages().access
  const problemText = useProblemText()
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoProblem, setPhotoProblem] = useState<PhotoProblem | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const title = useRef<HTMLHeadingElement>(null)

  // The number form that had focus is gone: the new title takes it, as when a page opens (WCAG 2.4.3).
  useEffect(() => title.current?.focus(), [])

  async function confirm() {
    if (sending.current || offline || !photo) return
    sending.current = true
    setBusy(true)
    setProblem('')
    setPhotoProblem(null)
    const body = new FormData()
    body.append('authorization_number', renewal.number)
    body.append('photo', photo)
    try {
      await apiRequest('/user/renewal/complete', { method: 'POST', body })
      await reloadProfile().catch(() => undefined)
      // 4643:4618 notes: success goes to U-01.
      navigate('/check-in')
    } catch (error) {
      if (ended(error)) return
      const failure = error instanceof ApiError ? error : new ApiError('server_error', 500)
      const photoRule = failure.code === 'validation_failed' ? failure.details?.photo?.[0] : undefined
      if (photoRule) setPhotoProblem(photoRule === 'mimetypes' ? 'format' : photoRule === 'max' ? 'size' : 'failed')
      else if (failure.code === 'registration_photo_invalid' || failure.code === 'registration_photo_failed') setPhotoProblem('failed')
      else setProblem(problemText(error))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return <>
    <h1 ref={title} tabIndex={-1}>{t.renewTitle}</h1>
    <p>{t.renewIntro}</p>
    <div className="access-found">
      <p className="access-found__title">{t.found}</p>
      <p>{t.paidEmail(renewal.masked_email)}</p>
      <p>{t.term(renewal.term)}</p>
    </div>
    <h2 className="access-label">{t.photoTitle}</h2>
    <PhotoPicker photo={photo} problem={photoProblem} disabled={busy} onChange={(file) => { setPhoto(file); setPhotoProblem(null) }} />
    <p className="registration-caption">{t.photoText}</p>
    <div role="status">{busy ? <p>{t.saving}</p> : problem && <p className="registration-field-error">{problem}</p>}</div>
    <Button className="user-action" disabled={offline || busy || !photo} onClick={() => void confirm()}>{t.confirm}</Button>
  </>
}

function AthleteStep({ access, offline, ended }: { access: Access; offline: boolean; ended: (error: unknown) => boolean }) {
  const texts = useMessages()
  const t = texts.access
  const link = texts.registration.athlete
  const locale = useLocale()
  const problemText = useProblemText()
  const [number, setNumber] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<{ masked_email: string; resend_in: number } | null>(null)
  const [wait, setWait] = useState(0)
  const sending = useRef(false)
  const title = useRef<HTMLHeadingElement>(null)
  const shownSent = useRef(sent)

  // "Revisa tu correo" and Cambiar número each replace the step: focus goes to the new title (WCAG 2.4.3).
  useEffect(() => {
    if (shownSent.current === sent) return
    shownSent.current = sent
    title.current?.focus()
  }, [sent])

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((seconds) => seconds - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  async function send(event?: FormEvent) {
    event?.preventDefault()
    if (sending.current || offline) return
    const digits = number.replace(/\D/g, '')
    if (digits.length !== 9) { setFieldError(texts.validation.digits); return }
    sending.current = true
    setBusy(true)
    setFieldError('')
    try {
      const result = await apiRequest<{ masked_email: string; resend_in: number }>('/user/athlete/lookup', { method: 'POST', body: { student_number: digits, locale } })
      setSent(result)
      setWait(result.resend_in)
    } catch (error) {
      if (ended(error)) return
      // 4672:5581 "Número / roster": the refusal shows under the field.
      setFieldError(problemText(error))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  if (sent) return <>
    <h1 ref={title} tabIndex={-1}>{link.sentTitle}</h1>
    <p role="status">{link.sentIntro}</p>
    <div className="access-found">
      <p className="access-found__title">{sent.masked_email}</p>
      <p>{t.sentDetail}</p>
    </div>
    <p>{link.spam}</p>
    <Button className="user-action" variant="secondary" disabled={offline || busy || wait > 0} onClick={() => void send()}>
      {wait > 0 ? link.resendIn(`${String(Math.floor(wait / 60)).padStart(2, '0')}:${String(wait % 60).padStart(2, '0')}`) : link.request}</Button>
    <Button className="user-action" variant="secondary" onClick={() => setSent(null)}>{texts.registration.student.changeNumber}</Button>
    <HelpLink phone={access.contact_number} />
  </>

  return <>
    <h1 ref={title} tabIndex={-1}>{t.athleteStepTitle}</h1>
    <p>{t.athleteStepText}</p>
    <form className="registration-form" noValidate onSubmit={(event) => void send(event)}>
      <TextField label={texts.registration.student.label} placeholder={t.studentPlaceholder} value={number} inputMode="numeric" maxLength={11} autoComplete="off"
        required disabled={offline} error={fieldError || undefined} aria-describedby="access-student-help"
        onChange={(event) => { setNumber(event.target.value); setFieldError('') }} />
      <p id="access-student-help" className="registration-caption">{t.studentHelp}</p>
      <Button className="user-action" type="submit" disabled={offline || busy}>{t.send}</Button>
      <a className="button button--secondary user-action" href="/access">{t.back}</a>
      <HelpLink phone={access.contact_number} />
    </form>
  </>
}
