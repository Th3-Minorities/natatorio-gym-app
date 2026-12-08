import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../api/client'
import { Button, TextField } from '../components'
import { errorText, fieldErrorText, useLocale, useMessages } from '../i18n'
import { PhotoPicker, type PhotoProblem } from './PhotoPicker'
import { UserLoading, UserNotice, UserPage } from './ui'
import { useConnection } from './useConnection'
import './registration.css'

// U-07 No-authorization home, with U-08 renewal and U-06 "Soy atleta" (diagrams 6 and 7, REQ-F-20, REQ-F-23, #24).
// No Figma frames yet: built from the registration screens and their texts.

type Access = { status: 'active' | 'expired' | 'none'; contact_number: string }
type Renewal = { number: string; masked_email: string; same_email: boolean }
type Load = { state: 'loading' } | { state: 'failed'; offline: boolean } | { state: 'ready'; access: Access }

/** The message for a refused lookup, with the gym's phone when the server sends it (REQ-F-73). */
function useProblemText() {
  const texts = useMessages()
  return (error: unknown) => {
    const failure = error instanceof ApiError ? error : new ApiError('server_error', 500)
    const phone = failure.details?.contact_number?.[0]
    const text = errorText(texts, failure.code, failure.status)
    return phone ? `${text} ${texts.access.contact(phone)}` : text
  }
}

export function Access({ path, navigate, ended, reloadProfile }: {
  path: string
  navigate: (path: string) => void
  ended: (error: unknown) => boolean
  reloadProfile: () => Promise<void>
}) {
  const t = useMessages().access
  const states = useMessages().states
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
  return <UserPage header={false} current="check-in" offline={offline} className="registration registration--step">
    {load.state === 'loading' ? <UserLoading detail={t.loading} />
      : load.state === 'failed' ? <>
        <h1 tabIndex={-1}>{t.title}</h1>
        <UserNotice title={load.offline ? states.offlineTitle : states.errorTitle}>
          {load.offline ? states.offlineRetryText : states.errorDetail}</UserNotice>
        <Button className="user-action" disabled={!online} onClick={() => { setLoad({ state: 'loading' }); setAttempt((n) => n + 1) }}>{states.retry}</Button>
      </>
        : load.access.status === 'active' ? <>
          <h1 tabIndex={-1}>{t.activeTitle}</h1><p>{t.activeText}</p>
          <a className="button button--primary user-action" href="/check-in">{t.goCheckIn}</a>
        </>
          : path === '/access/athlete'
            ? <AthleteStep access={load.access} offline={offline} ended={ended} />
            : <Home access={load.access} offline={offline} ended={ended} navigate={navigate} reloadProfile={reloadProfile} />}
  </UserPage>
}

function Home({ access, offline, ended, navigate, reloadProfile }: {
  access: Access; offline: boolean; ended: (error: unknown) => boolean; navigate: (path: string) => void; reloadProfile: () => Promise<void>
}) {
  const t = useMessages().access
  const texts = useMessages()
  const problemText = useProblemText()
  const [number, setNumber] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [renewal, setRenewal] = useState<Renewal | null>(null)
  const sending = useRef(false)

  async function lookup(event: FormEvent) {
    event.preventDefault()
    if (sending.current || offline) return
    if (!number.trim()) { setFieldError(texts.validation.required); return }
    sending.current = true
    setBusy(true)
    setProblem('')
    setFieldError('')
    try {
      const found = await apiRequest<{ masked_email: string; same_email: boolean }>('/user/renewal/lookup', { method: 'POST', body: { authorization_number: number.trim() } })
      setRenewal({ number: number.trim(), ...found })
    } catch (error) {
      if (ended(error)) return
      const rule = error instanceof ApiError && error.code === 'validation_failed' ? error.details?.authorization_number?.[0] : undefined
      if (rule) setFieldError(fieldErrorText(texts, rule))
      else setProblem(problemText(error))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  if (renewal) return <RenewStep renewal={renewal} offline={offline} ended={ended} reloadProfile={reloadProfile} navigate={navigate}
    onBack={() => setRenewal(null)} />

  const expired = access.status === 'expired'
  return <>
    <h1 tabIndex={-1}>{t.title}</h1>
    <UserNotice title={expired ? t.expiredTitle : t.noneTitle}>{expired ? t.expiredText : t.noneText}</UserNotice>
    <p className="registration-caption">{t.checkInOff}</p>
    <form className="registration-form" noValidate onSubmit={(event) => void lookup(event)}>
      <h2>{t.numberTitle}</h2>
      <TextField label={t.numberLabel} value={number} maxLength={20} autoComplete="off" required disabled={offline}
        error={fieldError || undefined} aria-describedby="access-number-help" onChange={(event) => { setNumber(event.target.value); setFieldError('') }} />
      <p id="access-number-help" className="registration-caption">{t.numberHelp}</p>
      <div role="status">{problem && <p className="registration-field-error">{problem}</p>}</div>
      <Button className="user-action" type="submit" disabled={offline || busy}>{t.lookup}</Button>
    </form>
    <h2>{t.athleteTitle}</h2>
    <a className="button button--secondary user-action" href="/access/athlete">{t.athleteAction}</a>
    <p className="registration-caption">{t.contact(access.contact_number)}</p>
  </>
}

function RenewStep({ renewal, offline, ended, reloadProfile, navigate, onBack }: {
  renewal: Renewal; offline: boolean; ended: (error: unknown) => boolean; reloadProfile: () => Promise<void>; navigate: (path: string) => void; onBack: () => void
}) {
  const t = useMessages().access
  const problemText = useProblemText()
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoProblem, setPhotoProblem] = useState<PhotoProblem | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const sending = useRef(false)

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
      setDone(true)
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

  if (done) return <>
    <h1 tabIndex={-1}>{t.renewedTitle}</h1>
    <Button className="user-action" onClick={() => navigate('/check-in')}>{t.goCheckIn}</Button>
  </>

  return <>
    <h1 tabIndex={-1}>{t.renewTitle}</h1>
    <p>{t.paidEmail(renewal.masked_email)}</p>
    <p className="registration-caption">{renewal.same_email ? t.sameEmail : t.otherEmail}</p>
    <h2>{t.photoTitle}</h2>
    <p className="registration-caption">{t.photoText}</p>
    <PhotoPicker photo={photo} problem={photoProblem} disabled={busy} onChange={(file) => { setPhoto(file); setPhotoProblem(null) }} />
    <div role="status">{busy ? <p>{t.saving}</p> : problem && <p className="registration-field-error">{problem}</p>}</div>
    <Button className="user-action" disabled={offline || busy || !photo} onClick={() => void confirm()}>{t.confirm}</Button>
    <Button className="user-action" variant="secondary" disabled={busy} onClick={onBack}>{t.changeNumber}</Button>
  </>
}

function AthleteStep({ access, offline, ended }: { access: Access; offline: boolean; ended: (error: unknown) => boolean }) {
  const t = useMessages().access
  const texts = useMessages()
  const locale = useLocale()
  const problemText = useProblemText()
  const [number, setNumber] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<{ masked_email: string; resend_in: number } | null>(null)
  const [wait, setWait] = useState(0)
  const sending = useRef(false)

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
    setProblem('')
    setFieldError('')
    try {
      const result = await apiRequest<{ masked_email: string; resend_in: number }>('/user/athlete/lookup', { method: 'POST', body: { student_number: digits, locale } })
      setSent(result)
      setWait(result.resend_in)
    } catch (error) {
      if (ended(error)) return
      setProblem(problemText(error))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  if (sent) return <>
    <h1 tabIndex={-1}>{t.sentTitle}</h1>
    <p role="status">{t.sentText(sent.masked_email)}</p>
    {wait > 0 && <p className="registration-caption">{t.resendIn(wait)}</p>}
    <div role="status">{problem && <p className="registration-field-error">{problem}</p>}</div>
    <Button className="user-action" variant="secondary" disabled={offline || busy || wait > 0} onClick={() => void send()}>{t.resend}</Button>
    <a className="button button--secondary user-action" href="/access">{t.back}</a>
  </>

  return <>
    <h1 tabIndex={-1}>{t.athleteStepTitle}</h1>
    <p>{t.athleteStepText}</p>
    <form className="registration-form" noValidate onSubmit={(event) => void send(event)}>
      <TextField label={t.studentLabel} value={number} inputMode="numeric" maxLength={11} autoComplete="off" required disabled={offline}
        error={fieldError || undefined} aria-describedby="access-student-help" onChange={(event) => { setNumber(event.target.value); setFieldError('') }} />
      <p id="access-student-help" className="registration-caption">{t.studentHelp}</p>
      <div role="status">{problem && <p className="registration-field-error">{problem}</p>}</div>
      <Button className="user-action" type="submit" disabled={offline || busy}>{t.send}</Button>
    </form>
    <a className="button button--secondary user-action" href="/access">{t.back}</a>
    <p className="registration-caption">{t.contact(access.contact_number)}</p>
  </>
}
