import { useEffect, useRef, useState } from 'react'
import { ApiError, apiRequest } from '../api/client'
import { Button } from '../components'
import { errorText, useMessages } from '../i18n'
import { PhotoPicker, type PhotoProblem } from './PhotoPicker'
import { UserLoading, UserNotice, UserPage } from './ui'
import { useConnection } from './useConnection'
import './registration.css'

// The page the "Soy atleta" email opens (N-05 for an existing account, diagram 7, REQ-F-80, #24). The link names the
// account, so it needs no sign-in and never signs anyone in. It asks only for the photo. No Figma frame yet.

type LinkError = keyof ReturnType<typeof useMessages>['access']['linkErrors']
const LINK_ERRORS: Record<string, LinkError> = {
  athlete_link_invalid: 'invalid', athlete_link_expired: 'expired', athlete_link_used: 'used',
  athlete_link_replaced: 'replaced', roster_record_claimed: 'claimed', authorization_active: 'active',
}

type View = { state: 'checking' } | { state: 'broken'; error: LinkError } | { state: 'failed' } | { state: 'ready'; name: string } | { state: 'done'; signedIn: boolean }

export function AthleteLink({ navigate }: { navigate: (path: string) => void }) {
  const texts = useMessages()
  const t = texts.access
  const online = useConnection()
  const token = new URLSearchParams(window.location.search).get('token') ?? ''
  const [view, setView] = useState<View>({ state: 'checking' })
  const [attempt, setAttempt] = useState(0)
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoProblem, setPhotoProblem] = useState<PhotoProblem | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  useEffect(() => {
    if (!online) return
    let current = true
    apiRequest<{ name: string }>('/user/athlete-link/validate', { method: 'POST', body: { token } }).then(
      ({ name }) => { if (current) setView({ state: 'ready', name }) },
      (error: unknown) => { if (current) setView(refusal(error)) },
    )
    return () => { current = false }
  }, [online, token, attempt])

  function refusal(error: unknown): View {
    const code = error instanceof ApiError ? error.code : ''
    return LINK_ERRORS[code] ? { state: 'broken', error: LINK_ERRORS[code] } : { state: 'failed' }
  }

  async function save() {
    if (sending.current || !online || !photo) return
    sending.current = true
    setBusy(true)
    setProblem('')
    setPhotoProblem(null)
    const body = new FormData()
    body.append('token', token)
    body.append('photo', photo)
    try {
      const { signed_in } = await apiRequest<{ signed_in: boolean }>('/user/athlete-link/complete', { method: 'POST', body })
      setView({ state: 'done', signedIn: signed_in })
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError('server_error', 500)
      const photoRule = failure.code === 'validation_failed' ? failure.details?.photo?.[0] : undefined
      if (photoRule) setPhotoProblem(photoRule === 'mimetypes' ? 'format' : photoRule === 'max' ? 'size' : 'failed')
      else if (failure.code === 'registration_photo_invalid' || failure.code === 'registration_photo_failed') setPhotoProblem('failed')
      else if (LINK_ERRORS[failure.code]) setView(refusal(failure))
      else setProblem(errorText(texts, failure.code, failure.status))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return <div className="registration registration--step">
    <UserPage large back="/sign-in" offline={!online}>
      {view.state === 'checking' ? <UserLoading detail={t.linkChecking} />
        : view.state === 'broken' ? <>
          <h1 tabIndex={-1}>{t.linkTitle}</h1>
          <UserNotice title={t.linkErrors[view.error]}>{view.error === 'expired' || view.error === 'replaced' ? t.athleteStepText : ''}</UserNotice>
          <a className="button button--primary user-action" href="/sign-in">{t.signIn}</a>
        </>
          : view.state === 'failed' ? <>
            <h1 tabIndex={-1}>{t.linkTitle}</h1>
            <UserNotice title={texts.states.errorTitle}>{texts.states.errorDetail}</UserNotice>
            <Button className="user-action" disabled={!online} onClick={() => { setView({ state: 'checking' }); setAttempt((n) => n + 1) }}>{texts.states.retry}</Button>
          </>
            : view.state === 'done' ? <>
              <h1 tabIndex={-1}>{t.linkDoneTitle}</h1>
              {view.signedIn
                ? <Button className="user-action" onClick={() => navigate('/check-in')}>{t.continue}</Button>
                : <><p>{t.linkDoneSignedOut}</p><a className="button button--primary user-action" href="/sign-in">{t.signIn}</a></>}
            </>
              : <>
                <h1 tabIndex={-1}>{t.linkTitle}</h1>
                <p>{t.linkHello(view.name)}</p>
                <p className="registration-caption">{t.photoText}</p>
                <PhotoPicker photo={photo} problem={photoProblem} disabled={busy} onChange={(file) => { setPhoto(file); setPhotoProblem(null) }} />
                <div role="status">{busy ? <p>{t.saving}</p> : problem && <p className="registration-field-error">{problem}</p>}</div>
                <Button className="user-action" disabled={!online || busy || !photo} onClick={() => void save()}>{t.linkSave}</Button>
              </>}
    </UserPage>
  </div>
}
