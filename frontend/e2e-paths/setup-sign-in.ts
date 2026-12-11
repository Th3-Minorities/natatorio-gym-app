import { tinkerJson } from './setup.ts'

// Test data for the User sign in path tests, created through tinker on the test stack (never in the seeder).

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64')
const php = (text: string) => `base64_decode('${b64(text)}')`
const HASH = '\\Illuminate\\Support\\Facades\\Hash'


export type TestUser = { id: number; email: string; password: string }
export type UserOptions = { email?: string; password?: string | null; locale?: 'es' | 'en'; deleted?: boolean }

let counter = 0
export const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** A fresh User with only an email and a password (no waiver, no authorization). */
export function createUser(options: UserOptions = {}): TestUser {
  const email = options.email ?? `si152-${unique()}@example.com`
  const password = options.password === undefined ? 'una frase larga de prueba' : options.password
  const hashed = password === null ? 'null' : `${HASH}::make(${php(password)})`
  const deleted = options.deleted ? `, 'deleted_at' => now()` : ''
  const id = tinkerJson<number>(`$u = \\App\\Models\\User::factory()->create(['email' => ${php(email)}, 'password' => ${hashed}, 'locale' => '${options.locale ?? 'es'}'${deleted}]); echo json_encode($u->id);`)
  return { id, email, password: password ?? '' }
}

