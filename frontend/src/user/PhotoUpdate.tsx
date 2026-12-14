import { TriangleAlert, UserRound } from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ApiError, apiRequest } from '../api/client'
import { Button } from '../components'
import { useMessages } from '../i18n'
import { useConnection } from './useConnection'
import { UserPage, UserNotice, UserPhoto, UserToast } from './ui'
import type { UserProfile } from './UserApp'
import './registration.css'

// "Actualizar foto" (#24): an athlete's photo for a new term, a missing photo, or a new one after Staff marked the
// current one pending (REQ-F-26, REQ-F-94). The server decides which; after a pending mark the new photo waits for
// Staff (#178). U-02 in Figma: 4668:9228 (upload and review), 4669:5338 (errors), 4673:6247 (access changed).

const MAX_PHOTO_BYTES = 10 * 1024 * 1024

type Mode = 'term' | 'required' | 'pending'

export function PhotoUpdate({ profile, reloadProfile, ended }: {
  profile: UserProfile | null
  reloadProfile: () => Promise<void>
  ended: (error: unknown) => boolean
}) {
  const texts = useMessages()
  const t = texts.photoUpdate
  const r = texts.registration
  const online = useConnection()
  const cameraInput = useRef<HTMLInputElement>(null)
  const uploadInput = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [tooBig, setTooBig] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<'failed' | 'format' | null>(null)
  const [saved, setSaved] = useState<Mode | null>(null)
  const [toastClosed, setToastClosed] = useState(false)
  const [photosSaved, setPhotosSaved] = useState(0)
  const pending = useRef(false)

  // The preview is a local file address; free it when it changes or the screen closes.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const mode = (profile?.photo_update ?? null) as Mode | null

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setProblem(null)
    setSaved(null)
    if (file.size > MAX_PHOTO_BYTES) {
      setPhoto(null)
      setPreview('')
      setTooBig(true)
      return
    }
    setTooBig(false)
    setPhoto(file)
    setPreview(URL.createObjectURL(file))
  }

  async function save() {
    if (!photo || !mode || !online || pending.current) return
    pending.current = true
    setSaving(true)
    setProblem(null)
    const form = new FormData()
    form.append('photo', photo)
    try {
      await apiRequest('/user/photo-update', { method: 'POST', body: form })
      setSaved(mode)
      setToastClosed(false)
      setPhotosSaved((count) => count + 1)
      setPhoto(null)
      setPreview('')
      await reloadProfile().catch(() => undefined)
    } catch (error) {
      if (ended(error)) return
      const code = error instanceof ApiError ? error.code : ''
      setProblem(code === 'validation_failed' || code === 'registration_photo_invalid' ? 'format' : 'failed')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  const term = profile?.authorization?.term ?? profile?.photo_update_term
  const shown = tooBig ? 'size' : problem
  const [errorTitle, errorDetail] = shown === 'size' ? r.photoErrors.size : shown === 'format' ? r.photoErrors.format : shown ? [t.failed, ''] : ['', '']

  return <UserPage header={false} current="check-in" offline={!online} offlineText={t.offline} className="registration photo-update">
    <h1 tabIndex={-1}>{t.title}</h1>
    <UserToast text={saved && !toastClosed ? t.saved[saved] : null} onClose={() => setToastClosed(true)} />
    {(mode || saved) && <div className="photo-update-account">
      {/* The key loads the photo again after a save: its address never changes. */}
      <UserPhoto key={photosSaved} iconSize={24} />
      <div><p className="photo-update-account__name">{profile?.name ?? profile?.email}</p><p>{t.account}</p></div>
    </div>}
    {!mode && !saved ? <>
      <UserNotice title={t.nothingTitle} />
      <a className="button user-action" href="/check-in">{t.toCheckIn}</a>
    </> : !mode ? (
      <a className="button user-action" href="/check-in">{t.toCheckIn}</a>
    ) : (
      <div className="registration-form">
        <p>{t.intro}</p>
        <div className="photo-update-term">
          {term && <p className="photo-update-term__name">{t.term(term)}</p>}
          <p>{t.historyKept}</p>
        </div>
        {mode === 'pending' && profile?.new_photo_waiting && !saved && <UserNotice title={t.waitingTitle}>{t.waitingText}</UserNotice>}
        {shown && <div className="registration-alert" role="alert">
          <p className="registration-alert__title"><TriangleAlert aria-hidden="true" />{errorTitle}</p>{errorDetail && <p>{errorDetail}</p>}</div>}
        <div className="registration-photo">
          <span className="user-avatar">{preview ? <img src={preview} alt={r.photoPreview} /> : <UserRound size={36} absoluteStrokeWidth aria-hidden="true" />}</span>
          <p className="registration-caption">{photo ? r.photoPreview : r.noPhoto}</p>
        </div>
        <input ref={cameraInput} type="file" accept="image/*" capture="user" hidden onChange={choose} data-testid="camera-input" />
        <input ref={uploadInput} type="file" accept="image/jpeg,image/png,image/heic,image/heif" hidden onChange={choose} data-testid="upload-input" />
        <div className="photo-update-actions">
          <Button className="user-action" onClick={() => cameraInput.current?.click()}>{r.takePhoto}</Button>
          <Button className="user-action" variant="secondary" onClick={() => uploadInput.current?.click()}>{r.uploadPhoto}</Button>
        </div>
        <p className="registration-caption">{r.photoFormats}</p>
        {mode !== 'pending' && <p className="registration-caption">{t.note}</p>}
        <Button className="user-action" aria-disabled={!photo || !online || saving || undefined} onClick={() => void save()}>
          {saving ? t.saving : t.save}
        </Button>
      </div>
    )}
  </UserPage>
}
