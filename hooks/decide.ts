// Decisions as evidence: every choice Claude asks about or records becomes a
// decision record; the surface pipeline (and any challenger Claude wrote)
// runs on it in shadow; the person's answer resolves it and lands as
// feedback. Claude can also write pipelines of its own: internal ones
// challenge how hcp surfaces decisions, external ones serve the task at hand.

import type { EngineInterface } from 'claude-code'

import type { HcpDecision } from '../types'
import type { InterruptNote } from './reach'
import { appendJsonl, appendLedger, decidePort, generatePort, readTrace, ROUTES, scoresPort, tracerFor } from './ports'
import type { Frame, Judge, Judged, Route } from './ports'
import { agreedArea, areaOptions, areaQuestion, areasVersion, familyOf, isPoorFit, readingOf } from './areas'
import { canRead, readPort } from './grow'
import {
  AREAS_ID,
  AREAS_SPEC,
  SURFACE_SPEC,
  areaOf,
  areasFrame,
  compileSpec,
  hcpRegistry,
  isFact,
  isResolved,
  surfaceFrame,
  surfaceTags,
  surfacedRight,
  traceOf,
  withFloor,
} from './surface'
import { describeRegistry, renderPipelineSvg, runPipeline, submitFeedback } from './vendor/dp.js'
import type { JevQuestion, Pipeline, PipelinePorts, RunRecord } from './vendor/dp.js'

type Engine = EngineInterface

/** A pipeline Claude wrote, as saved: the spec, and the wording and routes its nodes name. */
export type SavedPipeline = {
  scope: 'internal' | 'external'
  spec: Record<string, unknown> & { id: string }
  /** Question sets by name, for its decide nodes. */
  questions: Record<string, Record<string, JevQuestion>>
  /** Routes by name, for its generate nodes: haiku or sonnet only. */
  routes: Record<string, Route>
  createdAt: number
}

type Loaded = SavedPipeline & { pipeline: Pipeline }

/** Decisions from earlier sessions, newest state per id; this session's live in $.state. */
let history: HcpDecision[] = []
let sessionDecisions: () => readonly HcpDecision[] = () => []
let recentInterrupts: () => readonly InterruptNote[] = () => []
/** Every past decision as it was last filed: ~/.claude/hcp/areas.json, by `session:id`. */
let filed: Record<string, string> = {}
const withArea = (d: HcpDecision): HcpDecision => {
  const area = filed[`${d.session}:${d.id}`]

  return area === undefined || d.area === area ? d : { ...d, area }
}

/** Decisions filed again under a changed tree: every record by area reads this from here on. */
export function useFiled(areas: Record<string, string>) {
  filed = areas
  history = history.map(({ area: _, ...d }) => withArea(d))
}

const registry = hcpRegistry(() => [...history, ...sessionDecisions().map(withArea)])
const champion = compileSpec(SURFACE_SPEC, registry).pipeline!
/** hcp's own challenger: the record kept by area (hooks/areas.ts). */
const byArea = compileSpec(AREAS_SPEC, registry).pipeline!
const saved = new Map<string, Loaded>()

/** Where the surface frame reads the project's recent interrupts from. */
export function bindInterrupts(read: () => readonly InterruptNote[]) {
  recentInterrupts = read
}

/** How the module reads this session's decisions without importing the atom. */
export function bindSession(read: () => readonly HcpDecision[]) {
  sessionDecisions = read
}

async function dirOf($: Engine, sub: string) {
  return `${(await $.env.get('HOME')) ?? ''}/.claude/hcp/${sub}`
}

/** Rows written before `picked` existed called an answer to a card with no recommendation an override. */
export const relabelled = (d: HcpDecision): HcpDecision =>
  d.source === 'ask' && d.choice === undefined && d.outcome === 'overrode' ? { ...d, outcome: 'picked' } : d

/** The decision rows of some of the ledger's files, the newest state of each, by `session:id`. */
async function readDecisions($: Engine, pick: (files: string[]) => string[]): Promise<Map<string, HcpDecision>> {
  const byId = new Map<string, HcpDecision>()
  try {
    const dir = await dirOf($, 'ledger')
    const files = (await $.fs.list(dir)).map(f => f.name).filter(n => n.endsWith('.jsonl')).sort()
    for (const name of pick(files)) {
      for (const line of (await $.fs.read(`${dir}/${name}`)).split('\n')) {
        if (!line.includes('"type":"decision"')) continue
        try {
          const row = JSON.parse(line) as { decision?: HcpDecision }
          if (row.decision?.id) byId.set(`${row.decision.session}:${row.decision.id}`, relabelled(row.decision))
        } catch {
          // A torn line is skipped.
        }
      }
    }
  } catch {
    // No ledger yet.
  }

  return byId
}

/** Every decision the ledger holds, however old, and this session's: a rare kind of choice takes months to show. */
export async function everyDecision($: Engine): Promise<HcpDecision[]> {
  return latest([...(await readDecisions($, files => files)).values(), ...sessionDecisions()]).map(withArea)
}

/** The ledger's last 30 files of decisions, and the pipelines Claude saved. */
export async function loadHistory($: Engine) {
  const byId = await readDecisions($, files => files.slice(-30))
  try {
    filed = JSON.parse(await $.fs.read(await dirOf($, 'areas.json'))) as Record<string, string>
  } catch {
    // Never filed again: decisions count as the challenger filed them.
    filed = {}
  }
  history = [...byId.values()].slice(-1000).map(withArea)
  saved.clear()
  for (const scope of ['internal', 'external'] as const) {
    try {
      const dir = await dirOf($, `pipelines/${scope}`)
      for (const f of await $.fs.list(dir)) {
        if (!f.name.endsWith('.json')) continue
        const file = JSON.parse(await $.fs.read(`${dir}/${f.name}`)) as SavedPipeline
        const compiled = compileSpec(file.spec, registry)
        if (compiled.pipeline) saved.set(file.spec.id, { ...file, pipeline: compiled.pipeline })
      }
    } catch {
      // None saved.
    }
  }
}

/** Every decision hcp remembers, the newest state of each: this session's and the ledger's last 30 days. */
export const pastDecisions = (): HcpDecision[] => latest([...history, ...sessionDecisions().map(withArea)])

/** The decide frame for spec pipelines: the surface set is hcp's own; others are the pipeline's saved wording. */
const specFrame =
  (questions: SavedPipeline['questions']): Frame =>
  request => {
    if (request.questions === 'hcp-surface') {
      const items = ((request.from.precedents as { items?: HcpDecision[] } | undefined)?.items ?? []) as HcpDecision[]

      return surfaceFrame(request.input as HcpDecision, items, recentInterrupts())
    }
    if (request.questions === 'hcp-areas') return areasFrame(request.input as HcpDecision, recentInterrupts())

    return { state: { input: request.input, from: request.from }, questions: questions[request.questions ?? ''] ?? {} }
  }

/** `family` is the trace tag a run's sort goes by: `surface` for the champion and its challengers, `external` for the person's own. */
function specPorts(
  $: Engine,
  judge: Judge,
  judged: Judged,
  file: Pick<SavedPipeline, 'questions' | 'routes' | 'spec'>,
  sink: (r: RunRecord) => void,
  family: 'surface' | 'external',
): PipelinePorts {
  const routes = { ...ROUTES, ...file.routes }
  const generate = generatePort($, routes)

  return {
    ...tracerFor($, [family, file.spec.id]),
    decide: decidePort($, judge, judged, specFrame(file.questions)),
    generate,
    records: sink,
    store: request => appendJsonl($, `facts/${file.spec.id}.jsonl`, { pipeline: file.spec.id, ...request }),
    clock: () => Date.now(),
  }
}

/**
 * Where a decision is filed: the area its own run and a second reading agree
 * on, or a poor fit, which counts in no record and joins the pile hooks/grow.ts
 * looks through. With no second reading, the first one stands.
 */
async function fitOf($: Engine, d: HcpDecision, record: RunRecord | undefined, judge: Judge, second?: 'jev' | 'gemini'): Promise<{ area?: string; poor?: true; tree: string }> {
  const tree = areasVersion()
  const first = readingOf(record?.nodes.find(n => n.id === 'judge')?.distributions?.area)
  if (first === undefined || !canRead(judge)) return { tree }
  const again = await readPort($, judge, second)(1, { title: d.title, ...(d.choice !== undefined ? { choice: d.choice } : {}), alternatives: d.alternatives }, { area: areaQuestion() })
  const other = readingOf(again.area, areaOptions()) ?? first
  if (isPoorFit(first, other)) return { tree, poor: true }

  return { tree, area: agreedArea(first, other)! }
}

/** The champion and every internal challenger, each on the same decision; nothing they say changes behaviour. */
export async function shadow($: Engine, decision: HcpDecision, judge: Judge, second?: 'jev' | 'gemini'): Promise<HcpDecision['shadow']> {
  const arms: [string, Pipeline, SavedPipeline['questions']][] = [
    ['hcp-surface', champion, {}],
    [AREAS_ID, byArea, {}],
    ...[...saved.values()].filter(s => s.scope === 'internal').map(s => [s.spec.id, s.pipeline, s.questions] as [string, Pipeline, SavedPipeline['questions']]),
  ]
  const out: NonNullable<HcpDecision['shadow']> = {}
  for (const [id, pipeline, questions] of arms) {
    const judged: Judged = { by: 'rules', problems: [] }
    let record: RunRecord | undefined
    try {
      const ports = specPorts($, judge, judged, { questions, routes: {}, spec: { id } }, r => void (record = r), 'surface')
      // What happened (asked or decided alone, the reach), beside the route tag that says what this pipeline would do.
      const ran = await runPipeline(pipeline, decision, ports, { tags: [...surfaceTags(decision), ...(id === AREAS_ID ? [`areas:${areasVersion()}`] : [])] })
      const verdict = ran.output as { verdict?: string; reason?: string; evidence?: { area?: string } }
      const fit = id === AREAS_ID ? await fitOf($, decision, record, judge, second) : {}
      // No tracer, no run id: the run key names the run for its feedback. The floor has the last word.
      out[id] = withFloor(decision, { verdict: verdict.verdict ?? ran.route, reason: verdict.reason ?? '', runId: ran.runId ?? ran.runKey, ...fit })
      void appendLedger($, { type: 'shadow', decisionId: decision.id, session: decision.session, pipeline: id, ...out[id], judgedBy: judged.by, record })
    } catch (error) {
      void appendLedger($, { type: 'shadow-failed', decisionId: decision.id, pipeline: id, error: String((error as Error).message).slice(0, 200) })
    }
  }

  return out
}

/** The person's answer, as evidence: the record is kept, and each shadow run learns whether it surfaced right. */
export async function resolved($: Engine, decision: HcpDecision) {
  void appendLedger($, { type: 'decision', decision })
  if (isFact(decision)) return
  for (const [id, s] of Object.entries(decision.shadow ?? {})) {
    const right = surfacedRight(s.verdict, decision.outcome)
    if (right === undefined || !s.runId) continue
    const pipeline = id === 'hcp-surface' ? champion : id === AREAS_ID ? byArea : saved.get(id)?.pipeline
    if (!pipeline) continue
    void submitFeedback(
      pipeline,
      { runId: s.runId, edgeId: 'surface-outcome', value: right ? 1 : 0, label: decision.outcome, sourceId: 'person' },
      { scores: scoresPort($, { decisionId: decision.id, pipeline: id }) },
    ).catch(() => undefined)
  }
}

/** How each surface pipeline would have done against what the person really did, and how much attention the answers carried. */
export function shadowReport(decisions: readonly HcpDecision[]): string {
  const all = latest([...history, ...decisions.map(withArea)])
  const ids = new Set(all.flatMap(d => Object.keys(d.shadow ?? {})))
  if (ids.size === 0) return 'No decisions recorded yet: give mcp__hcp__ask a `kind`, or record choices with mcp__hcp__decided.'
  const lines = [`${all.length} decisions recorded (${decisions.length} this session).`]
  for (const id of ids) {
    // A changed tree starts its score again.
    const runs = all.filter(d => d.shadow?.[id] && (id !== AREAS_ID || d.shadow[id].tree === areasVersion()))
    const counts = { ask: 0, tell: 0, log: 0 } as Record<string, number>
    let right = 0
    let judged = 0
    let cardsSaved = 0
    let wrongSilence = 0
    let floored = 0
    for (const d of runs) {
      const s = d.shadow![id]!
      counts[s.verdict] = (counts[s.verdict] ?? 0) + 1
      if (s.wanted) floored++
      const ok = isFact(d) ? undefined : surfacedRight(s.verdict, d.outcome)
      if (ok === undefined) continue
      judged++
      if (ok) right++
      if (s.verdict !== 'ask' && d.source === 'ask' && ok) cardsSaved++
      if (s.verdict !== 'ask' && !ok) wrongSilence++
    }
    lines.push(
      `${id === 'hcp-surface' ? 'champion' : 'challenger'} ${id}: would ask ${counts.ask ?? 0}, tell ${counts.tell ?? 0}, log ${counts.log ?? 0}.` +
        (floored > 0 ? ` The floor turned ${floored} back to ask.` : '') +
        (judged > 0
          ? ` Right on ${right}/${judged} the person resolved; ${cardsSaved} cards it would have saved, ${wrongSilence} times it would have skipped asking when the person wanted a say.`
          : ' None resolved yet.'),
    )
  }
  lines.push(...areaReport(all), ...attentionReport(all))

  return lines.join('\n')
}

/** The person's record by area: how often Claude's call was kept in each family, and in its leaves. */
export function areaReport(all: readonly HcpDecision[]): string[] {
  const scored = all.filter(d => areaOf(d) !== undefined && isResolved(d) && !isFact(d))
  if (scored.length === 0) return []
  const kept = (list: readonly HcpDecision[]) => `${list.filter(d => d.outcome === 'took' || d.outcome === 'agreed').length}/${list.length}`
  const groups = (list: readonly HcpDecision[], key: (d: HcpDecision) => string) => {
    const by = new Map<string, HcpDecision[]>()
    for (const d of list) by.set(key(d), [...(by.get(key(d)) ?? []), d])

    return [...by].sort((a, b) => b[1].length - a[1].length)
  }

  return [
    `By area (Claude's call kept, of ${scored.length} answered):`,
    ...groups(scored, d => familyOf(areaOf(d)!)).map(([family, list]) => {
      const leaves = groups(list, d => areaOf(d)!.split('/')[1] ?? 'unsure').map(([leaf, of]) => `${leaf} ${kept(of)}`)

      return `- ${family}: ${kept(list)} (${leaves.join(', ')})`
    }),
  ]
}

const clipJson = (value: unknown, max: number) => {
  const text = typeof value === 'string' ? value : (JSON.stringify(value) ?? '')

  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

/** A past run by its id, from the ledger: what is left when Langfuse has dropped the trace. */
async function ledgerRun($: Engine, runId: string): Promise<string | undefined> {
  const dir = await dirOf($, 'ledger')
  const files = (await $.fs.list(dir).catch(() => [])).map(f => f.name).filter(n => n.endsWith('.jsonl')).sort().reverse()
  for (const name of files) {
    for (const line of (await $.fs.read(`${dir}/${name}`)).split('\n')) {
      if (!line.includes(runId) || line.includes('"type":"decision"') || line.includes('"type":"score"')) continue
      try {
        const row = JSON.parse(line) as { runId?: string; pipeline?: string; verdict?: string; reason?: string; record?: RunRecord }
        if (row.runId !== runId) continue
        const nodes = (row.record?.nodes ?? []).filter(n => !n.skipped).map(n => `  ${n.id}${n.branch ? ` → ${n.branch}` : ''}${n.distributions ? ` ${clipJson(n.distributions, 400)}` : ''}`)

        return [`${row.pipeline} → ${row.verdict} (${row.reason}), from the ledger: Langfuse no longer has it, or isn't set up.`, ...nodes].join('\n')
      } catch {
        // A torn line is skipped.
      }
    }
  }

  return undefined
}

/** A decision's trace, by its id (`c3`, `d2`: this session's first) or by a run id from another trace's `like` list. */
async function traceText($: Engine, name: string): Promise<string> {
  const decision = [...sessionDecisions()].reverse().find(d => d.id === name) ?? [...history].reverse().find(d => d.id === name)
  const runId = decision ? traceOf(decision) : name
  if (runId === undefined) return `${name} has no trace: Langfuse wasn't set up when it was made. Its record is in ~/.claude/hcp/ledger.`
  const trace = await readTrace($, runId)
  if (trace) {
    return [trace.url, ...trace.nodes.filter(n => !n.name.startsWith('pipeline:')).map(n => `  ${n.name}: ${clipJson(n.output, 600)}`)].join('\n')
  }

  return (await ledgerRun($, runId)) ?? `No run ${name} in Langfuse or the ledger.`
}

/** The newest record of each decision: a Fine turned Disagree is written twice. */
function latest(list: readonly HcpDecision[]): HcpDecision[] {
  const byId = new Map<string, HcpDecision>()
  for (const d of list) byId.set(`${d.session}:${d.id}`, d)

  return [...byId.values()]
}

/** An answer this fast is unlikely to be a read: a possible rubber stamp. */
export const FAST_MS = 3000

const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b)

  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!
}

const pct = (part: number, whole: number) => `${Math.round((part / Math.max(1, whole)) * 100)}%`

/**
 * Whether answers carry judgment: per kind, how fast they came, how often a
 * Fine was later reversed, and whether the person matches Claude as often when
 * the recommendation is hidden as when it is preselected.
 */
export function attentionReport(all: readonly HcpDecision[]): string[] {
  const answered = all.filter(d => d.answeredMs !== undefined)
  if (answered.length === 0) return []
  const lines = ['Attention (are answers judgments or rubber stamps?):']
  const kinds = [...new Set(answered.map(d => d.kind))]
  for (const kind of kinds) {
    const rows = answered.filter(d => d.kind === kind)
    const ms = rows.map(d => d.answeredMs!)
    const fast = ms.filter(m => m < FAST_MS).length
    // Kept, of the answers where Claude had made a call to keep.
    const scored = rows.filter(isResolved)
    const kept = scored.filter(d => d.outcome === 'took' || d.outcome === 'agreed').length
    const escaped = rows.filter(d => d.reversedFrom).length
    const flag = scored.length >= 5 && fast / rows.length >= 0.8 && kept / scored.length >= 0.9 ? ' ⚠ looks like rubber-stamping' : ''
    lines.push(
      `- ${kind}: ${rows.length} answered, median ${(median(ms) / 1000).toFixed(1)}s, ${pct(fast, rows.length)} under ${FAST_MS / 1000}s, ` +
        (scored.length > 0 ? `${pct(kept, scored.length)} kept Claude's call` : 'none with a recommendation') +
        (escaped > 0 ? `, ${escaped} Fine later reversed` : '') +
        flag,
    )
  }
  const asks = answered.filter(d => d.source === 'ask' && d.choice !== undefined)
  const shown = asks.filter(d => !d.blind)
  const blind = asks.filter(d => d.blind === 'probe')
  if (blind.length > 0) {
    const took = (xs: HcpDecision[]) => xs.filter(d => d.outcome === 'took').length
    lines.push(
      `Default effect: matched Claude ${pct(took(shown), shown.length)} with the recommendation preselected (${shown.length}), ${pct(took(blind), blind.length)} with it hidden (${blind.length} probes).`,
    )
  }
  const escaped = all.filter(d => d.reversedFrom).length
  const fine = all.filter(d => d.outcome === 'agreed' || d.reversedFrom).length
  if (fine > 0) lines.push(`Escaped: ${escaped} of ${fine} Fines were later reversed.`)
  const unrecommended = all.filter(d => d.outcome === 'picked').length
  if (unrecommended > 0) lines.push(`No recommendation: ${unrecommended} cards were answered with nothing recommended, so they score no pipeline.`)
  const unanswered = all.filter(d => d.source === 'decided' && d.outcome === 'pending').length
  if (unanswered > 0) lines.push(`Unanswered: ${unanswered} choices Claude made alone were never marked Fine or Disagree.`)

  return lines
}

const PIPELINE_GUIDE = `Write a decision pipeline as a JSON spec: models estimate, code decides, a person corrects it later.
Contract: one \`fact\` and \`result\`; at least one code node with role "gate" (branches + thresholds + rules in JSONata, the last rule with no \`when\`); an edge out of the gate for every branch; at least one \`feedback\` edge landing on an earlier node (form "score" with a score config); \`eval\` { dataset, gateMetric: "score_positive" }; an acyclic graph.
Nodes: read (call a registry primitive), decide (\`questions\`: a set name you supply in \`questions\`, each yes/no as { "type": "noul", "instructions": "... \`input.x\` ..." }: atomic facts, point at state paths with backticks; the state Jev sees is { input, from: upstream outputs }), generate (\`route\`: a route you supply in \`routes\` { model: "haiku"|"sonnet", version, system, maxTokens }), code (transform/derive/validate with \`expr\` in JSONata, or gate with \`rules\`), store (writes to ~/.claude/hcp/facts/<id>.jsonl).
Inputs and outputs name the schema "json". Count, compare and do arithmetic in code, never in a question.
Tags make runs findable in Langfuse: top-level \`tags\` are templates over the input (["reach:{reach}"]; one whose field is missing is dropped), and a gate rule may carry \`tags\` (["why:thin-precedent"]), earned when that rule decides. Short key:value slugs with few distinct values, never ids or free text.
scope "internal": a challenger to how hcp surfaces decisions (input: a decision { kind, title, choice, alternatives, reversible, reach, repo, session }; branches must be ask, tell, log, and each branch's derive node returns { verdict, reason }). It only ever runs in shadow beside the champion until a trial supports it. A fixed floor sits under every surface pipeline: a decision marked reversible: false or reach shared/notifies is asked whatever the pipeline says, so don't spend nodes on that.
scope "external": a pipeline for the person's task; run it with action "run".`

/** The `mcp__hcp__pipeline` tool: describe, define, run, list, trace. */
export async function pipelineTool($: Engine, input: Record<string, unknown>, judge: Judge): Promise<string> {
  const action = input.action
  if (action === 'describe') {
    return [
      PIPELINE_GUIDE,
      `Registry: ${JSON.stringify(describeRegistry(registry))}`,
      `The champion surface pipeline, as an example: ${JSON.stringify(SURFACE_SPEC)}`,
    ].join('\n\n')
  }
  if (action === 'list') {
    const rows = [...saved.values()].map(s => `- ${s.spec.id} (${s.scope}), ${Object.keys(s.spec.nodes as object).length} nodes`)

    return rows.length > 0 ? rows.join('\n') : 'No pipelines saved yet. The champion hcp-surface and hcp-surface-areas always run in shadow.'
  }
  if (action === 'trace') return traceText($, String(input.name ?? ''))
  if (action === 'define') {
    const scope = input.scope === 'internal' ? 'internal' : 'external'
    const spec = input.spec as SavedPipeline['spec'] | undefined
    if (!spec || typeof spec.id !== 'string') return 'define needs `spec` with an `id`.'
    if (spec.id === 'hcp-surface') return 'hcp-surface is the champion: give a challenger its own id.'
    if (spec.id === AREAS_ID) return `${AREAS_ID} is hcp's own challenger: give yours its own id.`
    const routes = (input.routes ?? {}) as Record<string, Route>
    const bad = Object.entries(routes).filter(([, r]) => r.model !== 'haiku' && r.model !== 'sonnet')
    if (bad.length > 0) return `Routes may use haiku or sonnet only: ${bad.map(([k]) => k).join(', ')}.`
    const compiled = compileSpec(spec, registry)
    if (!compiled.pipeline) return `Not saved; fix every problem and define again:\n- ${compiled.problems.join('\n- ')}`
    const file: SavedPipeline = {
      scope,
      spec,
      questions: (input.questions ?? {}) as SavedPipeline['questions'],
      routes,
      createdAt: await $.clock.now(),
    }
    const dir = await dirOf($, `pipelines/${scope}`)
    await $.fs.write(`${dir}/${spec.id}.json`, JSON.stringify(file, null, 2))
    const svg = `${dir}/${spec.id}.svg`
    await $.fs.write(svg, renderPipelineSvg(compiled.pipeline.toJSON(), { title: spec.id, standalone: true }))
    saved.set(spec.id, { ...file, pipeline: compiled.pipeline })
    void appendLedger($, { type: 'pipeline-defined', pipeline: spec.id, scope })

    return scope === 'internal'
      ? `Saved challenger ${spec.id}; it now runs in shadow beside hcp-surface on every decision, and /hcp shadow compares them. Diagram: ${svg}`
      : `Saved ${spec.id}. Run it with action "run". Diagram: ${svg}`
  }
  if (action === 'run') {
    const name = String(input.name ?? '')
    const found = saved.get(name)
    if (!found) return `No saved pipeline "${name}". Saved: ${[...saved.keys()].join(', ') || 'none'}.`
    const judged: Judged = { by: 'rules', problems: [] }
    let record: RunRecord | undefined
    const ran = await runPipeline(found.pipeline, input.input ?? {}, specPorts($, judge, judged, found, r => void (record = r), 'external'))
    void appendLedger($, { type: 'pipeline-run', pipeline: name, route: ran.route, judgedBy: judged.by, record })
    const nodes = (record?.nodes ?? [])
      .filter(n => !n.skipped)
      .map(n => {
        const p = n.distributions ? ` p=${JSON.stringify(Object.fromEntries(Object.entries(n.distributions).map(([k, v]) => [k, v[0]])))}` : ''
        const b = n.branch ? ` → ${n.branch}${n.branch_reason ? ` (${n.branch_reason})` : ''}` : ''

        return `  ${n.id}${p}${b}`
      })

    return [`${name} → ${ran.route}, judged by ${judged.by}, $${(record?.cost_usd ?? 0).toFixed(6)}`, ...nodes, `Output: ${JSON.stringify(ran.output)}`].join('\n')
  }

  return 'action must be describe, define, run, list or trace.'
}
