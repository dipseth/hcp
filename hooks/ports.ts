// The decision pipeline's ports, backed by Claude Code: Jev through
// `$.http.fetch`, the session's own model through `$.model.complete`, and run
// records into a plain JSONL ledger. Any other text hcp needs a model to write
// is one more route in ROUTES, served by the same generate port.

import type { EngineInterface } from 'claude-code'

import { JEV_MODEL } from './jev'
import { JEV_ENDPOINT, checkJevRequest, jevAnswersToDecideResult, jevHeaders } from './vendor/dp.js'
import type { DecideRequest, DecideResult, GenerateRequest, GenerateResult, JevQuestion, PipelinePorts, ScoreRequest } from './vendor/dp.js'
import { langfuseFrom, langfuseScore, langfuseTracer, secret } from './langfuse'
import type { LangfuseConfig } from './langfuse'
import { judgeState, questionsFor, redact } from './reach'
import type { ReachInput } from './reach'

type Engine = EngineInterface

/** Who estimates: Jev or Gemini (each falling back to haiku), haiku alone, or nobody (rules and tags only). */
export type Judge = 'jev' | 'gemini' | 'haiku' | 'off'

export const JUDGES: readonly Judge[] = ['jev', 'gemini', 'haiku', 'off']

export const KEY_NAME = 'HCP_TYPESAFE_API_KEY'

const USD_PER_JEV_TOKEN = 0.042e-6
const HAIKU_USD = { input: 1e-6, output: 5e-6 }
const JEV_TIMEOUT_MS = 4000
const HAIKU_TIMEOUT_MS = 8000

// Google's Decisions API: like Jev, one shared input and many questions, each answered
// with a calibrated probability and no generated text. Only input tokens are billed.
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions'
export const GEMINI_MODEL = 'gemini-decision-1'
const USD_PER_GEMINI_TOKEN = 0.1e-6
const GEMINI_TIMEOUT_MS = 4000

/** Rejects when `work` hasn't settled in `ms`: the host's fetch has no deadline of its own. */
export function within<T>($: Engine, ms: number, work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = $.clock.after(ms, () => reject(new Error(`no answer in ${ms}ms`)))
    work.then(
      value => {
        timer.cancel()
        resolve(value)
      },
      (error: unknown) => {
        timer.cancel()
        reject(error)
      },
    )
  })
}

async function jevDecide($: Engine, state: unknown, questions: Record<string, JevQuestion>): Promise<DecideResult> {
  const key = await secret($, 'HCP_TYPESAFE_API_KEY')
  if (key === undefined) throw new Error(`no ${KEY_NAME}`)
  const body = { model: JEV_MODEL, state, questions }
  const problems = checkJevRequest(body)
  if (problems.length > 0) throw new Error(problems.join('; '))
  const response = await within(
    $,
    JEV_TIMEOUT_MS,
    $.http.fetch(JEV_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...jevHeaders(key, body) },
      body: JSON.stringify(body),
    }),
  )
  if (!response.ok) throw new Error(`Jev HTTP ${response.status}`)
  const { answers, usage } = JSON.parse(response.text) as { answers: Record<string, { noul?: number }>; usage?: { input_tokens?: number } }

  return jevAnswersToDecideResult(answers, { usage: usage ?? {}, costUsd: u => (u.input_tokens ?? 0) * USD_PER_JEV_TOKEN })
}

const HAIKU_SYSTEM =
  'You estimate probabilities for a permission system. You get a JSON state and yes/no questions about it, keyed by name. ' +
  'Reply with one JSON object and nothing else, mapping every key to the probability (0 to 1) that the answer is yes.'

async function haikuDecide($: Engine, state: unknown, all: Record<string, JevQuestion>): Promise<DecideResult> {
  // One number can't answer a multiple-choice question: left out, it reads as unanswered.
  const questions = Object.fromEntries(Object.entries(all).filter(([, q]) => q.type === 'noul'))
  const reply = await $.model.complete({
    model: 'haiku',
    effort: 'low',
    system: HAIKU_SYSTEM,
    prompt: JSON.stringify({
      state,
      questions: Object.fromEntries(Object.entries(questions).map(([k, q]) => [k, q.instructions])),
    }),
    maxTokens: 200,
    timeoutMs: HAIKU_TIMEOUT_MS,
  })
  if (!reply.isAnswered) throw new Error(`haiku: ${reply.reason}`)
  const json = /\{[\s\S]*\}/.exec(reply.text)?.[0]
  if (json === undefined) throw new Error('haiku: no JSON in the reply')
  const parsed = JSON.parse(json) as Record<string, unknown>
  const distributions: Record<string, number[]> = {}
  for (const key of Object.keys(questions)) {
    const p = Number(parsed[key])
    if (Number.isFinite(p)) distributions[key] = [Math.min(1, Math.max(0, p))]
  }
  const usage = reply.usage as { input_tokens?: number; output_tokens?: number }

  return { distributions, costUsd: (usage.input_tokens ?? 0) * HAIKU_USD.input + (usage.output_tokens ?? 0) * HAIKU_USD.output }
}

/**
 * Gemini as the judge, through the Decisions API: the state is the shared
 * input (as JSON text, so a question can point at `call` or `decision` the way
 * it does for Jev), and the questions go as they are. Answers come back in
 * Jev's shape. The key travels in a header, never the URL.
 */
async function geminiDecide($: Engine, state: unknown, questions: Record<string, JevQuestion>): Promise<DecideResult> {
  const key = await secret($, 'HCP_GEMINI_API_KEY')
  if (key === undefined) throw new Error('no HCP_GEMINI_API_KEY')
  const model = (await secret($, 'HCP_GEMINI_MODEL')) ?? GEMINI_MODEL
  const response = await within(
    $,
    GEMINI_TIMEOUT_MS,
    $.http.fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ model, input: JSON.stringify(state), questions }),
    }),
  )
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`)
  const { answers, usage } = JSON.parse(response.text) as { answers: Record<string, { noul?: number }>; usage?: { total_input_tokens?: number } }

  return jevAnswersToDecideResult(answers, {
    usage: { input_tokens: usage?.total_input_tokens ?? 0 },
    costUsd: u => (u.input_tokens ?? 0) * USD_PER_GEMINI_TOKEN,
  })
}

/** Which judge answered a run, and why the ones before it didn't. */
export type Judged = { by: Judge | 'none' | 'rules'; problems: string[] }

/** What a decide node shows the judge: one state, and the questions for this request. */
export type Frame = (request: DecideRequest) => { state: unknown; questions: Record<string, JevQuestion> }

/** The reach pipeline's frame: the call, and the grant it might fall under. */
export const reachFrame: Frame = request => {
  const input = request.input as ReachInput

  return { state: judgeState(input), questions: questionsFor(input) as Record<string, JevQuestion> }
}

/** Multiple-choice answers with their probabilities in the order the options were asked: each judge returns its own order. */
export function inAskedOrder(result: DecideResult, questions: Record<string, JevQuestion>): DecideResult {
  const distributions = { ...result.distributions }
  const distributionOptions = { ...result.distributionOptions }
  for (const [key, q] of Object.entries(questions)) {
    const got = distributionOptions[key]
    if (q.type !== 'choice' || got === undefined || distributions[key] === undefined) continue
    const p = distributions[key]
    const asked = Object.keys(q.criteria as Record<string, string>)
    distributions[key] = asked.map(option => p[got.indexOf(option)] ?? 0)
    distributionOptions[key] = asked
  }

  return { ...result, distributions, distributionOptions }
}

/**
 * The decide port: the frame's questions, asked of the chosen judge (Jev or
 * Gemini), then haiku. Choosing one never sends anything to the other. Nothing
 * to ask, or nobody answers: no distributions, and the nodes after it say so.
 * It never throws, so a judge outage never fails the run. Who answered is a
 * trace tag (`judge:jev`, `judge:haiku`, `judge:none`, `judge:rules`), so the
 * runs a fallback judged, or nobody did, can be found in Langfuse.
 */
export function decidePort($: Engine, judge: Judge, judged: Judged, frame: Frame = reachFrame) {
  return async (request: DecideRequest): Promise<DecideResult> => {
    const { state, questions } = frame(request)
    if (Object.keys(questions).length === 0) {
      judged.by = 'rules'

      return { distributions: {}, tags: ['judge:rules'] }
    }
    const order = judge === 'off' ? [] : judge === 'haiku' ? (['haiku'] as const) : ([judge, 'haiku'] as const)
    for (const who of order) {
      try {
        // Spelled out: the hooks loader wants `$` handed to a named function, not one looked up.
        const result =
          who === 'jev' ? await jevDecide($, state, questions) : who === 'gemini' ? await geminiDecide($, state, questions) : await haikuDecide($, state, questions)
        judged.by = who

        return { ...inAskedOrder(result, questions), tags: [`judge:${who}`] }
      } catch (error) {
        judged.problems.push(redact(`${who}: ${(error as Error).message}`).slice(0, 160))
      }
    }
    judged.by = 'none'

    return { distributions: {}, tags: ['judge:none'] }
  }
}

const RETRY_MS = 1500

/**
 * One judge's answers and nobody else's, for work over many decisions: a miss
 * is tried twice more, then left out. It never falls back to haiku, which
 * would be asked hundreds of times over.
 */
export async function askOne($: Engine, who: 'jev' | 'gemini', state: unknown, questions: Record<string, JevQuestion>): Promise<Record<string, number[]>> {
  for (let tries = 0; tries < 3; tries++) {
    if (tries > 0) await new Promise<void>(resolve => void $.clock.after(RETRY_MS * tries, resolve))
    try {
      const result = who === 'jev' ? await jevDecide($, state, questions) : await geminiDecide($, state, questions)

      return inAskedOrder(result, questions).distributions
    } catch {
      // Tried again, or left out.
    }
  }

  return {}
}

/** A route a generate node (or hcp itself) asks a model to write through. */
export type Route = { model: string; version: string; system: string; maxTokens: number }

export const ROUTES: Record<string, Route> = {
  // Stored on a grant: what a later call is compared against, in place of the person reading it again.
  'grant-intent': {
    model: 'haiku',
    version: '1',
    maxTokens: 80,
    system:
      'You get one outgoing message as JSON: the channel it goes through and its content. In one line of at most 20 words, ' +
      'say what kind of message it is and what it is for, e.g. "a short status update on a GitHub issue, thanking a contributor". ' +
      'Name no people, addresses or secrets. Reply with the line only.',
  },
}

/** The generate port: one completion on the session's own client, by route. */
export function generatePort($: Engine, routes: Record<string, Route> = ROUTES) {
  return async (request: GenerateRequest): Promise<GenerateResult> => {
    const route = routes[request.route]
    if (route === undefined) throw new Error(`no route "${request.route}"`)
    const reply = await $.model.complete({
      model: route.model,
      effort: 'low',
      system: route.system,
      prompt: JSON.stringify(request.input),
      maxTokens: route.maxTokens,
      timeoutMs: 20_000,
    })
    if (!reply.isAnswered) throw new Error(`generate ${request.route}: ${reply.reason}`)
    const usage = reply.usage as { input_tokens?: number; output_tokens?: number }

    return {
      value: { text: reply.text.trim() },
      costUsd: (usage.input_tokens ?? 0) * HAIKU_USD.input + (usage.output_tokens ?? 0) * HAIKU_USD.output,
      promptVersion: route.version,
    }
  }
}

let langfuse: LangfuseConfig | undefined

/** Reads the Langfuse project at session start; without all three HCP_LANGFUSE_* variables, runs stay local. */
export async function initObservability($: Engine) {
  langfuse = await langfuseFrom($)

  return langfuse !== undefined
}

/** A tracer for one run, when Langfuse is configured: the run id becomes its trace id. */
export function tracerFor($: Engine, tags: readonly string[] = []): Pick<PipelinePorts, 'tracer'> {
  return langfuse ? { tracer: langfuseTracer($, langfuse, ['hcp', ...tags]) } : {}
}

/** One node of a run, as Langfuse kept it. */
export type TraceNode = { name: string; input?: unknown; output?: unknown }

const TRACE_TIMEOUT_MS = 6000

/**
 * A past run's trace, read back from Langfuse: its nodes in the order they ran,
 * and its page. Undefined without Langfuse, when it can't be reached, or once
 * the project's retention has dropped the trace; the ledger outlives it.
 */
export async function readTrace($: Engine, traceId: string): Promise<{ url: string; nodes: TraceNode[] } | undefined> {
  if (!langfuse || !/^[0-9a-f]{32}$/.test(traceId)) return undefined
  try {
    const response = await within(
      $,
      TRACE_TIMEOUT_MS,
      $.http.fetch(`${langfuse.baseUrl}/api/public/v2/observations?traceId=${traceId}&limit=50&fields=core,basic,io`, { method: 'GET', headers: { authorization: langfuse.auth } }),
    )
    if (!response.ok) return undefined
    const { data } = JSON.parse(response.text) as { data?: (TraceNode & { projectId?: string; startTime?: string })[] }
    if (!data || data.length === 0) return undefined
    const nodes = [...data].sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))

    return { url: `${langfuse.baseUrl}/project/${data[0]!.projectId}/traces/${traceId}`, nodes: nodes.map(({ name, input, output }) => ({ name, input, output })) }
  } catch {
    return undefined
  }
}

/** Feedback lands twice: a ledger row always, a Langfuse score on the run's trace when configured. */
export function scoresPort($: Engine, row: Record<string, unknown>) {
  return async (score: ScoreRequest) => {
    await appendLedger($, { type: 'score', ...row, ...score })
    if (langfuse) await langfuseScore($, langfuse, score)
  }
}

/** The ports a reach run uses; `records` lands in the caller's hands for the ledger. */
export function reachPorts($: Engine, judge: Judge, judged: Judged, sink: PipelinePorts['records']): PipelinePorts {
  return { ...tracerFor($, ['reach']), decide: decidePort($, judge, judged), generate: generatePort($), records: sink, clock: () => Date.now() }
}

// One write at a time, so two runs finishing together don't drop a line.
let writing: Promise<void> = Promise.resolve()
// Adding a line writes the whole file again, so sessions sharing one would undo
// each other's lines: each running hcp writes files of its own.
const writer = Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0')

/** Appends one JSON line to ~/.claude/hcp/<path>, with `{date}` as today's and `{writer}` as this hcp's own. Best effort. */
export function appendJsonl($: Engine, path: string, row: Record<string, unknown>): Promise<void> {
  writing = writing.then(async () => {
    try {
      const home = await $.env.get('HOME')
      if (!home) return
      const at = await $.clock.now()
      const file = `${home}/.claude/hcp/${path.replace('{date}', new Date(at).toISOString().slice(0, 10)).replace('{writer}', writer)}`
      const was = (await $.fs.exists(file)) ? await $.fs.read(file) : ''
      await $.fs.write(file, `${was}${JSON.stringify({ at, ...row })}\n`)
    } catch {
      // A ledger that can't be written never blocks a call.
    }
  })

  return writing
}

/** Appends one row to today's ledger, ~/.claude/hcp/ledger/<yyyy-mm-dd>-<writer>.jsonl. */
export function appendLedger($: Engine, row: Record<string, unknown>) {
  return appendJsonl($, 'ledger/{date}-{writer}.jsonl', row)
}
