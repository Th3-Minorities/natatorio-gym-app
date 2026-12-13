/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { expect, test, vi } from 'vitest'
import { GIF_CACHE, serviceWorkerSource } from '../service-worker'

function worker() {
  const listeners = new Map<string, (event: unknown) => void>()
  const shell = new Response('<html>shell</html>')
  const match = vi.fn(async () => shell)
  const addAll = vi.fn(async () => {})
  const put = vi.fn(async () => {})
  const cache = { match, addAll, put }
  const caches = {
    open: vi.fn(async () => cache),
    keys: async () => ['natatorio-shell-old', 'another-app', 'natatorio-machine-gifs-1', GIF_CACHE],
    delete: vi.fn(async () => true),
  }
  const fetch = vi.fn(async () => new Response('network'))
  runInNewContext(serviceWorkerSource(['/index.html', '/assets/app.js'], 'new'), {
    self: {
      addEventListener: (type: string, handler: (event: unknown) => void) => listeners.set(type, handler),
      location: { origin: 'https://gym.test' },
      skipWaiting: async () => {}, clients: { claim: async () => {} },
    }, caches, fetch, URL, Request: class { constructor(url: string, init: RequestInit) { Object.assign(this, { url, init }) } },
  })
  return { listeners, caches, fetch, match, addAll, put, shell }
}

test.each(['/api', '/api/health', '/api/accounts?locale=en', '/api/user/machines', '/api/staff/machines/0b0d5b7e-1c1a-4c43-9d3b-2f6f4a1e9a11/gif'])('worker never reads cached API responses for %s', async (path) => {
  const { listeners, fetch, caches } = worker()
  const request = { url: `https://gym.test${path}`, method: 'GET', mode: 'navigate' }
  let response: Promise<Response> | undefined
  listeners.get('fetch')!({ request, respondWith: (value: Promise<Response>) => { response = value } })
  await response
  expect(fetch).toHaveBeenCalledWith(request, { cache: 'no-store' })
  expect(caches.open).not.toHaveBeenCalled()
})

test('API failure rejects instead of returning an offline HTML shell', async () => {
  const { listeners, fetch, caches } = worker()
  fetch.mockRejectedValueOnce(new TypeError('offline'))
  let response: Promise<Response> | undefined
  listeners.get('fetch')!({
    request: { url: 'https://gym.test/api/health', method: 'GET', mode: 'cors' },
    respondWith: (value: Promise<Response>) => { response = value },
  })
  await expect(response).rejects.toThrow('offline')
  expect(caches.open).not.toHaveBeenCalled()
})

test('POST to the API is left to the browser so multipart bodies are not re-sent', () => {
  const { listeners, fetch } = worker()
  const respondWith = vi.fn()
  listeners.get('fetch')!({
    request: { url: 'https://gym.test/api/user/registration/complete', method: 'POST', mode: 'cors' },
    respondWith,
  })
  expect(respondWith).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

test('offline app navigation uses the precached shell', async () => {
  const { listeners, fetch, match, shell } = worker()
  fetch.mockRejectedValueOnce(new TypeError('offline'))
  let response: Promise<Response> | undefined
  listeners.get('fetch')!({
    request: { url: 'https://gym.test/install', method: 'GET', mode: 'navigate' },
    respondWith: (value: Promise<Response>) => { response = value },
  })
  expect(await response).toBe(shell)
  expect(match).toHaveBeenCalledWith('/index.html')
})

test('install precaches only build files and activation removes only older app caches', async () => {
  const { listeners, caches, addAll } = worker()
  let work: Promise<unknown> | undefined
  const event = { waitUntil: (promise: Promise<unknown>) => { work = promise } }
  listeners.get('install')!(event)
  await work
  // A plain path would let the browser fill the new cache from its HTTP cache, with an old page (#175).
  expect(addAll).toHaveBeenCalledWith(['/index.html', '/assets/app.js'].map((url) => expect.objectContaining({ url, init: { cache: 'reload' } })))
  listeners.get('activate')!(event)
  await work
  expect(caches.delete).toHaveBeenCalledTimes(2)
  expect(caches.delete).toHaveBeenCalledWith('natatorio-shell-old')
  expect(caches.delete).toHaveBeenCalledWith('natatorio-machine-gifs-1')
})

const GIF_URL = 'https://gym.test/api/user/machines/0b0d5b7e-1c1a-4c43-9d3b-2f6f4a1e9a11/gif'

function askGif(listeners: Map<string, (event: unknown) => void>, url = GIF_URL) {
  const request = { url, method: 'GET', mode: 'no-cors' }
  let response: Promise<Response> | undefined
  const waits: Promise<unknown>[] = []
  listeners.get('fetch')!({ request, respondWith: (value: Promise<Response>) => { response = value }, waitUntil: (value: Promise<unknown>) => { waits.push(value) } })
  return { request, response: response!, waits }
}

test('a machine GIF seen once comes from its own cache, without the network', async () => {
  const { listeners, caches, fetch, match, shell } = worker()
  const { request, response } = askGif(listeners)
  expect(await response).toBe(shell)
  expect(caches.open).toHaveBeenCalledWith(GIF_CACHE)
  expect(match).toHaveBeenCalledWith(request)
  expect(fetch).not.toHaveBeenCalled()
})

test('a machine still frame seen once also comes from the guide cache, without the network', async () => {
  const { listeners, caches, fetch, shell } = worker()
  const { response } = askGif(listeners, GIF_URL.replace(/gif$/, 'still'))
  expect(await response).toBe(shell)
  expect(caches.open).toHaveBeenCalledWith(GIF_CACHE)
  expect(fetch).not.toHaveBeenCalled()
})

test('a machine GIF not cached yet is fetched and stored for later', async () => {
  const { listeners, fetch, match, put } = worker()
  match.mockResolvedValueOnce(undefined as unknown as Response)
  const gif = new Response('gif')
  fetch.mockResolvedValueOnce(gif)
  const { request, response } = askGif(listeners)
  expect(await response).toBe(gif)
  expect(fetch).toHaveBeenCalledWith(request, { cache: 'no-store' })
  expect(put).toHaveBeenCalledWith(request, expect.any(Response))
})

test('a failed machine GIF answer is not stored', async () => {
  const { listeners, fetch, match, put } = worker()
  match.mockResolvedValueOnce(undefined as unknown as Response)
  fetch.mockResolvedValueOnce(new Response('', { status: 401 }))
  const { response } = askGif(listeners)
  expect((await response).status).toBe(401)
  expect(put).not.toHaveBeenCalled()
})

test('a machine GIF is still returned when Cache Storage refuses to store it', async () => {
  const { listeners, fetch, match, put } = worker()
  match.mockResolvedValueOnce(undefined as unknown as Response)
  put.mockRejectedValueOnce(new Error('quota'))
  const gif = new Response('gif')
  fetch.mockResolvedValueOnce(gif)
  const { response, waits } = askGif(listeners)
  expect(await response).toBe(gif)
  await expect(Promise.all(waits)).resolves.toBeDefined()
  expect(put).toHaveBeenCalled()
})

test('a machine GIF still comes from the network when Cache Storage cannot be opened', async () => {
  const { listeners, fetch, caches } = worker()
  caches.open.mockRejectedValueOnce(new Error('denied'))
  const gif = new Response('gif')
  fetch.mockResolvedValueOnce(gif)
  const { request, response } = askGif(listeners)
  expect(await response).toBe(gif)
  expect(fetch).toHaveBeenCalledWith(request, { cache: 'no-store' })
})
