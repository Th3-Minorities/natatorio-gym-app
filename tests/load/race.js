// Simultaneous requests through the real server (issue #30). REQ-NF-42: at most one session and one claim.
//
// Two scenarios start together, at the same instant set in setup():
//   check_in_race: each of USERS signed-in users sends REPEATS identical Check In requests in one http.batch. Exactly
//     one answers 201 and the rest 200 with the same session id (REQ-F-37). REPEATS is 10 because Check In allows 10
//     requests a minute per user.
//   claim_race: CLAIMS browsers, each with its own cookie jar and its own accepted privacy notice, send the final
//     registration step for the same unclaimed Authorization Number in one http.batch. Exactly one answers 201 (the
//     account is created); every other one answers 200 (the account now exists) or 422, never 5xx.
// How the requests are parallel: http.batch opens one connection per request (batch and batchPerHost are raised
// below, the k6 default is 6 per host), and every virtual user waits for the same start instant before its batch. The
// server then runs them on its PHP-FPM workers at the same time (docker/php/pool.conf).
//
// Results count only when the stack runs with the resources of the CTI VM, 4 vCPU and 7.7 GB (tests/load/vm-limits.yml,
// which also says how to start it and where k6 runs), and with "php artisan optimize" as in production. Each result
// file names its conditions in results/machine.txt.
//
// Run it from the repo root on a fresh seed (bash; the stack must be up):
//   docker compose exec app php artisan migrate:fresh --seed --force
//   docker compose exec app php artisan db:seed --class=LoadTestSeeder --force
//   docker run --rm -i --network <compose project>_default -v $PWD/tests/load:/load -e BASE_URL=http://proxy \
//     grafana/k6 run /load/race.js
// After the run, sessions per user and claims of PRUEBA1 other than one (both must return no rows):
//   docker compose exec db psql -U natatorio natatorio_gym -c "SELECT user_id, count(*) FROM facility_sessions
//     WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'load-%') GROUP BY user_id HAVING count(*) <> 1"
//   docker compose exec db psql -U natatorio natatorio_gym -c "SELECT m.authorization_number, count(a.id)
//     FROM imported_memberships m LEFT JOIN authorizations a ON a.imported_membership_id = m.id
//     WHERE m.authorization_number = 'PRUEBA1' GROUP BY 1 HAVING count(a.id) <> 1"
// Accounts with the PRUEBA1 email (must be 1):
//   docker compose exec db psql -U natatorio natatorio_gym -c "SELECT count(*) FROM users
//     WHERE email = (SELECT email FROM imported_memberships WHERE authorization_number = 'PRUEBA1')"
// Open visits in the database (must equal the occupancy after the run that teardown prints):
//   docker compose exec db psql -U natatorio natatorio_gym -c "SELECT count(*) FROM facility_sessions
//     WHERE status = 'active' AND ends_at > now()"
// PRUEBA1 is an unclaimed order of the seeded data (FakeDataSeeder), so a second run needs a fresh seed.
// Needs the gym open for members at run time (the LoadTestSeeder opens today; not in a weekday athletes-only period: MWF 6-8, TuTh 10-12, 19-21).
// Run within 90 minutes of seeding: the seeded visit that is inside at the start expires 2 hours after it began (it began
// 20 minutes before seeding), and teardown compares the occupancy with the count read in setup().

import http from 'k6/http'
import exec from 'k6/execution'
import encoding from 'k6/encoding'
import { check, sleep } from 'k6'

const USERS = Number(__ENV.USERS || 20)
const REPEATS = Number(__ENV.REPEATS || 10)
const CLAIMS = Number(__ENV.CLAIMS || 10)
const NUMBER = __ENV.AUTHORIZATION_NUMBER || 'PRUEBA1'
const BASE = __ENV.BASE_URL
const LOCATION = { latitude: 18.2163759, longitude: -67.1437808, accuracy: 10 }
// Sanctum starts a cookie session only for a request from a listed front-end address.
const HEADERS = { Accept: 'application/json', Origin: __ENV.ORIGIN || 'http://localhost' }
const JSON_HEADERS = { ...HEADERS, 'Content-Type': 'application/json' }
// A 1x1 PNG, the same kind of image the browser flow tests upload.
const PNG = encoding.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'std', 'b')

const accounts = open('./users.csv').trim().split('\n').slice(1, USERS + 1).map((line) => {
  const [email, password] = line.split(',')
  return { email, password }
})

if (!BASE) throw new Error('BASE_URL is required, for example http://proxy')

export const options = {
  scenarios: {
    check_in_race: { executor: 'per-vu-iterations', vus: USERS, iterations: 1, exec: 'checkInRace', maxDuration: '3m' },
    claim_race: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'claimRace', maxDuration: '3m' },
  },
  batch: 100,
  batchPerHost: 100,
  setupTimeout: '5m',
  thresholds: { checks: ['rate==1'] },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
}

function xsrf(jar, headers = JSON_HEADERS) {
  return { ...headers, 'X-XSRF-TOKEN': decodeURIComponent(jar.cookiesForURL(BASE)['XSRF-TOKEN'][0]) }
}

function newBrowser() {
  const jar = new http.CookieJar()
  http.get(`${BASE}/api/sanctum/csrf-cookie`, { headers: HEADERS, jar })
  return jar
}

function signIn(account) {
  const jar = newBrowser()
  const response = http.post(`${BASE}/api/user/sign-in`, JSON.stringify(account), { headers: xsrf(jar), jar })
  check(response, { 'signed in': (r) => r.status === 200 })
  return jar.cookiesForURL(BASE)
}

function occupancy(jar) {
  return http.get(`${BASE}/api/user/occupancy`, { headers: HEADERS, jar }).json('count')
}

function sleepUntil(epochMs) {
  const wait = (epochMs - Date.now()) / 1000
  if (wait > 0) sleep(wait)
}

function jarOf(cookies) {
  const jar = new http.CookieJar()
  Object.entries(cookies).forEach(([name, values]) => jar.set(BASE, name, values[0]))
  return jar
}

// Signs in the users, reads the occupancy, and sets the start instant far enough ahead for the claim browsers to get
// ready (privacy notice and waiver version, one browser after the other).
export function setup() {
  const sessions = accounts.map(signIn)
  return { sessions, inside: occupancy(jarOf(sessions[0])), start: Date.now() + 20000 }
}

export function checkInRace(data) {
  const index = exec.scenario.iterationInTest
  const jar = http.cookieJar()
  Object.entries(data.sessions[index]).forEach(([name, values]) => jar.set(BASE, name, values[0]))
  const request = ['POST', `${BASE}/api/user/check-in`, JSON.stringify(LOCATION), { headers: xsrf(jar), tags: { name: 'check_in' } }]

  sleepUntil(data.start)
  const responses = http.batch(Array(REPEATS).fill(request))
  const created = responses.filter((r) => r.status === 201)
  const repeated = responses.filter((r) => r.status === 200)
  const id = created.length === 1 ? created[0].json('session.id') : null
  const ok = created.length === 1 && repeated.length === REPEATS - 1 && repeated.every((r) => r.json('session.id') === id)
  if (!ok) console.warn(`check in race, user ${index + 1}: ${responses.map((r) => r.status).join(' ')}`)
  check(responses, { [`${REPEATS} Check Ins at once: one 201, the rest 200 with the same session`]: () => ok })
}

export function claimRace(data) {
  const browsers = Array.from({ length: CLAIMS }, () => {
    const jar = newBrowser()
    const notice = http.get(`${BASE}/api/user/registration/privacy`, { headers: HEADERS, jar })
    http.post(`${BASE}/api/user/registration/privacy`, JSON.stringify({ version: notice.json('version') }), { headers: xsrf(jar), jar })
    const waiver = http.get(`${BASE}/api/user/registration/waiver?locale=es`, { headers: HEADERS, jar }).json('version')
    return { jar, waiver }
  })
  const requests = browsers.map(({ jar, waiver }) => ({
    method: 'POST',
    url: `${BASE}/api/user/registration/complete`,
    body: {
      authorization_number: NUMBER,
      password: 'carrera de registro 2026',
      password_confirmation: 'carrera de registro 2026',
      photo: http.file(PNG, 'photo.png', 'image/png'),
      waiver_accepted: '1',
      waiver_version: waiver,
      signature_name: 'Carrera de Registro',
      emergency_contact_name: 'Ana',
      emergency_contact_phone: '787 555 0100',
      locale: 'es',
    },
    params: { headers: xsrf(jar, HEADERS), jar, tags: { name: 'claim' } },
  }))

  sleepUntil(data.start)
  const responses = http.batch(requests)
  const statuses = responses.map((r) => r.status)
  console.log(`claim race: ${statuses.join(' ')}`)
  responses.filter((r) => r.status !== 201 && r.status !== 200).slice(0, 1).forEach((r) => console.log(`claim refused: ${String(r.body).slice(0, 160)}`))
  const created = statuses.filter((s) => s === 201).length
  const others = statuses.filter((s) => s === 200 || s === 422).length
  check(statuses, { [`${CLAIMS} claims at once: one 201, the rest 200 or 422`]: () => created === 1 && others === CLAIMS - 1 })
}

// After the race the occupancy must be the baseline plus one visit per user.
export function teardown(data) {
  const after = occupancy(jarOf(signIn(accounts[0])))
  console.log(`occupancy: ${data.inside} before, ${after} after ${USERS} users`)
  check(after, { 'occupancy rose by the users': () => after === data.inside + USERS })
}
