// The record hcp learns from: nothing in it is written over, by another
// decision, another session, or a file hcp couldn't read.

import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { byRecordKey, decisionsIn, filesOf } from '../hooks/records'
import { answersLike } from '../hooks/told'
import type { HcpDecision } from '../types'
import { KEYED, engine, jevBy, ledger, rowsOf, settle } from './kit'

const HCP = '/home/me/.claude/hcp'
const START = { cwd: '/work/hcp', surface: 'desktop', isInteractive: true } as const

const decided = (title: string) => ({ tool: 'mcp__hcp__decided', title, choice: 'a', kind: 'library' }) as never
const idIn = (r: { result?: unknown }) => /^Recorded (d\d+)\./.exec(String(r.result))?.[1]
const made = (id: string, at: number, over: Partial<HcpDecision> = {}): HcpDecision => ({
  id, at, session: 's', source: 'ask', kind: 'k', title: `${id} at ${at}`, choice: 'a', alternatives: ['a', 'b'], outcome: 'took', repo: 'hcp', ...over,
})
const line = (at: number, decision: HcpDecision) => JSON.stringify({ at, type: 'decision', decision })

/** Lists the folders of a disk kept by `ledger`. */
const listed = (on: On, files: Map<string, string>) =>
  on('fs.list', (_, e) => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${e.path}/`))
      .map(path => ({ name: path.slice(e.path!.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))

test('choices recorded at once get an id each', async ($, on) => {
  engine(on, KEYED)
  ledger(on)
  jevBy(on, () => 0.5)
  await $.session.start(START)
  expect((await Promise.all(['one', 'two', 'three'].map(t => $.tool.call(decided(t))))).map(idIn).sort()).toEqual(['d1', 'd2', 'd3'])
})

test('ids go on from the newest of the 200 kept, as when hcp is updated mid-session', async ($, on) => {
  engine(on, KEYED)
  ledger(on)
  jevBy(on, () => 0.5)
  const kept = Array.from({ length: 200 }, (_, n) => made(`d${n + 5}`, n, { source: 'decided', outcome: 'pending' }))
  on('state.get', { plugin: 'hcp', key: 'decisions' }, async (_, e, next) => {
    const was = await next(e)

    return was.value?.value === undefined ? ({ value: { value: kept, version: was.value?.version ?? 0 } } as never) : was
  })
  await $.session.start(START)
  expect([idIn(await $.tool.call(decided('one'))), idIn(await $.tool.call(decided('two')))]).toEqual(['d205', 'd206'])
})

test('a resumed session counts from c1 again, and both of its first cards are kept', () => {
  const [first, again] = [made('c1', 100), made('c1', 9000)]
  expect([...decisionsIn([line(100, first), line(9000, again)]).values()]).toEqual([first, again])
  // Written again when answered: the newest row counts, whichever file it is read from first.
  const pending = made('c2', 200, { outcome: 'pending' })
  const answered = made('c2', 200, { outcome: 'overrode' })
  expect([...decisionsIn([line(260, answered), line(210, pending), '{"type":"decision","torn']).values()]).toEqual([answered])
})

test('the session starts from both, answered in whichever file came last', async ($, on) => {
  engine(on, KEYED)
  const files = ledger(on)
  listed(on, files)
  jevBy(on, () => 0.5)
  const shadow = { 'hcp-surface': { verdict: 'ask', reason: '' } }
  const pending = made('c1', 9000, { shadow, outcome: 'pending' })
  files.set(`${HCP}/ledger/2026-10-21-aaaaaa.jsonl`, `${line(9900, { ...pending, outcome: 'overrode' })}\n`)
  files.set(`${HCP}/ledger/2026-10-21-bbbbbb.jsonl`, `${line(100, made('c1', 100, { shadow }))}\n${line(9000, pending)}\n`)
  await $.session.start(START)
  const report = (await $.command.run({ command: 'hcp', args: 'shadow', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(report).toContain('2 decisions recorded (0 this session)')
  expect(report).toContain('Right on 1/2') // it asked both times; the person kept one and overrode the other
})

test('areas filed under the old keys still count where they name one decision', () => {
  const all = [made('c1', 100), made('c1', 9000), made('c2', 200)]
  expect(byRecordKey({ 's:c1': 'design/look', 's:c2': 'plan/scope', 's:c9': 'plan/next', 's:c1:9000': 'land/merge' }, all)).toEqual({
    's:c2:200': 'plan/scope',
    's:c1:9000': 'land/merge',
  })
})

test('an answer disowned under its old key stays disowned', () => {
  const past = [made('c1', 100, { picked: 'a' }), made('d1', 300, { source: 'decided', outcome: 'disagreed', settled: { key: 's:c1' } })]
  expect(answersLike({ title: 'c1 at 100', kind: 'k' }, [past[0]!], 'hcp').map(a => a.key)).toEqual(['s:c1:100'])
  expect(answersLike({ title: 'c1 at 100', kind: 'k' }, past, 'hcp').filter(a => a.key.startsWith('s:c1'))).toEqual([])
})

test('days are counted, not files, and a day reads its old single file first', () => {
  const names = ['2026-12-31-b.jsonl', '2026-12-31.jsonl', '2026-12-31-a.jsonl', '2026-12-30.jsonl', '2026-12-29.jsonl', 'notes.txt']
  expect(filesOf(names, 2)[0]).toBe('2026-12-30.jsonl')
  expect(filesOf(names, 2).length).toBe(4)
  expect(filesOf(names).length).toBe(5)
  expect(filesOf(['backfill.jsonl', '2026-01-01.jsonl'], 2)).toEqual(['2026-01-01.jsonl', 'backfill.jsonl'])
})

test("hcp writes only files of its own, so another session's rows are never undone", async ($, on) => {
  engine(on, KEYED)
  const files = ledger(on)
  listed(on, files)
  jevBy(on, () => 0.5)
  // The test clock's today: a file from before each hcp had its own, and one another session is writing.
  const shared = [`${HCP}/ledger/2026-10-22.jsonl`, `${HCP}/ledger/2026-10-22-other1.jsonl`]
  for (const path of shared) files.set(path, `${line(1, made('c7', 1, { session: path }))}\n`)
  const before = shared.map(path => files.get(path))
  await $.session.start(START)
  await $.tool.call(decided('one'))
  await $.tool.call(decided('two'))
  await settle()
  expect(shared.map(path => files.get(path))).toEqual(before)
  const own = [...files.keys()].filter(path => path.includes('/ledger/') && !shared.includes(path))
  expect(own.length).toBe(1)
  expect(own[0]).toMatch(/\/2026-10-22-[0-9a-z]{6}\.jsonl$/)
  expect(rowsOf(files).filter(r => r.type === 'decision').length).toBe(4)
})

test("a tree of areas that won't parse is said, and never written over", async ($, on) => {
  const { toasts } = engine(on, KEYED)
  const files = ledger(on)
  listed(on, files)
  jevBy(on, () => 0.5)
  const path = `${HCP}/areas-local.json`
  const run = async (args: string) => (await $.command.run({ command: 'hcp', args, origin: { kind: 'composer' } } as never)).text ?? ''
  for (const torn of ['{"added":[{"family":"plan","leaf":"recover","what":"mine","at":1}],', '{"added":{}}']) {
    files.set(path, torn)
    await $.session.start(START)
    expect(toasts[toasts.length - 1]).toContain('areas-local.json is malformed')
    expect(await run('areas')).toContain('areas-local.json is malformed')
    expect(await run('areas look')).toContain('areas-local.json is malformed')
    await $.tool.call(decided('one'))
    await settle()
    expect(files.get(path)).toBe(torn)
  }
})
