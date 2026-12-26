import { useId, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, Modal, TextField } from '../../components'
import { fieldErrorText, useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import type { SyncStatus } from './StoreSync'

type Field = 'consumer_key' | 'consumer_secret' | 'current_password'

/** "Reemplazar llave de la tienda" (Figma 4864:4870): the store tests the pair first; it is saved only if it reads orders. */
export function ReplaceKeyDialog({
  onClose,
  onSaved,
  onError,
}: {
  onClose: () => void
  onSaved: (status: SyncStatus) => void
  /** Passes API errors to the staff session, so an ended sign-in goes back to N-11. */
  onError: (error: unknown) => void
}) {
  const texts = useMessages()
  const t = texts.storeSync
  const online = useConnection()
  const titleId = useId()
  const [values, setValues] = useState<Record<Field, string>>({ consumer_key: '', consumer_secret: '', current_password: '' })
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const fields: [Field, string, string, string, string?][] = [
    ['consumer_key', t.consumerKey, 'text', 'off', 'ck_…'],
    ['consumer_secret', t.consumerSecret, 'password', 'off', 'cs_…'],
    ['current_password', t.password, 'password', 'current-password'],
  ]

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !online) return
    const found: Partial<Record<Field, string>> = {}
    for (const [name] of fields) if (values[name].trim() === '') found[name] = fieldErrorText(texts, 'required')
    setErrors(found)
    setProblem(null)
    if (Object.keys(found).length > 0) return

    setBusy(true)
    try {
      onSaved(await apiRequest<SyncStatus>('/staff/store-sync/key', { method: 'PUT', body: { ...values, consumer_key: values.consumer_key.trim(), consumer_secret: values.consumer_secret.trim() } }))
    } catch (error) {
      onError(error)
      const details = error instanceof ApiError && error.code === 'validation_failed' ? (error.details ?? {}) : {}
      const shown = Object.fromEntries(fields.flatMap(([name]) => (details[name]?.[0] ? [[name, fieldErrorText(texts, details[name][0])]] : [])))
      setErrors(shown)
      // A refused key, a store that does not answer or a rate limit show as the usual notice.
      if (Object.keys(shown).length === 0) setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      setBusy(false)
    }
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy && onClose()}>
      <form className="modal__body sync-modal" noValidate onSubmit={(event) => void save(event)}>
        <h2 className="modal__title" id={titleId}>
          {t.replaceTitle}
        </h2>
        <p className="modal__text">{t.replaceText}</p>
        <ProblemNotice problem={problem} offline={!online} tone="error" />
        {fields.map(([name, label, type, autoComplete, placeholder]) => (
          <TextField
            key={name}
            label={label}
            type={type}
            autoComplete={autoComplete}
            placeholder={placeholder}
            spellCheck={false}
            required
            value={values[name]}
            error={errors[name]}
            onChange={(event) => setValues((shown) => ({ ...shown, [name]: event.target.value }))}
          />
        ))}
        <p className="sync-hint">{t.passwordHint}</p>
        <div className="sync-actions">
          <Button variant="secondary" onClick={() => !busy && onClose()}>
            {t.cancel}
          </Button>
          <Button type="submit" aria-disabled={busy || !online || undefined}>
            {t.save}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
