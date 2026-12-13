import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../i18n/es'
import { UserApp } from './UserApp'

// C-03 Notices and C-04 Facility information on the phone (#200).

const t = es.content
const account = {
  name: 'María Rodríguez', email: 'm***z@upr.edu', locale: 'es', account_type: null, authorization: null,
  updated_at: '2026-11-07T14:00:00Z',
}
const notices = [
  { id: 2, text_es: 'La máquina de remo está en reparación.', text_en: 'The rowing machine is being repaired.', shown_from: '2026-12-05', shown_until: '2026-12-10' },
  { id: 1, text_es: '<b>Recoge las pesas</b>', text_en: null, shown_from: '2026-12-01', shown_until: null },
]
const information = {
  topics: [
    { id: 1, title_es: 'Reglas', title_en: 'Rules', text_es: 'Recoge las pesas al terminar.', text_en: null },
    { id: 2, title_es: 'Toalla', title_en: null, text_es: null, text_en: null },
    { id: 7, title_es: 'Calzado', title_en: 'Footwear', text_es: 'Tenis cerrados.', text_en: 'Closed shoes.' },
  ],
  contact_number: '787-265-3866',
  contact_email: null as string | null,
}
type Answer = (path: string) => Promise<Response>
let answer: Answer
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  answer = async (path) => path.endsWith('/me') ? json(account)
    : path.endsWith('/user/notices') ? json({ notices })
    : path.endsWith('/user/facility-information') ? json(information)
    : new Response(null, { status: 204 })
  vi.stubGlobal('fetch', vi.fn((path: string) => answer(path)))
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  document.cookie = 'XSRF-TOKEN=test'
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function open(path: string) {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

describe('Gimnasio links', () => {
  it('opens the notices from Gimnasio', async () => {
    answer = async (path) => path.endsWith('/me') ? json(account)
      : path.endsWith('/user/occupancy') ? json({ count: 3, capacity: null, updated_at: '2026-12-07T14:00:00Z' })
      : path.endsWith('/user/notices') ? json({ notices }) : json(information)
    open('/gym')

    fireEvent.click(await screen.findByRole('link', { name: es.gym.notices }))
    expect(await screen.findByRole('heading', { level: 1, name: t.noticesTitle })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/gym/notices')
  })
})

describe('C-03 notices', () => {
  it('lists each notice with its dates, as plain text, for a User with no authorization', async () => {
    open('/gym/notices')

    const list = await screen.findByRole('list')
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('La máquina de remo está en reparación.')).toBeInTheDocument()
    expect(within(items[0]).getByText('Del 5 dic 2026 al 10 dic 2026')).toBeInTheDocument()
    // A tag in the text stays text, never markup.
    expect(within(items[1]).getByText('<b>Recoge las pesas</b>')).toBeInTheDocument()
    expect(within(items[1]).getByText('Desde el 1 dic 2026')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: es.user.back })).toHaveAttribute('href', '/gym')
  })

  it('says so when there are no notices', async () => {
    answer = async (path) => path.endsWith('/me') ? json(account) : json({ notices: [] })
    open('/gym/notices')

    expect(await screen.findByRole('heading', { name: t.noticesEmptyTitle })).toBeInTheDocument()
  })

  it('shows the error with a retry, and the notices once the retry works', async () => {
    let fail = true
    answer = async (path) => path.endsWith('/me') ? json(account)
      : fail ? json({ error: { code: 'server_error' } }, 500) : json({ notices })
    open('/gym/notices')

    expect(await screen.findByRole('alert')).toHaveTextContent(t.failed)
    fail = false
    fireEvent.click(screen.getByRole('button', { name: es.states.retry }))
    expect(await screen.findByText('La máquina de remo está en reparación.')).toBeInTheDocument()
  })

  it('keeps the loaded notices without a connection and says they are not current', async () => {
    open('/gym/notices')
    await screen.findByText('La máquina de remo está en reparación.')

    act(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
      window.dispatchEvent(new Event('offline'))
    })

    expect(screen.getByText('La máquina de remo está en reparación.')).toBeInTheDocument()
    expect(screen.getByText(/^Información sin actualizar · Último dato a las/)).toBeInTheDocument()
  })
})

describe('C-04 facility information', () => {
  it('shows the saved topics in their order, an empty topic, and the contact number as a call link and no email when none is set', async () => {
    open('/gym/information')

    expect(await screen.findByRole('heading', { level: 1, name: t.informationTitle })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Reglas', 'Toalla', 'Calzado', t.contactTitle])
    expect(within(screen.getByRole('region', { name: 'Reglas' })).getByText('Recoge las pesas al terminar.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Toalla' })).getByText(t.topicEmpty)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.call('787-265-3866') })).toHaveAttribute('href', 'tel:7872653866')
    expect(screen.getAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('mailto:'))).toEqual([])
  })

  it('shows the contact email as a mail link when it is set', async () => {
    answer = async (path) => path.endsWith('/me') ? json(account) : json({ ...information, contact_email: 'gimnasio@uprm.edu' })
    open('/gym/information')

    expect(await screen.findByRole('link', { name: t.writeTo('gimnasio@uprm.edu') })).toHaveAttribute('href', 'mailto:gimnasio@uprm.edu')
  })

  it('encodes the contact email in the mail link, so a ? or & in it cannot add mail headers', async () => {
    answer = async (path) => path.endsWith('/me') ? json(account) : json({ ...information, contact_email: 'a?cc=x&bcc=y@uprm.edu' })
    open('/gym/information')

    expect(await screen.findByRole('link', { name: t.writeTo('a?cc=x&bcc=y@uprm.edu') })).toHaveAttribute('href', 'mailto:a%3Fcc%3Dx%26bcc%3Dy@uprm.edu')
  })

  it('shows a topic title with markup as plain text, never as an element', async () => {
    const title = '<img src=x onerror=alert(1)>'
    answer = async (path) => path.endsWith('/me') ? json(account)
      : json({ ...information, topics: [{ id: 9, title_es: title, title_en: null, text_es: null, text_en: null }] })
    open('/gym/information')

    expect(await screen.findByRole('heading', { level: 2, name: title })).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('says there is no information yet when there are no topics', async () => {
    answer = async (path) => path.endsWith('/me') ? json(account) : json({ ...information, topics: [] })
    open('/gym/information')

    expect(await screen.findByText(t.topicEmpty)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.call('787-265-3866') })).toBeInTheDocument()
  })

  it('shows the English text to an English reader and the Spanish one when there is no English', async () => {
    answer = async (path) => path.endsWith('/me') ? json({ ...account, locale: 'en' }) : json(information)
    open('/gym/information')

    expect(await screen.findByText('Closed shoes.')).toBeInTheDocument()
    expect(screen.getByText('Recoge las pesas al terminar.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Footwear' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Toalla' })).toBeInTheDocument()
  })
})
