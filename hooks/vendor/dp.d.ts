// The slice of @rivers/decision-pipeline that hcp touches. dp.js is the whole
// core plus zod, bundled by build/bundle.sh from github.com/dipseth/decision-pipeline;
// the package ships no declarations, so these follow its src/ by hand.

export type Distributions = Record<string, number[]>

export type DecideRequest = {
  nodeId: string
  nodeVersion: string
  questions: string | null
  input: unknown
  /** Upstream outputs, by node id. */
  from: Record<string, unknown>
  signal?: AbortSignal
}

export type DecideResult = {
  distributions: Distributions
  distributionOptions?: Record<string, string[]>
  value?: unknown
  costUsd?: number
  /** Root-trace tags this node earned, e.g. `judge:haiku`. */
  tags?: readonly string[]
}

export type GenerateRequest = { nodeId: string; prompt: string; route: string; input: unknown }

export type GenerateResult = { value: unknown; costUsd?: number; promptVersion?: string; tags?: readonly string[] }

export type ScoreRequest = {
  runId: string
  name: string
  value: number
  label?: string
  dataType: string
  comment?: string
}

export type RunRecordNode = {
  id: string
  kind: string
  ms: number
  cost_usd: number
  skipped?: string
  branch?: string
  branch_reason?: string
  distributions?: Distributions
  thresholds?: Record<string, number>
}

export type RunRecord = {
  pipeline: string
  version: string
  run_id: string
  run_key: string
  cost_usd: number
  ms: number
  nodes: RunRecordNode[]
  fact_route: string
  features?: Record<string, number>
}

export type RunResult = {
  output: unknown
  runId: string | null
  runKey: string
  version: string
  route: string
  confidence: number | null
  record: RunRecord
  skipped: Record<string, string>
}

export type StoreRequest = { nodeId: string; target: string; fact: string; value: unknown; route: string; runId: string | null }

export type SpanHandle = {
  readonly traceId: string | null
  setMetadata(metadata: Record<string, unknown>): void
  setOutput(output: unknown): void
  setTags?(tags: readonly string[]): void
}

export type TracePort = {
  root<T>(
    opts: { name: string; input: unknown; group: string; tags: string[]; metadata: Record<string, unknown>; userId?: string | null },
    fn: (span: SpanHandle) => Promise<T>,
  ): Promise<T>
  span<T>(opts: { name: string; input: unknown; metadata: Record<string, unknown> }, fn: (span: SpanHandle) => Promise<T>): Promise<T>
}

export type PipelinePorts = {
  tracer?: TracePort
  decide?: (request: DecideRequest) => Promise<DecideResult>
  generate?: (request: GenerateRequest) => Promise<GenerateResult>
  store?: (request: StoreRequest) => Promise<void> | void
  records?: (record: RunRecord) => Promise<void> | void
  scores?: (request: ScoreRequest) => Promise<void> | void
  clock?: () => number
}

export type Pipeline = { readonly id: string; readonly order: readonly string[]; toJSON: () => unknown }

export type NodeRunArgs = {
  input: unknown
  primary: unknown
  thresholds: Record<string, number>
  branches: Record<string, { branch: string; reason?: string; confidence?: number }>
}

/** zod, as bundled with the core: only what the manifest's schemas use. */
export type Schema = { readonly _zod: unknown }
export const z: {
  object: (shape: Record<string, Schema>) => Schema
  string: () => Schema
  unknown: () => Schema
  array: (of: Schema) => Schema
}

export class PipelineContractError extends Error {
  problems: string[]
}

export const definePipeline: (manifest: Record<string, unknown>) => Pipeline

export const runPipeline: (
  pipeline: Pipeline,
  input: unknown,
  ports: PipelinePorts,
  /** `tags` are added to the root trace, beside the ones the runtime derives and the pipeline declares. */
  options?: { runKey?: string; trigger?: string; tags?: readonly string[] },
) => Promise<RunResult>

export const submitFeedback: (
  pipeline: Pipeline,
  submission: { runId: string; runKey?: string; edgeId: string; value?: number; label?: string; comment?: string; sourceId: string },
  ports: PipelinePorts,
) => Promise<{ scored: boolean; warnings: string[] }>

export type DiscoveredQuestion = { name: string; kind: 'intensity' | 'presence'; question: string; round: number }
export type DiscoverAction = { op: 'add' | 'revise' | 'drop'; target: string; name: string; kind: 'intensity' | 'presence'; question: string }
export type DiscoverRow = { id: string; group: string; label: number; base: number[]; text: string }
/** The question loop: an author suggests, `answer` answers for every row, a small model learns, and the worst-predicted rows go back. */
export const discoverFeatures: (options: {
  rows: DiscoverRow[]
  baseNames: string[]
  ports: {
    author: (request: { round: number; accepted: DiscoveredQuestion[]; examples: string; feedback: string; maxActions: number }) => Promise<DiscoverAction[]>
    answer: (rows: DiscoverRow[], questions: DiscoveredQuestion[]) => Promise<Record<string, number[][]>>
  }
  rounds?: number
  examples?: number
  maxActions?: number
}) => Promise<{ accepted: DiscoveredQuestion[]; answers: Record<string, number[][]> }>

export const JEV_MODEL: string
export const JEV_ENDPOINT: string

export type JevQuestion = { type: 'noul' | 'choice' | 'score'; instructions: string; [key: string]: unknown }
export type JevRequestBody = { model: string; state: unknown; questions: Record<string, JevQuestion> }
export type JevAnswer = { type?: string; noul?: number; probabilities?: Record<string, number>; [key: string]: unknown }
export type JevUsage = { input_tokens?: number; output_tokens?: number }

export const checkJevRequest: (body: JevRequestBody) => string[]
export const jevHeaders: (apiKey: string, body: Pick<JevRequestBody, 'questions'>) => Record<string, string>
export const jevAnswersToDecideResult: (
  answers: Record<string, JevAnswer>,
  options?: { usage?: JevUsage; costUsd?: (usage: JevUsage) => number },
) => DecideResult

export const stableStringify: (value: unknown) => string
export const sha256Hex: (input: string) => string

/** A JSON spec's compiler: every problem at once, or the pipeline. */
export type CompileResult = { pipeline: Pipeline | null; problems: string[] }
export type ExpressionEngine = { readonly name?: string }
export type SpecRegistry = { readonly primitives: Readonly<Record<string, unknown>> }

export const defineRegistry: (parts: {
  primitives?: {
    id: string
    version: string
    describe: string
    args: Schema
    run: (args: never, ctx: { input: unknown; thresholds: Readonly<Record<string, number>> }) => unknown
  }[]
  functions?: Record<string, { describe: string; fn: (...args: never[]) => unknown }>
  schemas?: Record<string, Schema>
}) => SpecRegistry
export const compilePipelineSpec: (json: unknown, registry: SpecRegistry, engine: ExpressionEngine) => CompileResult
export const describeRegistry: (registry: SpecRegistry) => unknown
export const jsonataEngine: (options?: { timeoutMs?: number; maxDepth?: number }) => ExpressionEngine
export const renderPipelineSvg: (json: unknown, options?: { title?: string; standalone?: boolean }) => string
/** A stable number in [0, 1) for a string: deterministic assignment. */
export const hashToUnit: (input: string) => number
