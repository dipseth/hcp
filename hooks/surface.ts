// The surface pipeline: whether a decision Claude makes should be asked
// (a card before acting), told (acted on, with a card to override), or only
// logged. It runs in shadow: it records what it would do beside what really
// happened, and changes nothing until a trial says it should.
//
// It is a JSON spec, not code, so Claude can write challengers to it (and
// pipelines for the person's own tasks) against the same registry.

import { compilePipelineSpec, defineRegistry, hashToUnit, jsonataEngine, z } from './vendor/dp.js'
import type { CompileResult, Distributions, SpecRegistry } from './vendor/dp.js'

import type { HcpDecision } from '../types'
import { FACTS, PLACE_THRESHOLDS, areaQuestion, familyOf, placeOf } from './areas'
import type { InterruptNote } from './reach'

// An ask that recommended nothing and got a pick (`picked`) is in neither set:
// there was no call of Claude's to keep or override, so it is no precedent and scores no pipeline.
/** The outcomes that say the person wanted a say: asking was right. */
const NEEDED = new Set<HcpDecision['outcome']>(['overrode', 'no-pick', 'disagreed'])
/** The outcomes that say Claude's choice stood: telling would have done. */
const STOOD = new Set<HcpDecision['outcome']>(['took', 'agreed'])

export const isResolved = (d: HcpDecision) => NEEDED.has(d.outcome) || STOOD.has(d.outcome)

/** Did the shadow verdict match what the person did? Undefined until they did something telling. */
export function surfacedRight(verdict: string | undefined, outcome: HcpDecision['outcome']): boolean | undefined {
  if (verdict === undefined || !(NEEDED.has(outcome) || STOOD.has(outcome))) return undefined

  return verdict === 'ask' ? NEEDED.has(outcome) : STOOD.has(outcome)
}

/** A precedent as Jev reads it: what was decided, never how the person answered. */
const brief = (d: HcpDecision) => ({ kind: d.kind, title: d.title, choice: d.choice, alternatives: d.alternatives })

export const MAX_PRECEDENTS = 10

/**
 * The past decisions most like this one, resolved only: the same kind first,
 * then the same repo, then this session, newest first. Code picks the few;
 * Jev says which of them really are the same kind of choice.
 */
export function similarPrecedents(decision: HcpDecision, pool: readonly HcpDecision[]): HcpDecision[] {
  const score = (d: HcpDecision) =>
    (d.kind === decision.kind ? 4 : 0) + (d.repo !== undefined && d.repo === decision.repo ? 2 : 0) + (d.session === decision.session ? 1 : 0)

  return pool
    // Card ids restart each session: a decision is its id within its session.
    .filter(d => !(d.id === decision.id && d.session === decision.session) && isResolved(d))
    .sort((a, b) => score(b) - score(a) || b.at - a.at)
    .slice(0, MAX_PRECEDENTS)
}

/**
 * One state, many atomic questions: one per precedent, three about the
 * decision itself, and, when the person stopped or redirected Claude lately,
 * one that reconciles the decision with what they said then.
 */
export function surfaceFrame(decision: HcpDecision, precedents: readonly HcpDecision[], interrupts: readonly InterruptNote[] = []) {
  const questions: Record<string, { type: 'noul'; instructions: string }> = {
    reversible: { type: 'noul', instructions: 'Can the choice in `decision` be undone easily later?' },
    others: {
      type: 'noul',
      instructions: 'Does the choice in `decision` affect people other than the user, such as teammates, customers or a public audience?',
    },
    close: {
      type: 'noul',
      instructions: 'Are the options in `decision` close enough that a careful person could reasonably pick any of them?',
    },
  }
  if (interrupts.length > 0) {
    questions.contested = {
      type: 'noul',
      instructions:
        'The notes in `interrupts` are times the person stopped Claude, or wrote to it mid-run, and what they said. Do they suggest the person would want a say on `decision` before Claude acts on it?',
    }
  }
  precedents.forEach((_, at) => {
    questions[`same_kind_${at}`] = {
      type: 'noul',
      instructions: `Is \`decision\` the same kind of choice, about the same sort of thing, as \`precedents[${at}]\`?`,
    }
  })

  return { state: { decision: brief(decision), precedents: precedents.map(brief), ...(interrupts.length > 0 ? { interrupts } : {}) }, questions }
}

export type Evidence = {
  /** Precedents Jev judged the same kind of choice. */
  n: number
  /** The person's record on them, weighted: (stood + 1) / (stood + needed + 2). For display. */
  rate: number
  /**
   * A cautious reading of that record: the 5% lower bound of its Beta posterior.
   * Few precedents give a low bound even when every one stood, so a kind earns
   * tell or log only with enough evidence.
   */
  lower: number
  /** The newest matched precedent went against Claude: ask again at once. */
  lastNo: boolean
  reversible: number
  others: number
  close: number
  /** How strongly recent redirects suggest the person wants a say: context, not a record of Claude being wrong. 0 with none. */
  contested: number
  /** A fixed share of decisions is asked whatever the record says, so the record keeps learning. */
  explore: boolean
  matched: string[]
}

/**
 * How much one answer counts. Trust falls faster than it rises: a Disagree
 * outweighs three Fines, an override two. Unanswered and dismissed cards never
 * get here (see similarPrecedents): silence is missing data, not agreement.
 */
export const OUTCOME_WEIGHT: Partial<Record<HcpDecision['outcome'], number>> = {
  took: 1,
  agreed: 1,
  'no-pick': 1,
  overrode: 2,
  disagreed: 3,
}

/** The lower 5% bound of Beta(a, b), by its normal approximation: enough to gate on. */
export function betaLower(a: number, b: number): number {
  const n = a + b
  const mean = a / n
  const sd = Math.sqrt((a * b) / (n * n * (n + 1)))

  return Math.max(0, Math.round((mean - 1.645 * sd) * 1000) / 1000)
}

/** Counting and weighting is code: Jev only said which precedents match. */
export function evidenceOf(decision: HcpDecision, items: readonly HcpDecision[], p: Distributions, t: Record<string, number>): Evidence {
  const matched = items.filter((_, at) => (p[`same_kind_${at}`]?.[0] ?? 0) >= t.match!)
  let stood = 0
  let needed = 0
  for (const d of matched) {
    // This session's answers count double: the person's view today.
    const w = (d.session === decision.session ? 2 : 1) * (OUTCOME_WEIGHT[d.outcome] ?? 0)
    if (STOOD.has(d.outcome)) stood += w
    else if (NEEDED.has(d.outcome)) needed += w
  }
  const newest = [...matched].sort((a, b) => b.at - a.at)[0]

  return {
    n: matched.length,
    rate: Math.round(((stood + 1) / (stood + needed + 2)) * 1000) / 1000,
    lower: betaLower(stood + 1, needed + 1),
    lastNo: newest !== undefined && NEEDED.has(newest.outcome) && newest.outcome !== 'no-pick',
    // No judge answered: assume the worst, so the decision is asked.
    reversible: p.reversible?.[0] ?? 0,
    others: p.others?.[0] ?? 1,
    close: p.close?.[0] ?? 0,
    contested: p.contested?.[0] ?? 0,
    explore: hashToUnit(`${decision.session}:${decision.id}:explore`) < t.explore!,
    matched: matched.map(d => d.id),
  }
}

export const AREAS_ID = 'hcp-surface-areas'

/** A decision's area: as it was last filed again (~/.claude/hcp/areas.json), else as the challenger filed it when it was made. */
export const areaOf = (d: Pick<HcpDecision, 'area' | 'shadow'>): string | undefined => d.area ?? d.shadow?.[AREAS_ID]?.area

/** Whether it asked the person for a fact: no call of Claude's to keep or override, so it scores no pipeline. */
export const isFact = (d: Pick<HcpDecision, 'area' | 'shadow'>) => familyOf(areaOf(d) ?? '') === FACTS

/** The Langfuse trace of a decision's own run, when it had one: a run key (no tracer) is not a trace. */
export const traceOf = (d: Pick<HcpDecision, 'shadow'>): string | undefined =>
  [d.shadow?.[AREAS_ID]?.runId, d.shadow?.['hcp-surface']?.runId].find(id => id !== undefined && /^[0-9a-f]{32}$/.test(id))

/** The areas judge reads what is being decided, not Claude's `kind`, so its filing can't lean on the slug. */
export function areasFrame(decision: HcpDecision, interrupts: readonly InterruptNote[] = []) {
  const { title, choice, alternatives } = decision

  return {
    state: { decision: { title, choice, alternatives }, ...(interrupts.length > 0 ? { interrupts } : {}) },
    questions: { area: areaQuestion(), ...surfaceFrame(decision, [], interrupts).questions },
  }
}

export type AreaEvidence = Omit<Evidence, 'matched'> & {
  /** `family/leaf`, or the family alone; absent when the judge couldn't place it. */
  area?: string
  family: string
  /** The person's answers in the same leaf, unweighted: they can speak against the family's record, never for it. */
  nearN: number
  nearRate: number
  /** The newest answers it leans on, each with the trace of the run that made it. */
  like: { id: string; area: string; outcome: string; trace?: string }[]
}

const MAX_LIKE = 5

/** The person's record in the decision's family, and in its leaf. Every past answer there counts: the judge has already said what it is about. */
export function areaEvidence(decision: HcpDecision, pool: readonly HcpDecision[], p: Distributions, t: Record<string, number>): AreaEvidence {
  const area = placeOf(p.area, t)
  const family = area === undefined ? 'none' : familyOf(area)
  const key = (d: HcpDecision) => `${d.session}:${d.id}`
  // A resumed session's decisions are in the ledger and live: one of each.
  const past = [...new Map(pool.map(d => [key(d), d])).values()]
    .filter(d => key(d) !== key(decision) && isResolved(d) && familyOf(areaOf(d) ?? '') === family)
    .sort((a, b) => b.at - a.at)
  const near = area?.includes('/') ? past.filter(d => areaOf(d) === area) : []
  const { n, rate, lower, reversible, others, close, contested, explore } = evidenceOf(decision, past, { ...p, ...Object.fromEntries(past.map((_, at) => [`same_kind_${at}`, [1]])) }, { ...t, match: 1 })
  const newest = near[0] ?? past[0]

  return {
    ...(area !== undefined ? { area } : {}),
    family,
    n,
    rate,
    lower,
    lastNo: newest !== undefined && NEEDED.has(newest.outcome) && newest.outcome !== 'no-pick',
    nearN: near.length,
    nearRate: near.length === 0 ? 1 : Math.round((near.filter(d => STOOD.has(d.outcome)).length / near.length) * 1000) / 1000,
    reversible,
    others,
    close,
    contested,
    explore,
    like: [...near, ...past.filter(d => !near.includes(d))].slice(0, MAX_LIKE).map(d => ({ id: d.id, area: areaOf(d)!, outcome: d.outcome, ...(traceOf(d) ? { trace: traceOf(d)! } : {}) })),
  }
}

/**
 * The floor under every surface pipeline, champion or challenger: a choice
 * Claude marked hard to undo, or one that reaches other people, is always
 * asked. It is code outside the specs, so no learned threshold can lower it.
 */
export function floorOf(decision: Pick<HcpDecision, 'reversible' | 'reach'>): string | undefined {
  if (decision.reach === 'notifies') return 'it notifies people'
  if (decision.reach === 'shared') return 'others can see it'
  if (decision.reversible === false) return 'hard to undo'

  return undefined
}

/**
 * What a surface run is filtered on in Langfuse. The route tag says what the
 * pipeline WOULD do (`route:ask`, `route:tell`, `route:log`); these say what
 * happened: Claude asked the person on a card (`asked-person`) or made the
 * call itself (`decided-alone`), who it reaches, and whether the floor
 * applies. The champion and every challenger get the same ones, so one filter
 * finds a decision across all of them. The kind is not a tag: Claude coins
 * dozens of kinds a month, which would bury these few, and it is already the
 * trace's session (`decision-<kind>`).
 */
export function surfaceTags(decision: Pick<HcpDecision, 'source' | 'reach' | 'reversible'>): string[] {
  return [
    decision.source === 'ask' ? 'asked-person' : 'decided-alone',
    ...(decision.reach ? [`reach:${decision.reach}`] : []),
    ...(floorOf(decision) !== undefined ? ['floor'] : []),
  ]
}

/** A pipeline's verdict with the floor applied: what it wanted is kept beside it. */
export function withFloor<V extends { verdict: string; reason: string }>(decision: HcpDecision, v: V): V & { wanted?: string } {
  const floor = floorOf(decision)
  if (floor === undefined || v.verdict === 'ask') return v

  return { ...v, verdict: 'ask', reason: `floor: ${floor}`, wanted: v.verdict }
}

/** The champion. Thresholds are a starting point: the shadow report is how they earn their values. */
export const SURFACE_SPEC = {
  id: 'hcp-surface',
  fact: 'surface-verdict',
  input: 'hcp.decision',
  output: 'json',
  trigger: ['on-demand'],
  group: 'decision-{kind}',
  result: ['ask', 'tell', 'log'],
  nodes: {
    precedents: { kind: 'read', call: 'hcp.precedents@1', version: '1' },
    judge: { kind: 'decide', questions: 'hcp-surface', version: '2' },
    evidence: {
      kind: 'code',
      role: 'transform',
      call: 'hcp.evidence@1',
      args: { items: 'precedents.items', p: 'judge' },
      thresholds: { match: 0.7, explore: 0.1 },
      version: '4',
    },
    gate: {
      kind: 'code',
      role: 'gate',
      inputs: { e: 'evidence' },
      branches: ['ask', 'tell', 'log'],
      // tell and log read the record's lower bound, not its mean: thin evidence stays asked.
      thresholds: { min_n: 5, others: 0.5, reversible: 0.5, tell: 0.7, log: 0.85, close: 0.5, contested: 0.6 },
      rules: [
        // Each rule's `tags` is why it decided, as a trace tag: left out of the gate's version hash.
        { when: 'e.explore', branch: 'ask', reason: "'exploring: asked to keep the record honest'", tags: ['why:explore'] },
        { when: 'e.n < $t.min_n', branch: 'ask', reason: "'too little precedent: ' & $string(e.n) & ' like it'", tags: ['why:thin-precedent'] },
        { when: 'e.lastNo', branch: 'ask', reason: "'you went another way on the last one like it'", tags: ['why:last-no'] },
        { when: 'e.others >= $t.others', branch: 'ask', reason: "'affects other people'", tags: ['why:affects-others'] },
        { when: 'e.reversible < $t.reversible', branch: 'ask', reason: "'hard to undo'", tags: ['why:hard-to-undo'] },
        {
          when: 'e.contested >= $t.contested',
          branch: 'ask',
          reason: "'what you said when you last redirected Claude suggests you want a say'",
          tags: ['why:contested'],
        },
        {
          when: 'e.lower >= $t.log and e.close < $t.close',
          branch: 'log',
          reason: "'you kept the call on ' & $string(e.n) & ' like it (at least ' & $string($round(e.lower * 100)) & '%)'",
          confidence: 'e.lower',
          tags: ['why:record'],
        },
        {
          when: 'e.lower >= $t.tell',
          branch: 'tell',
          reason: "'your record: at least ' & $string($round(e.lower * 100)) & '% kept'",
          confidence: 'e.lower',
          tags: ['why:record'],
        },
        {
          branch: 'ask',
          reason: "'not enough of a record yet: ' & $string($round(e.rate * 100)) & '% kept on ' & $string(e.n)",
          tags: ['why:weak-record'],
        },
      ],
      version: '3',
    },
    ask: { kind: 'code', role: 'derive', expr: '{ "verdict": "ask", "reason": $branches.gate.reason, "evidence": gate }', version: '1' },
    tell: { kind: 'code', role: 'derive', expr: '{ "verdict": "tell", "reason": $branches.gate.reason, "evidence": gate }', version: '1' },
    log: { kind: 'code', role: 'derive', expr: '{ "verdict": "log", "reason": $branches.gate.reason, "evidence": gate }', version: '1' },
  },
  edges: [
    { from: 'precedents', to: 'judge' },
    { from: 'precedents', to: 'evidence' },
    { from: 'judge', to: 'evidence' },
    { from: 'evidence', to: 'gate' },
    { from: 'gate', to: 'ask', when: { gate: 'gate', branch: 'ask' } },
    { from: 'gate', to: 'tell', when: { gate: 'gate', branch: 'tell' } },
    { from: 'gate', to: 'log', when: { gate: 'gate', branch: 'log' } },
  ],
  feedback: [
    {
      id: 'surface-outcome',
      from: 'surface:decision',
      to: 'gate',
      source: 'explicit',
      scope: 'user',
      form: 'score',
      latency: 'deferred',
      score: { name: 'surfaced_right', dataType: 'BOOLEAN' },
    },
  ],
  eval: { dataset: 'hcp-surface-eval', gateMetric: 'score_positive' },
} as const

const { gate: championGate, ask, tell, log } = SURFACE_SPEC.nodes
const ruleFor = (tag: string) => championGate.rules.filter(r => r.tags.some(t => t === tag))

/**
 * A challenger: the same record and gate, kept by area instead of by the ten
 * nearest slugs. Replayed on 105 answered choices (2026-12-31), where the
 * champion always asked, it would have skipped 17 cards and been right on 15
 * with Jev, 13 and 10 with Gemini. 78% of those choices were kept anyway, so
 * that proves nothing yet: shadow only, until it has a record of its own.
 */
export const AREAS_SPEC = {
  ...SURFACE_SPEC,
  id: AREAS_ID,
  nodes: {
    judge: { kind: 'decide', questions: 'hcp-areas', version: '1' },
    evidence: {
      kind: 'code',
      role: 'transform',
      call: 'hcp.area-record@1',
      args: { p: 'judge' },
      thresholds: { ...PLACE_THRESHOLDS, explore: 0.1 },
      version: '1',
    },
    gate: {
      ...championGate,
      thresholds: { ...championGate.thresholds, near_n: 3, near: 0.6 },
      rules: [
        { when: `e.family = "${FACTS}"`, branch: 'ask', reason: "'a fact only you can tell'", tags: ['why:fact'] },
        ...ruleFor('why:explore'),
        { when: 'e.family = "none"', branch: 'ask', reason: "'fits no area'", tags: ['why:no-area'] },
        { when: 'e.n < $t.min_n', branch: 'ask', reason: "'too little precedent: ' & $string(e.n) & ' in ' & e.family", tags: ['why:thin-precedent'] },
        ...ruleFor('why:last-no'),
        {
          when: 'e.nearN >= $t.near_n and e.nearRate < $t.near',
          branch: 'ask',
          reason: "'you often go another way on ' & e.area & ': ' & $string($round(e.nearRate * 100)) & '% kept of ' & $string(e.nearN)",
          tags: ['why:weak-leaf'],
        },
        ...['why:affects-others', 'why:hard-to-undo', 'why:contested', 'why:record', 'why:weak-record'].flatMap(ruleFor),
      ],
      version: '1',
    },
    ask,
    tell,
    log,
  },
  edges: [{ from: 'judge', to: 'evidence' }, ...SURFACE_SPEC.edges.filter(e => e.from !== 'precedents' && e.from !== 'judge')],
}

/**
 * What a spec may call. `pool` is read at each run, so precedents recorded a
 * moment ago count. Pipelines Claude writes get the same registry.
 */
export function hcpRegistry(pool: () => readonly HcpDecision[]): SpecRegistry {
  const json = z.unknown()

  return defineRegistry({
    primitives: [
      {
        id: 'hcp.precedents',
        version: '1',
        describe: 'The past resolved decisions most like the input decision (same kind, repo, session first), at most 10, under `items`.',
        args: json,
        run: (_args: unknown, ctx: { input: unknown }) => ({ items: similarPrecedents(ctx.input as HcpDecision, pool()) }),
      },
      {
        id: 'hcp.evidence',
        version: '1',
        describe:
          "The person's record on the precedents Jev matched (`p.same_kind_<i>` ≥ threshold `match`): n, rate (weighted mean), lower (its cautious 5% bound: gate on this), lastNo, reversible, others, close, contested (recent redirects suggest a say; 0 with none), explore.",
        args: z.object({ items: json, p: json }),
        run: (args: { items: unknown; p: unknown }, ctx: { input: unknown; thresholds: Readonly<Record<string, number>> }) =>
          evidenceOf(ctx.input as HcpDecision, (args.items ?? []) as HcpDecision[], (args.p ?? {}) as Distributions, ctx.thresholds),
      },
      {
        id: 'hcp.area-record',
        version: '1',
        describe:
          "The person's record in the decision's area, from a judge that asked the `hcp-areas` questions (a set hcp supplies): area, family (`none` when unplaced, `report` when it asks for a fact), n, rate, lower and lastNo as in hcp.evidence but over the whole family, nearN and nearRate for the leaf, like (the newest answers, each with its Langfuse trace id).",
        args: z.object({ p: json }),
        run: (args: { p: unknown }, ctx: { input: unknown; thresholds: Readonly<Record<string, number>> }) =>
          areaEvidence(ctx.input as HcpDecision, pool(), (args.p ?? {}) as Distributions, ctx.thresholds),
      },
    ],
    schemas: { 'hcp.decision': json, json },
  })
}

const engine = jsonataEngine({ timeoutMs: 250 })

/** A spec, compiled against hcp's registry: every problem at once, for a repair loop. */
export function compileSpec(spec: unknown, registry: SpecRegistry): CompileResult {
  return compilePipelineSpec(spec, registry, engine)
}
