// What sort of choice a decision is, on two levels. Claude's own `kind` slugs
// are coined fresh each time (100 of them over 218 decisions, 75 used once), so
// a record kept by slug never fills up. Here the judge files each decision
// under one of a fixed few areas, `family/leaf`, from what is being decided.
// The family is wide enough to hold a record; the leaf says when a narrower
// one speaks against it. Imports nothing at run time, so the build scripts can load it.

import type { JevQuestion } from './vendor/dp.js'

type Family = { what: string; leaves: Record<string, string> }

/** Reworded, the descriptions may file things differently: run build/calibrate-areas.ts, then build/backfill-areas.ts. */
export const AREAS: Record<string, Family> = {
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

/** The judge's option names, in the order its probabilities are kept: `family_leaf`. */
export const AREA_OPTIONS: readonly string[] = Object.entries(AREAS).flatMap(([family, { leaves }]) => Object.keys(leaves).map(leaf => `${family}_${leaf}`))

export const areaQuestion = (): JevQuestion => ({
  type: 'choice',
  instructions: 'What kind of choice is `decision`, going by what is being decided rather than the topic it is about?',
  criteria: Object.fromEntries(Object.entries(AREAS).flatMap(([family, { leaves }]) => Object.entries(leaves).map(([leaf, what]) => [`${family}_${leaf}`, what]))),
})

export const PLACE_THRESHOLDS = { leaf: 0.5, family: 0.6 }

/**
 * Where the judge's probabilities put a decision: `family/leaf` when one leaf
 * is likelier than not, the family alone when only its leaves together are,
 * else nowhere. A family needs no question of its own: it is the sum of its leaves.
 */
export function placeOf(p: readonly number[] | undefined, t: Readonly<Record<string, number>> = PLACE_THRESHOLDS): string | undefined {
  if (p?.length !== AREA_OPTIONS.length) return undefined
  const sums: Record<string, number> = {}
  AREA_OPTIONS.forEach((option, at) => (sums[familyOf(option)] = (sums[familyOf(option)] ?? 0) + p[at]!))
  const best = AREA_OPTIONS[p.indexOf(Math.max(...p))]!
  if (Math.max(...p) >= t.leaf!) return best.replace('_', '/')
  const [family, sum] = Object.entries(sums).sort((a, b) => b[1] - a[1])[0]!

  return sum >= t.family! ? family : undefined
}

export const familyOf = (area: string) => area.split(/[/_]/)[0]!
