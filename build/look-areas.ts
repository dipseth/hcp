// One look for kinds of choice the areas are missing, on this machine's real
// history, through the mod's own code: what `/hcp areas look` does, without
// saving or asking anything. Writes with Claude (`claude -p`, sonnet).
//
//   node build/look-areas.ts [jev|gemini|both] [name=what is being decided ...]
//
// Suggestions given as name=what are tested first, as ones left waiting are.

import { execFile } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { promisify } from 'node:util'

import './load.ts'
import { AREA_CASES } from '../hooks/area-cases.ts'
import { AREAS, flipBack, flipped, withLocal } from '../hooks/areas.ts'
import type { LocalAreas } from '../hooks/areas.ts'
import type { HcpDecision } from '../types/index.d.ts'
import { askJudge } from './judges.ts'
import type { JudgeName } from './judges.ts'

const { look } = await import('../hooks/growth.ts')
const args = process.argv.slice(2)
const who = args.find(a => ['jev', 'gemini', 'both'].includes(a)) ?? 'jev'
const waiting = args.filter(a => a.includes('=')).map(a => ({ name: a.slice(0, a.indexOf('=')), what: a.slice(a.indexOf('=') + 1) }))
const first: JudgeName = who === 'gemini' ? 'gemini' : 'jev'
const root = `${homedir()}/.claude/hcp`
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
const local = existsSync(`${root}/areas-local.json`) ? (JSON.parse(readFileSync(`${root}/areas-local.json`, 'utf8')) as Partial<LocalAreas>) : {}
const run = promisify(execFile)
const growth = await look(
  {
    choices: [...byKey].sort((a, b) => a[1].at - b[1].at).map(([key, d]) => ({ key, session: d.session, title: d.title, ...(d.choice !== undefined ? { choice: d.choice } : {}), alternatives: d.alternatives })),
    areas: withLocal(AREAS, { added: [], merged: {}, ...local }),
    waiting,
    declined: [],
    cases: AREA_CASES,
  },
  {
    read: async (reader, decision, questions) => {
      if (reader === 0) return askJudge(first, { decision }, questions)
      if (who === 'both') return askJudge('gemini', { decision }, questions)

      return flipBack(await askJudge(first, { decision }, flipped(questions)), questions)
    },
    write: async (system, prompt) => (await run('claude', ['-p', prompt, '--model', 'sonnet', '--system-prompt', system, '--tools', ''], { cwd: tmpdir(), maxBuffer: 1e7, timeout: 120_000 })).stdout,
  },
)
console.log(`read ${growth.read}, poor fits ${growth.poor}`)
for (const t of growth.trials) {
  console.log(`\n${t.missed.length === 0 ? '✔' : '✘'} ${t.parent ? `${t.parent}/` : ''}${t.name}: ${t.what}\n   ${t.filed} filed, ${t.sessions} sessions, agree ${Math.round(t.agree * 100)}%, poor ${t.poorBefore} → ${t.poorAfter}, cases moved ${t.moved}${t.missed.length > 0 ? `\n   missed: ${t.missed.join('; ')}` : ''}`)
  for (const title of t.examples) console.log(`   - ${title}`)
}
console.log(`\nmixed up: ${growth.mixed.map(m => `${m.a} ~ ${m.b} ${m.n}/${m.of}`).join(', ') || 'none'}`)
