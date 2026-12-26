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
  it('shows the Check In panel, the expired card, the number field, Soy atleta and the gym phone to call', async () => {
    open('/access')

    expect(await screen.findByRole('heading', { name: t.unavailableTitle })).toBeInTheDocument()
    expect(screen.getByText(t.expiredTitle)).toBeInTheDocument()
    expect(screen.getByText(t.expiredText)).toBeInTheDocument()
    expect(screen.getByLabelText(es.registration.unavailable.label)).toHaveAttribute('placeholder', t.numberPlaceholder)
    expect(screen.getByRole('link', { name: t.athleteAction })).toHaveAttribute('href', '/access/athlete')
    expect(screen.getByRole('link', { name: es.registration.unavailable.help('787-265-3866') })).toHaveAttribute('href', 'tel:787-265-3866')
  })

  it('shows the other card for any other cause, with the gym phone said once', async () => {
    routes['/user/access'] = () => json({ status: 'none', contact_number: '787-265-3866' })
    open('/access')

    expect(await screen.findByText(t.noneTitle)).toBeInTheDocument()
    expect(screen.queryByText(es.registration.athlete.claimedDetail('787-265-3866'))).not.toBeInTheDocument()
    expect(screen.getAllByText(/787-265-3866/)).toHaveLength(1)
  })

  it('opened offline, says it could not verify the access instead of loading', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      open('/access')

      expect(await screen.findByText(t.offlineTitle)).toBeInTheDocument()
      expect(screen.queryByText(t.loading)).not.toBeInTheDocument()
      expect(screen.getByLabelText(es.registration.unavailable.label)).toBeDisabled()
      expect(screen.getByRole('button', { name: t.lookup })).toBeDisabled()
      expect(fetchMock.mock.calls.some(([path]) => String(path).endsWith('/user/access'))).toBe(false)
    } finally {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    }
  })

  it('sends a User with current access to Check-in', async () => {
    routes['/user/access'] = () => json({ status: 'active', contact_number: '787-265-3866' })
    open('/access')

    expect(await screen.findByRole('link', { name: t.goCheckIn })).toHaveAttribute('href', '/check-in')
  })

  it('shows a number that cannot be claimed under the field, with the gym phone', async () => {
    routes['/user/renewal/lookup'] = () => refuse('registration_number_unavailable', 422, { contact_number: ['787-265-3866'] })
    open('/access')

    fireEvent.change(await screen.findByLabelText(es.registration.unavailable.label), { target: { value: 'ZZ9999' } })
    fireEvent.click(screen.getByRole('button', { name: t.lookup }))

    expect(await screen.findByText(es.registration.numberUnavailable('787-265-3866'))).toBeInTheDocument()
  })

  it('renews with the number and a new photo, then reloads the profile and opens Check In', async () => {
    routes['/user/renewal/lookup'] = () => json({ masked_email: 'o***a@gmail.com', same_email: false, term: 'Agosto - diciembre 2026' })
    routes['/user/renewal/complete'] = () => json({ ...member, authorization: { type: 'paid', term: 'Agosto - diciembre 2026' } }, 201)
    open('/access')

    fireEvent.change(await screen.findByLabelText(es.registration.unavailable.label), { target: { value: 'ab12c3' } })
    fireEvent.click(screen.getByRole('button', { name: t.lookup }))
    expect(await screen.findByText(t.found)).toBeInTheDocument()
    expect(screen.getByText(t.paidEmail('o***a@gmail.com'))).toBeInTheDocument()
    expect(screen.getByText(t.term('Agosto - diciembre 2026'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: es.registration.student.changeNumber })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.confirm })).toBeDisabled()

    fireEvent.change(screen.getByTestId('upload-input'), { target: { files: [photo()] } })
    fireEvent.click(screen.getByRole('button', { name: t.confirm }))

    await waitFor(() => expect(window.location.pathname).toBe('/check-in'))
    const sent = fetchMock.mock.calls.find(([path]) => String(path).endsWith('/user/renewal/complete'))![1].body as FormData
    expect(sent.get('authorization_number')).toBe('ab12c3')
    expect(sent.get('photo')).toBeInstanceOf(File)
    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => String(path).endsWith('/user/me')).length).toBeGreaterThanOrEqual(2))
  })
})

describe('focus on the step titles', () => {
  it('moves focus to the renewal title once the number is found', async () => {
    routes['/user/renewal/lookup'] = () => json({ masked_email: 'o***a@gmail.com', same_email: false, term: 'Agosto - diciembre 2026' })
    open('/access')

    fireEvent.change(await screen.findByLabelText(es.registration.unavailable.label), { target: { value: 'ab12c3' } })
    fireEvent.click(screen.getByRole('button', { name: t.lookup }))

    expect(await screen.findByRole('heading', { level: 1, name: t.renewTitle })).toHaveFocus()
  })

  it('moves focus to "Revisa tu correo" after sending, and back to the athlete title on Cambiar número', async () => {
    routes['/user/athlete/lookup'] = () => json({ masked_email: 'd***a@upr.edu', resend_in: 300 })
    open('/access/athlete')

    fireEvent.change(await screen.findByLabelText(es.registration.student.label), { target: { value: '802-12-3456' } })
    fireEvent.click(screen.getByRole('button', { name: t.send }))
    expect(await screen.findByRole('heading', { level: 1, name: es.registration.athlete.sentTitle })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: es.registration.student.changeNumber }))
    expect(await screen.findByRole('heading', { level: 1, name: t.athleteStepTitle })).toHaveFocus()
  })
})

describe('U-06 Soy atleta', () => {
  it('asks for nine digits before sending anything', async () => {
    open('/access/athlete')

    fireEvent.change(await screen.findByLabelText(es.registration.student.label), { target: { value: '80212' } })
    fireEvent.click(screen.getByRole('button', { name: t.send }))

    expect(screen.getByLabelText(es.registration.student.label)).toHaveAccessibleDescription(`${t.studentHelp} ${es.validation.digits}`)
    expect(fetchMock.mock.calls.some(([path]) => String(path).endsWith('/user/athlete/lookup'))).toBe(false)
  })

  it('says to check the institutional email, masked, and links nothing yet', async () => {
    routes['/user/athlete/lookup'] = () => json({ masked_email: 'd***a@upr.edu', resend_in: 300 })
    open('/access/athlete')

    fireEvent.change(await screen.findByLabelText(es.registration.student.label), { target: { value: '802-12-3456' } })
    fireEvent.click(screen.getByRole('button', { name: t.send }))

    expect(await screen.findByRole('heading', { name: es.registration.athlete.sentTitle })).toBeInTheDocument()
    expect(screen.getByText('d***a@upr.edu')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.registration.athlete.resendIn('05:00') })).toBeDisabled()
    const body = JSON.parse(String(fetchMock.mock.calls.find(([path]) => String(path).endsWith('/user/athlete/lookup'))![1].body))
    expect(body).toEqual({ student_number: '802123456', locale: 'es' })
  })

  it.each([
    ['student_not_on_roster', es.registration.student.notOnRoster('787-265-3866')],
    ['roster_record_claimed', t.linkErrors.claimed],
  ])('shows %s under the field', async (code, text) => {
    routes['/user/athlete/lookup'] = () => refuse(code, 422, { contact_number: ['787-265-3866'] })
    open('/access/athlete')

    fireEvent.change(await screen.findByLabelText(es.registration.student.label), { target: { value: '802999999' } })
    fireEvent.click(screen.getByRole('button', { name: t.send }))

    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})

describe('Mi cuenta without an authorization', () => {
  it('links to Soy atleta and has no renew button', async () => {
    open('/account')

    expect(await screen.findByRole('link', { name: es.user.iAmAthlete })).toHaveAttribute('href', '/access/athlete')
    expect(screen.queryByRole('link', { name: /renovar/i })).not.toBeInTheDocument()
  })
})

describe('the Soy atleta link page', () => {
  beforeEach(() => {
    routes['/user/athlete-link/validate'] = () => json({ account_email: 'd***l@gmail.com' })
  })

  it('names the account that receives the access, asks only for the photo and offers Continue to it', async () => {
    routes['/user/athlete-link/complete'] = () => json({ signed_in: true }, 201)
    open('/athlete-link?token=abc')

    expect(await screen.findByText(t.linkAccount('d***l@gmail.com'))).toBeInTheDocument()
    expect(screen.queryByLabelText(/contraseña/i)).not.toBeInTheDocument()
    fireEvent.change(screen.getByTestId('upload-input'), { target: { files: [photo()] } })
    fireEvent.click(screen.getByRole('button', { name: t.linkSave }))

    expect(await screen.findByRole('heading', { name: t.linkDoneTitle })).toBeInTheDocument()
    expect(screen.getByText(t.linkDoneAccount('d***l@gmail.com'))).toBeInTheDocument()
    expect(screen.getByText(t.linkDoneSignedIn)).toBeInTheDocument()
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
