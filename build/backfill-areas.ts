// Files past decisions under hcp's areas, so the record by area starts from
// history, not zero. Reads ~/.claude/hcp/ledger and writes
// ~/.claude/hcp/areas.json; the ledger itself is never changed.
//
//   node build/backfill-areas.ts [jev|gemini|both] [--dry]
//
// `both` sends each decision's title and options to Jev and to Gemini, and
// keeps only what they agree on: the leaf, else the family, else nothing.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'

import './load.ts'
import { AREAS, areaQuestion, familyOf, placeOf, useAreas, withLocal } from '../hooks/areas.ts'
import type { LocalAreas } from '../hooks/areas.ts'
import type { HcpDecision } from '../types/index.d.ts'
import { askJudge } from './judges.ts'
import type { JudgeName } from './judges.ts'

const { pooled } = await import('../hooks/growth.ts')

const args = process.argv.slice(2)
const who = args.find(a => !a.startsWith('--')) ?? 'jev'
if (!['jev', 'gemini', 'both'].includes(who)) throw new Error('usage: backfill-areas.ts [jev|gemini|both] [--dry]')
const judges: JudgeName[] = who === 'both' ? ['jev', 'gemini'] : [who as JudgeName]
const root = `${homedir()}/.claude/hcp`
// The person's own tree, when they have changed it.
if (existsSync(`${root}/areas-local.json`)) useAreas(withLocal(AREAS, { added: [], merged: {}, ...(JSON.parse(readFileSync(`${root}/areas-local.json`, 'utf8')) as Partial<LocalAreas>) }))
const byKey = new Map<string, HcpDecision>()
for (const name of readdirSync(`${root}/ledger`).filter(n => n.endsWith('.jsonl')).sort()) {
  for (const line of readFileSync(`${root}/ledger/${name}`, 'utf8').split('\n')) {
    if (!line.includes('"type":"decision"')) continue
    try {
      const { decision } = JSON.parse(line) as { decision?: HcpDecision }
      if (decision?.id) byKey.set(`${decision.session}:${decision.id}`, decision)
    } catch {
      // A torn line is skipped.
    }
  }
}

const agreed = (areas: (string | undefined)[]) => {
  const [first] = areas
  if (first === undefined || areas.some(a => a === undefined || familyOf(a) !== familyOf(first))) return undefined

  return areas.every(a => a === first) ? first : familyOf(first)
}
const placed = await pooled([...byKey], 8, async ([key, { title, choice, alternatives }]) => {
  const answers = await Promise.all(judges.map(j => askJudge(j, { decision: { title, choice, alternatives } }, { area: areaQuestion() })))

  return [key, agreed(answers.map(a => placeOf(a.area)))] as const
})
const areas = Object.fromEntries(placed.filter(([, area]) => area !== undefined)) as Record<string, string>
const counts: Record<string, number> = {}
for (const area of Object.values(areas)) counts[area] = (counts[area] ?? 0) + 1
console.log(`${Object.keys(areas).length} of ${byKey.size} decisions filed by ${judges.join(' and ')}:`)
for (const [area, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)} ${area}`)
if (args.includes('--dry')) console.log('dry run: nothing written')
else {
  const file = `${root}/areas.json`
  const was = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>) : {}
  writeFileSync(file, `${JSON.stringify({ ...was, ...areas }, null, 1)}\n`, { mode: 0o600 })
  console.log(`wrote ${file}`)
}
