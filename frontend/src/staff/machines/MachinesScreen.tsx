import { CircleMinus, Dumbbell, Pencil, Plus, Search, X } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useMemo, useState } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, EmptyState, ErrorState, LoadingState, Modal, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { SavedCard } from '../SavedCard'
import type { ShellProps } from '../team/StaffTeam'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import '../team/staffTeam.css'
import './machines.css'

// The machine guide on the dashboard (#201): each machine is a GIF and its name, from the exercise set. Staff see the
// list; the Administrator turns on the edit mode, adds machines from the set, removes them and saves the list at once.
// Drawn after the team's mockup (2026-12-11); no Figma frame yet.

export type Machine = { id: string; name: string }
type Load = { status: 'loading' } | { status: 'error' } | { status: 'offline' } | { status: 'ready'; machines: Machine[] }

/** The GIF of one machine. The browser keeps it for a week (MachineController). */
function gifUrl(id: string) {
  return `/api/staff/machines/${id}/gif`
}

/** The first frame of the animation, for a phone or computer that asks for reduced motion (WCAG 2.2.2). */
function stillUrl(id: string) {
  return `/api/staff/machines/${id}/still`
}

/** Focus after the list changes: the buttons come and go with the edit mode, so they are found on the page. */
function focusLater(selector: string) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus())
}

export function MachinesScreen({ shell, admin }: { shell: ShellProps; admin: boolean }) {
  const { notice, ...shellProps } = shell
  const t = useMessages().machines
  const session = useStaffSession()
  useDocumentTitle(t.title)
  const online = useConnection()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // The list while the Administrator edits it; null outside the edit mode.
  const [draft, setDraft] = useState<Machine[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [saved, setSaved] = useState('')
  const report = useEffectEvent((error: unknown) => session.reportError(error))

  useEffect(() => {
    let current = true
    apiRequest<{ machines: Machine[] }>('/staff/machines').then(
      ({ machines }) => {
        if (current) setLoad({ status: 'ready', machines })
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
  }, [attempt])

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  function startEditing() {
    if (!online || load.status !== 'ready') return
    setSaved('')
    setProblem(null)
    setDraft(load.machines)
  }

  function stopEditing() {
    if (saving) return
    setDraft(null)
    setProblem(null)
    // The edit button comes back where the toolbar was.
    focusLater('.machines-edit-button')
  }

  function remove(index: number) {
    if (!draft) return
    const next = draft.filter((_, at) => at !== index)
    setDraft(next)
    // Focus goes to the next card's "Quitar", or to "Añadir máquina" when none is left.
    requestAnimationFrame(() => {
      const buttons = document.querySelectorAll<HTMLButtonElement>('.machine-card__remove')
      ;(buttons[Math.min(index, buttons.length - 1)] ?? document.querySelector<HTMLElement>('.machines-add-button'))?.focus()
    })
  }

  async function save() {
    if (!draft || saving || !online) return
    setSaving(true)
    setProblem(null)
    try {
      const { machines } = await apiRequest<{ machines: Machine[] }>('/staff/machines', {
        method: 'PUT',
        body: { ids: draft.map((machine) => machine.id) },
      })
      setLoad({ status: 'ready', machines })
      setDraft(null)
      setSaved(t.saved)
      focusLater('.machines-edit-button')
    } catch (error) {
      session.reportError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
    } finally {
      setSaving(false)
    }
  }

  const action = admin && load.status === 'ready' && !draft && (
    <Button className="machines-edit-button" aria-disabled={!online || undefined} onClick={startEditing}>
      <Pencil size={18} strokeWidth={1.5} aria-hidden="true" />
      {t.edit}
    </Button>
  )

  return (
    <DashboardShell {...shellProps} title={t.title} action={action || undefined}>
      {notice}
      {adding && draft && (
        <AddMachinesDialog
          shown={draft}
          onClose={() => setAdding(false)}
          onAdd={(machines) => {
            setDraft([...draft, ...machines])
            setAdding(false)
          }}
          onError={(error) => session.reportError(error)}
        />
      )}
      <div className="team-live" role="status">
        {saved && <SavedCard text={saved} onClose={() => setSaved('')} />}
      </div>
      {content()}
    </DashboardShell>
  )

  function content() {
    switch (load.status) {
      case 'loading':
        return <LoadingState title={t.loading} />
      case 'error':
        return <ErrorState onRetry={retry} />
      case 'offline':
        return <OfflineState online={online} onRetry={retry} />
    }
    if (!draft) {
      return load.machines.length === 0 ? <EmptyState lead={t.emptyTitle} detail={t.emptyText} /> : <MachineGrid machines={load.machines} />
    }
    return (
      <div className="machines-edit">
        {!online && <p className="machines-edit__offline">{t.offlineText}</p>}
        <ProblemNotice problem={problem} tone="error" />
        <div className="machines-toolbar">
          <p className="machines-toolbar__hint">{t.editHint}</p>
          <Button className="machines-add-button" aria-disabled={!online || saving || undefined} onClick={() => online && !saving && setAdding(true)}>
            <Plus size={18} strokeWidth={2} aria-hidden="true" />
            {t.add}
          </Button>
          <Button variant="secondary" aria-disabled={saving || undefined} onClick={stopEditing}>
            {t.cancel}
          </Button>
          <Button aria-disabled={!online || saving || undefined} onClick={() => void save()}>
            {t.save}
          </Button>
        </div>
        {draft.length === 0 ? (
          <p className="machines-edit__empty">{t.editEmpty}</p>
        ) : (
          <MachineGrid machines={draft} onRemove={saving ? undefined : remove} />
        )}
      </div>
    )
  }
}

/** The cards: the GIF, the name and, in the edit mode, "Quitar". */
function MachineGrid({ machines, onRemove }: { machines: Machine[]; onRemove?: (index: number) => void }) {
  const t = useMessages().machines
  return (
    <ul className="machine-grid" aria-label={t.list}>
      {machines.map((machine, index) => (
        <li key={machine.id} className="machine-card">
          <MachineGif id={machine.id} />
          <p className="machine-card__name">{machine.name}</p>
          {onRemove && (
            <button type="button" className="machine-card__remove" aria-label={t.removeLabel(machine.name)} onClick={() => onRemove(index)}>
              <CircleMinus size={18} strokeWidth={1.5} aria-hidden="true" />
              {t.remove}
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** The GIF shows how to use the machine; the name says which one, so the image has no text of its own. With reduced motion it is the still frame. */
function MachineGif({ id }: { id: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <span className="machine-card__gif machine-card__gif--missing">
        <Dumbbell size={40} strokeWidth={1.5} aria-hidden="true" />
      </span>
    )
  }
  return (
    <picture className="machine-card__picture">
      <source media="(prefers-reduced-motion: reduce)" srcSet={stillUrl(id)} />
      <img className="machine-card__gif" src={gifUrl(id)} alt="" loading="lazy" width={180} height={180} onError={() => setFailed(true)} />
    </picture>
  )
}

/** "Añadir máquinas": the set's machines not on the list yet, with a search; the chosen ones join the list. */
function AddMachinesDialog({
  shown,
  onClose,
  onAdd,
  onError,
}: {
  shown: Machine[]
  onClose: () => void
  onAdd: (machines: Machine[]) => void
  onError: (error: unknown) => void
}) {
  const texts = useMessages()
  const t = texts.machines
  const titleId = useId()
  const [catalog, setCatalog] = useState<Machine[] | null>(null)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const report = useEffectEvent((error: unknown) => onError(error))

  useEffect(() => {
    let current = true
    apiRequest<{ machines: Machine[] }>('/staff/machines/catalog').then(
      ({ machines }) => {
        if (current) setCatalog(machines)
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  const shownIds = useMemo(() => new Set(shown.map((machine) => machine.id)), [shown])
  const left = useMemo(() => (catalog ?? []).filter((machine) => !shownIds.has(machine.id)), [catalog, shownIds])
  const needle = search.trim().toLocaleLowerCase()
  const found = needle ? left.filter((machine) => machine.name.toLocaleLowerCase().includes(needle)) : left

  function toggle(id: string) {
    setChosen((now) => (now.includes(id) ? now.filter((other) => other !== id) : [...now, id]))
  }

  function add() {
    if (chosen.length === 0) return
    // In the order the Administrator ticked them.
    onAdd(chosen.map((id) => left.find((machine) => machine.id === id)).filter((machine): machine is Machine => !!machine))
  }

  return (
    <Modal labelledBy={titleId} onClose={onClose}>
      <div className="modal__body machines-dialog">
        <div className="machines-dialog__head">
          <h2 className="modal__title" id={titleId}>
            {t.addTitle}
          </h2>
          <button type="button" className="machines-dialog__close" aria-label={t.close} onClick={onClose}>
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <label className="machines-search">
          <span className="visually-hidden">{t.search}</span>
          <Search size={18} strokeWidth={1.5} aria-hidden="true" />
          <input type="search" className="machines-search__input" placeholder={t.searchPlaceholder} value={search}
            autoComplete="off" onChange={(event) => setSearch(event.target.value)} />
        </label>
        {problem ? (
          <>
            <ProblemNotice problem={problem} tone="error" />
            <Button variant="secondary" onClick={() => { setProblem(null); setAttempt((n) => n + 1) }}>
              {texts.states.retry}
            </Button>
          </>
        ) : catalog === null ? (
          <p className="machines-dialog__text" role="status">{t.catalogLoading}</p>
        ) : found.length === 0 ? (
          <p className="machines-dialog__text">{left.length === 0 ? t.catalogEmpty : t.searchEmpty}</p>
        ) : (
          <ul className="machines-choices" aria-label={t.addTitle}>
            {found.map((machine) => {
              const checked = chosen.includes(machine.id)
              return (
                <li key={machine.id}>
                  <label className={checked ? 'machine-choice machine-choice--checked' : 'machine-choice'}>
                    <input type="checkbox" className="machine-choice__box" checked={checked} onChange={() => toggle(machine.id)} />
                    <MachineGif id={machine.id} />
                    <span className="machine-choice__name">{machine.name}</span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        <p className="machines-dialog__count" aria-live="polite">{chosen.length > 0 ? t.selected(chosen.length) : ''}</p>
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button aria-disabled={chosen.length === 0 || undefined} onClick={add}>
            {t.addSelected}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
