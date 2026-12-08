import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../i18n/es'
import { UserApp } from './UserApp'

// U-07, U-08, U-06 and the "Soy atleta" link page (diagrams 6 and 7, #24).

const t = es.access
const member = { name: 'Daniel Rivera', email: 'daniel@upr.edu', locale: 'es', account_type: 'paid', authorization: null, updated_at: '2026-12-08T14:00:00Z' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const refuse = (code: string, status = 422, details?: object) => json({ error: details ? { code, details } : { code } }, status)

type Answer = (init?: RequestInit) => Promise<Response> | Response
let routes: Record<string, Answer>
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  routes = {
    '/user/me': () => json(member),
    '/user/access': () => json({ status: 'expired', contact_number: '787-265-3866' }),
  }
  fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = Object.keys(routes).find((route) => path.endsWith(route))
    return key ? routes[key](init) : new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

function open(path: string) {
  window.history.replaceState({}, '', path)
  render(<UserApp />)
}

function photo() {
  return new File(['photo'], 'photo.jpg', { type: 'image/jpeg' })
}

describe('U-07 no-authorization home', () => {
  it('shows the expired banner, the number field, Soy atleta and the gym phone', async () => {
    open('/access')

    expect(await screen.findByText(t.expiredTitle)).toBeInTheDocument()
    expect(screen.getByLabelText(t.numberLabel)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.athleteAction })).toHaveAttribute('href', '/access/athlete')
    expect(screen.getByText(t.contact('787-265-3866'))).toBeInTheDocument()
  })

  it('shows the other banner for any other cause', async () => {
    routes['/user/access'] = () => json({ status: 'none', contact_number: '787-265-3866' })
    open('/access')

    expect(await screen.findByText(t.noneTitle)).toBeInTheDocument()
  })

  it('sends a User with current access to Check-in', async () => {
    routes['/user/access'] = () => json({ status: 'active', contact_number: '787-265-3866' })
    open('/access')

    expect(await screen.findByRole('link', { name: t.goCheckIn })).toHaveAttribute('href', '/check-in')
  })

  it('shows the refusal with the gym phone for a number that cannot be claimed', async () => {
    routes['/user/renewal/lookup'] = () => refuse('registration_number_unavailable', 422, { contact_number: ['787-265-3866'] })
    open('/access')

    fireEvent.change(await screen.findByLabelText(t.numberLabel), { target: { value: 'ZZ9999' } })
    fireEvent.click(screen.getByRole('button', { name: t.lookup }))

    expect(await screen.findByText(`${es.errors.registration_number_unavailable} ${t.contact('787-265-3866')}`)).toBeInTheDocument()
  })

  it('renews with the number and a new photo, then reloads the profile', async () => {
    routes['/user/renewal/lookup'] = () => json({ masked_email: 'o***a@gmail.com', same_email: false })
    routes['/user/renewal/complete'] = () => json({ ...member, authorization: { type: 'paid', term: 'Agosto - diciembre 2026' } }, 201)
    open('/access')

    fireEvent.change(await screen.findByLabelText(t.numberLabel), { target: { value: 'ab12c3' } })
    fireEvent.click(screen.getByRole('button', { name: t.lookup }))
    expect(await screen.findByText(t.paidEmail('o***a@gmail.com'))).toBeInTheDocument()
    expect(screen.getByText(t.otherEmail)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.confirm })).toBeDisabled()

    fireEvent.change(screen.getByTestId('upload-input'), { target: { files: [photo()] } })
    fireEvent.click(screen.getByRole('button', { name: t.confirm }))

    expect(await screen.findByRole('heading', { name: t.renewedTitle })).toBeInTheDocument()
    const sent = fetchMock.mock.calls.find(([path]) => String(path).endsWith('/user/renewal/complete'))![1].body as FormData
    expect(sent.get('authorization_number')).toBe('ab12c3')
    expect(sent.get('photo')).toBeInstanceOf(File)
    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => String(path).endsWith('/user/me')).length).toBeGreaterThanOrEqual(2))
  })
})

describe('U-06 Soy atleta', () => {
  it('asks for nine digits before sending anything', async () => {
    open('/access/athlete')

    fireEvent.change(await screen.findByLabelText(t.studentLabel), { target: { value: '80212' } })
    fireEvent.click(screen.getByRole('button', { name: t.send }))

    expect(screen.getByLabelText(t.studentLabel)).toHaveAccessibleDescription(`${t.studentHelp} ${es.validation.digits}`)
    expect(fetchMock.mock.calls.some(([path]) => String(path).endsWith('/user/athlete/lookup'))).toBe(false)
  })

  it('says to check the institutional email, masked, and links nothing yet', async () => {
    routes['/user/athlete/lookup'] = () => json({ masked_email: 'd***a@upr.edu', resend_in: 300 })
    open('/access/athlete')

    fireEvent.change(await screen.findByLabelText(t.studentLabel), { target: { value: '802-12-3456' } })
    fireEvent.click(screen.getByRole('button', { name: t.send }))

    expect(await screen.findByRole('heading', { name: t.sentTitle })).toBeInTheDocument()
    expect(screen.getByText(t.sentText('d***a@upr.edu'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.resend })).toBeDisabled()
    const body = JSON.parse(String(fetchMock.mock.calls.find(([path]) => String(path).endsWith('/user/athlete/lookup'))![1].body))
    expect(body).toEqual({ student_number: '802123456', locale: 'es' })
  })

  it('shows not on the roster with the gym phone', async () => {
    routes['/user/athlete/lookup'] = () => refuse('student_not_on_roster', 422, { contact_number: ['787-265-3866'] })
    open('/access/athlete')

    fireEvent.change(await screen.findByLabelText(t.studentLabel), { target: { value: '802999999' } })
    fireEvent.click(screen.getByRole('button', { name: t.send }))

    expect(await screen.findByText(`${es.errors.student_not_on_roster} ${t.contact('787-265-3866')}`)).toBeInTheDocument()
  })
})

describe('Mi cuenta without an authorization', () => {
  it('links to the renewal screen and to Soy atleta', async () => {
    open('/account')

    expect(await screen.findByRole('link', { name: t.renew })).toHaveAttribute('href', '/access')
    expect(screen.getByRole('link', { name: es.user.iAmAthlete })).toHaveAttribute('href', '/access/athlete')
  })
})

describe('the Soy atleta link page', () => {
  beforeEach(() => {
    routes['/user/athlete-link/validate'] = () => json({ name: 'Daniel Rivera' })
  })

  it('names the athlete, asks only for the photo and offers Continue to the signed-in account', async () => {
    routes['/user/athlete-link/complete'] = () => json({ signed_in: true }, 201)
    open('/athlete-link?token=abc')

    expect(await screen.findByText(t.linkHello('Daniel Rivera'))).toBeInTheDocument()
    expect(screen.queryByLabelText(/contraseña/i)).not.toBeInTheDocument()
    fireEvent.change(screen.getByTestId('upload-input'), { target: { files: [photo()] } })
    fireEvent.click(screen.getByRole('button', { name: t.linkSave }))

    expect(await screen.findByRole('heading', { name: t.linkDoneTitle })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.continue })).toBeInTheDocument()
    const sent = fetchMock.mock.calls.find(([path]) => String(path).endsWith('/user/athlete-link/complete'))![1].body as FormData
    expect(sent.get('token')).toBe('abc')
  })

  it('asks to sign in when this device is not signed in to that account', async () => {
    routes['/user/athlete-link/complete'] = () => json({ signed_in: false }, 201)
    open('/athlete-link?token=abc')

    fireEvent.change(await screen.findByTestId('upload-input'), { target: { files: [photo()] } })
    fireEvent.click(screen.getByRole('button', { name: t.linkSave }))

    expect(await screen.findByText(t.linkDoneSignedOut)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t.signIn })).toHaveAttribute('href', '/sign-in')
  })

  it.each([
    ['athlete_link_expired', t.linkErrors.expired],
    ['athlete_link_used', t.linkErrors.used],
    ['athlete_link_replaced', t.linkErrors.replaced],
    ['athlete_link_invalid', t.linkErrors.invalid],
    ['roster_record_claimed', t.linkErrors.claimed],
  ])('shows %s without asking for a photo', async (code, text) => {
    routes['/user/athlete-link/validate'] = () => refuse(code)
    open('/athlete-link?token=abc')

    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByTestId('upload-input')).not.toBeInTheDocument()
  })

  it('shows a record claimed meanwhile when saving', async () => {
    routes['/user/athlete-link/complete'] = () => refuse('roster_record_claimed', 422, { contact_number: ['787-265-3866'] })
    open('/athlete-link?token=abc')

    fireEvent.change(await screen.findByTestId('upload-input'), { target: { files: [photo()] } })
    fireEvent.click(screen.getByRole('button', { name: t.linkSave }))

    expect(await screen.findByText(t.linkErrors.claimed)).toBeInTheDocument()
  })
})
