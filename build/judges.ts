// Asks Jev or Gemini one state and its questions, as hooks/ports.ts does, for
// the scripts here (node can't load ports.ts: its imports carry no extensions).
// The key comes from HCP_TYPESAFE_API_KEY (Jev) or HCP_GEMINI_API_KEY, else its
// line in ~/.claude/.env; it is never printed.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'

import { JEV_MODEL } from '../hooks/jev.ts'
import { JEV_ENDPOINT } from '../hooks/vendor/dp.js'
import type { JevQuestion } from '../hooks/vendor/dp.js'

export type JudgeName = 'jev' | 'gemini'
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions'
const GEMINI_MODEL = 'gemini-decision-1'

const keyOf = (name: string) => {
  const key =
    process.env[name] ??
    readFileSync(`${homedir()}/.claude/.env`, 'utf8')
      .split('\n')
      .find(line => line.startsWith(`${name}=`))
      ?.slice(name.length + 1)
      .trim()
      .replace(/^["']|["']$/g, '')
  if (!key) throw new Error(`no ${name}`)

  return key
}

/** Every answer as probabilities; a multiple-choice one in the order its options were asked. */
export async function askJudge(who: JudgeName, state: unknown, questions: Record<string, JevQuestion>): Promise<Record<string, number[]>> {
  for (let tries = 0; ; tries++) {
    const response =
      who === 'gemini'
        ? await fetch(GEMINI_ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-goog-api-key': keyOf('HCP_GEMINI_API_KEY') },
            body: JSON.stringify({ model: GEMINI_MODEL, input: JSON.stringify(state), questions }),
          })
        : await fetch(JEV_ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${keyOf('HCP_TYPESAFE_API_KEY')}` },
            body: JSON.stringify({ model: JEV_MODEL, state, questions }),
          })
    if (response.ok) {
      const { answers } = (await response.json()) as { answers: Record<string, { noul?: number; probabilities?: Record<string, number> }> }

      return Object.fromEntries(
        Object.entries(answers).map(([k, a]) => [k, a.probabilities ? Object.keys(questions[k]!.criteria as object).map(o => a.probabilities![o] ?? 0) : [a.noul ?? 0]]),
      )
    }
    if (tries >= 3 || (response.status !== 429 && response.status < 500)) throw new Error(`${who} HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`)
    await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** tries))
  }
}

/** `fn` over `items`, at most `width` at a time. */
export async function pooled<T, R>(items: readonly T[], width: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = Array(items.length)
  let at = 0
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (at < items.length) {
        const mine = at++
        out[mine] = await fn(items[mine]!)
      }
    }),
  )

  return out
}
