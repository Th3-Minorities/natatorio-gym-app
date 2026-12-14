import type { ComponentProps } from 'react'
import { Button } from '../../components'
import { useMessages } from '../../i18n'
import { ALL_SPORTS, type SportFilter, type SportsLoad } from './sports'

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

/** A null sport in a table: "Sin deporte", muted. */
export function SportCell({ sport }: { sport: string | null }) {
  const t = useMessages().roster
  return sport ?? <span className="roster-no-sport">{t.noSport}</span>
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
