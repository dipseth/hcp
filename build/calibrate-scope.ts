// Runs labelled cards through the scope pipeline's own state, questions and
// gate, on the real judge, and prints what it gets wrong. A wrong "beyond"
// costs more than a missed one: it marks work the person asked for.
//   node build/calibrate-scope.ts [tests/fixtures/scope-cards.json]
// The Jev key comes from HCP_TYPESAFE_API_KEY, else its line in ~/.claude/.env; it is never printed.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'

import { JEV_MODEL } from '../hooks/jev.ts'
import { SCOPE_THRESHOLDS, scopeFrame, scopeGate } from '../hooks/pace.ts'
import type { ScopeInput } from '../hooks/pace.ts'
import { JEV_ENDPOINT } from '../hooks/vendor/dp.js'

const NAME = 'HCP_TYPESAFE_API_KEY'
const key =
  process.env[NAME] ??
  readFileSync(`${homedir()}/.claude/.env`, 'utf8')
    .split('\n')
    .find(line => line.startsWith(`${NAME}=`))
    ?.slice(NAME.length + 1)
    .replace(/^["']|["']$/g, '')
if (!key) throw new Error(`no ${NAME}`)

const rows = JSON.parse(readFileSync(process.argv[2] ?? 'tests/fixtures/scope-cards.json', 'utf8')) as (ScopeInput & { truth: string })[]
let wrong = 0
let missed = 0
for (const row of rows) {
  const response = await fetch(JEV_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: JEV_MODEL, ...scopeFrame(row) }),
  })
  if (!response.ok) throw new Error(`jev HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`)
  const { answers } = (await response.json()) as { answers: Record<string, { noul?: number }> }
  const p = Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, [a.noul ?? 0]]))
  const got = scopeGate(p, SCOPE_THRESHOLDS).branch
  if (got === 'beyond' && row.truth !== 'beyond') wrong++
  if (got !== 'beyond' && row.truth === 'beyond') missed++
  const said = Object.entries(p).map(([k, v]) => `${k}=${v[0]!.toFixed(2)}`).join(' ')
  console.log(`${(got === 'beyond') === (row.truth === 'beyond') ? '  ' : '✘ '}${row.truth.padEnd(6)} → ${got.padEnd(6)} ${said}  ${row.item.title.slice(0, 60)}`)
}
console.log(`marked beyond when it wasn't: ${wrong}; missed: ${missed}; of ${rows.length}`)
