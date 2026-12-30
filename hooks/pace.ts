// Pace: rest, parking and looking back. The person pulls what comes next; hcp
// never pushes it. Two decision pipelines serve that. `hcp-scope` asks whether
// a card (or a choice Claude made alone, or a Tab suggestion) goes past what
// the person asked for. `hcp-next` runs only when they press What next?: its
// candidates come from hcp's own records, never from a model's ideas, and
// stopping is the answer unless something earns its place.

import { definePipeline, z } from './vendor/dp.js'
import type { JevQuestion, NodeRunArgs } from './vendor/dp.js'

import type { HcpFit, HcpNext, HcpParked } from '../types'

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`)

/** The person's own words this session: the first says what the session is for, the rest are the newest. */
export const MAX_ASKED = 10

export function withAsked(asked: readonly string[], said: string): string[] {
  if (asked[asked.length - 1] === said) return [...asked]
  const all = [...asked, said]

  return all.length <= MAX_ASKED ? all : [all[0]!, ...all.slice(1 - MAX_ASKED)]
}

// Scope: does this go past what was asked?

/** What the judge reads about a card, a recorded choice or a suggested prompt. */
export type ScopeItem = { title: string; detail?: string; options?: string[]; choice?: string; why?: string }
export type ScopeInput = { asked: readonly string[]; item: ScopeItem }

export function scopeFrame(input: ScopeInput): { state: unknown; questions: Record<string, JevQuestion> } {
  const ask = (instructions: string): JevQuestion => ({ type: 'noul', instructions })

  // Landing asked-for work is its last step; without saying so, the judge reads a PR card as a follow-up.
  const landing = 'Committing, opening a PR for, merging or deploying the work `asked` asks for'

  return {
    state: { asked: input.asked, item: input.item },
    questions: {
      needed: ask(`Does the work the person asked for in \`asked\` need \`item\` settled before it can be finished? ${landing} is part of finishing it.`),
      extra: ask(`Would \`item\` start work that nothing in \`asked\` asks for, such as a follow-up, an added feature or an extra improvement? ${landing} is not extra work, but anything else \`item\` adds to it is.`),
      menu: ask(`Is \`item\` mainly about what to work on next, rather than about how to do what \`asked\` asks for? ${landing} is not a choice of what to work on next.`),
    },
  }
}

type Gate<B extends string> = { branch: B; reason: string }

/** Marks a card only on a clear answer: an unjudged or doubtful one draws as it always did. */
export function scopeGate(p: Record<string, number[] | undefined>, t: Record<string, number>): Gate<HcpFit['verdict']> {
  const at = (key: string) => p[key]?.[0]
  const needed = at('needed')
  const extra = at('extra')
  const menu = at('menu')
  if (needed === undefined || extra === undefined) return { branch: 'unsure', reason: 'nobody judged it' }
  if (needed >= t.needed!) return { branch: 'within', reason: 'what you asked for needs it' }
  if (extra >= t.beyond!) return { branch: 'beyond', reason: "It would start work you didn't ask for." }
  if ((menu ?? 0) >= t.beyond!) return { branch: 'beyond', reason: 'It asks what to work on next, not how to do what you asked.' }

  return extra < 1 - t.beyond! ? { branch: 'within', reason: 'part of what you asked for' } : { branch: 'unsure', reason: 'could be read either way' }
}

/** Every branch ends the same way: the gate's own verdict and reason, as the output. */
const outcome = (branch: string) => ({
  kind: 'code',
  role: 'derive',
  run: (args: NodeRunArgs) => ({ verdict: branch, reason: args.branches.gate?.reason ?? '' }),
  version: '1',
})
const branchesOf = (names: readonly string[]) => ({
  nodes: Object.fromEntries(names.map(name => [name, outcome(name)])),
  edges: names.map(name => ({ from: 'gate', to: name, when: { gate: 'gate', branch: name } })),
})

export const SCOPE_THRESHOLDS = { needed: 0.6, beyond: 0.7 }

const FITS = ['within', 'beyond', 'unsure'] as const
const fits = branchesOf(FITS)

export const scopePipeline = definePipeline({
  id: 'hcp-scope',
  fact: 'scope-verdict',
  input: z.unknown(),
  output: z.unknown(),
  trigger: ['on-demand'],
  group: () => 'scope',
  result: [...FITS],
  nodes: {
    judge: { kind: 'decide', questions: 'hcp-scope', version: '2' },
    gate: {
      kind: 'code',
      role: 'gate',
      branches: [...FITS],
      thresholds: SCOPE_THRESHOLDS,
      run: (args: NodeRunArgs) => scopeGate((args.primary ?? {}) as Record<string, number[]>, args.thresholds),
      version: '1',
    },
    ...fits.nodes,
  },
  edges: [{ from: 'judge', to: 'gate' }, ...fits.edges],
  feedback: [
    { id: 'scope-answer', from: 'surface:card', to: 'gate', source: 'explicit', scope: 'user', form: 'score', latency: 'deferred', score: { name: 'scope_right', dataType: 'BOOLEAN' } },
  ],
  eval: { dataset: 'hcp-scope-eval', gateMetric: 'score_positive' },
})

// Next: asked for, never offered.

export type NextInput = {
  asked: readonly string[]
  /** Claude's last reply, clipped; empty when there is none to read. */
  lastReply: string
  waiting: { id: string; title: string }[]
  parked: { id: string; title: string }[]
  /** Choices Claude made alone that the person hasn't looked at. */
  unreviewed: number
}

export const MAX_FITS = 5

export function nextFrame(input: NextInput): { state: unknown; questions: Record<string, JevQuestion> } {
  const questions: Record<string, JevQuestion> = {}
  if (input.lastReply) {
    questions.unfinished = { type: 'noul', instructions: 'Does `last_reply` show that part of what the person asked for in `asked` is still not done?' }
    questions.unverified = { type: 'noul', instructions: 'Does `last_reply` say that something it did was not tested or not checked?' }
  }
  const parked = input.parked.slice(0, MAX_FITS)
  parked.forEach((_, at) => {
    questions[`fits_${at}`] = { type: 'noul', instructions: `Is \`parked[${at}]\` a direct continuation of the work in \`asked\`?` }
  })

  return { state: { asked: input.asked, last_reply: input.lastReply, parked: parked.map(p => ({ title: p.title })) }, questions }
}

/** Finishing comes before checking, checking before starting, and rest is what's left. */
export function nextGate(input: NextInput, p: Record<string, number[] | undefined>, t: Record<string, number>): Gate<HcpNext['verdict']> {
  const at = (key: string) => p[key]?.[0] ?? 0
  if (input.waiting.length > 0) return { branch: 'answer', reason: `${input.waiting[0]!.id} is waiting on you: ${clip(input.waiting[0]!.title, 80)}` }
  if (at('unfinished') >= t.unfinished!) return { branch: 'finish', reason: "Part of what you asked for doesn't look done yet." }
  if (at('unverified') >= t.unverified!) return { branch: 'look-back', reason: "Claude's last reply says something wasn't checked." }
  if (input.unreviewed >= t.unreviewed!) return { branch: 'look-back', reason: `Claude made ${input.unreviewed} choices alone that you haven't looked at.` }
  const best = input.parked.slice(0, MAX_FITS).map((item, i) => ({ item, p: at(`fits_${i}`) })).sort((a, b) => b.p - a.p)[0]
  if (best !== undefined && best.p >= t.fits!) return { branch: 'parked', reason: `${best.item.id} carries on from this: ${clip(best.item.title, 80)}` }
  if (input.lastReply && p.unfinished === undefined) return { branch: 'rest', reason: "Nothing is waiting on you. Nobody could judge whether the work is finished, so that part is your call." }

  return { branch: 'rest', reason: 'Nothing needs you right now. This is a good place to stop.' }
}

const NEXTS = ['answer', 'finish', 'look-back', 'parked', 'rest'] as const
const nexts = branchesOf(NEXTS)

export const nextPipeline = definePipeline({
  id: 'hcp-next',
  fact: 'next-verdict',
  input: z.unknown(),
  output: z.unknown(),
  trigger: ['on-demand'],
  group: () => 'next',
  result: [...NEXTS],
  nodes: {
    judge: { kind: 'decide', questions: 'hcp-next', version: '1' },
    gate: {
      kind: 'code',
      role: 'gate',
      branches: [...NEXTS],
      thresholds: { unfinished: 0.6, unverified: 0.6, unreviewed: 3, fits: 0.7 },
      run: (args: NodeRunArgs) => nextGate(args.input as NextInput, (args.primary ?? {}) as Record<string, number[]>, args.thresholds),
      version: '1',
    },
    ...nexts.nodes,
  },
  edges: [{ from: 'judge', to: 'gate' }, ...nexts.edges],
  feedback: [
    { id: 'next-answer', from: 'surface:next', to: 'gate', source: 'explicit', scope: 'user', form: 'score', latency: 'deferred', score: { name: 'next_taken', dataType: 'BOOLEAN' } },
  ],
  eval: { dataset: 'hcp-next-eval', gateMetric: 'score_positive' },
})

export const FINISH_TEXT = "[HCP next] Finish what's left of what I asked for, and nothing past it. Then stop."
export const LOOK_BACK_TEXT =
  "[HCP look back] Before going any further, look back. Report only: what I asked for, what you changed, what you decided without me, what isn't tested or checked, and what's still open. Say it plainly, change nothing, and propose nothing new."

// Parked: work noticed now, for a session of its own.

/** An idea of Claude's that nobody touches for this long leaves the list; the ledger keeps it. What the person parked stays. */
export const FADE_MS = 21 * 24 * 3_600_000

export type ParkFields = Pick<HcpParked, 'title' | 'prompt' | 'source'> & { why?: string }

/** The same title again refreshes the item in place: noticing something twice doesn't make it two things. */
export function addParked(list: readonly HcpParked[], fields: ParkFields, at: number): { list: HcpParked[]; item: HcpParked } {
  const key = fields.title.trim().toLowerCase()
  const was = list.find(p => p.title.trim().toLowerCase() === key)
  const n = Math.max(0, ...list.map(p => Number(p.id.slice(1)) || 0)) + 1
  // Noticed by Claude after the person parked it, it is still theirs.
  const source = was?.source === 'card' ? 'card' : fields.source
  const item: HcpParked = { ...fields, source, title: clip(fields.title.trim(), 140), id: was?.id ?? `p${n}`, at: was?.at ?? at, touchedAt: at }

  return { list: was ? list.map(p => (p.id === was.id ? item : p)) : [...list, item], item }
}

export function splitFaded(list: readonly HcpParked[], now: number): { kept: HcpParked[]; faded: HcpParked[] } {
  const isKept = (p: HcpParked) => p.source === 'card' || now - p.touchedAt < FADE_MS

  return { kept: list.filter(isKept), faded: list.filter(p => !isKept(p)) }
}

/**
 * A new session with the prompt filled in and not sent, on the surface the
 * person is using: they still press Enter themselves. None for a prompt past
 * what the link takes (5,000 characters): cut short, it would mislead.
 */
export function freshSessionUrl(surface: string | undefined, cwd: string, prompt: string): string | undefined {
  if (prompt.length > 5000) return undefined

  return surface === 'vscode'
    ? `vscode://anthropic.claude-code/open?prompt=${encodeURIComponent(prompt)}`
    : `claude-cli://open?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(prompt)}`
}

export const PARK_TOOL = {
  name: 'park',
  description:
    "Put work you noticed but weren't asked for on the person's Parked list, to start in a session of its own when they choose. Use it instead of offering follow-ups in prose, asking what to do next, or doing the extra work. It shows as a quiet count, so don't announce it. Not for steps of the current task.",
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'The work, in a few words.' },
      prompt: {
        type: 'string',
        description: 'The message that would start it cold, in a session that has seen none of this one: what to do, where, what you found, and when it is done.',
      },
      why: { type: 'string', description: 'One line on why it is worth doing.' },
    },
    required: ['title', 'prompt'],
  },
  isDeferred: false,
} as const
