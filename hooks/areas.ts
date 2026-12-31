// What sort of choice a decision is, on two levels. Claude's own `kind` slugs
// are coined fresh each time (100 of them over 218 decisions, 75 used once), so
// a record kept by slug never fills up. Here the judge files each decision
// under one of a fixed few areas, `family/leaf`, from what is being decided.
// The family is wide enough to hold a record; the leaf says when a narrower
// one speaks against it. The tree grows from what fits nowhere: hooks/growth.ts.

import { sha256Hex } from './vendor/dp.js'
import type { JevQuestion } from './vendor/dp.js'

export type Family = { what: string; leaves: Record<string, string> }
export type Areas = Record<string, Family>

/** Reworded, the descriptions may file things differently: run build/calibrate-areas.ts, then build/backfill-areas.ts. */
export const AREAS: Areas = {
  design: {
    what: 'How something being built should work, look or be made',
    leaves: {
      approach: 'The method, architecture or structure of a solution, or where a part of it lives',
      tooling: 'Which library, stack, service, host or hardware to use',
      behavior: 'What a feature or system does in a given case: rules, defaults, limits, flows',
      look: 'Visual design, layout, naming or wording',
      policy: 'Privacy, credentials, retention, permissions or how much the assistant may do alone',
    },
  },
  plan: {
    what: 'What work to do, how much of it, and in what order',
    leaves: {
      scope: 'How much or which parts to include in the work, or whether to widen or cut it',
      next: 'What to work on next, or which of several tasks to do now',
    },
  },
  land: {
    what: 'Putting finished work into a shared repository or tracker',
    leaves: {
      commit: 'Committing or pushing code, choosing a branch, or opening a pull request',
      merge: 'Merging a pull request or branch',
      issue: 'Filing, closing or resolving an issue or ticket',
    },
  },
  ship: {
    what: 'Making a new version live or available',
    leaves: {
      deploy: 'Deploying or restarting code on a running system',
      release: 'Publishing a versioned release, app build or store listing',
    },
  },
  operate: {
    what: 'Changing a live system, account, device or its data, other than by shipping code',
    leaves: {
      config: 'Editing settings, configuration, network or firewall rules',
      data: 'Creating, rewriting or deleting real records or files',
      device: 'Making a physical device act: printing, flashing, switching something on',
      install: 'Installing or downloading software or data onto a machine',
    },
  },
  send: {
    what: 'Contacting a person or organization',
    leaves: {
      message: 'Sending an email, chat or portal message',
      invite: 'Inviting people to an event, or sharing something with them',
    },
  },
  report: {
    what: 'Asking the person for a fact, not a choice',
    leaves: {
      check: 'What they see or what happened: does it work, how did it come out, what does the device show',
      detail: 'A fact only they know: a date, an amount, what they own, what something was for',
    },
  },
  life: {
    what: 'The person’s own life rather than the software: health, money, family, career',
    leaves: { choice: 'A personal choice about care, claims, spending, work or family plans' },
  },
}

/** Asked for a fact, the person isn't keeping or overriding a call of Claude's: such answers are no record of anything. */
export const FACTS = 'report'

/** What the person has changed about the tree, in ~/.claude/hcp/areas-local.json: theirs, so it never leaves the machine. */
export type LocalAreas = {
  added: { family: string; leaf: string; what: string; at: number }[]
  /** `family/leaf` → the one it was folded into. */
  merged: Record<string, string>
}

export function withLocal(base: Areas, local: Pick<LocalAreas, 'added' | 'merged'>): Areas {
  const out: Areas = Object.fromEntries(Object.entries(base).map(([family, { what, leaves }]) => [family, { what, leaves: { ...leaves } }]))
  for (const { family, leaf, what } of local.added) {
    out[family] ??= { what, leaves: {} }
    out[family].leaves[leaf] = what
  }
  for (const from of Object.keys(local.merged)) {
    const [family, leaf] = from.split('/') as [string, string]
    if (out[family] === undefined) continue
    delete out[family].leaves[leaf]
    if (Object.keys(out[family].leaves).length === 0) delete out[family]
  }

  return out
}

let inForce: Areas = AREAS

/** The tree every question and filing uses from here on. */
export const useAreas = (areas: Areas) => void (inForce = areas)
export const areasInForce = () => inForce

/** Names one tree, wording included: runs judged under another one don't count toward this one's score. */
export const areasVersion = (areas: Areas = inForce) => sha256Hex(JSON.stringify(areas)).slice(0, 8)

/** The judge's option names, in the order its probabilities are kept: `family_leaf`. */
export const areaOptions = (areas: Areas = inForce): string[] => Object.entries(areas).flatMap(([family, { leaves }]) => Object.keys(leaves).map(leaf => `${family}_${leaf}`))

export const areaQuestion = (areas: Areas = inForce): JevQuestion => ({
  type: 'choice',
  instructions: 'What kind of choice is `decision`, going by what is being decided rather than the topic it is about?',
  criteria: Object.fromEntries(Object.entries(areas).flatMap(([family, { leaves }]) => Object.entries(leaves).map(([leaf, what]) => [`${family}_${leaf}`, what]))),
})

type Questions = Record<string, JevQuestion>

/** Multiple-choice questions with their options in reverse: a second reading from the same judge, free of the order's pull. */
export const flipped = (questions: Questions): Questions =>
  Object.fromEntries(Object.entries(questions).map(([k, q]) => [k, q.type === 'choice' ? { ...q, criteria: Object.fromEntries(Object.entries(q.criteria as object).reverse()) } : q]))

/** The answers to `flipped` questions, back in the order of the originals. */
export const flipBack = (answers: Record<string, number[]>, questions: Questions): Record<string, number[]> =>
  Object.fromEntries(Object.entries(answers).map(([k, p]) => [k, questions[k]?.type === 'choice' ? [...p].reverse() : p]))

export const PLACE_THRESHOLDS = { leaf: 0.5, family: 0.6 }

export const familyOf = (area: string) => area.split(/[/_]/)[0]!

/** One judge's reading: its likeliest leaf, and the family its probabilities add up to most. */
export type Reading = { leaf: string; leafP: number; family: string; familyP: number }

export function readingOf(p: readonly number[] | undefined, options: readonly string[] = areaOptions()): Reading | undefined {
  if (p === undefined || p.length !== options.length) return undefined
  const sums: Record<string, number> = {}
  options.forEach((option, at) => (sums[familyOf(option)] = (sums[familyOf(option)] ?? 0) + p[at]!))
  const leafP = Math.max(...p)
  const [family, familyP] = Object.entries(sums).sort((a, b) => b[1] - a[1])[0]!

  return { leaf: options[p.indexOf(leafP)]!.replace('_', '/'), leafP, family, familyP }
}

/**
 * Where the judge's probabilities put a decision: `family/leaf` when one leaf
 * is likelier than not, the family alone when only its leaves together are,
 * else nowhere. A family needs no question of its own: it is the sum of its leaves.
 */
export function placeOf(p: readonly number[] | undefined, t: Readonly<Record<string, number>> = PLACE_THRESHOLDS): string | undefined {
  const r = readingOf(p)
  if (r === undefined) return undefined
  if (r.leafP >= t.leaf!) return r.leaf

  return r.familyP >= t.family! ? r.family : undefined
}

/** Two readings of one decision: a poor fit when either is unsure of the family, or they name different ones. */
export const isPoorFit = (a: Reading, b: Reading) => a.familyP < PLACE_THRESHOLDS.family || b.familyP < PLACE_THRESHOLDS.family || a.family !== b.family

/** What both readings agree on: the leaf, else the family, else nothing. */
export const agreedArea = (a: Reading, b: Reading): string | undefined => (isPoorFit(a, b) ? undefined : a.leaf === b.leaf ? a.leaf : a.family)
