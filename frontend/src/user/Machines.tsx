import { Dumbbell, Search, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Model, { type Muscle } from 'react-body-highlighter'
import { Button } from '../components'
import { useContent } from '../content/content'
import { useDateFormat } from '../format/dateTime'
import { useLocale, useMessages } from '../i18n'
import { useEdgeFade } from './edgeFade'
import { AccountHeading, UserLoading, UserPage } from './ui'
import './gym.css'
import './machines.css'

// The machine guide on the phone (#201), from Gimnasio: the list with a search and the body zones, and one page per
// machine with its animation, how to use it and the muscles it works. Drawn after the team's mockup (2026-12-11).
// Every signed-in User reads it, also without a current authorization, like the other Gimnasio screens.

type Ended = (error: unknown) => boolean

export type GuideMachine = {
  id: string
  name: string
  body_parts: string[]
  target_muscles: string[]
  secondary_muscles: string[]
  steps_en: string[]
  steps_es: string[]
}

type Guide = { machines: GuideMachine[] }

/** The last guide a guide page loaded, so the other guide page still has it without connection. */
let remembered: { guide: Guide; loadedAt: Date } | null = null

/** Forgets the remembered guide when the User signs out, so the next person on the phone does not see it. */
// oxlint-disable-next-line react/only-export-components
export function forgetGuide() { remembered = null }

export const MACHINES_PATH = '/gym/machines'
export const MACHINE_PATH = '/gym/machine'

/** The set's body parts, grouped into the zones the chips show, in their order. */
const ZONES: Record<string, string> = {
  'upper legs': 'legs', 'lower legs': 'legs', back: 'back', chest: 'chest', shoulders: 'shoulders',
  'upper arms': 'arms', 'lower arms': 'arms', waist: 'waist', cardio: 'cardio',
}
const ZONE_ORDER = ['legs', 'back', 'chest', 'shoulders', 'arms', 'waist', 'cardio']

/** The set's muscles on the body diagram. The heart, the hip flexors and the ankle stabilizers have no place on it. */
const ON_THE_BODY: Record<string, Muscle[]> = {
  abdominals: ['abs', 'obliques'], abductors: ['abductors'], adductors: ['adductor'], biceps: ['biceps'],
  calves: ['calves', 'left-soleus', 'right-soleus'], deltoids: ['front-deltoids', 'back-deltoids'],
  'erector spinae': ['lower-back'], forearms: ['forearm'], glutes: ['gluteal'], hamstrings: ['hamstring'],
  'latissimus dorsi': ['upper-back'], pectorals: ['chest'], quadriceps: ['quadriceps'], trapezius: ['trapezius'],
  triceps: ['triceps'], 'upper back': ['upper-back'], obliques: ['obliques'], 'rear deltoids': ['back-deltoids'],
  rhomboids: ['upper-back'], soleus: ['left-soleus', 'right-soleus'],
}

function machinePath(id: string) {
  return `${MACHINE_PATH}?id=${encodeURIComponent(id)}`
}

function gifUrl(id: string) {
  return `/api/user/machines/${id}/gif`
}

function stillUrl(id: string) {
  return `/api/user/machines/${id}/still`
}

function zonesOf(machine: GuideMachine) {
  return new Set(machine.body_parts.map((part) => ZONES[part]).filter(Boolean))
}

/** The frame both screens share: back, the title, and the loading, offline and error states. */
function GuidePage({ title, back, ended, children }: { title?: string; back: string; ended: Ended; children: (guide: Guide) => ReactNode }) {
  const texts = useMessages()
  const t = texts.machineGuide
  const dates = useDateFormat()
  const report = useCallback((error: unknown) => { ended(error) }, [ended])
  const load = useContent<Guide>('/user/machines', report)
  const { status, online, retry } = load
  useEffect(() => { if (load.data && load.loadedAt) remembered = { guide: load.data, loadedAt: load.loadedAt } }, [load.data, load.loadedAt])
  // Without connection, a guide page opened after another one shows the guide that page loaded, marked as not current.
  const fallback = load.data === null && (!online || status === 'offline') ? remembered : null
  const data = load.data ?? fallback?.guide ?? null
  const loadedAt = load.loadedAt ?? fallback?.loadedAt ?? null
  const stale = load.stale || fallback !== null

  return <UserPage header={false} current="gym" offline={!online} className="gym gym-content machine-guide">
    {title !== undefined && <AccountHeading title={title} back={back} backLabel={texts.user.back} />}
    {stale && loadedAt && <p className="gym-caption" role="status">{t.stale(dates.time(loadedAt))}</p>}
    {data !== null ? children(data)
      : status === 'loading' ? <UserLoading detail={t.loading} />
      : <div className="gym-content__problem" role={status === 'error' ? 'alert' : 'status'}>
        <TriangleAlert aria-hidden="true" />
        <p>{status === 'offline' ? texts.states.offlineTitle : t.failed}</p>
        <Button variant="secondary" disabled={!online} onClick={retry}>{texts.states.retry}</Button>
      </div>}
  </UserPage>
}

/**
 * In the list the name next to it says which machine it is, so the animation has no text; the large one has the name.
 * With reduced motion the phone gets the animation's first frame. Only the large one and the list's first row load
 * right away; the rest wait until they are close to the screen.
 */
function MachineGif({ id, alt = '', large = false, eager = large }: { id: string; alt?: string; large?: boolean; eager?: boolean }) {
  const [failed, setFailed] = useState(false)
  const className = large ? 'machine-guide__gif machine-guide__gif--large' : 'machine-guide__gif'
  return failed
    ? <span className={`${className} machine-guide__gif--missing`}><Dumbbell aria-hidden="true" /></span>
    : <picture className="machine-guide__picture">
      <source media="(prefers-reduced-motion: reduce)" srcSet={stillUrl(id)} />
      <img className={className} src={gifUrl(id)} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async"
        width={180} height={180} onError={() => setFailed(true)} />
    </picture>
}

export function GymMachines({ ended }: { ended: Ended }) {
  const t = useMessages().machineGuide
  const [search, setSearch] = useState('')
  const [zone, setZone] = useState<string | null>(null)
  const fade = useEdgeFade<HTMLDivElement>()

  return <GuidePage title={t.title} back="/gym" ended={ended}>
    {({ machines }) => {
      if (machines.length === 0) return <p className="machine-guide__empty">{t.empty}</p>
      const present = ZONE_ORDER.filter((code) => machines.some((machine) => zonesOf(machine).has(code)))
      const needle = search.trim().toLocaleLowerCase()
      const shown = machines.filter((machine) => (!zone || zonesOf(machine).has(zone))
        && (!needle || machine.name.toLocaleLowerCase().includes(needle)))
      return <>
        <label className="machine-guide__search">
          <span className="visually-hidden">{t.search}</span>
          <Search aria-hidden="true" />
          <input type="search" placeholder={t.searchPlaceholder} value={search} autoComplete="off"
            onChange={(event) => setSearch(event.target.value)} />
        </label>
        <div className="machine-guide__zones" role="group" aria-label={t.zones} {...fade}>
          <button type="button" aria-pressed={zone === null} onClick={() => setZone(null)}>{t.all}</button>
          {present.map((code) => <button key={code} type="button" aria-pressed={zone === code}
            onClick={() => setZone(zone === code ? null : code)}>{t.zoneNames[code]}</button>)}
        </div>
        <p className="visually-hidden" role="status">{t.count(shown.length)}</p>
        {shown.length === 0
          ? <p className="machine-guide__empty">{t.noMatch}</p>
          : <ul className="machine-guide__grid" aria-label={t.list}>
            {shown.map((machine, index) => <li key={machine.id}>
              <a className="machine-guide__card" href={machinePath(machine.id)}>
                {/* The grid has two columns, so the first two cards are the first row. */}
                <MachineGif id={machine.id} eager={index < 2} />
                <span className="machine-guide__name">{machine.name}</span>
              </a>
            </li>)}
          </ul>}
      </>
    }}
  </GuidePage>
}

export function GymMachine({ ended }: { ended: Ended }) {
  const id = new URLSearchParams(window.location.search).get('id') ?? ''
  return <GuidePage back={MACHINES_PATH} ended={ended}>
    {({ machines }) => {
      const machine = machines.find((one) => one.id === id)
      return machine ? <MachineDetail machine={machine} /> : <MissingMachine />
    }}
  </GuidePage>
}

function MissingMachine() {
  const texts = useMessages()
  const t = texts.machineGuide
  return <>
    <AccountHeading title={t.title} back={MACHINES_PATH} backLabel={texts.user.back} />
    <section className="gym-content__card gym-content__card--empty">
      <h2>{t.notFoundTitle}</h2>
      <a className="button button--secondary" href={MACHINES_PATH}>{t.backToList}</a>
    </section>
  </>
}

function MachineDetail({ machine }: { machine: GuideMachine }) {
  const texts = useMessages()
  const t = texts.machineGuide
  const locale = useLocale()
  const steps = locale === 'en' ? machine.steps_en : machine.steps_es
  const name = (muscle: string) => t.muscleNames[muscle] ?? muscle
  const secondary = machine.secondary_muscles.filter((muscle) => !machine.target_muscles.includes(muscle))
  const onBody = (muscles: string[]) => [...new Set(muscles.flatMap((muscle) => ON_THE_BODY[muscle] ?? []))]
  const data = [
    { name: 'main', muscles: onBody(machine.target_muscles), frequency: 2 },
    { name: 'secondary', muscles: onBody(secondary).filter((muscle) => !onBody(machine.target_muscles).includes(muscle)), frequency: 1 },
  ].filter((entry) => entry.muscles.length > 0)

  return <>
    <AccountHeading title={machine.name} back={MACHINES_PATH} backLabel={texts.user.back} />
    <MachineGif id={machine.id} alt={machine.name} large />
    {steps.length > 0 && <section className="machine-guide__section" aria-labelledby="machine-how">
      <h2 id="machine-how">{t.howTo}</h2>
      <ol className="machine-guide__steps">
        {steps.map((step, index) => <li key={index}><span className="machine-guide__step-number" aria-hidden="true">{index + 1}</span><p>{step}</p></li>)}
      </ol>
    </section>}
    {machine.target_muscles.length > 0 && <section className="machine-guide__section" aria-labelledby="machine-muscles">
      <h2 id="machine-muscles">{t.muscles}</h2>
      <div className="machine-guide__muscles">
        {/* The names below say the same as the drawing, so screen readers skip it. */}
        {data.length > 0 && <div className="machine-guide__body" aria-hidden="true">
          <figure><Model type="anterior" data={data} bodyColor="#d9dccb" highlightedColors={['#f0a8a0', '#c8372d']} /><figcaption>{t.front}</figcaption></figure>
          <figure><Model type="posterior" data={data} bodyColor="#d9dccb" highlightedColors={['#f0a8a0', '#c8372d']} /><figcaption>{t.rear}</figcaption></figure>
        </div>}
        <dl className="machine-guide__muscle-list">
          <div>
            <dt><span className="machine-guide__key machine-guide__key--main" aria-hidden="true" />{t.main}</dt>
            <dd className="machine-guide__muscle-names machine-guide__muscle-names--main">{machine.target_muscles.map(name).join(', ')}</dd>
          </div>
          {secondary.length > 0 && <div>
            <dt><span className="machine-guide__key" aria-hidden="true" />{t.secondary}</dt>
            <dd className="machine-guide__muscle-names">{secondary.map(name).join(', ')}</dd>
          </div>}
        </dl>
      </div>
    </section>}
  </>
}
