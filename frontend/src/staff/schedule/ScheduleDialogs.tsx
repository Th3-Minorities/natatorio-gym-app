import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, Modal, TextField } from '../../components'
import { fieldErrorText, useMessages } from '../../i18n'
import type { Slot } from '../../schedule/ScheduleView'
import { WEEK_ORDER, type SlotType } from '../../schedule/useSchedule'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'

// A-10 Schedules editor (#199): add or edit one slot, and confirm a delete. No Figma frame yet; it reuses the
// A-04 dialog layout.

type Field = 'type' | 'weekday' | 'start_time' | 'end_time' | 'starts_at' | 'ends_at' | 'text_es' | 'text_en'
type FieldErrors = Partial<Record<Field, string>>

const TYPES: SlotType[] = ['regular_hours', 'special_hours', 'closure', 'athletes_only']

/** Regular hours always repeat weekly; special hours and closures always have dates; athletes-only can be either. */
const WEEKLY_ONLY: SlotType[] = ['regular_hours']
const DATED_ONLY: SlotType[] = ['special_hours', 'closure']

/** An ISO moment as the value of a datetime-local field, in Puerto Rico time (UTC-4, no daylight saving time). */
function toLocalInput(iso: string): string {
  return new Date(new Date(iso).getTime() - 4 * 3_600_000).toISOString().slice(0, 16)
}

/** A datetime-local value, read as Puerto Rico time. */
function fromLocalInput(value: string): string {
  return value ? `${value}:00-04:00` : ''
}

type Values = { type: SlotType; repeats: 'weekly' | 'dated'; weekday: string; start_time: string; end_time: string; starts_at: string; ends_at: string; text_es: string; text_en: string }

function initial(slot: Slot | null): Values {
  if (!slot) return { type: 'regular_hours', repeats: 'weekly', weekday: '1', start_time: '', end_time: '', starts_at: '', ends_at: '', text_es: '', text_en: '' }
  const weekly = 'weekday' in slot
  return {
    type: slot.type,
    repeats: weekly ? 'weekly' : 'dated',
    weekday: weekly ? String(slot.weekday) : '1',
    start_time: weekly ? slot.start_time : '',
    end_time: weekly ? slot.end_time : '',
    starts_at: weekly ? '' : toLocalInput(slot.starts_at),
    ends_at: weekly ? '' : toLocalInput(slot.ends_at),
    text_es: slot.text_es ?? '',
    text_en: slot.text_en ?? '',
  }
}

export function ScheduleDialog({ slot, onClose, onSaved, onError }: {
  /** The slot to edit, or null to add one. */
  slot: Slot | null
  onClose: () => void
  onSaved: () => void
  onError: (error: unknown) => void
}) {
  const texts = useMessages()
  const t = texts.schedule
  const online = useConnection()
  const titleId = useId()
  const [values, setValues] = useState<Values>(() => initial(slot))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  const form = useRef<HTMLFormElement>(null)

  // After a refusal, focus goes to the first field with a problem, so the person hears it (WCAG 3.3.1).
  useEffect(() => {
    if (Object.keys(errors).length > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [errors])

  const repeats = WEEKLY_ONLY.includes(values.type) ? 'weekly' : DATED_ONLY.includes(values.type) ? 'dated' : values.repeats
  const set = (field: keyof Values, value: string) => setValues((current) => ({ ...current, [field]: value }))

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online) return
    busy.current = true
    setSending(true)
    setProblem(null)
    const body = repeats === 'weekly'
      ? { type: values.type, weekday: Number(values.weekday), start_time: values.start_time, end_time: values.end_time }
      : { type: values.type, starts_at: fromLocalInput(values.starts_at), ends_at: fromLocalInput(values.ends_at) }
    try {
      await apiRequest(slot ? `/staff/schedule/${slot.id}` : '/staff/schedule', {
        method: slot ? 'PATCH' : 'POST',
        body: { ...body, text_es: values.text_es || null, text_en: values.text_en || null },
      })
      onSaved()
    } catch (error) {
      onError(error)
      const apiError = error instanceof ApiError ? error : new ApiError('server_error', 500)
      const details = apiError.code === 'validation_failed' ? (apiError.details ?? {}) : {}
      const found: FieldErrors = {}
      for (const field of Object.keys(details) as Field[]) {
        const rule = details[field]?.[0]
        if (rule) found[field] = fieldErrorText(texts, rule)
      }
      setErrors(found)
      if (Object.keys(found).length === 0) setProblem(apiError)
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  function close() {
    if (!busy.current) onClose()
  }

  return (
    <Modal labelledBy={titleId} onClose={close}>
      <form ref={form} className="modal__body schedule-dialog" noValidate onSubmit={save}>
        <h2 className="modal__title" id={titleId}>{slot ? t.editTitle : t.createTitle}</h2>
        {!online && (
          <section className="state">
            <h3 className="state__title">{texts.states.offlineTitle}</h3>
            <p className="state__detail">{t.offlineText}</p>
          </section>
        )}
        <ProblemNotice problem={problem} tone="error" />

        <SelectField label={t.type} value={values.type} error={errors.type} onChange={(value) => set('type', value)}
          options={TYPES.map((type) => [type, t.types[type]])} />

        {values.type === 'athletes_only' && (
          <SelectField label={t.repeats} value={values.repeats} onChange={(value) => set('repeats', value)}
            options={[['weekly', t.weekly], ['dated', t.once]]} />
        )}

        {repeats === 'weekly' ? <>
          <SelectField label={t.weekday} value={values.weekday} error={errors.weekday} onChange={(value) => set('weekday', value)}
            options={WEEK_ORDER.map((day) => [String(day), t.weekdays[day]])} />
          <TextField label={t.startTime} type="time" required value={values.start_time} error={errors.start_time}
            onChange={(event) => set('start_time', event.target.value)} />
          <TextField label={t.endTime} type="time" required value={values.end_time} error={errors.end_time}
            onChange={(event) => set('end_time', event.target.value)} />
        </> : <>
          <TextField label={t.startsAt} type="datetime-local" required value={values.starts_at} error={errors.starts_at}
            onChange={(event) => set('starts_at', event.target.value)} />
          <TextField label={t.endsAt} type="datetime-local" required value={values.ends_at} error={errors.ends_at}
            onChange={(event) => set('ends_at', event.target.value)} />
        </>}

        <TextField label={values.type === 'closure' ? t.reasonEs : t.textEs} required={values.type === 'closure'} maxLength={500}
          autoComplete="off" value={values.text_es} error={errors.text_es} onChange={(event) => set('text_es', event.target.value)} />
        <TextField label={t.textEn} maxLength={500} autoComplete="off" value={values.text_en} error={errors.text_en}
          onChange={(event) => set('text_en', event.target.value)} />
        {values.type === 'closure' && <p className="modal__text">{t.closureNote}</p>}

        <div className="modal__actions">
          <Button type="submit" aria-disabled={sending || !online || undefined}>{t.save}</Button>
          <Button variant="secondary" onClick={close}>{t.cancel}</Button>
        </div>
      </form>
    </Modal>
  )
}

export function DeleteSlotDialog({ slot, onClose, onDeleted, onError }: {
  slot: Slot
  onClose: () => void
  onDeleted: () => void
  onError: (error: unknown) => void
}) {
  const t = useMessages().schedule
  const online = useConnection()
  const titleId = useId()
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)

  async function remove() {
    if (busy.current || !online) return
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      await apiRequest(`/staff/schedule/${slot.id}`, { method: 'DELETE' })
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
        <h2 className="modal__title" id={titleId}>{t.deleteTitle}</h2>
        <p className="modal__text">{t.types[slot.type]}</p>
        <p className="modal__text">{t.deleteText}</p>
        <ProblemNotice problem={problem} tone="error" />
        <div className="modal__actions">
          <Button aria-disabled={sending || !online || undefined} onClick={() => void remove()}>{t.deleteConfirm}</Button>
          <Button variant="secondary" onClick={() => !busy.current && onClose()}>{t.cancel}</Button>
        </div>
      </div>
    </Modal>
  )
}

/** A native select with the same label, field and error styles as TextField. */
function SelectField({ label, value, options, error, onChange }: {
  label: string
  value: string
  options: [string, string][]
  error?: string
  onChange: (value: string) => void
}) {
  const id = useId()
  const errorId = `${id}-error`
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <select id={id} className="field__input schedule-select" value={value} aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined} onChange={(event) => onChange(event.target.value)}>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
      {error && <p id={errorId} className="field__error">{error}</p>}
    </div>
  )
}
