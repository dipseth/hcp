// Growing the tree of areas on this machine: when a look is due, what it asks
// the judges and the writer, and what the person's answer changes. The logic is
// hooks/growth.ts; this file gives it Claude Code and keeps the files:
// ~/.claude/hcp/areas-local.json (the person's changes, what is waiting) and
// ~/.claude/hcp/areas.json (every past decision, filed under the tree in force).

import type { EngineInterface } from 'claude-code'

import type { HcpAreaCard, HcpDecision } from '../types'
import { AREA_CASES } from './area-cases'
import { AREAS, areasInForce, familyOf, flipBack, flipped, useAreas, withLocal } from './areas'
import type { LocalAreas } from './areas'
import { MAX_WATCHED, PILE, WORTH_WAITING, fileAll, look } from './growth'
import type { Choice, Growth, GrowthPorts, Suggestion, Trial } from './growth'
import { appendLedger, askOne } from './ports'
import type { Judge } from './ports'
import { byRecordKey, recordKey } from './records'
import { AREAS_ID, areaOf } from './surface'

type Engine = EngineInterface

export type GrowthState = LocalAreas & {
  /** Suggestions still short of the bars, or passed and not yet answered, nearest first: tested again next time. */
  watch: (Suggestion & { missed: string[] })[]
  /** Names, and `from into` pairs, the person said no to. */
  declined: string[]
  lookedAt: number
  /** Another session may be looking: a look this fresh is left to it. */
  lookingSince?: number
}

const EMPTY: GrowthState = { added: [], merged: {}, watch: [], declined: [], lookedAt: 0 }
const LOOKING_MS = 15 * 60_000
const UNUSED_MS = 90 * 24 * 3_600_000
const UNUSED_UNDER = 3

/** What the person is told when their tree can't be read: nothing writes over it until they have looked. */
export const AREAS_MALFORMED = 'hcp: ~/.claude/hcp/areas-local.json is malformed; fix or remove it.'

async function pathOf($: Engine, name: string) {
  return `${(await $.env.get('HOME')) ?? ''}/.claude/hcp/${name}`
}

/** No file is no changes yet. One that won't parse throws, so it is never written over. */
export async function readGrowth($: Engine): Promise<GrowthState> {
  const path = await pathOf($, 'areas-local.json')
  if (!(await $.fs.exists(path))) return { ...EMPTY }
  try {
    const state = { ...EMPTY, ...(JSON.parse(await $.fs.read(path)) as Partial<GrowthState>) }
    if ([state.added, state.watch, state.declined].every(Array.isArray)) return state
  } catch {
    // Said below, as for a file of the wrong shape.
  }
  throw new Error(AREAS_MALFORMED)
}

async function saveGrowth($: Engine, state: GrowthState) {
  await $.fs.write(await pathOf($, 'areas-local.json'), `${JSON.stringify(state, null, 1)}\n`)
}

/** At session start: the person's tree, not just the one hcp ships. */
export async function loadAreas($: Engine): Promise<void> {
  try {
    useAreas(withLocal(AREAS, await readGrowth($)))
  } catch {
    $.ui.toast(AREAS_MALFORMED)
  }
}

const choiceOf = (d: HcpDecision): Choice => ({ key: recordKey(d), session: d.session, title: d.title, ...(d.choice !== undefined ? { choice: d.choice } : {}), alternatives: d.alternatives })

/** Only these two can answer multiple choice. */
export const canRead = (judge: Judge): judge is 'jev' | 'gemini' => judge === 'jev' || judge === 'gemini'

/** The second reading: another judge when hcp.json names one, else the same one with the options in reverse. */
export function readPort($: Engine, judge: 'jev' | 'gemini', second?: 'jev' | 'gemini'): GrowthPorts['read'] {
  return async (reader, decision, questions) => {
    if (reader === 0) return askOne($, judge, { decision }, questions)
    if (second !== undefined) return askOne($, second, { decision }, questions)

    return flipBack(await askOne($, judge, { decision }, flipped(questions)), questions)
  }
}

const WRITE_TIMEOUT_MS = 90_000

function portsFor($: Engine, judge: 'jev' | 'gemini', second?: 'jev' | 'gemini'): GrowthPorts {
  return {
    read: readPort($, judge, second),
    write: async (system, prompt) => {
      const reply = await $.model.complete({ model: 'sonnet', effort: 'low', system, prompt, maxTokens: 2000, timeoutMs: WRITE_TIMEOUT_MS })
      if (!reply.isAnswered) throw new Error(`areas: ${reply.reason}`)

      return reply.text
    },
  }
}

/** Poor fits since the last look: what a look waits for. */
export const pileOf = (decisions: readonly HcpDecision[], state: Pick<GrowthState, 'lookedAt'>) => decisions.filter(d => d.at > state.lookedAt && d.shadow?.[AREAS_ID]?.poor).length

/** A kind the person added that hardly anything is filed under: offered back. */
export const unusedKind = (state: Pick<GrowthState, 'added' | 'declined'>, decisions: readonly HcpDecision[], now: number) =>
  state.added.find(a => {
    const kind = `${a.family}/${a.leaf}`

    return now - a.at > UNUSED_MS && !state.declined.includes(`${kind} drop`) && decisions.filter(d => now - d.at < UNUSED_MS && areaOf(d) === kind).length < UNUSED_UNDER
  })

const listed = (titles: readonly string[]) => titles.map(t => `- ${t}`).join('\n')

export type AreaProposal = { title: string; detail: string; draft: string; options: { value: string; label: string; hint?: string }[]; recommended: string; area: HcpAreaCard }

export function addProposal(t: Trial): AreaProposal {
  const at = t.parent === undefined ? t.name : `${t.parent}/${t.name}`

  return {
    title: t.parent === undefined ? `Add "${t.name}" as a new family of choices?` : `Add "${t.name}" as a new kind of choice under ${t.parent}?`,
    detail: `${t.filed} of your past choices belong together here, and the tree has no place for them. To rename it, write family/kind in the note.`,
    draft: `**${at}**: ${t.what}\n\nThe newest that would go there:\n${listed(t.examples)}\n\nPoor fits would go from ${t.poorBefore} to ${t.poorAfter}. Two readings agreed on ${Math.round(t.agree * 100)}% of them, across ${t.sessions} sessions.`,
    options: [
      { value: 'add', label: t.parent === undefined ? 'Add the family' : `Add under ${t.parent}`, hint: 'Files past choices again and restarts the shadow score' },
      ...(t.parent !== undefined ? [{ value: 'family', label: 'Make it its own family', hint: 'It keeps its own record' }] : []),
      { value: 'no', label: "Don't add it", hint: "hcp won't suggest it again" },
    ],
    recommended: 'add',
    area: { op: 'add', name: t.name, what: t.what, ...(t.parent !== undefined ? { parent: t.parent } : {}) },
  }
}

export function mergeProposal({ a, b, n, of }: Growth['mixed'][number]): AreaProposal {
  return {
    title: `Fold the kind "${a}" into "${b}"?`,
    detail: `Two readings swapped them on ${n} of the ${of} choices filed under either, so they may be one kind.`,
    draft: '',
    options: [
      { value: 'merge', label: `Fold it into ${b}`, hint: 'Files past choices again and restarts the shadow score' },
      { value: 'no', label: 'Keep both', hint: "hcp won't suggest it again" },
    ],
    recommended: 'merge',
    area: { op: 'merge', name: a, into: b },
  }
}

export function dropProposal(added: LocalAreas['added'][number]): AreaProposal {
  const kind = `${added.family}/${added.leaf}`

  return {
    title: `Drop the kind "${kind}"?`,
    detail: `Under ${UNUSED_UNDER} choices went there in 90 days. Its past choices are filed again without it.`,
    draft: '',
    options: [
      { value: 'drop', label: 'Drop it' },
      { value: 'no', label: 'Keep it', hint: "hcp won't suggest it again" },
    ],
    recommended: 'drop',
    area: { op: 'drop', name: kind },
  }
}

/**
 * One look, when one is due or asked for: reads, tests, remembers what is
 * waiting, and returns what to put to the person. Undefined when it isn't due,
 * another session is at it, or no judge can answer.
 */
export async function lookForAreas(
  $: Engine,
  o: { judge: Judge; second?: 'jev' | 'gemini'; decisions: readonly HcpDecision[]; every: () => Promise<HcpDecision[]>; isAsked?: boolean },
): Promise<{ growth: Growth; proposals: AreaProposal[] } | undefined> {
  if (!canRead(o.judge)) return undefined
  const state = await readGrowth($)
  const now = await $.clock.now()
  if (state.lookingSince !== undefined && now - state.lookingSince < LOOKING_MS) return undefined
  if (!o.isAsked && pileOf(o.decisions, state) < PILE) return undefined
  await saveGrowth($, { ...state, lookingSince: now })
  try {
    const choices = (await o.every()).sort((a, b) => a.at - b.at).map(choiceOf)
    const growth = await look({ choices, areas: areasInForce(), waiting: state.watch, declined: state.declined, cases: AREA_CASES }, portsFor($, o.judge, o.second))
    void appendLedger($, { type: 'areas-look', second: o.second ?? 'reversed', ...growth })
    // Read again: the person may have answered an earlier card while this ran.
    const fresh = await readGrowth($)
    const tried = growth.trials.filter(t => !fresh.declined.includes(t.name))
    const rest = fresh.watch.filter(w => !tried.some(t => t.name === w.name))
    const watch = tried
      .filter(t => t.filed >= WORTH_WAITING)
      .sort((a, b) => a.missed.length - b.missed.length || b.filed - a.filed)
      .map(({ name, what, missed }) => ({ name, what, missed }))
    await saveGrowth($, { ...fresh, watch: [...watch, ...rest].slice(0, MAX_WATCHED), lookedAt: now, lookingSince: undefined })
    const mixed = growth.mixed.find(m => !fresh.declined.includes(`${m.a} ${m.b}`))
    const unused = unusedKind(fresh, o.decisions, now)

    return { growth, proposals: [...tried.filter(t => t.missed.length === 0).map(addProposal), ...(mixed ? [mergeProposal(mixed)] : []), ...(unused ? [dropProposal(unused)] : [])] }
  } catch (error) {
    void appendLedger($, { type: 'areas-look-failed', error: String((error as Error).message).slice(0, 200) })
    await saveGrowth($, { ...(await readGrowth($)), lookingSince: undefined })

    return undefined
  }
}

const RENAMED = /^\s*(?:([a-z]{3,16})\/)?([a-z][a-z_]{2,23})\s*$/

/** The person's answer to a proposal: the tree it leaves, or undefined when it stays as it is. */
export function answered(state: GrowthState, card: HcpAreaCard, pick: string, note: string, at: number): { state: GrowthState; kind?: string } {
  const watch = state.watch.filter(w => w.name !== card.name)
  if (pick === 'no') {
    const said = card.op === 'merge' ? `${card.name} ${card.into}` : card.op === 'drop' ? `${card.name} drop` : card.name

    return { state: { ...state, watch, declined: [...new Set([...state.declined, said])] } }
  }
  if (card.op === 'merge') return { state: { ...state, merged: { ...state.merged, [card.name]: card.into! } }, kind: card.into! }
  if (card.op === 'drop') return { state: { ...state, added: state.added.filter(a => `${a.family}/${a.leaf}` !== card.name) }, kind: familyOf(card.name) }
  const typed = RENAMED.exec(note)
  const leaf = typed?.[2] ?? card.name
  const family = typed?.[1] ?? (pick === 'family' || card.parent === undefined ? leaf.split('_')[0]! : card.parent)

  return { state: { ...state, watch, added: [...state.added.filter(a => !(a.family === family && a.leaf === leaf)), { family, leaf, what: card.what!, at }] }, kind: `${family}/${leaf}` }
}

export async function answerArea($: Engine, card: HcpAreaCard, pick: string, note: string): Promise<string | undefined> {
  const { state, kind } = answered(await readGrowth($), card, pick, note, await $.clock.now())
  await saveGrowth($, state)
  void appendLedger($, { type: 'areas-answer', ...card, pick, ...(kind ? { kind } : {}) })
  if (kind !== undefined) useAreas(withLocal(AREAS, state))

  return kind
}

/** Every past decision filed again under the tree in force, and what that left where. */
export async function fileAgain($: Engine, decisions: readonly HcpDecision[], judge: Judge, second?: 'jev' | 'gemini'): Promise<Record<string, string> | undefined> {
  if (!canRead(judge)) return undefined
  const path = await pathOf($, 'areas.json')
  let was: Record<string, string> = {}
  try {
    was = byRecordKey(JSON.parse(await $.fs.read(path)) as Record<string, string>, decisions)
  } catch {
    // Never filed before.
  }
  const { filed, read } = await fileAll(decisions.map(choiceOf), areasInForce(), portsFor($, judge, second))
  // One a judge didn't answer keeps its place; one the readings no longer agree on loses it.
  for (const key of read) delete was[key]
  const areas = { ...was, ...filed }
  await $.fs.write(path, `${JSON.stringify(areas, null, 1)}\n`)

  return areas
}

/** `/hcp areas`: the tree in force, the pile, and what is waiting. */
export async function areasText($: Engine, decisions: readonly HcpDecision[]): Promise<string> {
  const state = await readGrowth($)
  const mine = new Set(state.added.map(a => `${a.family}/${a.leaf}`))
  const tree = Object.entries(areasInForce()).map(([family, { leaves }]) => `- ${family}: ${Object.keys(leaves).map(l => (mine.has(`${family}/${l}`) ? `${l} (yours)` : l)).join(', ')}`)

  return [
    'Areas:',
    ...tree,
    `Poor fits since the last look: ${pileOf(decisions, state)} of the ${PILE} that start the next. /hcp areas look starts one now.`,
    ...(state.watch.length > 0 ? ['Waiting:', ...state.watch.map(w => `- ${w.name}: ${w.what}. ${w.missed.length > 0 ? `Not yet: ${w.missed.join('; ')}.` : 'Passed; waiting for your answer.'}`)] : []),
    ...(state.declined.length > 0 ? [`Turned down: ${state.declined.join(', ')}`] : []),
  ].join('\n')
}
