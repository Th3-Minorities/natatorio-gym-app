import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../i18n/es'
import { UserApp } from './UserApp'

// "Actualizar foto" (#24): new-term athlete photo, a missing photo, and a new photo after a pending mark.

const t = es.photoUpdate
const base = { name: 'Valeria Ramos', email: 'valeria@upr.edu', locale: 'es', account_type: 'athlete', updated_at: '2027-01-20T14:00:00Z' }

let profile: Record<string, unknown>
let answer: (body: FormData) => Promise<Response>
let sent: FormData[]

beforeEach(() => {
  sent = []
  profile = { ...base, authorization: null, photo_update: 'term', new_photo_waiting: false, photo_update_term: 'Enero - mayo 2027' }
  answer = async () => {
    profile = { ...base, authorization: { type: 'athlete', term: 'Enero - mayo 2027' }, photo_update: null, new_photo_waiting: false }
    return new Response(JSON.stringify(profile))
  }
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:photo', revokeObjectURL: () => undefined }))
  vi.stubGlobal('fetch', vi.fn((path: string, init?: RequestInit) => {
    if (path.endsWith('/user/me')) return Promise.resolve(new Response(JSON.stringify(profile)))
    if (path.endsWith('/user/photo-update')) {
      sent.push(init?.body as FormData)
      return answer(init?.body as FormData)
    }
    return Promise.resolve(new Response(null, { status: 204 }))
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

async function open() {
  window.history.replaceState({}, '', '/account/photo')
  render(<UserApp />)
  await screen.findByRole('heading', { level: 1, name: t.title })
}

function pick(name = 'face.jpg', size = 2048) {
  const file = new File([new Uint8Array(size)], name, { type: 'image/jpeg' })
  fireEvent.change(screen.getByTestId('upload-input'), { target: { files: [file] } })
  return file
}

describe('Actualizar foto', () => {
  it('asks an athlete in a new term for the photo and activates the access', async () => {
    await open()
    expect(await screen.findByText(t.intro)).toBeInTheDocument()
    // U-02 (Figma 4668:9372): the account and term cards, "Tomar foto" as the main action next to "Subir foto".
    expect(screen.getByText('Valeria Ramos')).toBeInTheDocument()
    expect(screen.getByText(t.term('Enero - mayo 2027'))).toBeInTheDocument()
    expect(screen.getByText(t.note)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.registration.takePhoto })).not.toHaveClass('button--secondary')
    expect(screen.getByRole('button', { name: es.registration.uploadPhoto })).toHaveClass('button--secondary')

    const save = screen.getByRole('button', { name: t.save })
    expect(save).toHaveAttribute('aria-disabled', 'true')
    const file = pick()
    fireEvent.click(screen.getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.saved.term)).toBeInTheDocument()
    expect(sent).toHaveLength(1)
    expect(sent[0].get('photo')).toBe(file)
    expect(await screen.findByRole('link', { name: t.toCheckIn })).toHaveAttribute('href', '/check-in')
  })

  it('shows the saved photo in My account, and the icon when it does not load', async () => {
    window.history.replaceState({}, '', '/account')
    render(<UserApp />)
    await screen.findByRole('heading', { level: 2, name: 'Valeria Ramos' })
    const image = document.querySelector('.user-profile .user-avatar img')!
    expect(image).toHaveAttribute('src', '/api/user/photo')
    expect(image).toHaveAttribute('alt', '')
    fireEvent.error(image)
    expect(document.querySelector('.user-profile .user-avatar img')).toBeNull()
    expect(document.querySelector('.user-profile .user-avatar svg')).toBeInTheDocument()
  })

  it('loads the new photo in the account card after it is saved, also when there was none before', async () => {
    await open()
    await screen.findByText(t.intro)
    const card = () => document.querySelector('.photo-update-account .user-avatar img')
    expect(card()).toHaveAttribute('src', '/api/user/photo')
    fireEvent.error(card()!)
    expect(card()).toBeNull()
    pick()
    fireEvent.click(screen.getByRole('button', { name: t.save }))
    await screen.findByText(t.saved.term)
    expect(card()).toHaveAttribute('src', '/api/user/photo')
  })

  it('says the photo was saved in a pop-up that a screen reader announces and the person can close', async () => {
    await open()
    await screen.findByText(t.intro)
    pick()
    fireEvent.click(screen.getByRole('button', { name: t.save }))

    const text = await screen.findByText(t.saved.term)
    expect(text.closest('[role="status"]')).toHaveClass('user-toast-region')
    fireEvent.click(screen.getByRole('button', { name: es.user.close }))
    expect(screen.queryByText(t.saved.term)).not.toBeInTheDocument()
    // Closing the message keeps the way on to check in, and never says there was nothing to update.
    expect(screen.getByRole('link', { name: t.toCheckIn })).toBeInTheDocument()
    expect(screen.queryByText(t.nothingTitle)).not.toBeInTheDocument()
  })

  it('says a new photo after a pending mark waits for the staff', async () => {
    profile = { ...base, authorization: { type: 'paid', term: 'Enero - mayo 2027' }, photo_update: 'pending', new_photo_waiting: true }
    answer = async () => new Response(JSON.stringify(profile))
    await open()

    expect(await screen.findByText(t.intro)).toBeInTheDocument()
    expect(screen.getByText(t.waitingTitle)).toBeInTheDocument()
    pick()
    fireEvent.click(screen.getByRole('button', { name: t.save }))

    expect(await screen.findByText(t.saved.pending)).toBeInTheDocument()
  })

  it('refuses a photo over 10 MB before sending it', async () => {
    await open()
    await screen.findByText(t.intro)

    pick('big.jpg', 10 * 1024 * 1024 + 1)

    expect(screen.getByRole('alert')).toHaveTextContent(es.registration.photoErrors.size[0])
    fireEvent.click(screen.getByRole('button', { name: t.save }))
    expect(sent).toHaveLength(0)
  })

  it('shows the format error the server gives and keeps the screen', async () => {
    answer = async () => new Response(JSON.stringify({ error: { code: 'registration_photo_invalid' } }), { status: 422 })
    await open()
    await screen.findByText(t.intro)

    pick()
    fireEvent.click(screen.getByRole('button', { name: t.save }))

    expect(await screen.findByRole('alert')).toHaveTextContent(es.registration.photoErrors.format[0])
    expect(screen.getByRole('button', { name: t.save })).toBeInTheDocument()
  })

  it('says nothing is needed when the photo is up to date', async () => {
    profile = { ...base, authorization: { type: 'paid', term: 'Enero - mayo 2027' }, photo_update: null, new_photo_waiting: false }
    await open()

    expect(await screen.findByText(t.nothingTitle)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.save })).not.toBeInTheDocument()
  })

  it('cannot save without a connection', async () => {
    await open()
    await screen.findByText(t.intro)
    pick()

    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    window.dispatchEvent(new Event('offline'))
    await waitFor(() => expect(screen.getByRole('button', { name: t.save })).toHaveAttribute('aria-disabled', 'true'))
    fireEvent.click(screen.getByRole('button', { name: t.save }))

    expect(sent).toHaveLength(0)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    window.dispatchEvent(new Event('online'))
  })
})
