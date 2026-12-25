// Test data for S-01, S-02 and S-03 (#26). Only the test files import this module. Fake people only.

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

export const camilaVisit = {
  id: 11,
  started_at: minutesAgo(74),
  name: 'Camila Rivera Santiago',
  type: 'athlete',
  sports: ['Baloncesto femenino'],
  has_photo: true,
  photo_id: 'p1',
}

export const luisVisit = {
  id: 12,
  started_at: minutesAgo(38),
  name: 'Luis Méndez',
  type: 'student',
  sports: [],
  has_photo: true,
  photo_id: 'p1',
}

export const camila = {
  user_id: 7,
  name: 'Camila Rivera Santiago',
  student_number: '802612345',
  type: 'athlete',
  sports: ['Baloncesto femenino', 'Natación'],
  authorization: { current: true, term: 'Agosto - diciembre 2026' },
  waiver: { accepted_at: '2026-08-12T14:00:00Z', version: '3' },
  photo_pending: false,
  has_photo: true,
  photo_id: 'p1',
  active_session: null as null | { id: number; started_at: string },
}

export const camilaDetail = {
  session: { id: 11, started_at: camilaVisit.started_at, status: 'active', ended_at: null, end_reason: null },
  person: {
    ...camila,
    emergency_contact: { name: 'Marisol Santiago', phone: '787-555-0146' },
    observations: null as null | string,
    active_session: { id: 11, started_at: camilaVisit.started_at },
  },
}

export function sessions(list: object[]) {
  const occupancy = { count: list.length, max: 30, updated_at: new Date().toISOString(), gym: 'open' }
  return () => new Response(JSON.stringify({ sessions: list, occupancy }), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
