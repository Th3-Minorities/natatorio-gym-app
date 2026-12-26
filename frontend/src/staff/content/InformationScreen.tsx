import { useEffect, useEffectEvent, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, ErrorState, LoadingState, Modal, Notice, OfflineState, TextArea, TextField } from '../../components'
import { textFor, titleFor, type FacilityInformation, type GymSettings, type Topic } from '../../content/content'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { fieldErrorText, useLocale, useMessages, type Messages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import '../sessions/activeSessions.css'
import '../team/staffTeam.css'
import './content.css'

// C-04 for Staff and A-12 for Administrators (#200, #349): the information topics, the gym's contact number and email
// and, for Administrators, the membership store link; Administrators add, edit and delete topics. No Figma frame yet:
// cards and modals as on A-04 and A-11.

type Loaded = { information: FacilityInformation; settings: GymSettings | null }
type Load = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | ({ status: 'ready' } & Loaded)
type Editing = { kind: 'topic'; topic: Topic | null } | { kind: 'delete'; topic: Topic } | { kind: 'settings'; settings: GymSettings }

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

  const addButton = (
    <Button aria-disabled={!online || undefined} onClick={() => open({ kind: 'topic', topic: null })}>
      {t.addTopic}
    </Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.informationTitle} action={admin ? addButton : undefined}>
      {notice}
      {editing?.kind === 'topic' && (
        <TopicDialog topic={editing.topic} onClose={() => setEditing(null)}
          onSaved={(title) => done(t.topicSaved(title))} onError={(error) => session.reportError(error)} />
      )}
      {editing?.kind === 'delete' && (
        <DeleteTopicDialog topic={editing.topic} onClose={() => setEditing(null)}
          onDeleted={() => done(t.topicDeleted(titleFor(locale, editing.topic)))} onError={(error) => session.reportError(error)} />
      )}
      {editing?.kind === 'settings' && (
        <SettingsDialog settings={editing.settings} onClose={() => setEditing(null)}
          onSaved={() => done(t.settingsSaved)} onError={(error) => session.reportError(error)} />
      )}
      {saved && <SavedCard text={saved} onClose={() => setSaved('')} />}
      {admin && !online && load.status === 'ready' && <OfflineState online={online} />}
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
        {/* The confirmation floats over the top of the page, where the first card's links are. This invisible copy of it
            (same size, so the same wrapping) keeps the cards below it. */}
        {saved && (
          <div className="toast toast--space" aria-hidden="true">
            <span className="toast__icon" />
            <div className="toast__body"><p className="toast__text" data-text={saved} /></div>
            <span className="toast__close" />
          </div>
        )}
        {information.topics.length === 0 && (
          <section className="state">
            <h2 className="state__title">{t.topicEmpty}</h2>
            {admin && <div className="state__action">{addButton}</div>}
          </section>
        )}
        {information.topics.map((topic) => (
          <section key={topic.id} className="content-card" aria-labelledby={`info-${topic.id}`}>
            <div className="content-card__head">
              <h2 className="content-card__title" id={`info-${topic.id}`}>
                {titleFor(locale, topic)}
              </h2>
              {admin && (
                <div className="content-card__actions">
                  <Button variant="link" className="team-action" aria-disabled={!online || undefined}
                    aria-label={t.editTopic(titleFor(locale, topic))} onClick={() => open({ kind: 'topic', topic })}>
                    {t.edit}
                  </Button>
                  <Button variant="link" className="team-action" aria-disabled={!online || undefined}
                    aria-label={`${t.delete}, ${titleFor(locale, topic)}`} onClick={() => open({ kind: 'delete', topic })}>
                    {t.delete}
                  </Button>
                </div>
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
            {information.contact_email && (
              <>
                <dt>{t.contactEmail}</dt>
                <dd>{information.contact_email}</dd>
              </>
            )}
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

const TOPIC_FIELDS = ['title_es', 'title_en', 'text_es', 'text_en'] as const
type TopicField = (typeof TOPIC_FIELDS)[number]

/** Adds a topic (no topic given) or edits one. */
function TopicDialog({ topic, onClose, onSaved, onError }: {
  topic: Topic | null; onClose: () => void; onSaved: (title: string) => void; onError: (error: unknown) => void
}) {
  const texts = useMessages()
  const t = texts.content
  const locale = useLocale()
  const online = useConnection()
  const titleId = useId()
  const [values, setValues] = useState<Record<TopicField, string>>({
    title_es: topic?.title_es ?? '', title_en: topic?.title_en ?? '', text_es: topic?.text_es ?? '', text_en: topic?.text_en ?? '',
  })
  const [errors, setErrors] = useState<Partial<Record<TopicField, string>>>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const titleEsRef = useRef<HTMLInputElement>(null)
  const titleEnRef = useRef<HTMLInputElement>(null)
  const textEsRef = useRef<HTMLTextAreaElement>(null)
  const textEnRef = useRef<HTMLTextAreaElement>(null)
  const { run, sending, busy } = useSave(onError)
  const change = (name: TopicField) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues({ ...values, [name]: event.target.value })

  function save(event: FormEvent) {
    event.preventDefault()
    if (!online) return
    setProblem(null)
    void run(async () => {
      if (topic) await apiRequest(`/staff/facility-information/${topic.id}`, { method: 'PATCH', body: values })
      else await apiRequest('/staff/facility-information', { method: 'POST', body: values })
      onSaved(titleFor(locale, { title_es: values.title_es, title_en: values.title_en || null }))
    }, (error) => {
      const { found, first, apiError } = refusedFields(texts, error, TOPIC_FIELDS)
      setErrors(found)
      if (first) ({ title_es: titleEsRef, title_en: titleEnRef, text_es: textEsRef, text_en: textEnRef })[first].current?.focus()
      else setProblem(apiError)
    })
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form className="modal__body" noValidate onSubmit={save}>
        <h2 className="modal__title" id={titleId}>
          {topic ? t.topicTitle(titleFor(locale, topic)) : t.addTopic}
        </h2>
        {!online && <Notice tone="error" title={texts.states.offlineTitle}>{t.offlineText}</Notice>}
        <ProblemNotice problem={!online && problem?.code === 'offline' ? null : problem} tone="error" />
        <TextField label={t.titleEs} required maxLength={100} autoComplete="off" ref={titleEsRef}
          value={values.title_es} error={errors.title_es} onChange={change('title_es')} />
        <TextField label={t.titleEn} maxLength={100} autoComplete="off" ref={titleEnRef}
          value={values.title_en} error={errors.title_en} onChange={change('title_en')} />
        <TextArea label={t.textEs} required maxLength={3000} rows={6} ref={textEsRef}
          value={values.text_es} error={errors.text_es} onChange={change('text_es')} />
        <TextArea label={t.textEn} hint={t.textEnHint} maxLength={3000} rows={6} ref={textEnRef}
          value={values.text_en} error={errors.text_en} onChange={change('text_en')} />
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

function DeleteTopicDialog({ topic, onClose, onDeleted, onError }: {
  topic: Topic; onClose: () => void; onDeleted: () => void; onError: (error: unknown) => void
}) {
  const t = useMessages().content
  const locale = useLocale()
  const online = useConnection()
  const titleId = useId()
  const actions = useRef<HTMLDivElement>(null)

  // Cancelar first: the other button deletes (WAI-ARIA APG), as in the deactivate dialog.
  useEffect(() => actions.current?.querySelector<HTMLElement>('[data-initial-focus]')?.focus(), [])
  const [problem, setProblem] = useState<ApiError | null>(null)
  const { run, sending, busy } = useSave(onError)

  function remove() {
    if (!online) return
    setProblem(null)
    void run(async () => {
      await apiRequest(`/staff/facility-information/${topic.id}`, { method: 'DELETE' })
      onDeleted()
    }, (error) => setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500)))
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <div className="modal__body">
        <h2 className="modal__title" id={titleId}>
          {t.deleteTopicTitle}
        </h2>
        <ProblemNotice problem={problem} offline={!online} tone="error" />
        <p className="modal__text">{t.deleteTopicText}</p>
        <p className="modal__text content-quote">{titleFor(locale, topic)}</p>
        <div className="modal__actions" ref={actions}>
          <Button className="button--danger" aria-disabled={sending || !online || undefined} onClick={remove}>
            {t.deleteTopicTitle}
          </Button>
          <Button variant="secondary" data-initial-focus onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
        </div>
      </div>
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
  const [values, setValues] = useState({
    contact_number: settings.contact_number, contact_email: settings.contact_email ?? '', store_url: settings.store_url ?? '',
  })
  const [errors, setErrors] = useState<Partial<Record<'contact_number' | 'contact_email' | 'store_url', string>>>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const contactRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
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
      const { found, first, apiError } = refusedFields(texts, error, ['contact_number', 'contact_email', 'store_url'] as const)
      setErrors(found)
      if (first) ({ contact_number: contactRef, contact_email: emailRef, store_url: storeRef })[first].current?.focus()
      else setProblem(apiError)
    })
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <form className="modal__body" noValidate onSubmit={save}>
        <h2 className="modal__title" id={titleId}>
          {t.settingsTitle}
        </h2>
        {!online && <Notice tone="error" title={texts.states.offlineTitle}>{t.offlineText}</Notice>}
        <ProblemNotice problem={!online && problem?.code === 'offline' ? null : problem} tone="error" />
        <TextField ref={contactRef} label={t.contactNumber} type="tel" autoComplete="off" required maxLength={30}
          aria-describedby={contactHintId} value={values.contact_number} error={errors.contact_number}
          onChange={(event) => setValues({ ...values, contact_number: event.target.value })} />
        <p className="content-field-hint" id={contactHintId}>{t.contactHint}</p>
        <TextField ref={emailRef} label={t.contactEmail} type="email" autoComplete="off" maxLength={254}
          value={values.contact_email} error={errors.contact_email}
          onChange={(event) => setValues({ ...values, contact_email: event.target.value })} />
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
