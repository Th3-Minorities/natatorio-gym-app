import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { es } from '../../i18n/es'
import { StaffApp } from '../StaffApp'
import { STAFF_ROSTER_PATH } from '../staffPath'
import { apiError, bySearch, callsTo, fakeApi, goOffline, goOnline, json, lorena } from '../team/fakeTeamApi'

// Retirar and Restituir on A-05 (Figma 101:1221, 101:1248, 101:1285 and 101:1383, #21).

const t = es.roster
const alina = {
  id: 1,
  name: 'Alina Mercado Cruz',
  sports: ['Voleibol', 'Natación'],
  student_number: '802612346',
  institutional_email: 'alina.mercado@upr.edu',
  status: 'active',
}
const darel = {
  id: 3,
  name: 'Darel Colón Vega',
  sports: ['Baloncesto'],
  student_number: '802398412',
  institutional_email: 'darel.colon@upr.edu',
  status: 'withdrawn',
}

const ROSTER_PATH = '/api/staff/roster/search'

/** The reloads of the list with Retirados on. */
const allCalls = (fetchMock: ReturnType<typeof fakeApi>) =>
  callsTo(fetchMock, ROSTER_PATH).filter(([, body]) => (body as { status?: string }).status === 'withdrawn')

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=token; path=/'
  window.history.pushState(null, '', STAFF_ROSTER_PATH)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState(null, '', '/')
})

/** Opens A-05 on Retirados. */
async function openScreen(routes: Parameters<typeof fakeApi>[0] = {}) {
  let list: object[] = [alina, darel]
  const fetchMock = fakeApi({
    '/api/staff/me': () => json(lorena),
    '/api/staff/sports': () => json({ sports: [], no_sport_count: 0 }),
    [`POST ${ROSTER_PATH}`]: bySearch({
      active: () => json({ athletes: [alina], active_count: 1 }),
      // The fake answers Retirados with both athletes, so the actions of both show in one list.
      withdrawn: () => json({ athletes: list, active_count: 1 }),
    }),
    ...routes,
  })
  render(<StaffApp />)
  await screen.findByRole('table', { name: t.tableTitle })
  fireEvent.click(screen.getByRole('button', { name: t.filterWithdrawn }))
  await screen.findByText(darel.name)
  return { fetchMock, setList: (next: object[]) => (list = next) }
}

describe('withdrawing an athlete', () => {
  it('asks first, then withdraws and says so', async () => {
    let setList: (next: object[]) => void = () => {}
    const opened = await openScreen({
      'POST /api/staff/roster/1/withdraw': () => {
        setList([{ ...alina, status: 'withdrawn' }, darel])
        return json({ athlete: { ...alina, status: 'withdrawn' } })
      },
    })
    setList = opened.setList

    fireEvent.click(screen.getByRole('button', { name: `${t.withdraw}, ${alina.name}` }))
    const dialog = screen.getByRole('dialog', { name: t.withdrawTitle(alina.name) })
    expect(within(dialog).getByText(t.withdrawText)).toBeInTheDocument()
    expect(within(dialog).getByText(t.withdrawMeta(alina.student_number, 'Voleibol, Natación'))).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.withdrawConfirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.querySelector('.toast-region[role="status"]')).toHaveTextContent(t.withdrawn(alina.name))
    expect(await screen.findByRole('button', { name: `${t.reinstate}, ${alina.name}` })).toBeInTheDocument()
    expect(callsTo(opened.fetchMock, '/api/staff/roster/1/withdraw')).toEqual([['POST', undefined]])
  })

  it('shows a server error in the pink banner', async () => {
    await openScreen({ 'POST /api/staff/roster/1/withdraw': () => apiError('server_error', 500) })

    fireEvent.click(screen.getByRole('button', { name: `${t.withdraw}, ${alina.name}` }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.withdrawConfirm }))

    const notice = await within(screen.getByRole('dialog')).findByText(es.errors.server_error)
    expect(notice.closest('.notice')).toHaveClass('notice--error')
  })

  it('closes with Cancelar and sends nothing', async () => {
    const { fetchMock } = await openScreen()

    fireEvent.click(screen.getByRole('button', { name: `${t.withdraw}, ${alina.name}` }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.cancel }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/staff/roster/1/withdraw')).toEqual([])
  })

  it('says when someone else changed the athlete, and reloads the list', async () => {
    const { fetchMock } = await openScreen({
      'POST /api/staff/roster/1/withdraw': () => apiError('roster_status_changed', 409),
    })
    const before = allCalls(fetchMock).length

    fireEvent.click(screen.getByRole('button', { name: `${t.withdraw}, ${alina.name}` }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.withdrawConfirm }))

    const changed = await within(screen.getByRole('dialog')).findByText(es.errors.roster_status_changed)
    // The pink error banner, as N-11 draws its errors (Figma 4745:2133).
    expect(changed.closest('.notice')).toHaveClass('notice--error')
    await waitFor(() => expect(allCalls(fetchMock).length).toBeGreaterThan(before))
  })
})

describe('reinstating an athlete', () => {
  it('needs a reason of at least 10 characters, then reinstates with it', async () => {
    const { fetchMock } = await openScreen({
      'POST /api/staff/roster/3/reinstate': () => json({ athlete: { ...darel, status: 'active' } }),
    })

    fireEvent.click(screen.getByRole('button', { name: `${t.reinstate}, ${darel.name}` }))
    const dialog = screen.getByRole('dialog', { name: t.reinstateTitle(darel.name) })
    expect(within(dialog).getByText(t.reinstateText)).toBeInTheDocument()
    const reason = within(dialog).getByLabelText(t.reason)
    expect(reason).toHaveAccessibleDescription(t.reasonHint)

    fireEvent.change(reason, { target: { value: 'Error' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.reinstateConfirm }))

    expect(within(dialog).getByRole('alert')).toHaveTextContent(t.shortTitle)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t.shortText)
    expect(reason).toHaveAccessibleDescription(t.reasonCount(5))
    expect(reason).toHaveAttribute('aria-invalid', 'true')
    expect(callsTo(fetchMock, '/api/staff/roster/3/reinstate')).toEqual([])

    fireEvent.change(reason, { target: { value: 'Retiro por error del administrador' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.reinstateConfirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.querySelector('.toast-region[role="status"]')).toHaveTextContent(t.reinstated(darel.name))
    expect(callsTo(fetchMock, '/api/staff/roster/3/reinstate')).toEqual([
      ['POST', { reason: 'Retiro por error del administrador' }],
    ])
  })

  it('explains when the athlete already has an active authorization', async () => {
    await openScreen({
      'POST /api/staff/roster/3/reinstate': () =>
        json(
          { error: { code: 'roster_reinstate_active_authorization', details: { term: { name: 'Agosto - diciembre 2026' } } } },
          409,
        ),
    })

    fireEvent.click(screen.getByRole('button', { name: `${t.reinstate}, ${darel.name}` }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'Retiro por error del administrador' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.reinstateConfirm }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t.refusedTitle)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t.refusedText(darel.name, 'Agosto - diciembre 2026'))
    expect(within(dialog).getByRole('heading', { name: t.reinstateTitle(darel.name) })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: t.close }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the plain error in the pink banner when the race refusal names no term', async () => {
    await openScreen({ 'POST /api/staff/roster/3/reinstate': () => apiError('roster_reinstate_active_authorization', 409) })

    fireEvent.click(screen.getByRole('button', { name: `${t.reinstate}, ${darel.name}` }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'Retiro por error del administrador' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t.reinstateConfirm }))

    const notice = await within(dialog).findByText(es.errors.roster_reinstate_active_authorization)
    expect(notice.closest('.notice')).toHaveClass('notice--error')
    expect(within(dialog).queryByRole('heading', { name: t.refusedTitle })).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/activa en \./)).not.toBeInTheDocument()
  })

  it('keeps the title when the reason is short and says why in an alert under it, since focus stays in the field', async () => {
    await openScreen()

    fireEvent.click(screen.getByRole('button', { name: `${t.reinstate}, ${darel.name}` }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('alert')).toBeNull()

    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: 'Error' } })
    fireEvent.submit(within(dialog).getByLabelText(t.reason).closest('form')!)

    // An alert is read out on its own; the title never changes (D3).
    const alert = within(dialog).getByRole('alert')
    expect(alert).toHaveTextContent(t.shortTitle)
    expect(alert.compareDocumentPosition(within(dialog).getByText(t.reinstateText)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(dialog).getByRole('heading', { name: t.reinstateTitle(darel.name) })).toBeInTheDocument()
    expect(within(dialog).getByLabelText(t.reason)).toHaveFocus()
  })
})

describe('losing the connection with a status dialog open', () => {
  it.each([
    ['Retirar', `${t.withdraw}, ${alina.name}`, t.withdrawTitle(alina.name)],
    ['Restituir', `${t.reinstate}, ${darel.name}`, t.reinstateTitle(darel.name)],
  ])('says so in the %s dialog, and stops when the connection returns', async (_name, opener, title) => {
    await openScreen()
    fireEvent.click(screen.getByRole('button', { name: opener }))
    const dialog = screen.getByRole('dialog', { name: title })
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()

    act(() => goOffline())

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(es.states.offlineRetryText)

    act(() => goOnline())

    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument())
  })
})
