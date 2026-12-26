import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, ErrorState, LoadingState, Modal, Notice as NoticeBox, OfflineState, TextArea, TextField } from '../../components'
import { textFor, type ManagedNotice, type Notice } from '../../content/content'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { fieldErrorText, useLocale, useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import '../team/staffTeam.css'
import '../terms/terms.css'
import './content.css'

// C-03 for Staff and A-11, the notices editor, for Administrators (#200). No Figma frame yet: the editor follows
// A-04 Términos (table, modal, saved card) and the list reuses the dashboard's states.

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | { status: 'ready'; notices: T[] }

/** Create, edit one notice, or confirm deleting one. */
type Editing = { kind: 'form'; notice: ManagedNotice | null } | { kind: 'delete'; notice: ManagedNotice }

/** The same chip colors as A-04: shown now, later, or over. */
const CHIP = { current: 'active', upcoming: 'upcoming', past: 'past' } as const

export function NoticesScreen({ shell, admin }: { shell: ShellProps; admin: boolean }) {
  const { notice: shellNotice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.content
  const session = useStaffSession()
  const locale = useLocale()
  const format = useDateFormat()
  useDocumentTitle(t.noticesTitle)
  const online = useConnection()
  const [load, setLoad] = useState<Load<ManagedNotice>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [saved, setSaved] = useState('')
  const tableId = useId()
  const report = useEffectEvent((error: unknown) => session.reportError(error))

  useEffect(() => {
    let current = true
    // Staff read the current notices; Administrators manage every one, past and coming ones too.
    apiRequest<{ notices: ManagedNotice[] }>(admin ? '/staff/notices/manage' : '/staff/notices').then(
      ({ notices }) => {
        if (current) setLoad({ status: 'ready', notices })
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

  const dates = (notice: Notice) =>
    notice.shown_until ? t.range(format.date(notice.shown_from), format.date(notice.shown_until)) : t.since(format.date(notice.shown_from))
  const createButton = (
    <Button aria-disabled={!online || undefined} onClick={() => open({ kind: 'form', notice: null })}>
      {t.createNotice}
    </Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.noticesTitle} action={admin ? createButton : undefined}>
      {shellNotice}
      {editing?.kind === 'form' && (
        <NoticeDialog notice={editing.notice} onClose={() => setEditing(null)} onSaved={() => done(t.saved)} onError={(error) => session.reportError(error)} />
      )}
      {editing?.kind === 'delete' && (
        <DeleteDialog notice={editing.notice} onClose={() => setEditing(null)} onDeleted={() => done(t.deleted)} onError={(error) => session.reportError(error)} />
      )}
      {saved && <SavedCard text={saved} onClose={() => setSaved('')} />}
      {admin && !online && load.status === 'ready' && <OfflineState online={online} />}
      {content()}
    </DashboardShell>
  )

  function content() {
    switch (load.status) {
      case 'loading':
        return <LoadingState title={t.noticesLoading} />
      case 'error':
        return <ErrorState onRetry={retry} />
      case 'offline':
        return <OfflineState online={online} onRetry={retry} />
    }
    if (load.notices.length === 0) {
      return (
        <section className="state">
          <h2 className="state__title">{t.noticesEmptyTitle}</h2>
          <p className="state__detail">{t.noticesEmptyText}</p>
          {admin && <div className="state__action">{createButton}</div>}
        </section>
      )
    }
    if (!admin) {
      return (
        <ul className="content-list">
          {load.notices.map((notice) => (
            <li key={notice.id} className="content-card">
              <p className="content-card__text">{textFor(locale, notice)}</p>
              <p className="content-card__meta">{dates(notice)}</p>
            </li>
          ))}
        </ul>
      )
    }
    return (
      <>
        {/* Scrolls sideways on a narrow window; tabIndex lets the keyboard scroll it too (WCAG 2.1.1). */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <div className="team-table" role="region" aria-labelledby={tableId} tabIndex={0}>
          <table className="terms-table" aria-labelledby={tableId}>
            <caption className="content-caption" id={tableId}>
              {t.noticesTitle}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t.columns.text}</th>
                <th scope="col">{t.columns.dates}</th>
                <th scope="col">{t.columns.status}</th>
                <th scope="col">{t.columns.actions}</th>
              </tr>
            </thead>
            <tbody>
              {load.notices.map((notice) => (
                <tr key={notice.id}>
                  <td className="content-table__text">{notice.text_es}</td>
                  <td>{dates(notice)}</td>
                  <td>
                    <span className={`team-chip terms-chip--${CHIP[notice.status]}`}>{t.status[notice.status]}</span>
                  </td>
                  <td className="content-table__actions">
                    <Button variant="link" className="team-action" aria-label={`${t.edit}, ${notice.text_es}`}
                      aria-disabled={!online || undefined} onClick={() => open({ kind: 'form', notice })}>
                      {t.edit}
                    </Button>
                    <Button variant="link" className="team-action" aria-label={`${t.delete}, ${notice.text_es}`}
                      aria-disabled={!online || undefined} onClick={() => open({ kind: 'delete', notice })}>
                      {t.delete}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    )
  }
}

type Field = 'text_es' | 'text_en' | 'shown_from' | 'shown_until'
const FIELDS: Field[] = ['text_es', 'text_en', 'shown_from', 'shown_until']

function NoticeDialog({ notice, onClose, onSaved, onError }: {
  notice: ManagedNotice | null; onClose: () => void; onSaved: () => void; onError: (error: unknown) => void
}) {
  const texts = useMessages()
  const t = texts.content
  const online = useConnection()
  const titleId = useId()
  const [values, setValues] = useState<Record<Field, string>>({
    text_es: notice?.text_es ?? '',
    text_en: notice?.text_en ?? '',
    shown_from: notice?.shown_from ?? '',
    shown_until: notice?.shown_until ?? '',
  })
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  const textEsRef = useRef<HTMLTextAreaElement>(null)
  const textEnRef = useRef<HTMLTextAreaElement>(null)
  const fromRef = useRef<HTMLInputElement>(null)
  const untilRef = useRef<HTMLInputElement>(null)
  // Where focus goes after a refusal: the first refused field.
  const [focus, setFocus] = useState<{ to: Field; count: number } | null>(null)

  useEffect(() => {
    if (!focus) return
    const target = { text_es: textEsRef, text_en: textEnRef, shown_from: fromRef, shown_until: untilRef }[focus.to]
    target.current?.focus()
  }, [focus])

  const set = (field: Field, value: string) => setValues((current) => ({ ...current, [field]: value }))

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online) return
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      await apiRequest(notice ? `/staff/notices/${notice.id}` : '/staff/notices', { method: notice ? 'PATCH' : 'POST', body: values })
      onSaved()
    } catch (error) {
      onError(error)
      const apiError = error instanceof ApiError ? error : new ApiError('server_error', 500)
      const details = apiError.code === 'validation_failed' ? (apiError.details ?? {}) : {}
      const found: Partial<Record<Field, string>> = {}
      for (const field of FIELDS) {
        const rule = details[field]?.[0]
        if (rule) found[field] = fieldErrorText(texts, rule)
      }
      setErrors(found)
      const first = FIELDS.find((field) => found[field])
      if (first) setFocus((current) => ({ to: first, count: (current?.count ?? 0) + 1 }))
      else setProblem(apiError)
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  const close = () => {
    if (!busy.current) onClose()
  }

  return (
    <Modal labelledBy={titleId} onClose={close}>
      <form className="modal__body" noValidate onSubmit={save}>
        <h2 className="modal__title" id={titleId}>
          {notice ? t.editTitle : t.createTitle}
        </h2>
        {!online && <NoticeBox tone="error" title={texts.states.offlineTitle}>{t.offlineText}</NoticeBox>}
        <ProblemNotice problem={!online && problem?.code === 'offline' ? null : problem} tone="error" />
        <p className="modal__text content-warning">{t.sensitive}</p>
        <TextArea ref={textEsRef} label={t.textEs} required maxLength={1000} value={values.text_es} error={errors.text_es}
          onChange={(event) => set('text_es', event.target.value)} />
        <TextArea ref={textEnRef} label={t.textEn} hint={t.textEnHint} maxLength={1000} value={values.text_en} error={errors.text_en}
          onChange={(event) => set('text_en', event.target.value)} />
        <TextField ref={fromRef} label={t.shownFrom} type="date" required value={values.shown_from} error={errors.shown_from}
          onChange={(event) => set('shown_from', event.target.value)} />
        <TextField ref={untilRef} label={t.shownUntil} type="date" value={values.shown_until} error={errors.shown_until}
          onChange={(event) => set('shown_until', event.target.value)} />
        <p className="content-field-hint">{t.untilHint}</p>
        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || !online || undefined}>
            {notice ? t.saveChanges : t.saveNotice}
          </Button>
          <Button variant="secondary" onClick={close}>
            {t.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function DeleteDialog({ notice, onClose, onDeleted, onError }: {
  notice: ManagedNotice; onClose: () => void; onDeleted: () => void; onError: (error: unknown) => void
}) {
  const t = useMessages().content
  const online = useConnection()
  const titleId = useId()
  const actions = useRef<HTMLDivElement>(null)

  // Cancelar first: the other button deletes (WAI-ARIA APG), as in the deactivate dialog.
  useEffect(() => actions.current?.querySelector<HTMLElement>('[data-initial-focus]')?.focus(), [])
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)

  async function remove() {
    if (busy.current || !online) return
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      await apiRequest(`/staff/notices/${notice.id}`, { method: 'DELETE' })
      onDeleted()
    } catch (error) {
      onError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return (
    <Modal labelledBy={titleId} onClose={() => !busy.current && onClose()}>
      <div className="modal__body">
        <h2 className="modal__title" id={titleId}>
          {t.deleteTitle}
        </h2>
        <ProblemNotice problem={problem} offline={!online} tone="error" />
        <p className="modal__text">{t.deleteText}</p>
        <p className="modal__text content-quote">{notice.text_es}</p>
        <div className="modal__actions" ref={actions}>
          <Button className="button--danger" aria-disabled={sending || !online || undefined} onClick={remove}>
            {t.deleteConfirm}
          </Button>
          <Button variant="secondary" data-initial-focus onClick={() => !busy.current && onClose()}>
            {t.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
