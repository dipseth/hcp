// How hcp's records on disk are named and read back: a decision's key, and the
// files a day's rows are in. Pure, so the scripts in build/ read them the same way.

import type { HcpDecision } from '../types'

type Named = Pick<HcpDecision, 'session' | 'id' | 'at'>

/**
 * What a decision is kept under. The id on its card isn't enough: a resumed
 * session counts from `c1` again, so when it was made is part of it.
 */
export const recordKey = (d: Named) => `${d.session}:${d.id}:${d.at}`

/** The key before that, still in areas.json and in what a settled card points at. */
export const oldKey = (d: Named) => `${d.session}:${d.id}`

/** areas.json under today's keys. An old key that names more than one decision can't say which it filed, so it files none. */
export function byRecordKey(filed: Record<string, string>, decisions: readonly Named[]): Record<string, string> {
  const named = new Map<string, Set<string>>()
  for (const d of decisions) named.set(oldKey(d), (named.get(oldKey(d)) ?? new Set()).add(recordKey(d)))
  const kept: Record<string, string> = {}
  const renamed: Record<string, string> = {}
  for (const [key, area] of Object.entries(filed)) {
    if (/:\d+$/.test(key)) kept[key] = area
    const [only, ...others] = named.get(key) ?? []
    if (only !== undefined && others.length === 0) renamed[only] = area
  }

  return { ...renamed, ...kept }
}

/**
 * A folder's JSONL files, oldest day first, for the newest `days` of them. A
 * day has a file per running hcp (`2026-12-31-k3f9a2.jsonl`), and one with the
 * date alone from before that. A name with no date counts as a day of its own.
 */
export function filesOf(names: readonly string[], days = Infinity): string[] {
  const dayOf = (name: string) => /^\d{4}-\d\d-\d\d/.exec(name)?.[0] ?? name
  const files = names.filter(n => n.endsWith('.jsonl')).sort()
  const kept = new Set([...new Set(files.map(dayOf))].slice(-days))

  return files.filter(n => kept.has(dayOf(n)))
}

/**
 * The newest state of each decision in some ledger lines, oldest decision
 * first. A decision is written again when it is answered, maybe to another
 * file: the row written last counts, whatever order the files are read in.
 */
export function decisionsIn(lines: Iterable<string>): Map<string, HcpDecision> {
  const newest = new Map<string, { at: number; decision: HcpDecision }>()
  for (const line of lines) {
    if (!line.includes('"type":"decision"')) continue
    try {
      const { at = 0, decision } = JSON.parse(line) as { at?: number; decision?: HcpDecision }
      if (!decision?.id) continue
      const key = recordKey(decision)
      if (at >= (newest.get(key)?.at ?? 0)) newest.set(key, { at, decision })
    } catch {
      // A torn line is skipped.
    }
  }

  return new Map([...newest].map(([key, { decision }]) => [key, decision] as const).sort(([, a], [, b]) => a.at - b.at))
}
