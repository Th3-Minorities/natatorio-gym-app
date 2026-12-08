import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, ErrorState, LoadingState, Modal, OfflineState, TextArea, TextField } from '../../components'
import { textFor, type FacilityInformation, type GymSettings, type Topic } from '../../content/content'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { fieldErrorText, useLocale, useMessages, type Messages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import '../team/staffTeam.css'
import './content.css'

// C-04 for Staff and A-12 for Administrators (#200): the rules, towel and footwear texts, the gym's contact number
// and, for Administrators, the membership store link. No Figma frame yet: cards and modals as on A-04.

type Loaded = { information: FacilityInformation; settings: GymSettings | null }
type Load = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | ({ status: 'ready' } & Loaded)
type Editing = { kind: 'topic'; topic: Topic } | { kind: 'settings'; settings: GymSettings }

export function InformationScreen({ shell, admin }: { shell: ShellProps; admin: boolean }) {
  const { notice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.content
  const session = useStaffSession()
  const locale = useLocale()
  useDocumentTitle(t.informationTitle)
  const online = useConnection()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [saved, setSaved] = useState('')
  const report = useEffectEvent((error: unknown) => session.reportError(error))

  useEffect(() => {
    let current = true
    Promise.all([
      apiRequest<FacilityInformation>('/staff/facility-information'),
      // The store link is the Administrator's alone.
      admin ? apiRequest<GymSettings>('/staff/gym-settings') : Promise.resolve(null),
    ]).then(
      ([information, settings]) => {
        if (current) setLoad({ status: 'ready', information, settings })
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        setLoad({ status: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [attempt, admin])

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  function open(next: Editing) {
    if (!online) return
    setSaved('')
    setEditing(next)
  }

  function done(message: string) {
    setEditing(null)
    setSaved(message)
    setAttempt((n) => n + 1)
  }

  return (
    <DashboardShell {...shellProps} title={t.informationTitle} description={admin ? t.informationDescription : t.informationLead}>
      {notice}
      {editing?.kind === 'topic' && (
        <TopicDialog topic={editing.topic} onClose={() => setEditing(null)}
          onSaved={() => done(t.topicSaved(t.topics[editing.topic.topic]))} onError={(error) => session.reportError(error)} />
      )}
      {editing?.kind === 'settings' && (
        <SettingsDialog settings={editing.settings} onClose={() => setEditing(null)}
          onSaved={() => done(t.settingsSaved)} onError={(error) => session.reportError(error)} />
      )}
      <div className="team-live" role="status">
        {saved && <SavedCard text={saved} />}
      </div>
      {content()}
    </DashboardShell>
  )

  function content() {
    switch (load.status) {
      case 'loading':
        return <LoadingState title={t.informationLoading} />
      case 'error':
        return <ErrorState onRetry={retry} />
      case 'offline':
        return <OfflineState online={online} onRetry={retry} />
    }
    const { information, settings } = load
    return (
      <div className="content-list">
        {information.topics.map((topic) => (
          <section key={topic.topic} className="content-card" aria-labelledby={`info-${topic.topic}`}>
            <div className="content-card__head">
              <h2 className="content-card__title" id={`info-${topic.topic}`}>
                {t.topics[topic.topic]}
              </h2>
              {admin && (
                <Button variant="link" className="team-action" aria-disabled={!online || undefined}
                  aria-label={t.editTopic(t.topics[topic.topic])} onClick={() => open({ kind: 'topic', topic })}>
                  {t.edit}
                </Button>
              )}
            </div>
            <p className="content-card__text">{textFor(locale, topic) ?? t.topicEmpty}</p>
          </section>
        ))}
        <section className="content-card" aria-labelledby="info-contact">
          <div className="content-card__head">
            <h2 className="content-card__title" id="info-contact">
              {admin ? t.settingsTitle : t.contactTitle}
            </h2>
            {admin && settings && (
              <Button variant="link" className="team-action" aria-disabled={!online || undefined}
                aria-label={t.editSettings} onClick={() => open({ kind: 'settings', settings })}>
                {t.edit}
              </Button>
            )}
          </div>
          <dl className="content-values">
            <dt>{t.contactNumber}</dt>
            <dd>{information.contact_number}</dd>
            {admin && settings && (
              <>
                <dt>{t.storeUrl}</dt>
                <dd>{settings.store_url ?? t.storeNone}</dd>
              </>
            )}
          </dl>
        </section>
      </div>
    )
  }
}

/** Shared by both dialogs: the refused fields from a validation answer, in the account's language. */
function refusedFields<F extends string>(texts: Messages, error: unknown, fields: readonly F[]) {
  const apiError = error instanceof ApiError ? error : new ApiError('server_error', 500)
  const details = apiError.code === 'validation_failed' ? (apiError.details ?? {}) : {}
  const found: Partial<Record<F, string>> = {}
  for (const field of fields) {
    const rule = details[field]?.[0]
    if (rule) found[field] = fieldErrorText(texts, rule)
  }
  return { found, first: fields.find((field) => found[field]), apiError }
}

function useSave(onError: (error: unknown) => void) {
  const busy = useRef(false)
  const [sending, setSending] = useState(false)
  async function run(send: () => Promise<void>, refused: (error: unknown) => void) {
    if (busy.current) return
    busy.current = true
    setSending(true)
    try {
      await send()
    } catch (error) {
      onError(error)
      refused(error)
    } finally {
      busy.current = false
      setSending(false)
    }
  }
  return { run, sending, busy }
}

function TopicDialog({ topic, onClose, onSaved, onError }: { topic: Topic; onClose: () => void; onSaved: () => void; onError: (error: unknown) => void }) {
  const texts = useMessages()
  const t = texts.content
  const online = useConnection()
  const titleId = useId()
  const [values, setValues] = useState({ text_es: topic.text_es ?? '', text_en: topic.text_en ?? '' })
  const [errors, setErrors] = useState<Partial<Record<'text_es' | 'text_en', string>>>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const esRef = useRef<HTMLTextAreaElement>(null)
  const enRef = useRef<HTMLTextAreaElement>(null)
  const { run, sending, busy } = useSave(onError)
  const name = t.topics[topic.topic]

  function save(event: FormEvent) {
    event.preventDefault()
    if (!online) return
    setProblem(null)
    void run(async () => {
      await apiRequest(`/staff/facility-information/${topic.topic}`, { method: 'PUT', body: values })
      onSaved()
    }, (error) => {
      const { found, first, apiError } = refusedFields(texts, error, ['text_es', 'text_en'] as const)
      setErrors(found)
      if (first) (first === 'text_es' ? esRef : enRef).current?.focus()
      else setProblem(apiError)
    })
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form className="modal__body" noValidate onSubmit={save}>
        <h2 className="modal__title" id={titleId}>
          {t.topicTitle(name)}
        </h2>
        {!online && <p className="modal__text">{t.offlineText}</p>}
        <ProblemNotice problem={problem} tone="error" />
        <TextArea ref={esRef} label={t.textEs} required maxLength={3000} rows={6} value={values.text_es} error={errors.text_es}
          onChange={(event) => setValues({ ...values, text_es: event.target.value })} />
        <TextArea ref={enRef} label={t.textEn} hint={t.textEnHint} maxLength={3000} rows={6} value={values.text_en} error={errors.text_en}
          onChange={(event) => setValues({ ...values, text_en: event.target.value })} />
        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || !online || undefined}>
            {t.save}
          </Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function SettingsDialog({ settings, onClose, onSaved, onError }: { settings: GymSettings; onClose: () => void; onSaved: () => void; onError: (error: unknown) => void }) {
  const texts = useMessages()
  const t = texts.content
  const online = useConnection()
  const titleId = useId()
  const contactHintId = useId()
  const storeHintId = useId()
  const [values, setValues] = useState({ contact_number: settings.contact_number, store_url: settings.store_url ?? '' })
  const [errors, setErrors] = useState<Partial<Record<'contact_number' | 'store_url', string>>>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const contactRef = useRef<HTMLInputElement>(null)
  const storeRef = useRef<HTMLInputElement>(null)
  const { run, sending, busy } = useSave(onError)

  function save(event: FormEvent) {
    event.preventDefault()
    if (!online) return
    setProblem(null)
    void run(async () => {
      await apiRequest('/staff/gym-settings', { method: 'PUT', body: values })
      onSaved()
    }, (error) => {
      const { found, first, apiError } = refusedFields(texts, error, ['contact_number', 'store_url'] as const)
      setErrors(found)
      if (first) (first === 'contact_number' ? contactRef : storeRef).current?.focus()
      else setProblem(apiError)
    })
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form className="modal__body" noValidate onSubmit={save}>
        <h2 className="modal__title" id={titleId}>
          {t.settingsTitle}
        </h2>
        {!online && <p className="modal__text">{t.offlineText}</p>}
        <ProblemNotice problem={problem} tone="error" />
        <TextField ref={contactRef} label={t.contactNumber} type="tel" autoComplete="off" required maxLength={30}
          aria-describedby={contactHintId} value={values.contact_number} error={errors.contact_number}
          onChange={(event) => setValues({ ...values, contact_number: event.target.value })} />
        <p className="content-field-hint" id={contactHintId}>{t.contactHint}</p>
        <TextField ref={storeRef} label={t.storeUrl} type="url" autoComplete="off" maxLength={500}
          aria-describedby={storeHintId} value={values.store_url} error={errors.store_url}
          onChange={(event) => setValues({ ...values, store_url: event.target.value })} />
        <p className="content-field-hint" id={storeHintId}>{t.storeHint}</p>
        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || !online || undefined}>
            {t.save}
          </Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
