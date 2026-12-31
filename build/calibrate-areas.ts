// Files the labelled choices (invented ones: the repo is public) under hcp's
// areas with both judges, so neither one's habits set the wording alone.
//   node build/calibrate-areas.ts [tests/fixtures/areas.json]

import { readFileSync } from 'node:fs'

import { areaQuestion, familyOf, placeOf } from '../hooks/areas.ts'
import { askJudge, pooled } from './judges.ts'
import type { JudgeName } from './judges.ts'

type Row = { area: string; title: string; choice?: string; alternatives: string[] }
const rows = JSON.parse(readFileSync(process.argv[2] ?? 'tests/fixtures/areas.json', 'utf8')) as Row[]
const file = (who: JudgeName) =>
  pooled(rows, 8, async ({ title, choice, alternatives }) => placeOf((await askJudge(who, { decision: { title, choice, alternatives } }, { area: areaQuestion() })).area))
const [jev, gemini] = await Promise.all([file('jev'), file('gemini')])

rows.forEach((row, at) => {
  if (jev[at] !== row.area || gemini[at] !== row.area) console.log(`✘ ${row.area.padEnd(16)} jev ${String(jev[at]).padEnd(16)} gemini ${String(gemini[at]).padEnd(16)} ${row.title}`)
})
const count = (fn: (at: number) => boolean) => `${rows.filter((_, at) => fn(at)).length}/${rows.length}`
const fam = (area: string | undefined) => familyOf(area ?? '')
for (const [who, got] of [['jev', jev], ['gemini', gemini]] as const) console.log(`${who}: right leaf ${count(at => got[at] === rows[at]!.area)}, right family ${count(at => fam(got[at]) === fam(rows[at]!.area))}`)
console.log(`the two agree: leaf ${count(at => jev[at] === gemini[at])}, family ${count(at => fam(jev[at]) === fam(gemini[at]))}`)
