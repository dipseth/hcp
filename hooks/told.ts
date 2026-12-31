// What the person has already told Claude. Saying a thing twice is wasted
// breath: the second time a lasting fact, preference or instruction comes up,
// hcp keeps it and every later session starts with it, in the person's own
// words. A model never rewrites it: it only says whether two messages mean the
// same, and code counts. The same goes for answers: a card that asks what an
// earlier answer already settles goes back to Claude with that answer.

import { definePipeline, z } from './vendor/dp.js'
import type { JevQuestion, NodeRunArgs } from './vendor/dp.js'

import type { HcpDecision, HcpTold } from '../types'
import { oldKey, recordKey } from './records'

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`)

/** A longer message is a task, not a reminder. */
export const MAX_SAID = 300
/** Said again within this, it is the same moment: a resend or a correction. */
export const SAME_MOMENT_MS = 10 * 60_000
/** Said once and never again for this long, it is dropped. */
export const ONCE_MS = 120 * 24 * 3_600_000
export const MAX_KNOWN = 10
/** At most this many are told to Claude at the start of a session. */
export const MAX_IN_FORCE = 12

const CREDENTIAL = /\b(pass(word|wd|code)?|pw|pin|secret|token|api[ _-]?key|login)\b[^.\n]{0,20}?(\bis\b|=|:)\s*\S+/i

/** Whether a message is worth reading for this at all: short, more than a word or two, and carrying no credential. */
export const isTellable = (said: string) => said.length <= MAX_SAID && said.split(/\s+/).length >= 3 && !said.startsWith('<') && !CREDENTIAL.test(said) && !said.includes('[redacted]')

const grams = (text: string) => {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim()} `

  return new Set(Array.from({ length: Math.max(0, t.length - 2) }, (_, at) => t.slice(at, at + 3)))
}

/** How alike two messages look, by shared letter triples: typos barely move it. */
export function likeness(a: string, b: string): number {
  const [x, y] = [grams(a), grams(b)]
  const shared = [...x].filter(g => y.has(g)).length

  return shared / Math.max(1, Math.min(x.size, y.size))
}

export type ToldInput = { said: string; project: string; at: number; known: HcpTold[] }

const lastWords = (t: HcpTold) => t.said[t.said.length - 1]!

/** The kept items a message is most likely to repeat: code picks the few, the judge says which is the same. */
export const nearest = (list: readonly HcpTold[], said: string): HcpTold[] =>
  list
    .filter(t => t.source === 'repeated')
    .map(t => ({ t, near: Math.max(...t.said.map(s => likeness(said, s))) }))
    .sort((a, b) => b.near - a.near)
    .slice(0, MAX_KNOWN)
    .map(x => x.t)

export function toldFrame(input: Pick<ToldInput, 'said' | 'known'>): { state: unknown; questions: Record<string, JevQuestion> } {
  const questions: Record<string, JevQuestion> = {
    lasting: {
      type: 'noul',
      instructions:
        'Is `said` a lasting fact, preference or instruction the assistant should still follow in later sessions, such as which tool, machine, account or approach to use, rather than a one-off request, an answer, or news about what is happening right now?',
    },
  }
  input.known.forEach((_, at) => {
    questions[`same_${at}`] = {
      type: 'noul',
      instructions: `Do \`said\` and \`known[${at}]\` both come down to the same lasting fact, preference or instruction, such as naming the same tool, machine or account to use, whatever task each was about?`,
    }
    questions[`again_${at}`] = {
      type: 'noul',
      instructions: `Is the person, in \`said\`, reminding the assistant of the same tool, machine, account, rule or preference as in \`known[${at}]\`? The task it comes up in may differ.`,
    }
  })

  return { state: { said: input.said, known: input.known.map(t => t.said) }, questions }
}

// Strict on purpose. Replayed over two months of one person's messages (2026-12-30), every true repeat scored 0.85 or
// more on `same`, and unrelated remarks reached 0.8: lower it, and hcp learns things nobody meant.
export const TOLD_THRESHOLDS = { same: 0.85, again: 0.8, lasting: 0.5 }

export type ToldVerdict = { branch: 'again' | 'once' | 'skip'; reason: string; id?: string }

/** The kept item it is most like, and how sure the judge is of that and of its lasting. */
export type Weighed = { id?: string; words?: string; same: number; again: number; lasting: number }

export function weigh(input: Pick<ToldInput, 'known'>, p: Record<string, number[] | undefined>): Weighed {
  const best = input.known
    .map((item, at) => ({ item, same: p[`same_${at}`]?.[0] ?? 0, again: p[`again_${at}`]?.[0] ?? 0 }))
    .sort((a, b) => b.same * b.again - a.same * a.again)[0]

  return { ...(best ? { id: best.item.id, words: clip(lastWords(best.item), 80) } : {}), same: best?.same ?? 0, again: best?.again ?? 0, lasting: p.lasting?.[0] ?? 0 }
}

/** Unjudged or doubtful, nothing is kept: a wrong lesson is worse than hearing it a third time. */
export function toldGate(w: Weighed, t: Record<string, number>): ToldVerdict {
  if (w.id !== undefined && w.same >= t.same! && w.again >= t.again!) return { branch: 'again', reason: `the same as "${w.words}"`, id: w.id }
  if (w.lasting >= t.lasting!) return { branch: 'once', reason: 'worth keeping if it comes up again' }

  return { branch: 'skip', reason: 'nothing that lasts' }
}

const outcome = (branch: string) => ({
  kind: 'code',
  role: 'derive',
  run: (args: NodeRunArgs) => ({ branch, reason: args.branches.gate?.reason ?? '', ...(branch === 'again' ? { id: (args.primary as Weighed).id } : {}) }),
  version: '1',
})
const BRANCHES = ['again', 'once', 'skip'] as const

export const toldPipeline = definePipeline({
  id: 'hcp-told',
  fact: 'told-verdict',
  input: z.unknown(),
  output: z.unknown(),
  trigger: ['on-demand'],
  group: (input: ToldInput) => `project-${input.project}`,
  result: [...BRANCHES],
  nodes: {
    judge: { kind: 'decide', questions: 'hcp-told', version: '1' },
    weigh: { kind: 'code', role: 'transform', run: (args: NodeRunArgs) => weigh(args.input as ToldInput, (args.primary ?? {}) as Record<string, number[]>), version: '1' },
    gate: {
      kind: 'code',
      role: 'gate',
      branches: [...BRANCHES],
      thresholds: TOLD_THRESHOLDS,
      run: (args: NodeRunArgs) => toldGate(args.primary as Weighed, args.thresholds),
      version: '1',
    },
    ...Object.fromEntries(BRANCHES.map(b => [b, outcome(b)])),
  },
  edges: [{ from: 'judge', to: 'weigh' }, { from: 'weigh', to: 'gate' }, ...BRANCHES.map(b => ({ from: 'gate', to: b, when: { gate: 'gate', branch: b } }))],
  feedback: [
    { id: 'told-forget', from: 'surface:told', to: 'gate', source: 'explicit', scope: 'user', form: 'score', latency: 'deferred', score: { name: 'told_right', dataType: 'BOOLEAN' } },
  ],
  eval: { dataset: 'hcp-told-eval', gateMetric: 'score_positive' },
})

/** Which wording should Claude be told? Asked only when there are several, once the count has gone up. */
export function wordsFrame(said: readonly string[]): { state: unknown; questions: Record<string, JevQuestion> } {
  const questions: Record<string, JevQuestion> = {}
  said.forEach((_, at) => {
    const w = `\`wordings[${at}]\``
    questions[`best_${at}`] = {
      type: 'noul',
      instructions: `Among \`wordings\`, all meant to say the same, is ${w} the best one to show an assistant in any later session: general rather than about one task, with names and addresses written correctly?`,
    }
    questions[`task_${at}`] = { type: 'noul', instructions: `Does ${w} mention a particular person, event or piece of work, beyond the lasting fact or instruction all the \`wordings\` share?` }
    questions[`slip_${at}`] = { type: 'noul', instructions: `Does ${w} misspell or mistype a name, number or address that another of the \`wordings\` writes correctly?` }
  })

  return { state: { wordings: said }, questions }
}

/** The item with its best wording marked: clear, about no one task, no slip in an address. As it was when nobody judged. */
export function withBest(item: HcpTold, p: Record<string, number[] | undefined>): HcpTold {
  const at = (key: string) => p[key]?.[0]
  const judged = item.said.flatMap((words, i) => {
    const best = at(`best_${i}`)

    return best === undefined ? [] : [{ words, i, score: best * (1 - (at(`task_${i}`) ?? 0)) * (1 - (at(`slip_${i}`) ?? 0)) }]
  })
  // A tie goes to the latest.
  const [first] = judged.sort((a, b) => b.score - a.score || b.i - a.i)

  return first === undefined ? item : { ...item, best: first.words }
}

const nextId = (list: readonly HcpTold[]) => `t${Math.max(0, ...list.map(t => Number(t.id.slice(1)) || 0)) + 1}`

/** The list after a message: counted again, kept for the first time, or as it was. */
export function withTold(list: readonly HcpTold[], input: Omit<ToldInput, 'known'>, verdict: ToldVerdict, runId?: string): HcpTold[] {
  // Heard again after a long time still counts: only what this message doesn't match goes.
  const fresh = list.filter(t => isInForce(t) || t.id === verdict.id || input.at - t.lastAt < ONCE_MS)
  if (verdict.branch === 'again') {
    return fresh.map(t => {
      if (t.id !== verdict.id) return t
      const isSameMoment = Math.abs(input.at - t.lastAt) < SAME_MOMENT_MS

      return {
        ...t,
        // The best wording so far stays, however long ago it was said.
        said: [...new Set([...(t.best ? [t.best] : []), ...[...t.said, input.said].slice(-3)])],
        projects: [...new Set([...t.projects, input.project])],
        times: isSameMoment ? t.times : t.times + 1,
        lastAt: Math.max(input.at, t.lastAt),
        ...(runId ? { runId } : {}),
      }
    })
  }
  if (verdict.branch === 'skip') return fresh

  return [...fresh, { id: nextId(fresh), said: [input.said], projects: [input.project], times: 1, firstAt: input.at, lastAt: input.at, source: 'repeated' }]
}

/** "Don't ask me this again" on a card: the answer stands in this project from now on. */
export const withStanding = (list: readonly HcpTold[], said: string, project: string, at: number): HcpTold[] => [
  ...list.filter(t => !(t.source === 'standing' && t.said[0] === said && t.projects.includes(project))),
  { id: nextId(list), said: [said], projects: [project], times: 1, firstAt: at, lastAt: at, source: 'standing' },
]

/** Claude is told it from the second time on, or at once when the person said so on a card. */
export const isInForce = (t: HcpTold) => t.source === 'standing' || t.times >= 2

/** Said in two projects, it holds in all of them. */
export const isEverywhere = (t: HcpTold) => t.projects.length >= 2

/** What Claude is told in this project, the most repeated first. */
export const inForce = (list: readonly HcpTold[], project: string): HcpTold[] =>
  list
    .filter(t => isInForce(t) && (isEverywhere(t) || t.projects.includes(project)))
    .sort((a, b) => b.times - a.times || b.lastAt - a.lastAt)
    .slice(0, MAX_IN_FORCE)

/** What Claude and the pane quote: the best wording, or the latest until one is judged. */
export const wordsOf = (t: HcpTold) => clip((t.best ?? lastWords(t)).replace(/\s+/g, ' '), 240)

/** The protocol's last part: the person's own words, quoted. */
export function toldText(list: readonly HcpTold[]): string {
  if (list.length === 0) return ''
  const lines = list.map(t => `- "${wordsOf(t)}"${t.source === 'standing' ? ' (their standing answer: act on it without asking)' : ` (said ${t.times} times)`}`)

  return `\n\nThis person has already told Claude these things, some of them more than once. They are quoted as typed. Act on them where they apply, without being told again; where one no longer fits what you see, ask.\n${lines.join('\n')}`
}

// Answered before: a card the person needn't see twice.

/** One of the person's earlier answers, or a thing they told Claude, as the judge reads it. */
export type Answer = { key: string; title: string; options: string[]; answer: string; note?: string; at: number }

export type SettledInput = { title: string; detail?: string; options: string[]; answers: Answer[]; at: number }

export const MAX_ANSWERS = 8

/** What the person said to a decision, when they said anything that could settle the next one. */
export function answerOf(d: HcpDecision): string | undefined {
  if (d.outcome === 'took' || d.outcome === 'overrode' || d.outcome === 'picked') return d.picked
  if (d.outcome === 'no-pick') return d.note
  if (d.outcome === 'disagreed') return d.change

  return d.outcome === 'agreed' ? d.choice : undefined
}

/**
 * The earlier answers in this project a card could be repeating, most alike
 * first. An approval to share, send or do something final was for that once,
 * and an answer the person has since disowned settles nothing.
 */
export function answersLike(card: { title: string; kind: string }, past: readonly HcpDecision[], repo: string | undefined): Answer[] {
  const disowned = new Set(past.flatMap(d => (d.settled && d.outcome === 'disagreed' ? [d.settled.key] : [])))
  const isFinal = (d: HcpDecision) => d.reach === 'shared' || d.reach === 'notifies' || d.reversible === false

  return past
    .flatMap(d => {
      const key = recordKey(d)
      const answer = answerOf(d)
      if (!answer || d.repo !== repo || isFinal(d) || disowned.has(key) || disowned.has(oldKey(d))) return []

      return [{ near: likeness(card.title, d.title) + (d.kind === card.kind ? 0.2 : 0), item: { key, title: d.title, options: d.alternatives, answer, ...(d.note && d.note !== answer ? { note: d.note } : {}), at: d.at } }]
    })
    .sort((a, b) => b.near - a.near || b.item.at - a.item.at)
    .slice(0, MAX_ANSWERS)
    .map(x => x.item)
}

export const agoOf = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000))

  return m < 90 ? `${m} minutes ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`
}

export function settledFrame(input: SettledInput): { state: unknown; questions: Record<string, JevQuestion> } {
  const questions: Record<string, JevQuestion> = {
    taste: {
      type: 'noul',
      instructions: 'Is `question` about how something should be done, built, named, worded or shown, where a preference the person gave once would keep holding?',
    },
    now: {
      type: 'noul',
      instructions:
        'Does the right answer to `question` depend on something happening right now, such as how a piece of work turned out, what a device shows, or whether this is a good moment to deploy, print, delete or send?',
    },
  }
  input.answers.forEach((_, at) => {
    questions[`settles_${at}`] = {
      type: 'noul',
      instructions: `Does the person's answer in \`answered[${at}]\` already tell which option they would pick on \`question\`, because it is the same question or the same preference decides both?`,
    }
  })

  return {
    state: {
      question: { title: input.title, ...(input.detail ? { detail: input.detail } : {}), options: input.options },
      answered: input.answers.map(({ title, options, answer, note, at }) => ({ title, options, answer, ...(note ? { note } : {}), when: agoOf(input.at - at) })),
    },
    questions,
  }
}

export const SETTLED_THRESHOLDS = { settles: 0.8, taste: 0.85, now: 0.5 }

export type SettledVerdict = { branch: 'settled' | 'ask'; reason: string; key?: string }

/** Any doubt asks: a card too many costs a glance, one too few takes a choice away. The newest answer that fits wins. */
export function settledGate(input: SettledInput, p: Record<string, number[] | undefined>, t: Record<string, number>): SettledVerdict {
  const fits = input.answers.filter((_, at) => (p[`settles_${at}`]?.[0] ?? 0) >= t.settles!).sort((a, b) => b.at - a.at)[0]
  if (fits === undefined) return { branch: 'ask', reason: 'no earlier answer settles it' }
  if ((p.now?.[0] ?? 1) >= t.now!) return { branch: 'ask', reason: 'the answer depends on how things stand now' }
  if ((p.taste?.[0] ?? 0) < t.taste!) return { branch: 'ask', reason: 'an earlier answer may not hold for it: it is no standing preference' }

  return { branch: 'settled', reason: `answered on "${clip(fits.title, 80)}"`, key: fits.key }
}

const SETTLED = ['settled', 'ask'] as const

export const settledPipeline = definePipeline({
  id: 'hcp-settled',
  fact: 'settled-verdict',
  input: z.unknown(),
  output: z.unknown(),
  trigger: ['on-demand'],
  group: () => 'settled',
  result: [...SETTLED],
  nodes: {
    judge: { kind: 'decide', questions: 'hcp-settled', version: '1' },
    gate: {
      kind: 'code',
      role: 'gate',
      branches: [...SETTLED],
      thresholds: SETTLED_THRESHOLDS,
      run: (args: NodeRunArgs) => settledGate(args.input as SettledInput, (args.primary ?? {}) as Record<string, number[]>, args.thresholds),
      version: '1',
    },
    ...Object.fromEntries(SETTLED.map(b => [b, { kind: 'code', role: 'derive', run: (args: NodeRunArgs) => ({ branch: b, p: args.primary ?? {} }), version: '1' }])),
  },
  edges: [{ from: 'judge', to: 'gate' }, ...SETTLED.map(b => ({ from: 'gate', to: b, when: { gate: 'gate', branch: b } }))],
  feedback: [
    { id: 'settled-answer', from: 'surface:decision', to: 'gate', source: 'explicit', scope: 'user', form: 'score', latency: 'deferred', score: { name: 'settled_right', dataType: 'BOOLEAN' } },
  ],
  eval: { dataset: 'hcp-settled-eval', gateMetric: 'score_positive' },
})

/** What Claude reads in place of "posted": the answer it already has, and the way out when things have changed. */
export const settledText = (id: string, a: Answer, now: number) =>
  `Not asked again: the person already answered this ${agoOf(now - a.at)}. "${clip(a.title, 160)}" → ${clip(a.answer, 300)}${a.note ? `. Their note: "${clip(a.note, 300)}"` : ''}. Go with that. It is recorded as ${id}, where they can change it. If something has changed since that could change their answer, ask again and say what in \`changed\`.`
