// What the test files share: the engine beneath the plugin, a disk, and a judge.

import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'

/** A request's body as text: hcp sends no bytes. */
export const bodyOf = (e: { init?: { body?: unknown } }) => (typeof e.init?.body === 'string' ? e.init.body : '{}')

// The test runner has a real timer; the hooks environment's types don't name it.
declare const setTimeout: (fn: () => void, ms: number) => unknown
export const settle = () => new Promise<void>(resolve => setTimeout(resolve, 50))

/** Stands in for the engine beneath the plugin, and records what it was asked to send. */
export function engine(on: On, env: Record<string, string> = { HOME: '/nonexistent' }) {
  const submitted: string[] = []
  const registered: Record<string, string> = {}
  const toasts: string[] = []
  on('tool.register', (_, e) => {
    registered[e.name] = e.description

    return { value: { tool: `mcp__hcp__${e.name}` } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: false as const, reason: 'no-surface' as const } }))
  const clock = mock.clock(on, { now: Date.UTC(2026, 9, 22, 16, 0) })
  mock.env(on, env)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)

    return { text: e.text }
  })

  return Object.assign(submitted, { registered, toasts, clock })
}

export const PANE = {
  plugin: 'hcp',
  component: 'Pane',
  requestId: 'hcp',
  props: {
    title: 'HCP',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

/** The ledger's writes, by file. */
export function ledger(on: On) {
  const files = new Map<string, string>()
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.read', (_, e) => (files.has(e.path) ? { value: files.get(e.path)! } : { deny: `ENOENT: ${e.path}` }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)

    return { value: undefined }
  })

  return files
}

export const KEYED = { HOME: '/home/me', HCP_TYPESAFE_API_KEY: 'apikey_SECRET123' }

/** Jev answering every question it is asked from `answer(key)`. */
export function jevBy(on: On, answer: (key: string) => number) {
  const bodies: Record<string, unknown>[] = []
  on('http.fetch', (_, e) => {
    const body = JSON.parse(bodyOf(e)) as { questions?: Record<string, unknown> }
    bodies.push(body)
    const answers = Object.fromEntries(Object.keys(body.questions ?? {}).map(k => [k, { type: 'noul', noul: answer(k) }]))

    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ answers, usage: { input_tokens: 300 } }) } }
  })

  return bodies
}

/** The ledger's rows across its files. */
export const rowsOf = (files: Map<string, string>) =>
  [...files.entries()]
    .filter(([path]) => path.includes('/ledger/'))
    .flatMap(([, text]) => text.trim().split('\n'))
    .filter(Boolean)
    .map(line => JSON.parse(line) as Record<string, unknown>)
