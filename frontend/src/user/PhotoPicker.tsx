import { TriangleAlert, UserRound } from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Button } from '../components'
import { useMessages } from '../i18n'

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024

/** The kinds of photo problem the registration screens already name (REQ-NF-24). */
export type PhotoProblem = 'failed' | 'format' | 'size'

/**
 * Take or upload the term photo for renewal and the athlete link page (#24), with the same buttons, formats and
 * error texts as the registration photo step. The server converts and checks the file again.
 */
export function PhotoPicker({ photo, onChange, problem, disabled }: {
  photo: File | null
  onChange: (photo: File | null) => void
  problem: PhotoProblem | null
  disabled?: boolean
}) {
  const t = useMessages().registration
  const camera = useRef<HTMLInputElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const [tooBig, setTooBig] = useState(false)
  const [preview, setPreview] = useState('')

  // The preview URL lives until the next photo or until the page leaves.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setTooBig(file.size > MAX_PHOTO_BYTES)
    if (file.size > MAX_PHOTO_BYTES) {
      setPreview('')
      onChange(null)
      return
    }
    setPreview(URL.createObjectURL(file))
    onChange(file)
  }

  const shown = tooBig ? 'size' : problem
  const [title, detail] = shown ? t.photoErrors[shown] : ['', '']

  return <div className="registration-form">
    {shown && <div className="registration-alert" role="alert">
      <p className="registration-alert__title"><TriangleAlert aria-hidden="true" />{title}</p><p>{detail}</p></div>}
    <div className="registration-photo">
      <span className="user-avatar">{photo && preview ? <img src={preview} alt={t.photoPreview} /> : <UserRound size={36} absoluteStrokeWidth aria-hidden="true" />}</span>
      <p className="registration-caption">{photo ? t.photoPreview : t.noPhoto}</p>
    </div>
    <input ref={camera} type="file" accept="image/*" capture="user" hidden onChange={choose} data-testid="camera-input" />
    <input ref={upload} type="file" accept="image/jpeg,image/png,image/heic,image/heif" hidden onChange={choose} data-testid="upload-input" />
    {/* Side by side, "Tomar foto" first (U-08 4643:4618, N-05 4665:3767). */}
    <div className="registration-photo-actions">
      <Button className="user-action" disabled={disabled} onClick={() => camera.current?.click()}>{t.takePhoto}</Button>
      <Button className="user-action" variant="secondary" disabled={disabled} onClick={() => upload.current?.click()}>{t.uploadPhoto}</Button>
    </div>
    <p className="registration-caption">{t.photoFormats}</p>
  </div>
}
