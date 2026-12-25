import { expect, type APIRequest, type APIRequestContext } from '@playwright/test'
import { ADMIN, api, INSIDE, STAFF } from '../e2e/flows/flow.ts'
import { rawApi, SESSIONS_CHANGED, tinker, type Member } from './setup.ts'

// Helpers of the End of a visit path tests (end-of-visit.spec.ts). The staff check-out screen is not built, so the desk is the API.

export type Desk = { context: APIRequestContext; baseURL: string }

/** A request context signed in as the front desk (Staff by default, Administrator with 'admin'), apart from the phone's cookies. */
export async function deskSignIn(request: APIRequest, baseURL: string | undefined, who: 'staff' | 'admin' | { email: string; password: string } = 'staff'): Promise<Desk> {
  const context = await request.newContext({ baseURL })
  const credentials = who === 'staff' ? STAFF : who === 'admin' ? ADMIN : who
  await api(context, 'post', '/api/staff/sign-in', baseURL!, { email: credentials.email, password: credentials.password })
  return { context, baseURL: baseURL! }
}

/** POST /api/staff/sessions/{id}/check-out, answering whatever status comes back. */
export function checkOutRaw(desk: Desk, id: number | string) {
  return rawApi(desk.context, 'post', `/api/staff/sessions/${id}/check-out`, desk.baseURL)
}

/** The desk checks the visit out and signs out, and the check-out must succeed. */
export async function deskCheckOut(request: APIRequest, baseURL: string | undefined, id: number | string, who: 'staff' | 'admin' = 'staff') {
  const desk = await deskSignIn(request, baseURL, who)
  try {
    const answer = await checkOutRaw(desk, id)
    expect(answer.status, JSON.stringify(answer.body)).toBe(200)
    return answer
  } finally { await desk.context.dispose() }
}

/** Check In through the API as the signed-in member, from inside the gym. Returns the new session id. */
export async function checkInApi(context: APIRequestContext, baseURL: string | undefined): Promise<number> {
  const { body } = await api(context, 'post', '/api/user/check-in', baseURL!, INSIDE)
  return body.session.id
}

export type SessionRow = { status: string; started: number; ends: number; ended: number | null; by: number | null }

/** R-TERM: the visit began at 11:30 p. m. on the last day of the past term, so the term end closed it at midnight. */
export function moveVisitToPastTermEnd(sessionId: number) {
  tinker(`
$term = \\App\\Models\\AcademicTerm::where('name', 'Segundo semestre 2025-2026')->firstOrFail();
$x = \\Illuminate\\Support\\Carbon::parse($term->ends_on->toDateString().' 23:30', 'America/Puerto_Rico');
\\Illuminate\\Support\\Facades\\DB::table('facility_sessions')->where('id', ${sessionId})->update(['started_at' => $x, 'ends_at' => $x->copy()->addHours(2)]); ${SESSIONS_CHANGED}`)
}

/** Minutes after midnight of a phone time ("11:30 p. m." or "11:30 PM"). */
export function minutesOfDay(text: string): number {
  const match = /^(\d{1,2}):(\d{2})\s*([ap])/i.exec(text.trim())
  if (!match) throw new Error(`not a phone time: ${text}`)
  return ((Number(match[1]) % 12) + (match[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(match[2])
}

export type { Member }
