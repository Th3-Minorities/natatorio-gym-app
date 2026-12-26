import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Plus, TriangleAlert, X } from 'lucide-react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, Modal } from '../../components'
import { errorText, fieldErrorText, useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { TermChip } from '../team/TermStatus'
import { SportsNotReady } from './SportParts'
import type { Sport, SportsLoad } from './sports'

// "Deportes" on A-05 (#346, Figma T1, F3 and F4 of "Deportes (#346) · opciones"): add a sport, or remove one the gym
// added. One table in two groups; the sports the app starts with are fixed. The name field shows only while adding. No instructions on purpose.

type SportsDialogProps = {
  load: SportsLoad
  onRetry: () => void
  onClose: () => void
  /** A sport was added or removed: the parent reloads the list and the roster. */
  onChanged: (change: { removed?: string }) => void
  /** Passes API errors to the staff session, so an ended sign-in goes back to N-11. */
  onError: (error: unknown) => void
}

const NAME_MAX = 50

export function SportsDialog({ load, onRetry, onClose, onChanged, onError }: SportsDialogProps) {
  const texts = useMessages()
  const t = texts.roster
  const online = useConnection()
  const titleId = useId()
  const nameId = useId()
  const errorId = `${nameId}-error`
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  /** The name is already on the list: drawn as a warning (F4), not as an error. */
  const [taken, setTaken] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [announce, setAnnounce] = useState('')
  const [sending, setSending] = useState(false)
  const [removing, setRemoving] = useState<Sport | null>(null)
  // Where focus goes after a view change: the name field, Añadir deporte, a sport's Quitar, or the confirmation title.
  const [focus, setFocus] = useState<{ to: 'name' | 'add' | 'confirm' | number; count: number } | null>(null)
  const busy = useRef(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const confirmRef = useRef<HTMLHeadingElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!focus) return
    if (focus.to === 'name') nameRef.current?.focus()
    else if (focus.to === 'add') headRef.current?.querySelector('button')?.focus()
    else if (focus.to === 'confirm') confirmRef.current?.focus()
    else {
      const button = listRef.current?.querySelector<HTMLElement>(`tr[data-sport="${focus.to}"] button`)
      ;(button ?? headRef.current?.querySelector('button'))?.focus()
    }
  }, [focus])

  function moveFocus(to: 'name' | 'add' | 'confirm' | number) {
    setFocus((current) => ({ to, count: (current?.count ?? 0) + 1 }))
  }

  async function send<T>(run: () => Promise<T>): Promise<T | ApiError> {
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      return await run()
    } catch (caught) {
      onError(caught)
      return caught instanceof ApiError ? caught : new ApiError('server_error', 500)
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  function openAdd() {
    if (!online) return
    setAnnounce('')
    setProblem(null)
    setAdding(true)
    moveFocus('name')
  }

  /** Puts the new row away, with what was typed. */
  function closeAdd() {
    setAdding(false)
    setName('')
    setError('')
    setTaken(false)
    moveFocus('add')
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    if (busy.current || !online) return
    const trimmed = name.trim()
    setAnnounce('')
    setTaken(false)
    if (!trimmed) {
      setError(texts.validation.required)
      moveFocus('name')
      return
    }
    const result = await send(() => apiRequest<{ sport: Sport }>('/staff/sports', { method: 'POST', body: { name: trimmed } }))
    if (!(result instanceof ApiError)) {
      closeAdd()
      setAnnounce(t.sportAdded(result.sport.name))
      onChanged({})
      return
    }
    // Its details name the sport already on the list, maybe written another way (api-conventions).
    const other = result.details?.sport as unknown as { name?: string } | undefined
    if (result.code === 'sport_taken') {
      setTaken(true)
      setError(other?.name ? t.sportTaken(other.name) : errorText(texts, result.code, result.status))
      moveFocus('name')
      return
    }
    const rule = result.code === 'validation_failed' ? result.details?.name?.[0] : undefined
    if (rule) {
      setError(fieldErrorText(texts, rule))
      moveFocus('name')
      return
    }
    setProblem(result)
  }

  async function remove() {
    if (!removing || busy.current || !online) return
    const sport = removing
    const result = await send(() => apiRequest<{ cleared: number }>(`/staff/sports/${sport.id}`, { method: 'DELETE' }))
    if (result instanceof ApiError) {
      setProblem(result)
      return
    }
    setRemoving(null)
    setAnnounce(t.sportRemoved(sport.name))
    moveFocus('add')
    onChanged({ removed: sport.name })
  }

  function close() {
    if (!busy.current) onClose()
  }

  function askRemove(sport: Sport) {
    if (busy.current || !online) return
    setAnnounce('')
    setProblem(null)
    // A half typed name does not wait behind the question.
    closeAdd()
    setRemoving(sport)
    moveFocus('confirm')
  }

  function cancelRemove() {
    if (busy.current || !removing) return
    const id = removing.id
    setRemoving(null)
    setProblem(null)
    moveFocus(id)
  }

  if (removing) {
    // The count from the list as it is now: it may have loaded again after Quitar was pressed.
    const count = (load.status === 'ready' && load.list.sports.find((sport) => sport.id === removing.id)?.only_count) || 0
    return (
      <Modal labelledBy={titleId} onClose={cancelRemove}>
        <div className="modal__body roster-sports-dialog">
          <TermChip className="roster-modal-chip" />
          <h2 className="modal__title" id={titleId} ref={confirmRef} tabIndex={-1}>
            {t.removeSportTitle(removing.name)}
          </h2>
          {count > 0 && <p className="roster-sports-loss">{t.removeSportText(count)}</p>}
          <ProblemNotice problem={problem} offline={!online} tone="error" />
          <div className="modal__actions">
            <Button className="button--danger" aria-disabled={sending || !online || undefined} onClick={() => void remove()}>
              <X size={16} strokeWidth={2} aria-hidden="true" />
              {t.removeSportConfirm}
            </Button>
            <Button variant="secondary" onClick={cancelRemove}>
              {t.cancel}
            </Button>
          </div>
        </div>
      </Modal>
    )
  }

  const group = (title: string, sports: Sport[]) =>
    sports.length > 0 && (
      <tbody>
        <tr className="roster-sports__group">
          <th scope="rowgroup" colSpan={3}>
            <span>{title}</span>
            <span className="roster-sports__total">{sports.length}</span>
          </th>
        </tr>
        {sports.map((sport) => (
          <tr key={sport.id} data-sport={sport.id}>
            <th scope="row">{sport.name}</th>
            <td className="roster-sports__number">{sport.active_count}</td>
            <td className="roster-sports__action">
              {sport.preset ? (
                <span className="roster-sports__fixed">{t.sportFixed}</span>
              ) : (
                <Button
                  variant="link"
                  className="roster-sports__remove"
                  // The name tells the rows apart for screen readers; the visible text comes first (WCAG 2.5.3).
                  aria-label={`${t.removeSport}, ${sport.name}`}
                  aria-disabled={!online || undefined}
                  onClick={() => askRemove(sport)}
                >
                  <X size={16} strokeWidth={2} aria-hidden="true" />
                  {t.removeSport}
                </Button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    )

  const addRow = (
    <tbody>
      <tr className="roster-sports__new">
        <td colSpan={3}>
          <form noValidate onSubmit={add}>
            <label className="visually-hidden" htmlFor={nameId}>
              {t.sportName}
            </label>
            <div className="roster-sports__fields">
              <input
                ref={nameRef}
                id={nameId}
                className={`field__input${taken ? ' roster-sports__taken' : ''}`}
                autoComplete="off"
                required
                maxLength={NAME_MAX}
                placeholder={t.sportName}
                value={name}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => setName(event.target.value)}
              />
              <Button type="submit" aria-disabled={sending || !online || undefined}>
                {t.sportSave}
              </Button>
              <Button variant="secondary" onClick={() => !busy.current && closeAdd()}>
                {t.cancel}
              </Button>
            </div>
            {error && (
              <p id={errorId} className={taken ? 'roster-sport-warning' : 'field__error'}>
                {taken && <TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />}
                {error}
              </p>
            )}
          </form>
        </td>
      </tr>
    </tbody>
  )

  return (
    <Modal labelledBy={titleId} onClose={close}>
      <div className="modal__body roster-sports-dialog roster-sports-dialog--table">
        <TermChip className="roster-modal-chip" />
        <div className="roster-sports-head" ref={headRef}>
          <div>
            <h2 className="modal__title" id={titleId}>
              {t.sportsTitle}
            </h2>
            {load.status === 'ready' && <p className="roster-sports-head__count">{t.sportsCount(load.list.sports.length)}</p>}
          </div>
          {load.status === 'ready' && !adding && (
            <Button aria-disabled={!online || undefined} onClick={openAdd}>
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
              {t.sportAdd}
            </Button>
          )}
        </div>
        {/* Says what was added or removed, inside the dialog, where focus stays (WCAG 4.1.3). */}
        <div role="status" className="roster-dialog-status">
          {announce && <p className="modal__text">{announce}</p>}
        </div>
        {!online && (
          <section className="state">
            <h3 className="state__title">{texts.states.offlineTitle}</h3>
            <p className="state__detail">{t.offlineText}</p>
          </section>
        )}
        <ProblemNotice problem={!online && problem?.code === 'offline' ? null : problem} tone="error" />
        {load.status === 'ready' ? (
          // Scrolls on its own, so the title and Cerrar stay in view; tabIndex lets the keyboard scroll it (WCAG 2.1.1).
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          <div className="roster-sports-scroll" role="region" aria-labelledby={titleId} tabIndex={0} ref={listRef}>
            <table className="roster-sports" aria-labelledby={titleId}>
              <thead>
                <tr>
                  <th scope="col">{t.columns.sport}</th>
                  <th scope="col" className="roster-sports__number">
                    {t.sportAthletes}
                  </th>
                  <th scope="col" className="roster-sports__action">
                    {t.columns.actions}
                  </th>
                </tr>
              </thead>
              {adding && addRow}
              {group(t.sportsAdded, load.list.sports.filter((sport) => !sport.preset))}
              {group(t.sportsPreset, load.list.sports.filter((sport) => sport.preset))}
            </table>
          </div>
        ) : (
          <SportsNotReady load={load} onRetry={onRetry} />
        )}
        <div className="modal__actions">
          <Button variant="secondary" onClick={close}>
            {t.close}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
