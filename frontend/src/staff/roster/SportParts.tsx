import { useId, useRef, useState, type ComponentProps } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '../../components'
import { useMessages } from '../../i18n'
import { ALL_SPORTS, joinSports, type SportFilter, type SportsLoad, type Sport } from './sports'

// The sport filter, the muted "Sin deporte" and the list's loading or error line (#346).

function filterValue(filter: SportFilter) {
  return filter.kind === 'sport' ? `sport:${filter.name}` : filter.kind
}

/** "Deporte" with "Todos los deportes", "Sin deporte" and every sport, for A-05 and S-05. */
export function SportFilterSelect({
  id,
  load,
  value,
  onChange,
  ref,
}: {
  id: string
  load: SportsLoad
  value: SportFilter
  onChange: (filter: SportFilter) => void
  ref?: ComponentProps<'select'>['ref']
}) {
  const t = useMessages().roster
  const names = load.status === 'ready' ? load.list.sports.map((sport) => sport.name) : []
  // A sport that is gone from the list stays as an option while it is still the filter.
  if (value.kind === 'sport' && !names.includes(value.name)) names.push(value.name)
  return (
    <select
      ref={ref}
      id={id}
      className="field__input roster-sport-filter"
      value={filterValue(value)}
      onChange={(event) => {
        const next = event.target.value
        if (next === 'all') onChange(ALL_SPORTS)
        else if (next === 'none') onChange({ kind: 'none' })
        else onChange({ kind: 'sport', name: next.slice('sport:'.length) })
      }}
    >
      <option value="all">{t.allSports}</option>
      <option value="none">{t.noSport}</option>
      {names.map((name) => (
        <option key={name} value={`sport:${name}`}>
          {name}
        </option>
      ))}
    </select>
  )
}

/** An athlete's sports in a table; with none, "Sin deporte", muted. */
export function SportCell({ sports }: { sports: string[] }) {
  const t = useMessages().roster
  return joinSports(sports) || <span className="roster-no-sport">{t.noSport}</span>
}

/** The loading or error line in a form while the list of sports is not ready. */
export function SportsNotReady({ load, onRetry }: { load: SportsLoad; onRetry: () => void }) {
  const texts = useMessages()
  if (load.status === 'loading') {
    return (
      <p className="modal__text" role="status">
        {texts.roster.sportsLoading}
      </p>
    )
  }
  return (
    <section className="state state--error" role="alert">
      <h3 className="state__title">{texts.states.errorTitle}</h3>
      <p className="state__detail">{texts.roster.sportsError}</p>
      <div className="state__action">
        <Button className="state__button" onClick={onRetry}>
          {texts.states.retry}
        </Button>
      </div>
    </section>
  )
}

/** "Deporte" in Añadir and Editar atleta: one list where each sport is marked or unmarked, so an athlete can have several. */
export function SportsPicker({
  sports,
  value,
  onChange,
  error,
  ref,
}: {
  sports: Sport[]
  value: string[]
  onChange: (value: string[]) => void
  error?: string
  ref?: ComponentProps<'button'>['ref']
}) {
  const t = useMessages().roster
  const id = useId()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  return (
    <div className="field">
      <span className="field__label" id={`${id}-label`}>
        {t.sport}
      </span>
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div
        className="sports-picker"
        ref={box}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !open) return
          // Esc closes the list first, not the whole dialog.
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
          box.current?.querySelector('button')?.focus()
        }}
      >
        <button
          ref={ref}
          type="button"
          className="field__input sports-picker__button"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-labelledby={`${id}-label ${id}-value`}
          aria-describedby={error ? `${id}-error` : undefined}
          data-invalid={error ? true : undefined}
          onClick={() => setOpen(!open)}
        >
          <span id={`${id}-value`} className={value.length ? undefined : 'roster-no-sport'}>
            {value.length ? joinSports(value) : t.chooseSport}
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {open && (
          // In the form, not over it: the other fields stay reachable while it is open.
          <div id={`${id}-list`} role="group" aria-labelledby={`${id}-label`} className="sports-picker__list">
            {sports.map(({ id: key, name }) => (
              <label key={key} className="sports-picker__option">
                <input
                  type="checkbox"
                  checked={value.includes(name)}
                  onChange={(event) =>
                    // In the order of the list, whatever the order they were marked in.
                    onChange(sports.map((sport) => sport.name).filter((other) => (other === name ? event.target.checked : value.includes(other))))
                  }
                />
                {name}
              </label>
            ))}
          </div>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className="field__error">
          {error}
        </p>
      )}
    </div>
  )
}
