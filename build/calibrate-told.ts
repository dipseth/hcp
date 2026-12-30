// Runs the labelled cases for what the person has already told Claude through
// the mod's own questions and gates, on the real judge: cards an earlier answer
// settles, messages that repeat an earlier one, and the best wording to keep.
// A card wrongly skipped takes a choice away, so that column should stay 0.
//   node build/calibrate-told.ts [tests/fixtures/told.json] [jev|gemini]
// The key comes from HCP_TYPESAFE_API_KEY (Jev) or HCP_GEMINI_API_KEY (Gemini's
// Decisions API), else its line in ~/.claude/.env; it is never printed.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'

import { JEV_MODEL } from '../hooks/jev.ts'
import { SETTLED_THRESHOLDS, TOLD_THRESHOLDS, settledFrame, settledGate, toldFrame, toldGate, weigh, withBest, wordsFrame } from '../hooks/told.ts'
import { JEV_ENDPOINT } from '../hooks/vendor/dp.js'
import type { HcpTold } from '../types/index.d.ts'

const isGemini = process.argv[3] === 'gemini'
const NAME = isGemini ? 'HCP_GEMINI_API_KEY' : 'HCP_TYPESAFE_API_KEY'
// As hooks/ports.ts sends them.
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions'
const GEMINI_MODEL = 'gemini-decision-1'
const key =
  process.env[NAME] ??
  readFileSync(`${homedir()}/.claude/.env`, 'utf8')
    .split('\n')
    .find(line => line.startsWith(`${NAME}=`))
    ?.slice(NAME.length + 1)
    .replace(/^["']|["']$/g, '')
if (!key) throw new Error(`no ${NAME}`)

type Fixture = {
  cards: { truth: 'settled' | 'ask'; title: string; options: string[]; answers: { title: string; options: string[]; answer: string; note?: string; days: number }[] }[]
  repeats: { truth: number; said: string; known: string[][] }[]
  wordings: { best: number; said: string[] }[]
}
const fixture = JSON.parse(readFileSync(process.argv[2] ?? 'tests/fixtures/told.json', 'utf8')) as Fixture

async function ask(frame: { state: unknown; questions: unknown }): Promise<Record<string, number[]>> {
  const response = isGemini
    ? await fetch(GEMINI_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key! },
        body: JSON.stringify({ model: GEMINI_MODEL, input: JSON.stringify(frame.state), questions: frame.questions }),
      })
    : await fetch(JEV_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: JEV_MODEL, ...frame }),
      })
  if (!response.ok) throw new Error(`${isGemini ? 'gemini' : 'jev'} HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`)
  const { answers } = (await response.json()) as { answers: Record<string, { noul?: number }> }

  return Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, [a.noul ?? 0]]))
}

const show = (p: Record<string, number[]>) => Object.entries(p).map(([k, v]) => `${k}=${v[0]!.toFixed(2)}`).join(' ')
const kept = (said: string[], at: number): HcpTold => ({ id: `t${at}`, said, projects: ['a'], times: 1, firstAt: 0, lastAt: 0, source: 'repeated' })

const [cards, repeats, wordings] = await Promise.all([
  Promise.all(
    fixture.cards.map(async row => {
      const at = 100 * 86_400_000
      const input = { title: row.title, options: row.options, at, answers: row.answers.map((a, i) => ({ ...a, key: String(i), at: at - a.days * 86_400_000 - 600_000 })) }
      const p = await ask(settledFrame(input))

      return { row, p, got: settledGate(input, p, SETTLED_THRESHOLDS).branch }
    }),
  ),
  Promise.all(
    fixture.repeats.map(async row => {
      const known = row.known.map(kept)
      const p = await ask(toldFrame({ said: row.said, known }))
      const verdict = toldGate(weigh({ known }, p), TOLD_THRESHOLDS)

      return { row, p, got: verdict.branch === 'again' ? Number(verdict.id!.slice(1)) : -1 }
    }),
  ),
  Promise.all(
    fixture.wordings.map(async row => {
      const p = await ask(wordsFrame(row.said))

      return { row, p, got: row.said.indexOf(withBest(kept(row.said, 0), p).best ?? '') }
    }),
  ),
])

for (const { row, p, got } of cards) console.log(`${got === row.truth ? '  ' : '✘ '}${row.truth.padEnd(7)} → ${got.padEnd(7)} ${show(p)}  ${row.title}`)
console.log(`cards: wrongly skipped ${cards.filter(c => c.got === 'settled' && c.row.truth === 'ask').length}; asked again ${cards.filter(c => c.got === 'ask' && c.row.truth === 'settled').length}; of ${cards.length}\n`)
for (const { row, p, got } of repeats) console.log(`${got === row.truth ? '  ' : '✘ '}${String(row.truth).padStart(2)} → ${String(got).padStart(2)} ${show(p)}  ${row.said}`)
console.log(`repeats: wrongly joined ${repeats.filter(r => r.got !== -1 && r.got !== r.row.truth).length}; missed ${repeats.filter(r => r.got === -1 && r.row.truth !== -1).length}; of ${repeats.length}\n`)
for (const { row, p, got } of wordings) console.log(`${got === row.best ? '  ' : '✘ '}${show(p)}  → ${row.said[got]}`)
