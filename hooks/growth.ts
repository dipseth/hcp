// How the tree of areas grows. Choices that fit no family pile up; then
// decision-pipeline's question loop has a model suggest what kinds are missing,
// and a judge answers its questions for every decision. The loop is good at
// ideas and poor at judging them (tried 2026-12-31: its first idea was right,
// and it kept ten that weren't), so a suggestion has to pass an entry test:
// everything is filed again with it in the tree, by two readings. The person
// decides on what passes. Every model call is a port, so scripts and tests run the same code.

import { areaOptions, areaQuestion, familyOf, isPoorFit, agreedArea, readingOf } from './areas'
import type { Areas, Reading } from './areas'
import type { AreaCase } from './area-cases'
import { discoverFeatures } from './vendor/dp.js'
import type { DiscoverAction, DiscoveredQuestion, JevQuestion } from './vendor/dp.js'

/** This many new poor fits since the last look starts another. */
export const PILE = 10
/** A look reads at most this many decisions, the newest. */
export const MAX_READ = 300
/** Suggestions tested in one look, the nearest of those waiting first. */
export const MAX_TRIALS = 4
/** Of those, at most this many that were waiting, so new ideas always get a turn. */
export const MAX_RETRIED = 2
export const MAX_WATCHED = 6
/** Filed for fewer than this, a suggestion was noise, and isn't kept waiting. */
export const WORTH_WAITING = 3

// Set by hand on 2026-12-31, before the first test ran, and not tuned since.
export const BARS = { filed: 8, sessions: 3, agree: 0.7, fewerPoor: 5 }
/** Two kinds the readings swap this often are one kind. */
export const MIXED = { n: 5, share: 0.3 }

export type Choice = { key: string; session: string; title: string; choice?: string; alternatives: string[] }
export type Suggestion = { name: string; what: string }

export type Trial = Suggestion & {
  /** The family most of its decisions came from; absent when none supplied over half, which makes it a family of its own. */
  parent?: string
  filed: number
  sessions: number
  agree: number
  poorBefore: number
  poorAfter: number
  /** Invented cases it pulled out of their family. */
  moved: number
  examples: string[]
  /** The bars it missed, in words; none means it passed. */
  missed: string[]
}

export type GrowthPorts = {
  /** One reading (0: the judge; 1: the second judge, or the same one with the options reversed) of every question, in asked order. */
  read: (reader: 0 | 1, choice: Omit<Choice, 'key' | 'session'>, questions: Record<string, JevQuestion>) => Promise<Record<string, number[]>>
  /** One reply from a model that writes, as text. */
  write: (system: string, prompt: string) => Promise<string>
}

export async function pooled<T, R>(items: readonly T[], width: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = Array(items.length)
  let at = 0
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (at < items.length) {
        const mine = at++
        out[mine] = await fn(items[mine]!)
      }
    }),
  )

  return out
}

const WIDTH = 8
const NEW = 'new'
const nameOk = /^[a-z][a-z_]{2,23}$/
/** The author words each question this way, so what follows can stand as the kind's description. */
const ABOUT = /^Is `decision` about (.{12,160}?)\?$/

export const AUTHOR_SYSTEM = `An assistant's choices are filed under a two-level tree of KINDS of choice. You find kinds the tree is missing.
You get choices with a label: 1 means the choice fits the tree poorly (two readings were unsure or disagreed), 0 means it fits.
Write yes/no questions that each name one missing kind, so it could be added as it stands. Say what is being decided, never the topic, product, place or person. Do not ask about a choice being vague, long or having several options, and do not restate a kind the tree has.
Word every question exactly as: Is \`decision\` about <what is being decided, under 20 words>?
Reply with a JSON array and nothing else, each item: {"op":"add"|"revise"|"drop","target":"<an existing name, for revise and drop; else empty>","name":"<one or two lowercase words joined by _>","kind":"presence","question":"..."}`

/** The author's reply as actions; anything malformed is dropped, so a bad reply is an empty round. */
export function readActions(reply: string): DiscoverAction[] {
  const json = /\[[\s\S]*\]/.exec(reply)?.[0]
  if (json === undefined) return []
  try {
    return (JSON.parse(json) as Partial<DiscoverAction>[])
      .filter(a => a.op === 'drop' || (nameOk.test(a.name ?? '') && ABOUT.test(a.question ?? '')))
      .map(a => ({ op: a.op === 'drop' || a.op === 'revise' ? a.op : 'add', target: a.target ?? '', name: a.name ?? '', kind: 'presence', question: a.question ?? '' }))
  } catch {
    return []
  }
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The loop's questions that mark poor fits more than good ones, best first: what is worth a trial. */
export function ranked(questions: readonly DiscoveredQuestion[], says: (name: string, at: number) => boolean, poor: readonly boolean[]): Suggestion[] {
  const total = poor.filter(Boolean).length
  const share = (name: string, isPoor: boolean) => poor.filter((p, at) => p === isPoor && says(name, at)).length

  return questions
    .map(q => ({ q, hits: share(q.name, true), lift: share(q.name, true) / Math.max(1, total) - share(q.name, false) / Math.max(1, poor.length - total) }))
    .filter(({ hits, lift }) => hits >= 3 && lift > 0)
    .sort((a, b) => b.lift - a.lift)
    .map(({ q }) => ({ name: q.name, what: upper(ABOUT.exec(q.question)![1]!) }))
}

type Pair = readonly [Reading, Reading]

/** Whether the tree is better with the suggestion in it: `before` and `after` are both readings of every decision, `cases` of every invented one. */
export function weighTrial(s: Suggestion, choices: readonly Choice[], before: readonly Pair[], after: readonly Pair[], cases: readonly { area: string; before: Pair; after: Pair }[]): Trial {
  const inIt = (r: Reading) => r.family === NEW
  const either = after.map((_, at) => at).filter(at => after[at]!.some(inIt))
  const both = either.filter(at => after[at]!.every(inIt))
  const from: Record<string, number> = {}
  for (const at of both) from[before[at]![0].family] = (from[before[at]![0].family] ?? 0) + 1
  const [parent, supplied] = Object.entries(from).sort((a, b) => b[1] - a[1])[0] ?? []
  const poorBefore = before.filter(([a, b]) => isPoorFit(a, b)).length
  const poorAfter = after.filter(([a, b]) => isPoorFit(a, b)).length
  const isHome = (area: string, pair: Pair) => pair.every(r => r.family === familyOf(area))
  const moved = cases.filter(c => isHome(c.area, c.before) && !isHome(c.area, c.after)).length
  const sessions = new Set(both.map(at => choices[at]!.session)).size
  const agree = either.length === 0 ? 0 : both.length / either.length
  const missed = [
    both.length < BARS.filed ? `${both.length} of ${BARS.filed} decisions` : '',
    sessions < BARS.sessions ? `${sessions} of ${BARS.sessions} sessions` : '',
    agree < BARS.agree ? `the two readings agree on ${Math.round(agree * 100)}%, not ${BARS.agree * 100}%` : '',
    poorBefore - poorAfter < BARS.fewerPoor ? `poor fits went ${poorBefore} to ${poorAfter}, not down ${BARS.fewerPoor}` : '',
    moved > 0 ? `it moved ${moved} invented case${moved === 1 ? '' : 's'}` : '',
  ].filter(Boolean)

  return {
    name: s.name,
    what: s.what,
    ...(parent !== undefined && supplied! / both.length > 0.5 ? { parent } : {}),
    filed: both.length,
    sessions,
    agree,
    poorBefore,
    poorAfter,
    moved,
    examples: both.slice(-5).reverse().map(at => choices[at]!.title),
    missed,
  }
}

/** Kinds the two readings keep swapping: `n` of the `of` decisions either put in one of them. */
export function mixedUp(pairs: readonly Pair[]): { a: string; b: string; n: number; of: number }[] {
  const swaps = new Map<string, number>()
  for (const [x, y] of pairs) if (x.leaf !== y.leaf) swaps.set([x.leaf, y.leaf].sort().join(' '), (swaps.get([x.leaf, y.leaf].sort().join(' ')) ?? 0) + 1)
  const filed = (leaf: string) => pairs.filter(([x, y]) => x.leaf === leaf || y.leaf === leaf).length

  return [...swaps]
    .map(([key, n]) => {
      const [p, q] = key.split(' ') as [string, string]
      // The one with fewer decisions folds into the other.
      const [a, b] = filed(p) <= filed(q) ? [p, q] : [q, p]

      return { a, b, n, of: pairs.filter(([x, y]) => [a, b].includes(x.leaf) || [a, b].includes(y.leaf)).length }
    })
    .filter(m => m.n >= MIXED.n && m.n / m.of >= MIXED.share)
    .sort((x, y) => y.n / y.of - x.n / x.of)
}

const plain = ({ title, choice, alternatives }: Omit<Choice, 'key' | 'session'>) => ({ title, ...(choice !== undefined ? { choice } : {}), alternatives })
const textOf = (c: Choice) => `${c.title}${c.choice ? ` => ${c.choice}` : ''} | options: ${c.alternatives.join('; ')}`.slice(0, 320)

/** Both readings of each item under each tree; an item a judge didn't answer in full is left out. */
async function readAll<T extends Omit<Choice, 'key' | 'session'>>(items: readonly T[], trees: Record<string, Areas>, ports: GrowthPorts): Promise<{ item: T; pairs: Record<string, Pair> }[]> {
  const questions = Object.fromEntries(Object.entries(trees).map(([k, tree]) => [k, areaQuestion(tree)]))
  const got = await pooled(items, WIDTH, async item => {
    const [a, b] = await Promise.all([ports.read(0, plain(item), questions), ports.read(1, plain(item), questions)])
    const pairs: Record<string, Pair> = {}
    for (const [k, tree] of Object.entries(trees)) {
      const [x, y] = [readingOf(a[k], areaOptions(tree)), readingOf(b[k], areaOptions(tree))]
      if (x === undefined || y === undefined) return undefined
      pairs[k] = [x, y]
    }

    return { item, pairs }
  })

  return got.filter(g => g !== undefined)
}

/** Every decision filed again under a tree, by what both readings agree on. */
export async function fileAll(choices: readonly Choice[], areas: Areas, ports: GrowthPorts): Promise<{ filed: Record<string, string>; read: string[] }> {
  const got = await readAll(choices, { area: areas }, ports)
  const filed = got.flatMap(({ item, pairs }) => {
    const area = agreedArea(...pairs.area!)

    return area === undefined ? [] : [[item.key, area] as const]
  })

  return { filed: Object.fromEntries(filed), read: got.map(g => g.item.key) }
}

export type Growth = { read: number; poor: number; trials: Trial[]; mixed: ReturnType<typeof mixedUp> }

/** One look: the readings now, the loop's suggestions, then a trial of each beside those still waiting. */
export async function look(
  input: { choices: readonly Choice[]; areas: Areas; waiting: readonly Suggestion[]; declined: readonly string[]; cases: readonly AreaCase[] },
  ports: GrowthPorts,
): Promise<Growth> {
  const now = await readAll(input.choices.slice(-MAX_READ), { area: input.areas }, ports)
  const poor = now.map(({ pairs }) => isPoorFit(...pairs.area!))
  const known = new Set([...input.declined, ...input.waiting.map(w => w.name), ...Object.values(input.areas).flatMap(f => Object.keys(f.leaves))])
  let fresh: Suggestion[] = []
  if (poor.filter(Boolean).length >= PILE && poor.some(p => !p)) {
    const rows = now.map(({ item }, at) => ({ id: String(at), group: item.session, label: poor[at] ? 1 : 0, base: [], text: textOf(item) }))
    const tree = JSON.stringify(input.areas)
    const found = await discoverFeatures({
      rows,
      baseNames: [],
      rounds: 2,
      maxActions: 6,
      examples: 40,
      ports: {
        author: async r =>
          readActions(
            await ports.write(
              AUTHOR_SYSTEM,
              [`The tree: ${tree}`, `Not wanted: ${[...input.declined].join(', ') || 'none'}`, `Suggested before, so not again under another name: ${input.waiting.map(w => `${w.name} (${w.what})`).join('; ') || 'none'}`, `Your questions so far: ${JSON.stringify(r.accepted.map(q => ({ name: q.name, question: q.question })))}`, r.feedback, r.examples, `At most ${r.maxActions} items.`].join('\n\n'),
            ),
          ),
        answer: async (of, questions) => {
          const answers = await pooled(of, WIDTH, row =>
            ports.read(0, plain(now[Number(row.id)]!.item), Object.fromEntries(questions.map(q => [q.name, { type: 'noul', instructions: q.question } as JevQuestion]))),
          )

          return Object.fromEntries(questions.map(q => [q.name, answers.map(a => a[q.name] ?? [0])]))
        },
      },
    })
    const says = (name: string, at: number) => {
      const q = found.accepted.find(one => one.name === name)!

      return (found.answers[`${q.name}@${q.round}`]?.[at]?.[0] ?? 0) >= 0.5
    }
    fresh = ranked(found.accepted, says, poor).filter(s => !known.has(s.name))
  }
  const retried = input.waiting.slice(0, MAX_RETRIED)
  const tried = [...retried, ...fresh].slice(0, MAX_TRIALS)
  if (tried.length === 0) return { read: now.length, poor: poor.filter(Boolean).length, trials: [], mixed: mixedUp(now.map(n => n.pairs.area!)) }

  const trees: Record<string, Areas> = { area: input.areas }
  tried.forEach((s, at) => (trees[`try_${at}`] = { ...input.areas, [NEW]: { what: s.what, leaves: { [s.name]: s.what } } }))
  const [after, cases] = await Promise.all([readAll(now.map(n => n.item), trees, ports), readAll(input.cases, trees, ports)])
  const trials = tried.map((s, at) =>
    weighTrial(
      s,
      after.map(a => a.item),
      after.map(a => a.pairs.area!),
      after.map(a => a.pairs[`try_${at}`]!),
      cases.map(c => ({ area: c.item.area, before: c.pairs.area!, after: c.pairs[`try_${at}`]! })),
    ),
  )

  return { read: now.length, poor: poor.filter(Boolean).length, trials, mixed: mixedUp(now.map(n => n.pairs.area!)) }
}
