// hcp, a Human Context Protocol: Claude posts cards (choices, handoffs, text
// to share) that the person answers with clicks, and the person sends
// answers, no-reply notes, steers and scheduled messages back without typing
// paragraphs. Cards draw inline at their tool row and in the HCP pane.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderSurface } from 'claude-code'

import type { HcpApproval, HcpCard, HcpDecision, HcpDelivery, HcpEvidence, HcpFit, HcpGrant, HcpLink, HcpLookBack, HcpMedia, HcpMode, HcpNext, HcpOutward, HcpParked, HcpScheduled, HcpTold } from '../types'
import { bindInterrupts, bindSession, everyDecision, loadHistory, pastDecisions, pipelineTool, resolved, shadow, shadowReport, useFiled } from './decide'
import { answerArea, areasText, fileAgain, loadAreas, lookForAreas } from './grow'
import type { AreaProposal } from './grow'
import {
  EVIDENCE_TOOL,
  LINK_COMMANDS,
  addedLinkNote,
  commandLabel,
  dropEvidence,
  evidenceText,
  harvestLinks,
  mergeEvidence,
  normalizeHref,
  parseLinks,
  parseTypedLink,
  rankEvidence,
  updateEvidence,
} from './evidence'
import type { EvidenceMeta } from './evidence'
import { DEFAULT_LAYOUT, LAYOUT_TOOL, layoutDescription, layoutRequestText, parseLayout, withNewSections } from './layout'
import type { LayoutFile } from './layout'
import { useOptions } from './langfuse'
import { existing, expandAll, pastedImages, prepare, saveBytes, thumbnails } from './media'
import { allowInSettings, answerRows, changeParked, changeTold, interruptRows, loadMemory, pressesFor, readParked, readSteers, readSuggesting, readTold, rememberAnswer, rememberInterrupt, rememberPress, ruleFor, saveSteers, saveSuggesting } from './memory'
import {
  FINISH_TEXT,
  LOOK_BACK_TEXT,
  PARK_TOOL,
  addParked,
  freshSessionUrl,
  nextFrame,
  nextPipeline,
  scopeFrame,
  scopePipeline,
  splitFaded,
  withAsked,
} from './pace'
import type { NextInput, ParkFields, ScopeInput, ScopeItem } from './pace'
import { appendLedger, decidePort, generatePort, initObservability, reachPorts, ROUTES, scoresPort, tracerFor, within } from './ports'
import { floorOf } from './surface'
import type { Judged } from './ports'
import { hearsArgv, mentionsIn, readGhCall, repoOfRemotes, whoHears } from './hears'
import { GATE_THRESHOLDS, blankQuotes, callKey, classifyCall, coveringCard, isAddressShown, reachPipeline, recordOf, redact, scopeOf } from './reach'
import { DEFAULT_STEERS, STEER_ROUTE, missedQuestions, needsBuild, notesFor, projectOf, saidOf, steerInput, steersPipeline } from './steers'
import type { InterruptRow, SteerDef, TurnCall } from './steers'
import {
  answersLike,
  inForce,
  isInForce,
  isTellable,
  nearest,
  settledFrame,
  settledGate,
  settledPipeline,
  settledText,
  SETTLED_THRESHOLDS,
  toldFrame,
  toldPipeline,
  toldText,
  withBest,
  withStanding,
  withTold,
  wordsFrame,
  wordsOf,
} from './told'
import type { Answer, SettledInput, ToldInput, ToldVerdict } from './told'
import { hashToUnit } from './vendor/dp.js'
import type { AnsweredCard, CallFacts, ReachVerdict, SettingsVerdict } from './reach'
import { runPipeline, submitFeedback } from './vendor/dp.js'
import type { RunRecord } from './vendor/dp.js'
import {
  ASK_TOOL,
  DECIDED_TOOL,
  HANDOFF_TOOL,
  PIPELINE_TOOL,
  MAX_MEDIA,
  SHARE_TOOL,
  STANDING_TEXT,
  VIDEO_FILE,
  answerText,
  applyExtensions,
  attachedText,
  autoHandoffNote,
  cantText,
  clip,
  deferText,
  detectService,
  GRANT_HOURS,
  formatLocal,
  heldText,
  judge,
  secondJudge,
  markdownToHtml,
  markdownToPlain,
  me,
  needsAuthServers,
  parseExtension,
  parseMedia,
  parseOffset,
  parseOptions,
  parseWhen,
  postedText,
  protocolText,
  reachAnswerText,
  reachTags,
  services,
  smartLater,
  splitPaths,
  withTweak,
} from './model'
import type { Extension, ReachChoice, When } from './model'
import { HANDOFF_CHOICES, askPages, closedText, handoffPage, phoneShareText, reachChoice, reachPage, readReply } from './phone'
import type { DialogPage, DialogReply } from './phone'
import { cardView, inbox, reachBadge, settledRow } from './views'
import type { Actions, Snapshot } from './views'

type Engine = EngineInterface

const PANE = 'hcp'
const TOOL_PREFIX = 'mcp__hcp__'

const cards = atom({ plugin: 'hcp', key: 'cards' } as const, [] as HcpCard[])
const queue = atom({ plugin: 'hcp', key: 'queue' } as const, [] as HcpScheduled[])
const mode = atom({ plugin: 'hcp', key: 'mode' } as const, 'pairing' as HcpMode)
const isConcise = atom({ plugin: 'hcp', key: 'isConcise' } as const, false)
const isPhone = atom({ plugin: 'hcp', key: 'isPhone' } as const, false)
const seq = atom({ plugin: 'hcp', key: 'seq' } as const, 0)
const decidedSeq = atom({ plugin: 'hcp', key: 'decidedSeq' } as const, 0)
const quickSent = atom({ plugin: 'hcp', key: 'quickSent' } as const, 0)
const active = atom({ plugin: 'hcp', key: 'active' } as const, '')
const outbox = atom({ plugin: 'hcp', key: 'outbox' } as const, [] as HcpMedia[])
const fromYou = atom({ plugin: 'hcp', key: 'fromYou' } as const, [] as HcpMedia[])
const grants = atom({ plugin: 'hcp', key: 'grants' } as const, [] as HcpGrant[])
const outward = atom({ plugin: 'hcp', key: 'outward' } as const, [] as HcpOutward[])
const approvals = atom({ plugin: 'hcp', key: 'approvals' } as const, [] as HcpApproval[])
const decisions = atom({ plugin: 'hcp', key: 'decisions' } as const, [] as HcpDecision[])
const evidence = atom({ plugin: 'hcp', key: 'evidence' } as const, [] as HcpEvidence[])
const evidenceSeq = atom({ plugin: 'hcp', key: 'evidenceSeq' } as const, 0)
const showAllEvidence = atom({ plugin: 'hcp', key: 'showAllEvidence' } as const, false)
// Bumped after each link the person adds, so the reel's field draws empty again.
let linkSent = 0
const layout = atom({ plugin: 'hcp', key: 'layout' } as const, { current: DEFAULT_LAYOUT } as LayoutFile)
const isAddingLink = atom({ plugin: 'hcp', key: 'isAddingLink' } as const, false)
const isAskingLayout = atom({ plugin: 'hcp', key: 'isAskingLayout' } as const, false)
const asked = atom({ plugin: 'hcp', key: 'asked' } as const, [] as string[])
const parked = atom({ plugin: 'hcp', key: 'parked' } as const, [] as HcpParked[])
const isShowingParked = atom({ plugin: 'hcp', key: 'isShowingParked' } as const, false)
const told = atom({ plugin: 'hcp', key: 'told' } as const, [] as HcpTold[])
const isShowingTold = atom({ plugin: 'hcp', key: 'isShowingTold' } as const, false)
const isSuggesting = atom({ plugin: 'hcp', key: 'isSuggesting' } as const, false)
const nextStep = atom({ plugin: 'hcp', key: 'next' } as const, null as HcpNext | null)
const lookBack = atom({ plugin: 'hcp', key: 'lookBack' } as const, null as HcpLookBack | null)
const steerSet = atom({ plugin: 'hcp', key: 'steers' } as const, DEFAULT_STEERS as SteerDef[])

const LAYOUT_FILE = '.claude/hcp/layout.json'

async function layoutPath($: Engine) {
  const home = await $.env.get('HOME')

  return home === undefined ? undefined : `${home}/${LAYOUT_FILE}`
}

/** The spec from disk, made whole; the default where there is none or it won't parse. */
async function loadLayout($: Engine) {
  const path = await layoutPath($)
  if (path === undefined) return
  try {
    if (!(await $.fs.exists(path))) return
    const raw = JSON.parse(await $.fs.read(path)) as { current?: unknown; previous?: unknown }
    const current = parseLayout(withNewSections(raw.current)).layout
    const previous = raw.previous === undefined ? undefined : parseLayout(withNewSections(raw.previous)).layout
    await update($, layout, () => ({ current, ...(previous ? { previous } : {}) }))
  } catch {
    $.ui.toast('hcp: ~/.claude/hcp/layout.json is malformed; using the default layout.')
  }
}

/** A new spec in force: the pane redraws from the atom, and the file keeps it for the next session. */
async function saveLayout($: Engine, next: LayoutFile) {
  await update($, layout, () => next)
  const path = await layoutPath($)
  if (path !== undefined) await $.fs.write(path, JSON.stringify(next, null, 2)).catch(() => undefined)
}

/** The layout tool: get, set, undo, reset. */
async function layoutTool($: Engine, input: Record<string, unknown>): Promise<string> {
  const file = await read($, layout)
  if (input.action === 'get') return layoutDescription(file.current)
  if (input.action === 'set') {
    const { layout: next, problems } = parseLayout(input.spec, file.current)
    await saveLayout($, { current: next, previous: file.current })
    await update($, isAskingLayout, () => false)

    return `${problems.length > 0 ? `Set, with problems (those parts kept their old value): ${problems.join('; ')}.` : 'Set.'} The pane redrew. Spec now:\n${JSON.stringify(next)}`
  }
  if (input.action === 'undo') {
    if (!file.previous) return 'Nothing to undo.'
    await saveLayout($, { current: file.previous, previous: file.current })

    return 'Back to the spec before the last set.'
  }
  if (input.action === 'reset') {
    await saveLayout($, { current: DEFAULT_LAYOUT, previous: file.current })

    return 'Back to the default layout.'
  }

  return 'layout needs `action`: get, set, undo or reset.'
}

/** Links into the reel, merged with what's there; the ids they have now, in order. */
async function addEvidence($: Engine, links: readonly HcpLink[], meta: EvidenceMeta): Promise<string[]> {
  if (links.length === 0) return []
  const at = await $.clock.now()
  let n = await read($, evidenceSeq)
  let ids: string[] = []
  await update($, evidence, list => {
    const merged = mergeEvidence(list, links, meta, at, () => `e${++n}`)
    ids = merged.ids

    return merged.list
  })
  await update($, evidenceSeq, () => n)

  return ids
}

/** A tool's `links`, as card fields. */
function linkFields(input: Record<string, unknown>): Pick<HcpCard, 'links'> {
  const links = parseLinks(input.links)

  return links.length > 0 ? { links } : {}
}

/** A card's links into the reel as backing it, and its draft's links as found there; the ids of the former. */
async function keepCardLinks($: Engine, card: Pick<HcpCard, 'id' | 'links'>, draft?: string): Promise<string[]> {
  const ids = await addEvidence($, card.links ?? [], { source: 'card', cardId: card.id })
  if (draft) void harvestInto($, draft, { source: 'card', cardId: card.id })

  return ids
}

/** The URLs in a reply or a card's text, into the reel as found in passing. */
async function harvestInto($: Engine, text: string, meta: EvidenceMeta) {
  if (!text || !/https?:\/\//.test(text)) return
  await addEvidence($, harvestLinks(text), meta).catch(() => undefined)
}

// This session's decisions, mirrored so the surface pipeline's precedents read them without a $ call.
let liveDecisions: HcpDecision[] = []
// Shadow runs still going, by decision: a resolution waits for its run, so the feedback lands.
const shadowing = new Map<string, Promise<void>>()
let sessionId = 'session'
let repo: string | undefined

async function saveDecisions($: Engine, fn: (list: HcpDecision[]) => HcpDecision[]) {
  await update($, decisions, list => (liveDecisions = fn(list).slice(-200)))
}

/** The next `d<n>`: counted, not read off the list, which holds the newest 200 and is a step behind when Claude records several at once. */
async function nextDecidedId($: Engine) {
  const kept = liveDecisions.map(d => (d.source === 'decided' ? Number(d.id.slice(1)) || 0 : 0))
  let n = 0
  await update($, decidedSeq, value => (n = Math.max(value, ...kept) + 1))

  return `d${n}`
}

/**
 * A new decision: kept, run past the surface pipelines in the background, and
 * written to the ledger as pending, so one the person never answers still
 * leaves a record. Its answer, if one comes, is a later row that supersedes it.
 */
async function recordDecision($: Engine, fields: Omit<HcpDecision, 'session' | 'at' | 'outcome' | 'repo'>) {
  const decision: HcpDecision = { ...fields, session: sessionId, at: await $.clock.now(), outcome: 'pending', ...(repo ? { repo } : {}) }
  await saveDecisions($, list => [...list.filter(d => d.id !== decision.id), decision])
  const run = shadow($, decision, judge(), secondJudge())
    .then(verdicts => saveDecisions($, list => list.map(d => (d.id === decision.id ? { ...d, shadow: verdicts } : d))))
    .catch(() => undefined)
    .then(() => {
      const made = liveDecisions.find(d => d.id === decision.id)
      if (made?.outcome === 'pending') return appendLedger($, { type: 'decision', decision: made })
    })
    .finally(() => {
      shadowing.delete(decision.id)
      void growAreas($).catch(() => undefined)
    })
  shadowing.set(decision.id, run)

  return decision
}

let isGrowing = false

/**
 * Looks for kinds of choice the tree of areas is missing, once enough fit
 * nowhere (or when asked), and puts what passed its test on a card. Quiet in
 * every mode but pairing: the pile keeps until then.
 */
async function growAreas($: Engine, isAsked = false): Promise<string> {
  if (isGrowing) return 'Already looking.'
  if (!isAsked && (!isAttended || (await read($, mode)) !== 'pairing')) return ''
  isGrowing = true
  try {
    const found = await lookForAreas($, { judge: judge(), second: secondJudge(), decisions: pastDecisions(), every: () => everyDecision($), isAsked })
    if (found === undefined) return 'No look: it needs Jev or Gemini as the judge, and no other session looking.'
    for (const proposal of found.proposals) await postAreaCard($, proposal)
    const { read: n, poor, trials } = found.growth

    return [
      `Read ${n} choices; ${poor} fit no family well.`,
      ...trials.map(t => `- ${t.name} (${t.what}): ${t.missed.length === 0 ? 'passed, on a card' : `not yet: ${t.missed.join('; ')}`}`),
      ...(trials.length === 0 ? ['Nothing worth testing came up.'] : []),
    ].join('\n')
  } finally {
    isGrowing = false
  }
}

async function postAreaCard($: Engine, { title, detail, draft, options, recommended, area }: AreaProposal) {
  const open = (await read($, cards)).some(c => c.status === 'open' && c.area?.op === area.op && c.area.name === area.name)
  if (open) return
  await postCard($, { ...blank, kind: 'ask', title, detail, ...(draft ? { draft } : {}), options, picked: [recommended], area })
}

/** The answer to one of hcp's own cards about the tree: it changes the tree, and Claude is never told. */
async function answerAreaCard($: Engine, card: HcpCard, note: string) {
  const pick = card.picked[0]
  if (pick === undefined || card.area === undefined) {
    $.ui.toast('Pick an option first.')

    return
  }
  const answeredAt = await $.clock.now()
  let kind: string | undefined
  try {
    kind = await answerArea($, card.area, pick, note)
  } catch (error) {
    $.ui.toast((error as Error).message)

    return
  }
  await patchCard($, card.id, c => ({ ...c, note, status: 'answered', delivery: 'nntr', answer: kind ?? 'no change', progress: undefined, answeredAt }))
  drafts.delete(card.id)
  await refreshStatus($)
  if (kind === undefined) {
    $.ui.toast('The areas stay as they are.')

    return
  }
  $.ui.toast('Areas changed. Filing past choices again.')
  void everyDecision($)
    .then(decisions => fileAgain($, decisions, judge(), secondJudge()))
    .then(areas => {
      if (areas === undefined) return
      useFiled(areas)
      const n = Object.values(areas).filter(a => a === kind || a.startsWith(`${kind}/`)).length
      $.ui.toast(`Filed again: ${n} past choices under ${kind}.`)
    })
    .catch(() => $.ui.toast('Some past choices could not be filed again; /hcp areas look tries later.'))
}

type Resolution = Pick<HcpDecision, 'picked' | 'answeredMs' | 'change' | 'note' | 'via'>

/**
 * The person's answer settles a decision: kept in the ledger as a precedent,
 * and fed back to each shadow run. A Disagree after a Fine re-opens it: that
 * Fine let an error through, and the record says so.
 */
async function resolveDecision($: Engine, id: string, outcome: HcpDecision['outcome'], extra: Resolution = {}) {
  await shadowing.get(id)
  let done: HcpDecision | undefined
  const fields = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)) as Resolution
  await saveDecisions($, list =>
    list.map(d => {
      if (d.id !== id) return d
      if (d.outcome === 'pending') return (done = { ...d, outcome, ...fields })
      if (d.outcome === 'agreed' && outcome === 'disagreed') return (done = { ...d, outcome, reversedFrom: 'agreed', ...fields, answeredMs: d.answeredMs })

      return d
    }),
  )
  if (!done) return
  await resolved($, done)
  if (done.settled?.runId !== undefined && (outcome === 'agreed' || outcome === 'disagreed')) {
    void submitFeedback(
      settledPipeline,
      { runId: done.settled.runId, edgeId: 'settled-answer', value: outcome === 'agreed' ? 1 : 0, label: outcome, sourceId: 'person' },
      { scores: scoresPort($, { decisionId: id }) },
    ).catch(() => undefined)
  }
}

const NOTE_MAX = 600

/**
 * How an ask card's answer reads as a decision outcome, how long the person
 * took, and what they typed. A card that recommended nothing can't be kept or
 * overridden: its answer is `picked`, which no record counts for or against Claude.
 */
async function resolveAsk($: Engine, card: HcpCard, note = '', via?: 'dialog') {
  const decision = liveDecisions.find(d => d.id === card.id)
  if (!decision) return
  const labels = card.options.filter(o => card.picked.includes(o.value)).map(o => o.label)
  const outcome =
    labels.length === 0 ? 'no-pick' : decision.choice === undefined ? 'picked' : labels.includes(decision.choice) ? 'took' : 'overrode'
  await resolveDecision($, card.id, outcome, {
    picked: labels.join(', ') || undefined,
    answeredMs: (await $.clock.now()) - card.createdAt,
    note: redact(note.trim()).slice(0, NOTE_MAX) || undefined,
    via,
  })
}

/** A share of low-stakes ask cards hide the recommendation, so the ledger can measure how much preselection sways picks. */
export const PROBE_RATE = 0.05

// UTC offset in minutes, from `date +%z`; the hooks environment's own zone may differ.
let offset = -new Date().getTimezoneOffset()
const timers = new Map<string, { cancel: () => void }>()
// Typed but unsent text, kept out of $.state so typing redraws nothing.
const drafts = new Map<string, string>()
// A slide's typed note, by `<card>:<slide>`, until Enter keeps it or the card is answered.
const slideDrafts = new Map<string, string>()
let quickDraftText = ''
// Bash calls that raised a handoff: their result rows draw the card.
const handoffCalls = new Set<string>()
// Calls hcp held: their result rows draw the reach card.
const heldCalls = new Set<string>()
// Calls the person approved on a card, or a grant covers: tool.check lets them run without a second prompt.
const passes = new Map<string, string>()
// Cards whose press is being handled: a second press before the state lands does nothing.
const busy = new Set<string>()
// Whether a main-conversation turn is running: a prompt submitted now queues behind it.
let isTurnRunning = false
// The surface the pane last drew on: where a picture opens full size.
let lastSurface: RenderSurface | undefined
// The session's working directory and its project name, which records and steers are kept under.
let cwd = ''
let project = 'root'
// The main loop's calls in the running turn: what the person saw when they stopped it.
let turnCalls: TurnCall[] = []
// A turn the person stopped, waiting for what they type next.
let pendingStop: Omit<InterruptRow, 'said' | 'source' | 'project'> | undefined
// Rules "Always" added this session: honoured at once, before the engine reloads its settings.
const alwaysRules = new Set<string>()
// The run that built this project's steers: presses and misses are its feedback.
let steerRunId: string | undefined
let isBuildingSteers = false
// Claude's last reply, clipped: what What next? reads to see whether the work is finished.
let lastReply = ''
const STOP_WINDOW_MS = 30 * 60_000
// A script's `claude -p` prompts repeat by design: only a person at the keyboard teaches hcp anything.
let isAttended = false
// What this session was told at its start. Fixed until the next one: changing the system prompt mid-session would cost its whole cache.
let toldAtStart = ''

/**
 * Opens a file full size: in VS Code an image opens in the editor's own viewer
 * (the `code` CLI, else the app by name), elsewhere the system's default app.
 */
async function openFile($: Engine, path: string, isImage: boolean, surface = lastSurface) {
  const tries: string[][] =
    isImage && surface === 'vscode'
      ? [['code', '-r', path], ['open', '-a', 'Visual Studio Code', path], ['open', path]]
      : [['open', path], ['xdg-open', path]]
  for (const argv of tries) {
    try {
      if ((await $.process.run(argv, { timeoutMs: 10_000 })).exitCode === 0) return
    } catch {
      // Not on this machine: the next way.
    }
  }
  $.ui.toast(`Open it yourself: ${path}`)
}

const QUEUED_TOAST = "Queued: Claude picks it up when its current turn ends. The card shows ⏳ until then."

/** What to tell the person after a prompt was handed to the engine. */
function sentToast(wasQueued: boolean) {
  return wasQueued ? QUEUED_TOAST : 'Sent.'
}

function patchCard($: Engine, id: string, fn: (card: HcpCard) => HcpCard) {
  return update($, cards, list => list.map(c => (c.id === id ? fn(c) : c)))
}

async function findCard($: Engine, id: string) {
  return (await read($, cards)).find(c => c.id === id)
}

async function refreshStatus($: Engine) {
  const waiting = (await read($, cards)).filter(c => c.status === 'open').length
  const current = await read($, mode)
  const parts = [waiting > 0 ? `${waiting} waiting on you` : '', current === 'pairing' ? '' : current, (await read($, isPhone)) ? '📱 phone' : '']
  const text = parts.filter(Boolean).join(' · ')
  $.ui.status(text ? `HCP · ${text}` : undefined)
}

/** A prompt now (the person's own words), or a note Claude reads without replying. */
async function deliver($: Engine, text: string, delivery: 'now' | 'nntr', agentId?: string) {
  if (delivery === 'now') {
    await $.prompt.submit({ text, asUser: true })

    return
  }
  const message = { type: 'user' as const, content: [{ type: 'text' as const, text }] }
  if (agentId !== undefined) {
    try {
      await $.session.append({ message, agentId })

      return
    } catch {
      // The subagent has finished: the note goes to the main conversation.
    }
  }
  await $.session.append({ message })
}

async function later($: Engine): Promise<When> {
  return smartLater(await $.clock.now(), offset)
}

async function fire($: Engine, id: string) {
  timers.delete(id)
  const item = (await read($, queue)).find(q => q.id === id)
  if (!item) return
  await update($, queue, list => list.filter(q => q.id !== id))
  if (item.kind === 'prompt') {
    await $.prompt.submit({ text: item.text, asUser: true })
  } else {
    if (item.cardId) await patchCard($, item.cardId, c => ({ ...c, progress: undefined }))
    $.ui.toast(item.text, { timeoutMs: 10_000 })
    void $.ui.notify(item.text, { title: 'HCP reminder' })
    void $.ui.open({ id: PANE, title: 'HCP' })
  }
}

async function arm($: Engine, item: HcpScheduled) {
  timers.get(item.id)?.cancel()
  const wait = Math.max(0, item.dueAt - (await $.clock.now()))
  timers.set(item.id, $.clock.after(wait, () => void fire($, item.id)))
}

async function schedule($: Engine, item: Omit<HcpScheduled, 'id'>) {
  const scheduled: HcpScheduled = { ...item, id: `q${item.dueAt.toString(36)}${Math.floor(Math.random() * 1e4)}` }
  await update($, queue, list => [...list, scheduled])
  await arm($, scheduled)
}

async function postCard($: Engine, fields: Omit<HcpCard, 'id' | 'status' | 'note' | 'createdAt'>) {
  let n = 0
  await update($, seq, value => {
    n = value + 1

    return n
  })
  const card: HcpCard = {
    ...fields,
    id: `${fields.kind === 'handoff' ? 'h' : fields.kind === 'reach' ? 'r' : 'c'}${n}`,
    status: 'open',
    note: '',
    createdAt: await $.clock.now(),
  }
  await update($, cards, list => [...list, card].slice(-100))
  void $.ui.open({ id: PANE, title: 'HCP' })
  await refreshStatus($)

  return card
}

const blank = { options: [], isMulti: false, picked: [] }

async function raiseAuthHandoff($: Engine, name: string, toolUseId: string | undefined, command: string, agentId?: string) {
  const service = services()[name]!
  const isOpen = (await read($, cards)).some(c => c.kind === 'handoff' && c.service === name && c.status === 'open')
  if (isOpen) return
  const card = await postCard($, {
    ...blank,
    kind: 'handoff',
    ...(toolUseId !== undefined ? { toolUseId } : {}),
    ...(agentId !== undefined ? { agentId } : {}),
    service: name,
    fix: service.fix,
    title: `Re-authenticate ${service.label}`,
    detail: `Failed: ${clip(command.replace(/\s+/g, ' '), 100)}`,
  })
  if (toolUseId !== undefined) handoffCalls.add(toolUseId)
  await deliver($, autoHandoffNote(card), 'nntr', agentId)
  $.ui.toast(`Claude is blocked: ${service.label} credentials expired`, { timeoutMs: 8000 })
  void $.ui.notify(`${service.label} credentials expired. Re-authenticate from the HCP card.`, {
    title: 'Claude is blocked',
  })
}

const MCP_CACHE = '.claude/mcp-needs-auth-cache.json'

/** The MCP servers the engine says need authorizing; empty where it can't be read. */
async function readNeedsAuth($: Engine): Promise<string[]> {
  const home = await $.env.get('HOME')
  if (home === undefined) return []
  try {
    return needsAuthServers(await $.fs.read(`${home}/${MCP_CACHE}`), await $.clock.now())
  } catch {
    return []
  }
}

/** Once per server per session: a card answered or dismissed is not raised again. */
async function raiseMcpHandoff($: Engine, server: string, agentId?: string) {
  const service = `mcp:${server}`
  if ((await read($, cards)).some(c => c.service === service)) return
  const card = await postCard($, {
    ...blank,
    kind: 'handoff',
    ...(agentId !== undefined ? { agentId } : {}),
    service,
    fix: '/mcp',
    title: `Authorize the ${server} MCP server`,
    detail: `Its tools stay unavailable until it's authorized: run /mcp and pick ${server}.`,
  })
  await deliver($, autoHandoffNote(card), 'nntr', agentId)
  void $.ui.notify(`The ${server} MCP server needs authorizing.`, { title: 'Claude is blocked' })
}

// Sets HTML and plain text on the macOS pasteboard together, so a rich editor (Slack, mail,
// a doc) keeps the formatting and a plain-text field still gets words.
const COPY_RICH =
  'ObjC.import("AppKit"); function run(argv) { const pb = $.NSPasteboard.generalPasteboard; pb.clearContents; pb.setStringForType($(argv[0]), $.NSPasteboardTypeHTML); pb.setStringForType($(argv[1]), $.NSPasteboardTypeString); return "ok" }'

async function copyShare($: Engine, id: string, isRich: boolean) {
  const card = await findCard($, id)
  if (!card?.draft) return
  const plain = markdownToPlain(card.draft)
  let isCopied = false
  try {
    const ran = isRich
      ? await $.process.run(['osascript', '-l', 'JavaScript', '-e', COPY_RICH, markdownToHtml(card.draft), plain], { timeoutMs: 10_000 })
      : await $.process.run(['pbcopy'], { stdin: plain, timeoutMs: 10_000 })
    isCopied = ran.exitCode === 0
  } catch {
    isCopied = (await $.ui.copy({ text: plain })).isCopied
  }
  const progress = !isCopied
    ? "Couldn't reach the clipboard: select the text above."
    : isRich
      ? 'Copied with formatting: paste it where it goes.'
      : 'Copied as plain text.'
  await patchCard($, id, c => ({ ...c, progress }))
}

async function answer($: Engine, id: string, delivery: HcpDelivery, note?: string, suffix = '') {
  if (busy.has(id)) return
  busy.add(id)
  try {
    await answerCard($, id, delivery, note, suffix)
  } finally {
    busy.delete(id)
  }
}

async function answerCard($: Engine, id: string, delivery: HcpDelivery, note?: string, suffix = '') {
  const card = await findCard($, id)
  if (!card || card.status !== 'open') return
  // A picture dropped into the note goes to Claude as a path it reads.
  const typed = splitPaths(note ?? drafts.get(id) ?? card.note)
  const attached = await expandAll($, (await existing($, typed.paths)).map(path => ({ path })))
  const withNote = {
    ...card,
    note: typed.rest || (attached.length > 0 ? 'See the attached pictures.' : ''),
    slideNotes: keptSlideNotes(card),
  }
  suffix += attachedText(attached)
  if (card.area !== undefined) return answerAreaCard($, withNote, withNote.note)

  if (delivery === 'later' && card.kind === 'handoff') {
    const when = await later($)
    await deliver($, deferText(withNote, when.label), 'nntr', card.agentId)
    await schedule($, { kind: 'remind', text: `Reminder: ${card.title}`, dueAt: when.dueAt, cardId: id })
    await patchCard($, id, c => ({ ...c, progress: `Snoozed until ${when.label}` }))
    $.ui.toast(`Claude knows you'll do it ${when.label}; reminder set.`)

    return
  }

  const text = answerText(withNote, delivery === 'nntr' ? 'nntr' : 'now')
  if (text === undefined) {
    $.ui.toast('Pick an option or write a note first.')

    return
  }
  const full = text + suffix

  drafts.delete(id)
  for (const at of slideDrafts.keys()) if (at.startsWith(`${id}:`)) slideDrafts.delete(at)
  if (delivery === 'later') {
    const when = await later($)
    await schedule($, { kind: 'prompt', text: full, dueAt: when.dueAt, cardId: id })
    $.ui.toast(`Will send ${when.label}.`)
  } else if (delivery === 'nntr') {
    await deliver($, full, delivery, card.agentId)
    $.ui.toast('Noted. Claude sees it without replying.')
  } else {
    // The card turns ⏳ before the engine is asked: a prompt submitted mid-turn resolves
    // only once the running turn ends, and the person must see the press landed.
    const wasQueued = isTurnRunning
    const pressedAt = await $.clock.now()
    await patchCard($, id, c => ({ ...c, note: withNote.note, status: 'queued', delivery, answer: full, progress: undefined, answeredAt: pressedAt }))
    await refreshStatus($)
    $.ui.toast(sentToast(wasQueued))
    await deliver($, full, delivery, card.agentId)
  }
  const answeredAt = await $.clock.now()
  await patchCard($, id, c => ({ ...c, note: withNote.note, status: 'answered', delivery, answer: full, progress: undefined, answeredAt: c.answeredAt ?? answeredAt }))
  await refreshStatus($)
  if (card.kind === 'ask') {
    await noteAsked($, text)
    noteTold($, withNote.note)
    await resolveAsk($, card, withNote.note)
  }
}

// One question at a time: two asks in a turn would otherwise open two dialogs at once.
let lastDialog: Promise<unknown> = Promise.resolve()

/** One question dialog: the person's reply, or undefined when nobody answered it. */
async function askDialog($: Engine, page: DialogPage): Promise<DialogReply | undefined> {
  try {
    const options = { options: page.labels, header: page.header, ...(page.isMulti ? { multiSelect: true as const } : {}) }

    return readReply(await $.ui.ask(page.question, options), page)
  } catch {
    // Dismissed, the turn stopped, or no one to ask (a -p run).
    return undefined
  }
}

/**
 * The phone switch: asks an open card in Claude Code's question dialog, which
 * Remote Control forwards to the phone, and answers what Claude should read.
 * Undefined when the switch is off or nobody answered: the card then waits as usual.
 */
async function inDialog($: Engine, id: string, ask: (card: HcpCard) => Promise<string | undefined>): Promise<string | undefined> {
  if (!(await read($, isPhone))) return undefined
  const run = lastDialog.then(async () => {
    const card = await findCard($, id)
    if (card?.status !== 'open') return undefined
    await patchCard($, id, c => ({ ...c, isInDialog: true }))
    try {
      return await ask(card)
    } finally {
      await patchCard($, id, c => ({ ...c, isInDialog: undefined }))
    }
  })
  lastDialog = run.catch(() => undefined)

  return run
}

/** What Claude reads for a card still waiting: posted, or shown in the dialog and closed. */
const unansweredText = async ($: Engine, card: HcpCard) => ((await read($, isPhone)) ? closedText(card) : postedText(card))

/** A card answered in the dialog: the tool's result carries the answer, so nothing is submitted. */
async function settle($: Engine, card: HcpCard, text: string, delivery: 'now' | 'nntr' = 'now') {
  const answeredAt = await $.clock.now()
  await patchCard($, card.id, c => ({ ...c, picked: card.picked, note: card.note, status: 'answered', delivery, answer: text, progress: undefined, answeredAt }))
  await refreshStatus($)
}

async function askInDialog($: Engine, card: HcpCard): Promise<string | undefined> {
  const picked: string[] = []
  const typed: string[] = []
  for (const page of askPages(card)) {
    const reply = await askDialog($, page)
    if (reply === undefined) return undefined
    picked.push(...reply.labels.flatMap(l => page.values.get(l) ?? []))
    if (reply.typed) typed.push(reply.typed)
    if (!card.isMulti && (picked.length > 0 || typed.length > 0)) break
  }
  // Every page answered and nothing on it wanted is an answer too.
  if (picked.length === 0 && typed.length === 0) typed.push('None of these.')
  const answered = { ...card, picked, note: typed.join(' ') }
  const text = answerText(answered, 'now')
  if (text === undefined) return undefined
  await settle($, answered, text)
  await noteAsked($, text)
  noteTold($, answered.note)
  await resolveAsk($, answered, answered.note, 'dialog')

  return text
}

async function handoffInDialog($: Engine, card: HcpCard): Promise<string | undefined> {
  const when = await later($)
  const reply = await askDialog($, handoffPage(card, when.label))
  if (reply === undefined) return undefined
  const said = { ...card, note: reply.typed }
  if (reply.labels[0] === HANDOFF_CHOICES.later) {
    // As on the card: it stays open, with a reminder.
    await schedule($, { kind: 'remind', text: `Reminder: ${card.title}`, dueAt: when.dueAt, cardId: card.id })
    await patchCard($, card.id, c => ({ ...c, progress: `Snoozed until ${when.label}` }))

    return deferText(said, when.label)
  }
  if (reply.labels[0] === HANDOFF_CHOICES.cant) {
    const text = cantText(said)
    await settle($, said, text, 'nntr')

    return text
  }
  // Words instead of a choice say where it stands, not that it's done.
  if (reply.labels.length === 0) return `[HCP ${card.id}] About "${card.title}", the person says: "${reply.typed}". The card stays open.`
  const text = answerText(said, 'now')
  if (text !== undefined) await settle($, said, text)

  return text
}

async function reachInDialog($: Engine, card: HcpCard): Promise<string | undefined> {
  const page = reachPage(card)
  const reply = page && (await askDialog($, page))
  if (!reply) return undefined
  const { choice, note } = reachChoice(reply)

  return answerReach($, card.id, choice, note, true)
}

async function setPhone($: Engine, isOn: boolean) {
  if ((await read($, isPhone)) === isOn) return
  await update($, isPhone, () => isOn)
  await deliver($, `[HCP phone] ${isOn ? 'on' : 'off'}`, 'nntr')
  await refreshStatus($)
}

/** The slide notes kept with Enter, overlaid with ones typed and not yet kept. */
function keptSlideNotes(card: HcpCard): Record<string, string> {
  const notes = { ...card.slideNotes }
  for (const [at, text] of slideDrafts) {
    const [cardId, slide] = at.split(':')
    if (cardId === card.id && slide !== undefined) notes[slide] = text
  }

  return notes
}

/**
 * Attaches the pictures and videos named in typed text to the outbox, and
 * answers the words left around them. A video's frames are sampled first.
 */
async function attachFrom($: Engine, text: string): Promise<{ rest: string; added: number }> {
  const typed = splitPaths(text)
  const found = await existing($, typed.paths)
  if (found.length === 0) return { rest: text, added: 0 }
  $.ui.toast(found.some(p => VIDEO_FILE.test(p)) ? 'Sampling video frames…' : 'Attaching…')
  const media = await expandAll($, found.map(path => ({ path })))
  await update($, outbox, list => [...list, ...media].slice(-MAX_MEDIA))

  return { rest: typed.rest, added: media.length }
}

/** The open cards in the order the pane draws them. */
async function openCards($: Engine) {
  return (await read($, cards)).filter(c => c.status === 'open')
}

/** The element j/k puts the focus on: a card's first option, or its main button. */
function focusKey(card: HcpCard) {
  if (card.kind === 'ask') return card.options[0] ? `${card.id}-opt-${card.options[0].value}` : `${card.id}-send`

  if (card.kind === 'reach') return `${card.id}-send`

  return card.kind === 'share' ? `${card.id}-copy-rich` : `${card.id}-done`
}

/** Pictures a person pasted into the prompt box, shown in the pane; the prompt itself is untouched. */
async function mirrorPasted(
  $: Engine,
  images: readonly { filename?: string }[],
  reads: readonly Promise<{ base64?: string; mediaType?: string; next?: number } | undefined>[],
) {
  const paths: string[] = []
  for (const [at, read] of reads.entries()) {
    const got = await read
    // Only a whole item fits: a second slice would need another call before the submission settles.
    if (got?.base64 === undefined || got.next !== undefined) continue
    const extension = got.mediaType?.split('/')[1] ?? 'png'
    const saved = await saveBytes($, got.base64, images[at]?.filename ?? `pasted.${extension}`)
    if (saved !== undefined) paths.push(saved)
  }
  if (paths.length < images.length) paths.push(...(await pastedImages($, images.length - paths.length)))
  const media: HcpMedia[] =
    paths.length > 0
      ? await Promise.all(paths.map(path => prepare($, path)))
      : images.map(image => ({ path: image.filename ?? 'image', caption: image.filename ?? 'pasted image' }))
  await update($, fromYou, list => [...media, ...list].slice(0, 8))
}

async function verifyAndSend($: Engine, id: string) {
  if (busy.has(id)) return
  busy.add(id)
  try {
    await verifyThenAnswer($, id)
  } finally {
    busy.delete(id)
  }
}

async function verifyThenAnswer($: Engine, id: string) {
  const card = await findCard($, id)
  if (card?.service?.startsWith('mcp:')) {
    const server = card.service.slice(4)
    const isListed = (await readNeedsAuth($)).includes(server)
    if (isListed && !card.progress?.startsWith('Still listed')) {
      await patchCard($, id, c => ({ ...c, progress: 'Still listed as needing auth. Press Done again to send anyway.' }))

      return
    }
    await answerCard($, id, 'now', undefined, isListed ? '' : ` (${server} is no longer listed as needing auth.)`)

    return
  }
  const service = card?.service === undefined ? undefined : services()[card.service]
  if (!card || !service) {
    await answerCard($, id, 'now')

    return
  }
  await patchCard($, id, c => ({ ...c, progress: `Checking with ${service.verify.join(' ')}…` }))
  try {
    const ran = await $.process.run(service.verify, { timeoutMs: 60_000 })
    if (ran.exitCode !== 0) {
      const why = (ran.stderr || ran.stdout).trim().split('\n').pop() ?? ''
      await patchCard($, id, c => ({ ...c, progress: `Still failing: ${clip(why, 140)}` }))

      return
    }
    await answerCard($, id, 'now', undefined, ` (Verified: \`${service.verify.join(' ')}\` passed.)`)
  } catch {
    await answerCard($, id, 'now', undefined, " (The mod couldn't run the check itself.)")
  }
}

const APPROVAL_MS = 30 * 60_000
// How long the first Send press on a notifying call stays armed.
const ARM_MS = 15_000

async function noteOutward($: Engine, row: HcpOutward) {
  await update($, outward, list => [...list.filter(o => o.toolUseId !== row.toolUseId), row].slice(-50))
}

const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/** The person's edited text approves a call on that channel, to no one new, carrying exactly that text. */
const fitsEdit = (a: HcpApproval, facts: CallFacts) =>
  a.content !== undefined &&
  a.channel === facts.channel &&
  facts.audience.every(who => (a.audience ?? []).includes(who)) &&
  sameText(a.content, facts.content)

/** The call's one-time approval, exact or by edited text, taken: it runs once. */
async function takeApproval($: Engine, key: string, facts: CallFacts): Promise<HcpApproval | undefined> {
  const at = await $.clock.now()
  let taken: HcpApproval | undefined
  await update($, approvals, list =>
    list.filter(a => {
      if (a.expiresAt <= at) return false
      if (taken === undefined && (a.callKey === key || fitsEdit(a, facts))) {
        taken = a

        return false
      }

      return true
    }),
  )

  return taken
}

/** The newest live grant on the call's channel whose audience holds everyone the call names. */
async function grantFor($: Engine, facts: CallFacts): Promise<HcpGrant | undefined> {
  const at = await $.clock.now()

  return (await read($, grants))
    .filter(g => g.expiresAt > at && g.channel === facts.channel && facts.audience.every(who => g.audience.includes(who)))
    .sort((a, b) => b.createdAt - a.createdAt)[0]
}

/** Remembers a main-loop call of the running turn: what was on screen if the person stops it. */
function noteTurnCall(tool: string, facts: CallFacts, input: Record<string, unknown>) {
  const target = ['file_path', 'path', 'pattern', 'url', 'query'].map(k => input[k]).find(v => typeof v === 'string') as string | undefined
  const summary = clip((tool === 'Bash' ? blankQuotes(facts.content) : target ?? facts.content).replace(/\s+/g, ' '), 160)
  turnCalls = [...turnCalls, { tool, channel: facts.channel, summary }].slice(-6)
}

/**
 * Claude Code's own verdict on the call, from the person's settings: only a
 * rule counts (a mode or the auto classifier is not the person's word on this
 * call). Bounded, and quiet on failure: hcp then decides as before.
 */
async function settingsVerdict($: Engine, tool: string, input: Record<string, unknown>): Promise<SettingsVerdict | undefined> {
  const args = Object.fromEntries(Object.entries(input).filter(([k]) => k !== 'tool' && k !== 'tool_use_id' && k !== 'agentId'))
  try {
    const verdict = await within($, 3000, $.tool.check({ tool, input: args }))

    return verdict.rule === undefined ? undefined : { decision: verdict.decision, rule: verdict.rule }
  } catch {
    return undefined
  }
}

const HEARD_MS = 60_000
const heard = new Map<string, { at: number; answer: Parameters<typeof whoHears>[2] }>()

/**
 * Who GitHub would really tell, for the one `gh` call in a command. Undefined
 * when the command, the repo or GitHub's answer leaves any doubt: it is then
 * held as before.
 */
async function heardBy($: Engine, command: string): Promise<Pick<CallFacts, 'level' | 'why'> | undefined> {
  const call = readGhCall(command)
  if (call === undefined) return undefined
  try {
    if ((await $.env.get('GH_REPO')) || (await $.env.get('GH_HOST'))) return undefined
    const home = (await $.env.get('HOME')) ?? ''
    const from = await $.session.cwd().catch(() => cwd)
    const inDir = (path: string, dir: string) => (path.startsWith('/') ? path : /^~(\/|$)/.test(path) ? `${home}${path.slice(1)}` : `${dir}/${path}`)
    const dir = call.cd === undefined ? from : inDir(call.cd, from)
    if (call.bodyFile !== undefined) call.named.push(...mentionsIn(await $.fs.read(inDir(call.bodyFile, dir))))
    const repoName = call.repo ?? repoOfRemotes((await $.process.run(['git', 'remote', '-v'], { cwd: dir, timeoutMs: 5000 })).stdout)
    if (repoName === undefined) return undefined
    const at = await $.clock.now()
    const key = `${repoName}#${call.number ?? ''}`
    const was = heard.get(key)
    if (was !== undefined && at - was.at < HEARD_MS) return whoHears(call, repoName, was.answer)
    // gh exits 1 for a repo or issue that isn't there, with the reason in its JSON all the same.
    const ran = await $.process.run(hearsArgv(repoName, call.number), { timeoutMs: 5000 })
    const answer = JSON.parse(ran.stdout) as Parameters<typeof whoHears>[2]
    heard.set(key, { at, answer })

    return whoHears(call, repoName, answer)
  } catch {
    // No gh, no network, no such file: nothing is known, so nothing changes.
    return undefined
  }
}

const COVER_MS = 2 * 3_600_000
// A card covers a call to one audience on one channel once: a second is a second message.
const covered = new Set<string>()
const coverKey = (cardId: string, facts: CallFacts) => `${cardId}|${facts.channel}|${[...facts.audience].sort().join(',')}`

/** The ask cards the person answered lately that this call could fall under, newest first. */
async function answeredCards($: Engine, facts: CallFacts, at: number): Promise<AnsweredCard[]> {
  return (await read($, cards))
    .filter(c => c.kind === 'ask' && c.answeredAt !== undefined && at - c.answeredAt < COVER_MS && c.picked.length > 0 && !covered.has(coverKey(c.id, facts)))
    .slice(-3)
    .reverse()
    .map(c => ({
      id: c.id,
      title: c.title,
      ...(c.detail ? { detail: c.detail } : {}),
      ...(c.draft ? { draft: clip(redact(c.draft), 1500) } : {}),
      options: c.options.map(o => o.label),
      chose: c.options.filter(o => c.picked.includes(o.value)).map(o => o.label).join(', '),
      ...(c.note.trim() ? { note: c.note.trim() } : {}),
    }))
    .filter(c => isAddressShown(facts.audience, c))
}

/**
 * Before every tool call: the rules' view, then (for anything that may leave
 * the machine) the reach pipeline. A call that notifies people runs only when
 * the person approved it on a card or a grant covers it; otherwise it is held.
 */
async function guard($: Engine, e: { tool: string; tool_use_id: string; agentId?: string }, run: () => Promise<unknown>) {
  const input = e as unknown as Record<string, unknown>
  let facts = classifyCall(e.tool, input, reachTags(), me())
  if (e.agentId === undefined) noteTurnCall(e.tool, facts, input)
  if (facts.level === 'local' || facts.level === 'own') return run()
  const at = await $.clock.now()
  const key = callKey(e.tool, input)
  const row = { toolUseId: e.tool_use_id, at, tool: e.tool, channel: facts.channel, audience: facts.audience }

  const approval = await takeApproval($, key, facts)
  if (approval !== undefined) {
    passes.set(e.tool_use_id, `approved on hcp card ${approval.cardId}`)
    await noteOutward($, { ...row, level: facts.level ?? 'notifies', verdict: 'approved', why: `sent from card ${approval.cardId}`, cardId: approval.cardId })
    void appendLedger($, { type: 'approved', tool: e.tool, channel: facts.channel, cardId: approval.cardId })
    try {
      return await run()
    } finally {
      passes.delete(e.tool_use_id)
    }
  }

  const grant = await grantFor($, facts)
  const scope = scopeOf(facts, repo)
  const rule = ruleFor(facts)
  const settings = rule !== undefined && alwaysRules.has(rule) ? { decision: 'allow' as const, rule } : await settingsVerdict($, e.tool, input)
  const reachRecord = recordOf(answerRows(), facts.channel, scope)
  // hcp's own rule says `gh pr create` notifies people; GitHub knows whether there is anyone to notify.
  const ruled = facts.level
  const isGh = e.tool === 'Bash' && facts.source === 'rule' && facts.level === 'notifies' && facts.channel.startsWith('gh ')
  const reaches = isGh && settings === undefined ? await heardBy($, String(input.command)) : undefined
  if (reaches !== undefined) facts = { ...facts, ...reaches }
  const answered = await answeredCards($, facts, at)
  const context = {
    ...(settings ? { settings } : {}),
    record: reachRecord,
    interrupts: notesFor(interruptRows(), project, at, facts.channel),
    ...(answered.length > 0 ? { answered } : {}),
  }
  const judged: Judged = { by: 'rules', problems: [] }
  let record: RunRecord | undefined
  const ran = await runPipeline(
    reachPipeline,
    { facts, context, ...(grant ? { grant: { channel: grant.channel, audience: grant.audience, intent: grant.intent, example: grant.example } } : {}) },
    reachPorts($, judge(), judged, r => void (record = r)),
  )
  const verdict = ran.output as ReachVerdict
  void appendLedger($, {
    type: 'run',
    tool: e.tool,
    channel: facts.channel,
    audience: facts.audience,
    level: verdict.level,
    branch: verdict.branch,
    judgedBy: judged.by,
    scope,
    ...(reaches ? { heard: { was: ruled, ...reaches } } : {}),
    ...(settings ? { settings } : {}),
    sentBefore: reachRecord.sent,
    heldBefore: reachRecord.held,
    ...(judged.problems.length > 0 ? { problems: judged.problems } : {}),
    record,
  })
  const noted = { ...row, ...(verdict.level ? { level: verdict.level } : {}), why: verdict.reason, judgedBy: judged.by }

  if (verdict.branch === 'pass') return run()
  if (verdict.branch === 'badge') {
    await noteOutward($, { ...noted, verdict: 'badge' })

    return run()
  }
  if (verdict.branch === 'standing') {
    const card = coveringCard(answered, key => verdict.p[key], GATE_THRESHOLDS)
    if (card !== undefined && settings === undefined) covered.add(coverKey(card.id, facts))
    await noteOutward($, { ...noted, verdict: 'standing', scope, runId: ran.runId ?? ran.runKey })
    // The engine's own check still runs: a settings allow lets it through, anything else asks as it would.
    return run()
  }
  if (verdict.branch === 'grant' && grant) {
    await update($, grants, list => list.map(g => (g.id === grant.id ? { ...g, uses: g.uses + 1 } : g)))
    await noteOutward($, { ...noted, verdict: 'grant', grantId: grant.id })
    passes.set(e.tool_use_id, `covered by an hcp grant from card ${grant.cardId}`)
    try {
      return await run()
    } finally {
      passes.delete(e.tool_use_id)
    }
  }

  const card = await postCard($, {
    ...blank,
    kind: 'reach',
    toolUseId: e.tool_use_id,
    ...(e.agentId !== undefined ? { agentId: e.agentId } : {}),
    title: `Send this ${facts.channel}?`,
    detail: verdict.reason,
    reach: {
      tool: e.tool,
      channel: facts.channel,
      audience: facts.audience,
      level: verdict.level ?? 'notifies',
      why: verdict.reason,
      content: facts.content,
      callKey: key,
      // No tracer, no run id: the run key names the run for its feedback.
      runId: ran.runId ?? ran.runKey,
      ...(grant ? { nearGrant: grant.id } : {}),
      scope,
      isFamiliar: reachRecord.sent >= 2 && !reachRecord.lastHeld,
      ...(rule ? { rule } : {}),
    },
  })
  heldCalls.add(e.tool_use_id)
  await noteOutward($, { ...noted, verdict: 'hold', cardId: card.id })
  $.ui.toast(`Held for you: ${facts.channel}. Card ${card.id} has the exact content.`, { timeoutMs: 8000 })
  void $.ui.notify(`Claude wants to send: ${facts.channel}`, { title: 'Approve on the HCP card' })

  const said = await inDialog($, card.id, c => reachInDialog($, c))
  if (said !== undefined) return { deny: `[hcp] Held, then shown to the person, who answered: ${said}` }

  return { deny: heldText(card, await read($, mode)) }
}

/**
 * Send, allow similar, change, save as draft, or not now: the person's answer to a held call.
 * From the question dialog (`isDialog`) the text goes back as the call's result instead of as a
 * message, and one Send is enough: the dialog names who gets it before there is anything to press.
 */
async function answerReach($: Engine, id: string, pressed: ReachChoice, typed?: string, isDialog = false): Promise<string | undefined> {
  let choice = pressed
  if (busy.has(id)) return
  busy.add(id)
  try {
    const card = await findCard($, id)
    const r = card?.reach
    if (!card || !r || card.status !== 'open') return
    const note = (typed ?? drafts.get(choice === 'edit' ? `${id}:edit` : id) ?? '').trim()
    if ((choice === 'change' || choice === 'edit') && !note) {
      $.ui.toast(choice === 'edit' ? 'The text is empty: edit it, then press Enter.' : 'Type the change first, then press Enter.')

      return
    }
    const at = await $.clock.now()
    const hours = GRANT_HOURS[choice]
    // A call that notifies people can't be unsent: the first press shows who gets it, the second sends.
    // Not when the person has sent like calls here before and kept none back: that friction taught nothing.
    if ((choice === 'send' || choice === 'edit' || choice === 'always' || hours !== undefined) && r.level === 'notifies' && !r.isFamiliar && !isDialog) {
      if (card.armedAt === undefined || at - card.armedAt > ARM_MS) {
        const who = r.audience.length > 0 ? clip(r.audience.join(', '), 80) : 'its audience'
        await patchCard($, id, c => ({ ...c, armedAt: at, progress: `This notifies ${who} and can't be unsent. Press again to send.` }))

        return
      }
    }
    if (choice === 'edit' && sameText(note, r.content)) choice = 'send'
    if (choice === 'always') {
      const wrote = r.rule ? await allowInSettings($, cwd, r.rule) : { problem: 'no rule for this call' }
      if (wrote.problem !== undefined) {
        $.ui.toast(`Couldn't save the rule: ${wrote.problem}. Sent once instead.`, { timeoutMs: 10_000 })
        choice = 'send'
      } else {
        alwaysRules.add(r.rule!)
        $.ui.toast(`Saved ${r.rule} to ${wrote.file}: Claude Code and hcp both let calls like it through.`, { timeoutMs: 10_000 })
      }
    }
    if (choice === 'send' || choice === 'always' || hours !== undefined) {
      await update($, approvals, list => [...list.filter(a => a.expiresAt > at), { callKey: r.callKey, cardId: id, expiresAt: at + APPROVAL_MS }])
    }
    if (choice === 'edit') {
      await update($, approvals, list => [
        ...list.filter(a => a.expiresAt > at),
        { callKey: '', cardId: id, expiresAt: at + APPROVAL_MS, content: note, channel: r.channel, audience: r.audience },
      ])
    }
    if (hours !== undefined) {
      const grant: HcpGrant = {
        id: `g${id.slice(1)}`,
        channel: r.channel,
        audience: r.audience,
        intent: clip(r.content.replace(/\s+/g, ' '), 120),
        example: r.content,
        cardId: id,
        createdAt: at,
        expiresAt: at + hours * 3_600_000,
        uses: 0,
      }
      await update($, grants, list => [...list.filter(g => g.expiresAt > at), grant])
      void describeIntent($, grant)
    }
    if (r.runId) {
      // The feedback edge on the gate: was holding this call worth a card?
      void submitFeedback(
        reachPipeline,
        { runId: r.runId, edgeId: 'reach-card', value: choice === 'send' || choice === 'always' || hours !== undefined ? 0 : 1, label: choice, sourceId: 'person' },
        { scores: scoresPort($, { cardId: id, channel: r.channel, ...(r.scope ? { scope: r.scope } : {}), content: clip(r.content, 400) }) },
      ).catch(() => undefined)
    }
    rememberAnswer({ at, channel: r.channel, label: choice, ...(r.scope ? { scope: r.scope } : {}), content: clip(r.content, 400) })
    const text = reachAnswerText(card, choice, note)
    drafts.delete(id)
    drafts.delete(`${id}:edit`)
    const delivery = choice === 'not-now' ? 'nntr' : 'now'
    if (isDialog) {
      await settle($, { ...card, note }, text, delivery)

      return text
    }
    if (delivery === 'now') {
      const wasQueued = isTurnRunning
      await patchCard($, id, c => ({ ...c, note, status: 'queued', delivery, answer: text, progress: undefined }))
      await refreshStatus($)
      $.ui.toast(sentToast(wasQueued))
    }
    await deliver($, text, delivery, card.agentId)
    await patchCard($, id, c => ({ ...c, note, status: 'answered', delivery, answer: text, progress: undefined }))
    await refreshStatus($)
  } finally {
    busy.delete(id)
  }
}

/** A grant's one-line intent, written by the generate port; the content's start stands until then. */
async function describeIntent($: Engine, grant: HcpGrant) {
  try {
    const written = await generatePort($)({ nodeId: 'grant', prompt: 'grant-intent', route: 'grant-intent', input: { channel: grant.channel, content: grant.example } })
    const text = (written.value as { text?: string }).text?.split('\n')[0]?.trim()
    if (text) await update($, grants, list => list.map(g => (g.id === grant.id ? { ...g, intent: clip(text, 160) } : g)))
  } catch {
    // The clipped content stays the intent.
  }
}

/** A steer press: the text goes to Claude as a no-reply note, and the press is the steer set's feedback. */
async function pressSteer($: Engine, steer: SteerDef) {
  await deliver($, `[HCP steer] ${steer.text}`, 'nntr')
  $.ui.toast('Steer sent: Claude picks it up at its next step.')
  rememberPress(project, steer.label)
  void appendLedger($, { type: 'steer', project, id: steer.id, label: steer.label, source: steer.source })
  if (steerRunId !== undefined && steer.source === 'learned') {
    void submitFeedback(
      steersPipeline,
      { runId: steerRunId, edgeId: 'steer-press', value: 1, label: steer.label, sourceId: 'person' },
      { scores: scoresPort($, { project, steer: steer.label }) },
    ).catch(() => undefined)
  }
}

/** "Card next time" on a call that went through on the person's record: it counts against the record, and like calls are held again. */
async function holdAgain($: Engine, toolUseId: string) {
  const row = (await read($, outward)).find(o => o.toolUseId === toolUseId)
  if (row === undefined || row.verdict !== 'standing' || row.isUndone) return
  const at = await $.clock.now()
  rememberAnswer({ at, channel: row.channel, label: 'hold-again', ...(row.scope ? { scope: row.scope } : {}) })
  await update($, outward, list => list.map(o => (o.toolUseId === toolUseId ? { ...o, isUndone: true } : o)))
  const scores = scoresPort($, { channel: row.channel, ...(row.scope ? { scope: row.scope } : {}) })
  if (row.runId !== undefined) {
    void submitFeedback(reachPipeline, { runId: row.runId, edgeId: 'standing-undo', value: 1, label: 'hold-again', sourceId: 'person' }, { scores }).catch(() => undefined)
  }
  $.ui.toast(`${row.channel} calls get a card again here.`)
}

/**
 * What the person typed: after they stopped a run, or while one was going,
 * it is a redirect. Kept as an interrupt for the classifier's context and the
 * steer set; never scored as Claude getting something wrong.
 */
async function noteRedirect($: Engine, text: string) {
  const at = await $.clock.now()
  const said = saidOf(text)
  let row: InterruptRow | undefined
  if (pendingStop !== undefined && at - pendingStop.at < STOP_WINDOW_MS) {
    row = { ...pendingStop, project, source: 'live', ...(said ? { said } : {}) }
  } else if (isTurnRunning && said !== undefined) {
    row = { at, kind: 'mid-turn', session: sessionId, project, doing: '', calls: turnCalls, said, source: 'live' }
  }
  pendingStop = undefined
  if (row === undefined) return
  await rememberInterrupt($, row)
  if (row.said !== undefined) {
    await checkMissed($, row.said)
    await maybeBuildSteers($)
  }
}

/** Did the person just type what a steer button offered? The classifier says; a miss is the steer set's feedback. */
async function checkMissed($: Engine, said: string) {
  const steers = await read($, steerSet)
  const judged: Judged = { by: 'rules', problems: [] }
  const frame = () => ({ state: { said, steers: steers.map(t => ({ label: t.label, text: t.text })) }, questions: missedQuestions(steers) })
  const result = await decidePort($, judge(), judged, frame)({ nodeId: 'missed', nodeVersion: '1', questions: 'steer-missed', input: null, from: {} })
  const best = steers
    .map((t, at) => ({ t, p: result.distributions[`steer_${at}`]?.[0] ?? 0 }))
    .sort((a, b) => b.p - a.p)[0]
  if (best === undefined || best.p < 0.7) return
  void appendLedger($, { type: 'steer-missed', project, label: best.t.label, source: best.t.source, p: best.p })
  if (steerRunId !== undefined && best.t.source === 'learned') {
    void submitFeedback(
      steersPipeline,
      { runId: steerRunId, edgeId: 'steer-missed', value: 1, label: best.t.label, sourceId: 'person' },
      { scores: scoresPort($, { project, steer: best.t.label }) },
    ).catch(() => undefined)
  }
}

/** Builds this project's steers from its redirects when there are enough new ones; detached, so a session never waits on it. */
async function maybeBuildSteers($: Engine) {
  if (isBuildingSteers) return
  const file = await readSteers($, project)
  const redirects = interruptRows().filter(r => r.project === project && r.said !== undefined).length
  if (!needsBuild(file, redirects)) return
  isBuildingSteers = true
  try {
    const at = await $.clock.now()
    const ran = await runPipeline(steersPipeline, steerInput(interruptRows(), project, pressesFor(project), at), {
      ...tracerFor($, ['steers']),
      generate: generatePort($, { ...ROUTES, 'steer-draft': STEER_ROUTE }),
      records: r => void appendLedger($, { type: 'steers-run', project, record: r }),
      clock: () => Date.now(),
    })
    const steers = (ran.output as { steers?: SteerDef[] }).steers ?? DEFAULT_STEERS
    steerRunId = ran.runId ?? ran.runKey
    await saveSteers($, { project, steers, builtFrom: redirects, builtAt: at, runId: steerRunId })
    await update($, steerSet, () => steers)
    void appendLedger($, { type: 'steers', project, branch: ran.route, labels: steers.map(t => t.label), builtFrom: redirects })
  } catch (error) {
    void appendLedger($, { type: 'steers-failed', project, error: String((error as Error).message).slice(0, 200) })
  } finally {
    isBuildingSteers = false
  }
}

/** The person's own words, or their answer on a card: from here on, that is part of what they asked for. */
async function noteAsked($: Engine, text: string) {
  // An answer keeps its words and loses its "[HCP c3]", which saidOf would take for hcp's own message.
  const said = saidOf(text.replace(/^\[HCP [^\]]*\]\s*/, ''))
  if (said !== undefined) await update($, asked, list => withAsked(list, said))
}

// One at a time: each message is weighed against what the one before it left.
let telling: Promise<unknown> = Promise.resolve()

/** Weighs one message against what the person has said before, and keeps it if it lasts. False when nobody could judge it. */
async function weighTold($: Engine, said: string, where: string, at: number, isLive: boolean): Promise<boolean> {
  const input: ToldInput = { said, project: where, at, known: nearest((await readTold($))?.told ?? [], said) }
  const judged: Judged = { by: 'rules', problems: [] }
  let record: RunRecord | undefined
  const ran = await runPipeline(toldPipeline, input, {
    ...tracerFor($, ['told']),
    decide: decidePort($, judge(), judged, () => toldFrame(input)),
    records: r => void (record = r),
    clock: () => Date.now(),
  })
  if (judged.by === 'none') return false
  const verdict = ran.output as ToldVerdict
  if (verdict.branch === 'skip') return true
  let isNew = false
  let file = await changeTold($, await $.clock.now(), was => {
    const list = withTold(was.told, input, verdict, ran.runId ?? ran.runKey)
    isNew = list.some(t => t.id === verdict.id && isInForce(t)) && !was.told.some(t => t.id === verdict.id && isInForce(t))

    return { ...was, told: list }
  })
  void appendLedger($, { type: 'told', project: where, branch: verdict.branch, reason: verdict.reason, said, isLive, judgedBy: judged.by, record })
  const again = verdict.branch === 'again' ? file.told.find(t => t.id === verdict.id) : undefined
  if (again !== undefined && again.said.length > 1) {
    const frame = () => wordsFrame(again.said)
    const { distributions } = await decidePort($, judge(), { by: 'rules', problems: [] }, frame)({ nodeId: 'words', nodeVersion: '1', questions: 'told-words', input: null, from: {} })
    file = await changeTold($, await $.clock.now(), was => ({ ...was, told: was.told.map(t => (t.id === again.id ? withBest(t, distributions) : t)) }))
  }
  await update($, told, () => file.told)
  if (isNew && isLive) $.ui.toast("You've said that before, so hcp will tell Claude from now on. It's in the pane, with Forget.", { timeoutMs: 8000 })

  return true
}

/** What the person typed, on a card or in the prompt: heard twice, it is kept. Detached, so nothing waits on it. */
function noteTold($: Engine, text: string | undefined): void {
  const said = text === undefined ? undefined : saidOf(text)
  if (!isAttended || said === undefined || !isTellable(said)) return
  telling = telling.then(async () => weighTold($, said, project, await $.clock.now(), true)).catch(() => undefined)
}

const READING_MS = 5 * 60_000

/** Reads back, once, through the redirects kept before hcp listened for repeats: what was said twice then counts too. */
async function readBack($: Engine) {
  const at = await $.clock.now()
  const was = await readTold($)
  if (was?.readingAt !== undefined && at - was.readingAt < READING_MS) return
  const rows = interruptRows()
    .filter(r => r.said !== undefined && isTellable(r.said) && r.at > (was?.readTo ?? 0) && r.at < (was?.since ?? at))
    .sort((a, b) => a.at - b.at)
  if (rows.length === 0) return
  for (const row of rows) {
    const now = await $.clock.now()
    await changeTold($, now, f => ({ ...f, readingAt: now }))
    const run = telling.then(() => weighTold($, row.said!, row.project, row.at, false))
    telling = run.catch(() => undefined)
    // Nobody to judge: the rest waits for a session with a judge.
    if (!(await run)) return
    await changeTold($, now, f => ({ ...f, readTo: row.at }))
  }
  await changeTold($, at, ({ readingAt: _, ...f }) => f)
}

/** The kept list as this session starts with it. */
async function loadTold($: Engine) {
  try {
    const list = (await readTold($))?.told ?? []
    await update($, told, () => list)
    toldAtStart = toldText(inForce(list, project))
    if (isAttended) void readBack($).catch(() => undefined)
  } catch {
    $.ui.toast('hcp: ~/.claude/hcp/told.json is malformed; fix or remove it.')
  }
}

const SETTLED_MS = 5000

/**
 * The person's earlier answer that already settles a card, if one does. Slow,
 * unjudged or in doubt, there is none, and the card is shown.
 */
async function settledBefore($: Engine, card: { title: string; detail?: string; kind: string; options: string[] }): Promise<{ answer: Answer; runId?: string } | undefined> {
  const at = await $.clock.now()
  const kept = inForce(await read($, told), project).map(t => ({ key: `told:${t.id}`, title: 'Something they told Claude', options: [], answer: wordsOf(t), at: t.lastAt }))
  const answers = [...answersLike(card, pastDecisions(), repo), ...kept]
  if (answers.length === 0) return undefined
  const input: SettledInput = { title: card.title, ...(card.detail ? { detail: card.detail } : {}), options: card.options, answers, at }
  const judged: Judged = { by: 'rules', problems: [] }
  let record: RunRecord | undefined
  const ran = await within(
    $,
    SETTLED_MS,
    runPipeline(settledPipeline, input, {
      ...tracerFor($, ['settled']),
      decide: decidePort($, judge(), judged, () => settledFrame(input)),
      records: r => void (record = r),
      clock: () => Date.now(),
    }),
  )
  const { p } = ran.output as { p: Record<string, number[]> }
  const verdict = settledGate(input, p, SETTLED_THRESHOLDS)
  void appendLedger($, { type: 'settled', project, title: clip(card.title, 160), branch: verdict.branch, reason: verdict.reason, ...(verdict.key ? { by: verdict.key } : {}), judgedBy: judged.by, record })
  const answer = verdict.branch === 'settled' ? answers.find(a => a.key === verdict.key) : undefined

  return answer === undefined ? undefined : { answer, runId: ran.runId ?? ran.runKey }
}

/** Send, and never ask again: the answer is kept as a standing one for this project. */
async function answerForGood($: Engine, id: string) {
  const card = await findCard($, id)
  if (card?.status !== 'open' || card.kind !== 'ask' || card.isWaiting) return
  const labels = card.options.filter(o => card.picked.includes(o.value)).map(o => o.label)
  if (labels.length === 0) {
    $.ui.toast('Pick the answer first.')

    return
  }
  const note = redact((drafts.get(id) ?? card.note).trim())
  const said = `${card.title} → ${labels.join(', ')}${note ? `. ${note}` : ''}`
  const at = await $.clock.now()
  try {
    const file = await changeTold($, at, was => ({ ...was, told: withStanding(was.told, said, project, at) }))
    await update($, told, () => file.told)
    void appendLedger($, { type: 'told', project, branch: 'standing', said })
  } catch {
    $.ui.toast("Couldn't keep it for next time, so it counts for now only.")
    await answer($, id, 'now')

    return
  }
  await answer($, id, 'now', undefined, STANDING_TEXT)
}

async function forgetTold($: Engine, id: string) {
  const item = (await read($, told)).find(t => t.id === id)
  if (item === undefined) return
  const file = await changeTold($, await $.clock.now(), was => ({ ...was, told: was.told.filter(t => t.id !== id) }))
  await update($, told, () => file.told)
  if (item.runId !== undefined) {
    void submitFeedback(toldPipeline, { runId: item.runId, edgeId: 'told-forget', value: 0, label: 'forgot', sourceId: 'person' }, { scores: scoresPort($, { project, told: id }) }).catch(() => undefined)
  }
  await deliver($, `[HCP · NNTR] No longer holds, so don't go by it: "${wordsOf(item)}"`, 'nntr')
  $.ui.toast('Forgotten.')
}

/** Is this inside what the person asked for? Undefined when they asked for nothing yet, so there is nothing to measure against. */
async function judgeScope($: Engine, item: ScopeItem, tag: string): Promise<HcpFit | undefined> {
  const input: ScopeInput = { asked: await read($, asked), item }
  if (input.asked.length === 0) return undefined
  const judged: Judged = { by: 'rules', problems: [] }
  let record: RunRecord | undefined
  const ran = await runPipeline(scopePipeline, input, {
    ...tracerFor($, ['scope', tag]),
    decide: decidePort($, judge(), judged, () => scopeFrame(input)),
    records: r => void (record = r),
    clock: () => Date.now(),
  })
  const { verdict, reason } = ran.output as Pick<HcpFit, 'verdict' | 'reason'>
  void appendLedger($, { type: 'scope', on: tag, title: clip(item.title, 160), verdict, reason, judgedBy: judged.by, record })

  return { verdict, reason, runId: ran.runId ?? ran.runKey }
}

/** Judges a card or recorded choice after it is up, so nothing waits on the judge; the mark lands when the verdict does. */
async function markScope($: Engine, id: string, item: ScopeItem, tag: 'card' | 'decided') {
  const fit = await judgeScope($, item, tag).catch(() => undefined)
  if (fit === undefined) return
  await patchCard($, id, c => ({ ...c, fit }))
  await saveDecisions($, list => list.map(d => (d.id === id ? { ...d, fit } : d)))
}

/**
 * What the person did with a card, as the scope judge's score: parking one it
 * marked beyond says the mark was right, "part of this" says it wasn't, and
 * parking one it left unmarked says it missed.
 */
function scoreScope($: Engine, card: HcpCard, pressed: 'parked' | 'part-of-this') {
  if (card.fit?.runId === undefined) return
  const isMarked = card.fit.verdict === 'beyond'
  if (!isMarked && pressed !== 'parked') return
  void submitFeedback(
    scopePipeline,
    { runId: card.fit.runId, edgeId: 'scope-answer', value: isMarked && pressed === 'parked' ? 1 : 0, label: isMarked ? pressed : 'parked-unmarked', sourceId: 'person' },
    { scores: scoresPort($, { cardId: card.id }) },
  ).catch(() => undefined)
}

// One change at a time: two parks at once would each read the file before the other wrote it.
let parking: Promise<unknown> = Promise.resolve()

function editParked($: Engine, fn: (list: HcpParked[], at: number) => HcpParked[]): Promise<void> {
  const run = parking.then(async () => {
    const at = await $.clock.now()
    const list = await changeParked($, project, at, l => fn(l, at))
    await update($, parked, () => list)
  })
  parking = run.catch(() => undefined)

  return run
}

/** This project's parked work as it is on disk now, faded items left out. */
async function loadParked($: Engine) {
  try {
    const { kept } = splitFaded(await readParked($, project), await $.clock.now())
    await update($, parked, () => kept)
  } catch {
    $.ui.toast(`hcp: the parked list for ${project} in ~/.claude/hcp/parked/ is malformed; fix or remove it.`)
  }
}

async function park($: Engine, fields: ParkFields): Promise<HcpParked> {
  let item: HcpParked | undefined
  await editParked($, (list, at) => {
    const added = addParked(list, fields, at)
    item = added.item

    return added.list
  })
  void appendLedger($, { type: 'parked', project, id: item!.id, title: item!.title, source: fields.source })

  return item!
}

/** A card's work, as a message that starts it cold. */
const promptOf = (card: HcpCard) =>
  [
    card.title,
    card.detail,
    card.draft,
    card.options.length > 0 ? `Options considered:\n${card.options.map(o => `- ${o.label}${o.hint ? `: ${o.hint}` : ''}`).join('\n')}` : undefined,
    'This was parked from an earlier session: look at where things stand before you start.',
  ]
    .filter(Boolean)
    .join('\n\n')

/** Park on a card: the work is kept, the card is settled, and Claude is told to let it go. */
async function parkCard($: Engine, id: string) {
  if (busy.has(id)) return
  busy.add(id)
  try {
    const card = await findCard($, id)
    if (card?.status !== 'open') return
    let item: HcpParked
    try {
      item = await park($, { title: card.title, prompt: promptOf(card), source: 'card', ...(card.fit?.verdict === 'beyond' ? {} : card.detail ? { why: clip(card.detail, 160) } : {}) })
    } catch {
      $.ui.toast("Couldn't write the parked list, so the card stays.")

      return
    }
    const answer = `Parked as ${item.id}: ${card.title}`
    await patchCard($, id, c => ({ ...c, status: 'answered', delivery: 'nntr', answer, progress: undefined }))
    await refreshStatus($)
    scoreScope($, card, 'parked')
    await deliver($, `[HCP ${id} · NNTR] Parked "${card.title}" for another session: don't do it now, and don't bring it up again here.`, 'nntr', card.agentId)
    await resolveDecision($, id, 'dismissed')
    $.ui.toast(`Parked as ${item.id}. It stays on the list until you start or drop it.`)
  } finally {
    busy.delete(id)
  }
}

async function startFresh($: Engine, id: string) {
  const item = (await read($, parked)).find(p => p.id === id)
  if (!item) return
  const url = freshSessionUrl(lastSurface, cwd, item.prompt)
  let isOpened = false
  try {
    isOpened = url !== undefined && (await $.process.run(['open', url], { timeoutMs: 10_000 })).exitCode === 0
  } catch {
    // Not a Mac, or nothing answers the link: the clipboard still works.
  }
  if (!isOpened) {
    const { isCopied } = await $.ui.copy({ text: item.prompt })
    $.ui.toast(isCopied ? "Couldn't open a session. The prompt is on your clipboard: paste it in a new one." : "Couldn't open a session or reach the clipboard. It stays parked.")

    return
  }
  await editParked($, (list, at) => list.map(p => (p.id === id ? { ...p, startedAt: at } : p)))
  $.ui.toast('Opening a new session with it filled in. Nothing is sent until you press Enter.')
}

/** What next?: one answer, from hcp's records, and rest unless something earns its place. */
async function whatNext($: Engine) {
  await loadParked($)
  const input: NextInput = {
    asked: await read($, asked),
    lastReply,
    waiting: (await openCards($)).map(c => ({ id: c.id, title: c.title })),
    parked: (await read($, parked)).filter(p => p.startedAt === undefined).map(p => ({ id: p.id, title: p.title })).reverse(),
    unreviewed: liveDecisions.filter(d => d.source === 'decided' && d.outcome === 'pending' && d.settled === undefined).length,
  }
  const judged: Judged = { by: 'rules', problems: [] }
  let record: RunRecord | undefined
  // A card waiting settles it: nothing to ask a judge.
  const frame = () => (input.waiting.length > 0 ? { state: {}, questions: {} } : nextFrame(input))
  const ran = await runPipeline(nextPipeline, input, {
    ...tracerFor($, ['next']),
    decide: decidePort($, judge(), judged, frame),
    records: r => void (record = r),
    clock: () => Date.now(),
  })
  const { verdict, reason } = ran.output as Pick<HcpNext, 'verdict' | 'reason'>
  void appendLedger($, { type: 'next', project, verdict, reason, judgedBy: judged.by, record })
  await update($, nextStep, () => ({ verdict, reason, runId: ran.runId ?? ran.runKey }))
}

/** The person took the answer to What next?, or closed it: the run's feedback either way. */
async function settleNext($: Engine, isTaken: boolean): Promise<HcpNext | null> {
  const was = await read($, nextStep)
  if (was === null) return null
  await update($, nextStep, () => null)
  if (was.runId !== undefined) {
    void submitFeedback(
      nextPipeline,
      { runId: was.runId, edgeId: 'next-answer', value: isTaken ? 1 : 0, label: was.verdict, sourceId: 'person' },
      { scores: scoresPort($, { project }) },
    ).catch(() => undefined)
  }

  return was
}

async function openLookBack($: Engine) {
  let uncommitted: string[] | undefined
  try {
    const ran = await $.process.run(['git', '-C', cwd, 'status', '--short'], { timeoutMs: 10_000 })
    if (ran.exitCode === 0) uncommitted = ran.stdout.split('\n').map(l => l.trim()).filter(Boolean)
  } catch {
    // No git here: the section leaves it out.
  }
  const at = await $.clock.now()
  await update($, lookBack, () => ({ at, ...(uncommitted ? { uncommitted } : {}) }))
}

function actionsFor($: Engine): Actions {
  return {
    park: id => void parkCard($, id),
    partOfThis: id =>
      void (async () => {
        const card = await findCard($, id)
        if (card?.fit?.verdict !== 'beyond') return
        scoreScope($, card, 'part-of-this')
        const fit: HcpFit = { verdict: 'within', reason: 'you said so' }
        await patchCard($, id, c => ({ ...c, fit }))
        await saveDecisions($, list => list.map(d => (d.id === id ? { ...d, fit } : d)))
        await noteAsked($, `"${card.title}" is part of this.`)
      })(),
    toggleParked: () =>
      void (async () => {
        await loadParked($)
        await update($, isShowingParked, value => !value)
      })(),
    startFresh: id => void startFresh($, id).catch(() => $.ui.toast("Couldn't update the parked list.")),
    startHere: id =>
      void (async () => {
        const item = (await read($, parked)).find(p => p.id === id)
        if (!item) return
        await editParked($, list => list.filter(p => p.id !== id))
        await noteAsked($, item.title)
        $.ui.toast(sentToast(isTurnRunning))
        await deliver($, `[HCP start ${id}] ${item.prompt}`, 'now')
      })().catch(() => $.ui.toast("Couldn't update the parked list.")),
    keepParked: id =>
      void editParked($, (list, at) => list.map(p => (p.id === id ? { ...p, touchedAt: at } : p))).then(
        () => $.ui.toast('Kept.'),
        () => $.ui.toast("Couldn't update the parked list."),
      ),
    dropParked: id =>
      void editParked($, list => list.filter(p => p.id !== id)).then(
        () => $.ui.toast('Dropped.'),
        () => $.ui.toast("Couldn't update the parked list."),
      ),
    answerForGood: id => void answerForGood($, id),
    toggleTold: () => void update($, isShowingTold, value => !value),
    forgetTold: id => void forgetTold($, id).catch(() => $.ui.toast("Couldn't update what hcp keeps.")),
    whatNext: () => void whatNext($).catch(() => $.ui.toast("hcp couldn't work that out.")),
    takeNext: () =>
      void (async () => {
        const taken = await settleNext($, true)
        if (taken === null) return
        if (taken.verdict === 'answer') {
          const [first] = await openCards($)
          if (!first) return
          await update($, active, () => first.id)
          await $.ui.focus({ requestId: PANE, key: focusKey(first) }).catch(() => undefined)
        } else if (taken.verdict === 'finish') {
          $.ui.toast(sentToast(isTurnRunning))
          await deliver($, FINISH_TEXT, 'now')
        } else if (taken.verdict === 'look-back') {
          await openLookBack($)
        } else if (taken.verdict === 'parked') {
          await update($, isShowingParked, () => true)
        }
      })(),
    closeNext: () => void settleNext($, false),
    toggleLookBack: () => 
      void (async () => {
        if ((await read($, lookBack)) === null) await openLookBack($)
        else await update($, lookBack, () => null)
      })(),
    askLookBack: () =>
      void (async () => {
        $.ui.toast(sentToast(isTurnRunning))
        await deliver($, LOOK_BACK_TEXT, 'now')
      })(),
    toggleSuggesting: () =>
      void (async () => {
        let isOn = false
        await update($, isSuggesting, value => (isOn = !value))
        await saveSuggesting($, isOn)
        const isVsCode = lastSurface === 'vscode'
        if (isVsCode) $.ui.toast(isOn ? 'Suggested sessions show as buttons again.' : 'Suggested sessions go to the Parked list.')
        else $.ui.toast(isOn ? 'Tab suggestions on, minus the ones that go past what you asked.' : 'Tab suggestions off.')
      })(),
    pick: (id, value) =>
      void patchCard($, id, c => {
        const isPicked = c.picked.includes(value)
        if (c.isMulti) return { ...c, picked: isPicked ? c.picked.filter(v => v !== value) : [...c.picked, value] }

        return { ...c, picked: isPicked ? [] : [value] }
      }),
    draft: (id, text) => void drafts.set(id, text),
    answer: (id, delivery, note) => void answer($, id, delivery, note),
    dismiss: id =>
      void patchCard($, id, c => ({ ...c, status: 'dismissed', progress: undefined }))
        .then(() => refreshStatus($))
        .then(() => resolveDecision($, id, 'dismissed')),
    agree: id =>
      void (async () => {
        const decision = liveDecisions.find(d => d.id === id)
        if (!decision || decision.outcome !== 'pending') return
        await resolveDecision($, id, 'agreed', { answeredMs: (await $.clock.now()) - decision.at })
        $.ui.toast('Noted. You can still disagree later.')
      })(),
    disagree: id =>
      void (async () => {
        const decision = liveDecisions.find(d => d.id === id)
        if (!decision || (decision.outcome !== 'pending' && decision.outcome !== 'agreed')) return
        const note = (drafts.get(id) ?? '').trim()
        drafts.delete(id)
        await resolveDecision($, id, 'disagreed', { note: redact(note).slice(0, NOTE_MAX) || undefined, answeredMs: (await $.clock.now()) - decision.at })
        noteTold($, note)
        $.ui.toast(sentToast(isTurnRunning))
        await deliver(
          $,
          `[HCP ${id}] I disagree with "${decision.title}" (you chose ${decision.choice}).${note ? ` ${note}` : ''} Undo what you did on the strength of it where you can, tell me what you reverted, and check with me before choosing again.`,
          'now',
        )
      })(),
    change: (id, typed) =>
      void (async () => {
        const decision = liveDecisions.find(d => d.id === id)
        const text = (typed ?? drafts.get(`${id}:change`) ?? '').trim()
        if (!decision || (decision.outcome !== 'pending' && decision.outcome !== 'agreed')) return
        if (!text) {
          $.ui.toast('Type what to do instead, then press Enter.')

          return
        }
        drafts.delete(`${id}:change`)
        await resolveDecision($, id, 'disagreed', { change: text, answeredMs: (await $.clock.now()) - decision.at })
        noteTold($, text)
        $.ui.toast(sentToast(isTurnRunning))
        await deliver(
          $,
          `[HCP ${id}] Change "${decision.title}": instead of ${decision.choice}, ${text} Rework what you built on ${decision.choice} to match, and say what changed.`,
          'now',
        )
      })(),
    fill: id =>
      void findCard($, id).then(async card => {
        if (!card?.fix) return
        const text = card.fix.startsWith('/') ? card.fix : `! ${card.fix}`
        const { isFilled } = await $.prompt.fill({ text, mode: 'replace' })
        $.ui.toast(isFilled ? 'In your prompt box: press Enter to run it.' : `Run this yourself: ${text}`)
      }),
    runFix: id =>
      void (async () => {
        const card = await findCard($, id)
        if (!card?.fix) return
        await patchCard($, id, c => ({ ...c, progress: `Running ${card.fix}: finish it in the browser…` }))
        try {
          const ran = await $.process.run(card.fix.split(' '), { timeoutMs: 300_000 })
          if (ran.exitCode !== 0) {
            const why = ran.stderr.trim().split('\n').pop() ?? ''
            await patchCard($, id, c => ({ ...c, progress: `Login exited ${ran.exitCode}: ${clip(why, 120)}` }))

            return
          }
        } catch {
          await patchCard($, id, c => ({ ...c, progress: "Couldn't start it from here: use Put in prompt." }))

          return
        }
        await verifyAndSend($, id)
      })(),
    done: id => void verifyAndSend($, id),
    copy: (id, isRich) => void copyShare($, id, isRich),
    finish: id =>
      void patchCard($, id, c => ({ ...c, status: 'answered', answer: `Shared: ${c.title}`, progress: undefined })).then(() =>
        refreshStatus($),
      ),
    authorizeMcp: () =>
      void $.prompt.fill({ text: '/mcp', mode: 'replace' }).then(({ isFilled }) =>
        $.ui.toast(isFilled ? 'In your prompt box: press Enter, then pick the server.' : 'Run /mcp and pick the server.'),
      ),
    cant: id =>
      void (async () => {
        if (busy.has(id)) return
        busy.add(id)
        try {
          const card = await findCard($, id)
          if (!card || card.status !== 'open') return
          const withNote = { ...card, note: drafts.get(id) ?? card.note }
          const text = cantText(withNote)
          await deliver($, text, 'nntr', card.agentId)
          await patchCard($, id, c => ({ ...c, note: withNote.note, status: 'answered', delivery: 'nntr', answer: text }))
          $.ui.toast('Claude will work around it.')
          await refreshStatus($)
        } finally {
          busy.delete(id)
        }
      })(),
    setMode: next =>
      void (async () => {
        if ((await read($, mode)) === next) return
        await update($, mode, () => next)
        await deliver($, `[HCP mode] ${next}`, 'nntr')
        await refreshStatus($)
      })(),
    toggleConcise: () =>
      void (async () => {
        let isOn = false
        await update($, isConcise, value => (isOn = !value))
        await deliver($, `[HCP concise] ${isOn ? 'on' : 'off'}`, 'nntr')
      })(),
    togglePhone: () => void read($, isPhone).then(isOn => setPhone($, !isOn)),
    steer: steer => void pressSteer($, steer),
    holdAgain: toolUseId => void holdAgain($, toolUseId),
    quick: kind =>
      void (async () => {
        if (kind === 'yes' || kind === 'no') {
          $.ui.toast(sentToast(isTurnRunning))
          await deliver($, kind === 'yes' ? 'Yes.' : 'No.', 'now')
        } else {
          const text = kind === 'ack' ? '👍 Seen.' : kind === 'yes-nntr' ? 'Yes.' : 'No.'
          await deliver($, `[HCP · NNTR] ${text}`, 'nntr')
          $.ui.toast('Noted. Claude sees it without replying.')
        }
      })(),
    quickDraft: text => void (quickDraftText = text),
    quickSend: (delivery, typed) =>
      void (async () => {
        const { rest, added } = await attachFrom($, (typed ?? quickDraftText).trim())
        const attached = await read($, outbox)
        if (!rest && attached.length === 0) {
          $.ui.toast('Type a message first.')

          return
        }
        quickDraftText = ''
        // The field clears before the engine is asked, since a mid-turn prompt resolves late.
        await update($, quickSent, n => n + 1)
        if (!rest && added > 0) {
          $.ui.toast(`Attached ${added}. Type a message and press Enter to send with it, or Send as NNTR.`)

          return
        }
        const text = (rest || 'See the attached pictures.') + attachedText(attached)
        if (attached.length > 0) await update($, outbox, () => [])
        if (delivery === 'later') {
          const when = await later($)
          await schedule($, { kind: 'prompt', text, dueAt: when.dueAt })
          $.ui.toast(`Will send ${when.label}.`)
        } else if (delivery === 'nntr') {
          await deliver($, `[HCP · NNTR] ${text}`, 'nntr')
          $.ui.toast('Noted. Claude sees it without replying.')
        } else {
          $.ui.toast(sentToast(isTurnRunning))
          await noteAsked($, text)
          noteTold($, rest)
          await deliver($, text, 'now')
        }
      })(),
    sendQueued: id =>
      void (async () => {
        timers.get(id)?.cancel()
        await fire($, id)
      })(),
    cancelQueued: id =>
      void (async () => {
        timers.get(id)?.cancel()
        timers.delete(id)
        await update($, queue, list => list.filter(q => q.id !== id))
      })(),
    clearHistory: () => void update($, cards, list => list.filter(c => c.status === 'open')),
    reach: (id, choice, note) => void answerReach($, id, choice, note),
    revokeGrant: id =>
      void update($, grants, list => list.filter(g => g.id !== id)).then(() => $.ui.toast('Grant revoked: similar calls get a card again.')),
    slide: (id, step) =>
      void patchCard($, id, c => {
        const count = c.media?.length ?? 0

        return count === 0 ? c : { ...c, slide: ((((c.slide ?? 0) + step) % count) + count) % count }
      }),
    slideNote: (id, at, text, isKept) => {
      slideDrafts.set(`${id}:${at}`, text)
      if (isKept) void patchCard($, id, c => ({ ...c, slideNotes: { ...c.slideNotes, [String(at)]: text.trim() } }))
    },
    openMedia: media => void openFile($, media.video ?? media.path, media.video === undefined),
    openImage: path => void openFile($, path, true),
    unattach: at => void update($, outbox, list => list.filter((_, i) => i !== at)),
    clearAttachments: () => void update($, outbox, () => []),
    clearFromYou: () => void update($, fromYou, () => []),
    openLink: href => {
      if (!/^(https?:\/\/|mailto:|file:\/\/)/i.test(href)) {
        $.ui.toast(`Not a link hcp opens: ${clip(href, 60)}`)

        return
      }
      void $.process.run(['open', href], { timeoutMs: 10_000 }).then(
        ran => ran.exitCode === 0 || $.ui.toast(`Couldn't open ${clip(href, 60)}`),
        () => $.ui.toast(`Open it yourself: ${href}`),
      )
    },
    pinEvidence: id => void update($, evidence, list => list.map(e => (e.id === id ? { ...e, isPinned: !e.isPinned } : e))),
    dropEvidence: id => void update($, evidence, list => dropEvidence(list, id)),
    addLink: text =>
      void (async () => {
        const link = parseTypedLink(text)
        if (!link) {
          $.ui.toast('Paste a URL (https, mailto or file), then a label.')

          return
        }
        linkSent += 1
        const [id] = await addEvidence($, [link], { source: 'you' })
        if (id === undefined) return
        await update($, evidence, list => list.map(e => (e.id === id ? { ...e, isPinned: true } : e)))
        await update($, isAddingLink, () => false)
        await deliver($, addedLinkNote(link, id), 'nntr')
        $.ui.toast(`Pinned as ${id}. Claude knows.`)
      })(),
    toggleAllEvidence: () => void update($, showAllEvidence, value => !value),
    toggleAddLink: () => void update($, isAddingLink, value => !value),
    toggleLayoutAsk: () => void update($, isAskingLayout, value => !value),
    askLayout: text =>
      void (async () => {
        if (!text.trim()) {
          $.ui.toast('Describe the change first, then press Enter.')

          return
        }
        $.ui.toast(sentToast(isTurnRunning))
        await deliver($, layoutRequestText(text), 'now')
      })(),
    undoLayout: () =>
      void layoutTool($, { action: 'undo' }).then(text => $.ui.toast(text === 'Nothing to undo.' ? text : 'Layout undone.')),
    resetLayout: () => void layoutTool($, { action: 'reset' }).then(() => $.ui.toast('Default layout.')),
    clearStale: () => void update($, evidence, list => list.filter(e => e.status !== 'stale')),
    move: step =>
      void (async () => {
        const open = await openCards($)
        if (open.length === 0) return
        const current = await read($, active)
        const at = Math.max(0, open.findIndex(c => c.id === current))
        const next = open[(((at + step) % open.length) + open.length) % open.length]!
        await update($, active, () => next.id)
        await $.ui.focus({ requestId: PANE, key: focusKey(next) }).catch(() => undefined)
      })(),
  }
}

/** A tool's `media`, made into pictures, and the paths that weren't there to tell Claude about. */
async function mediaFields($: Engine, input: Record<string, unknown>) {
  const wanted = parseMedia(input.media)
  if (wanted.length === 0) return { fields: {}, note: '' }
  const resolved = await Promise.all(
    wanted.map(async item => {
      const [path] = await existing($, [item.path])

      return path === undefined ? undefined : { ...item, path }
    }),
  )
  const found = resolved.filter((item): item is NonNullable<typeof item> => item !== undefined)
  const missing = wanted.filter((_, at) => resolved[at] === undefined).map(item => item.path)
  const media = await expandAll($, found)
  const layout: HcpCard['layout'] =
    input.layout === 'grid' || input.layout === 'slides' ? input.layout : media.length > 4 ? 'slides' : 'grid'
  const note = missing.length > 0 ? ` Not on the card, no such image or video file: ${missing.join(', ')}.` : ''

  return { fields: media.length > 0 ? { media, layout } : {}, note }
}

/** Thumbnail bytes where pictures draw as Svg; the terminal's Image reads its files itself. */
async function thumbsFor($: Engine, surface: RenderSurface, media: readonly HcpMedia[]) {
  return surface === 'terminal' ? new Map<string, string>() : thumbnails($, media)
}

async function snapshot($: Engine, surface: RenderSurface): Promise<Snapshot> {
  lastSurface = surface
  const at = await $.clock.now()
  const all = await read($, cards)
  const open = all.filter(c => c.status === 'open')
  const current = await read($, active)
  const attached = await read($, outbox)
  const pasted = await read($, fromYou)
  const live = (await read($, grants)).filter(g => g.expiresAt > at)
  const shown = [...open.flatMap(c => c.media ?? []), ...attached, ...pasted]

  return {
    cards: all,
    queue: await read($, queue),
    mode: await read($, mode),
    isConcise: await read($, isConcise),
    isPhone: await read($, isPhone),
    quickSent: await read($, quickSent),
    laterLabel: smartLater(at, offset).label,
    needsAuth: await readNeedsAuth($),
    formatAt: ms => formatLocal(ms, offset, at),
    active: open.some(c => c.id === current) ? current : open[0]?.id,
    outbox: attached,
    fromYou: pasted,
    surface,
    thumbs: await thumbsFor($, surface, shown),
    openImage: path => void openFile($, path, true, surface),
    grants: live,
    outward: (await read($, outward)).filter(o => o.verdict !== 'pass').slice(-8).reverse(),
    now: at,
    // Read through the atom, so the pane redraws when a decision changes.
    decided: (await read($, decisions)).filter(d => d.source === 'decided').slice(-5).reverse(),
    evidence: rankEvidence(
      await read($, evidence),
      open.map(c => c.id),
    ),
    showAllEvidence: await read($, showAllEvidence),
    linkSent,
    ...(await (async () => {
      const file = await read($, layout)

      return { layout: file.current, canUndoLayout: file.previous !== undefined }
    })()),
    isAddingLink: await read($, isAddingLink),
    isAskingLayout: await read($, isAskingLayout),
    steers: await read($, steerSet),
    project,
    asked: await read($, asked),
    parked: (await read($, parked)).filter(p => p.startedAt === undefined).reverse(),
    isShowingParked: await read($, isShowingParked),
    told: inForce(await read($, told), project),
    isShowingTold: await read($, isShowingTold),
    isSuggesting: await read($, isSuggesting),
    next: await read($, nextStep),
    lookBack: await read($, lookBack),
    alone: (await read($, decisions)).filter(d => d.source === 'decided'),
  }
}

/** The evidence tool: add, update by id (or href), drop. */
async function evidenceTool($: Engine, input: Record<string, unknown>): Promise<string> {
  const action = input.action
  if (action !== 'add' && action !== 'update' && action !== 'drop') return 'evidence needs `action`: add, update or drop.'
  const items = Array.isArray(input.items) ? (input.items as Record<string, unknown>[]) : []
  const problems: string[] = []
  const ids: string[] = []
  const at = await $.clock.now()
  const forOf = (item: Record<string, unknown>) => (typeof item.for === 'string' && item.for.trim() ? item.for.trim() : undefined)

  if (action === 'add') {
    for (const item of items) {
      const [link] = parseLinks([item])
      if (!link) {
        problems.push(`Skipped ${typeof item.href === 'string' ? item.href : 'an item'}: needs an https, mailto or file href.`)
        continue
      }
      const cardId = forOf(item)
      ids.push(...(await addEvidence($, [link], { source: 'claude', ...(cardId !== undefined ? { cardId } : {}) })))
    }

    return evidenceText('add', ids, problems)
  }

  const list = await read($, evidence)
  for (const item of items) {
    const wantedId = typeof item.id === 'string' ? item.id.trim() : undefined
    const byId = wantedId === undefined ? undefined : list.find(e => e.id === wantedId)
    // Without an id, the href names the entry; with one that matches nothing, it's an error, not a guess.
    const byHref =
      wantedId === undefined && typeof item.href === 'string'
        ? list.find(e => normalizeHref(e.href) === normalizeHref(item.href as string))
        : undefined
    const found = byId ?? byHref
    if (!found) {
      problems.push(`No entry ${wantedId ?? (typeof item.href === 'string' ? `for ${item.href}` : 'named')}; use add.`)
      continue
    }
    if (action === 'drop') {
      await update($, evidence, l => dropEvidence(l, found.id))
    } else {
      const [link] = parseLinks([{ href: typeof item.href === 'string' ? item.href : found.href, label: item.label, why: item.why }])
      if (!link) {
        problems.push(`Skipped ${found.id}: the new href isn't https, mailto or file.`)
        continue
      }
      const cardId = forOf(item)
      await update($, evidence, l =>
        updateEvidence(
          l,
          found.id,
          {
            href: link.href,
            ...(typeof item.label === 'string' && item.label.trim() ? { label: link.label } : {}),
            ...(typeof item.why === 'string' ? { why: link.why ?? '' } : {}),
            ...(cardId !== undefined ? { cardId } : {}),
          },
          at,
        ),
      )
    }
    ids.push(found.id)
  }

  return evidenceText(action, ids, problems)
}

const DEFAULT_EXTENSION = '~/.claude/hcp.json'

/**
 * Layers the extension files over the base: `HCP_EXTENSIONS` (paths joined by
 * `:`, read in order) or else ~/.claude/hcp.json. A missing default is fine;
 * a missing named file or a malformed one is reported in a toast.
 */
async function loadExtensions($: Engine) {
  const home = (await $.env.get('HOME')) ?? ''
  const named = (await $.env.get('HCP_EXTENSIONS'))?.trim()
  const paths = named ? named.split(':').filter(Boolean) : [DEFAULT_EXTENSION]
  const loaded: Partial<Extension>[] = []
  const problems: string[] = []
  for (const path of paths) {
    const full = path.startsWith('~/') ? `${home}/${path.slice(2)}` : path
    let json: string
    try {
      json = await $.fs.read(full)
    } catch {
      if (named) problems.push(`${path}: can't read it`)
      continue
    }
    const parsed = parseExtension(json)
    loaded.push(parsed.extension)
    problems.push(...parsed.problems.map(p => `${path}: ${p}`))
  }
  applyExtensions(loaded)
  $.ui.invalidate('tool.describe')
  if (problems.length > 0) $.ui.toast(`hcp extension: ${problems.join('; ')}`, { timeoutMs: 15_000 })
}

export const register: Register = (on, options) => {
  useOptions(options)
  on('session.start', async ($, e, next) => {
    try {
      const zone = await $.process.run(['date', '+%z'], { timeoutMs: 5000 })
      offset = parseOffset(zone.stdout) ?? offset
    } catch {
      // No process access (tests, a restricted host): keep the environment's own offset.
    }
    await loadExtensions($)
    await loadLayout($)
    sessionId = await $.session.id().catch(() => 'session')
    repo = e.cwd.replace(/\/+$/, '').split('/').pop() || undefined
    cwd = e.cwd
    project = projectOf(e.cwd)
    isAttended = e.isInteractive
    await loadMemory($)
    bindInterrupts(() => notesFor(interruptRows(), project, Date.now()))
    const steerFile = await readSteers($, project)
    if (steerFile !== undefined && steerFile.steers.length > 0) {
      await update($, steerSet, () => steerFile.steers)
      steerRunId = steerFile.runId
    }
    void maybeBuildSteers($)
    liveDecisions = await read($, decisions)
    bindSession(() => liveDecisions)
    await loadAreas($)
    await loadHistory($)
    await initObservability($)
    await loadParked($)
    await loadTold($)
    const wantsSuggestions = await readSuggesting($)
    await update($, isSuggesting, () => wantsSuggestions)

    await Promise.all([
      $.tool.register(withTweak(ASK_TOOL)),
      $.tool.register(withTweak(HANDOFF_TOOL)),
      $.tool.register(withTweak(SHARE_TOOL)),
      $.tool.register(withTweak(DECIDED_TOOL)),
      $.tool.register(withTweak(PIPELINE_TOOL)),
      $.tool.register(withTweak(EVIDENCE_TOOL)),
      $.tool.register(withTweak(LAYOUT_TOOL)),
      $.tool.register(withTweak(PARK_TOOL)),
      $.command.register({
        name: 'hcp',
        description: 'Open the HCP pane: cards waiting on you, quick replies, steers, mode',
        argumentHint: '[pairing|heads-down|away|rest|phone|clear|shadow|areas]',
      }),
      $.command.register({
        name: 'nntr',
        description: 'Tell Claude something it should take in without replying',
        argumentHint: '<note>',
        immediate: true,
      }),
      $.command.register({
        name: 'later',
        description: 'Send Claude a message later: 30m, 2h, 9am, 14:30, tomorrow, or smart by default',
        argumentHint: '[when] <message>',
      }),
    ])

    // A dialog that was up when the module last stopped is gone: its card takes answers again.
    if ((await read($, cards)).some(c => c.isInDialog)) await update($, cards, list => list.map(c => (c.isInDialog ? { ...c, isInDialog: undefined } : c)))
    for (const card of await read($, cards)) {
      if (card.kind === 'handoff' && card.toolUseId) handoffCalls.add(card.toolUseId)
      if (card.kind === 'reach' && card.toolUseId) heldCalls.add(card.toolUseId)
    }
    for (const item of await read($, queue)) await arm($, item)
    await refreshStatus($)

    return next(e)
  })

  // Whether the main conversation is mid-turn decides what a press is told: sent, or queued.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      isTurnRunning = true
      turnCalls = []
    }

    return next(e)
  })
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      isTurnRunning = false
      lastReply = clip(e.answer.trim(), 3000)
      // The person stopped it: what was on screen is kept until they say why, in their next message.
      if (e.isAborted) {
        pendingStop = { at: await $.clock.now(), kind: 'aborted', session: sessionId, doing: clip(e.answer.replace(/\s+/g, ' '), 300), calls: turnCalls }
      }
      // The links Claude wrote inline stay reachable in the reel once the reply scrolls away.
      void harvestInto($, e.answer, { source: 'harvest' })
    }

    return next(e)
  })

  on('tool.call', { tool: /^mcp__hcp__layout$/ }, async ($, e) => ({
    result: await layoutTool($, e as unknown as Record<string, unknown>),
  })).catch(() => ({ deny: 'hcp could not change the layout; tell the person in a line.' }))

  on('tool.call', { tool: /^mcp__hcp__park$/ }, async ($, e) => {
    const input = e as unknown as Record<string, unknown>
    if (typeof input.title !== 'string' || !input.title.trim() || typeof input.prompt !== 'string' || !input.prompt.trim()) {
      return { deny: 'park needs a `title` and the `prompt` that would start it.' }
    }
    const item = await park($, { title: input.title, prompt: input.prompt, source: 'claude', ...(typeof input.why === 'string' && input.why.trim() ? { why: input.why.trim() } : {}) })

    return { result: `Parked as ${item.id}; no need to mention it.` }
  }).catch(() => ({ deny: 'hcp could not park it; name it in one line at the end instead.' }))

  // VS Code's own "start a session for this" button is the same push in another place: it goes on the list.
  on('tool.call', { tool: /^mcp__claude-vscode__suggestSession$/ }, async ($, e, next) => {
    const input = e as unknown as Record<string, unknown>
    if ((await read($, isSuggesting)) || typeof input.title !== 'string' || typeof input.prompt !== 'string') return next(e)
    const item = await park($, { title: input.title, prompt: input.prompt, source: 'suggestion' })

    return { result: `hcp put this on the person's Parked list as ${item.id} instead of showing a button. They'll see it when they look; no need to mention it.` }
  }).catch(($, e, next) => next(e))

  // The prompt box suggests nothing unless the person turned that on. Declined here, it isn't even generated.
  // VS Code's own suggestions fire neither this nor `prompt.suggest` (seen in 2.1.358): the pane names its setting instead.
  on('ui.offer', { kind: 'suggestion' }, async ($, e, next) => ((await read($, isSuggesting)) ? next(e) : { isShown: false }))

  // Turned on, a suggestion still has to stay inside what they asked for. Other plugins' own are theirs.
  on('prompt.suggest', async ($, e, next) => {
    if (e.origin.kind !== 'suggestion') return next(e)
    if (!(await read($, isSuggesting))) return { isShown: false }
    const fit = await judgeScope($, { title: e.text }, 'suggestion').catch(() => undefined)

    return fit?.verdict === 'beyond' ? { isShown: false } : next(e)
  })

  on('tool.call', { tool: /^mcp__hcp__evidence$/ }, async ($, e) => ({
    result: await evidenceTool($, e as unknown as Record<string, unknown>),
  })).catch(() => ({ deny: 'hcp could not change the reel; carry on.' }))

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)

    return { sections: [...composed.sections, { id: 'hcp:protocol', text: protocolText(toldAtStart), scope: 'session' as const }] }
  })

  // Every call: anything that may reach people goes through the reach contract first.
  on('tool.call', async ($, e, next) => {
    if (e.tool.startsWith(TOOL_PREFIX)) return next(e)

    return (await guard($, e, () => next(e))) as Awaited<ReturnType<typeof next>>
  }).catch(($, e, next) => {
    if (next.called) return next(e)
    // The guard failed before the call ran: one that notifies people stays held.
    const facts = classifyCall(e.tool, e as unknown as Record<string, unknown>, reachTags(), me())

    return facts.level === 'notifies'
      ? { deny: `[hcp] Held: hcp couldn't check this ${facts.channel} call. Ask the person with mcp__hcp__ask (the text in \`draft\`) before trying again.` }
      : next(e)
  })

  // A call the person approved on a card, or a grant covers, needs no second prompt. A deny stays a deny.
  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    const why = e.tool_use_id === undefined ? undefined : passes.get(e.tool_use_id)

    return why !== undefined && verdict.decision === 'ask' ? { ...verdict, decision: 'allow' as const, reason: why } : verdict
  })

  // Claude reads the contract before it calls: tools that notify people say so.
  on('tool.describe', async ($, e, next) => {
    const described = await next(e)
    if (e.tool === 'Bash') {
      return { ...described, description: `${described.description}\n\nhcp holds commands that notify people (gh issue/pr comments, mail, chat webhooks) until the person approves the exact content on a card, unless nobody else would be told (hcp asks GitHub who is on the repo: name it with -R owner/name), they just said yes to it on a card, a permission rule in their Claude Code settings allows the command or their record on like calls here lets it through.` }
    }
    if (!e.tool.startsWith('mcp__') || e.tool.startsWith(TOOL_PREFIX)) return described
    const facts = classifyCall(e.tool, {}, reachTags())
    if (facts.level !== 'notifies') return described

    return { ...described, description: `${described.description} (hcp: this notifies people, so a call is held for the person's OK on a card unless a grant covers it. Make the call; don't ask first.)` }
  })

  on('tool.call', { tool: 'mcp__hcp__ask' }, async ($, e) => {
    const input = e as unknown as Record<string, unknown>
    const options = parseOptions(input.options)
    if (typeof input.title !== 'string' || options.length < 2) {
      return { deny: 'ask needs a `title` and at least two `options` of { value, label }.' }
    }
    const isMulti = input.multi === true
    const wanted = Array.isArray(input.recommended)
      ? input.recommended
      : typeof input.recommended === 'string'
        ? [input.recommended]
        : []
    const picked = options.map(o => o.value).filter(v => wanted.includes(v))
    const reach = ['local', 'own', 'shared', 'notifies'].includes(input.reach as string) ? (input.reach as HcpDecision['reach']) : undefined
    const reversible = typeof input.reversible === 'boolean' ? input.reversible : undefined
    const n = (await read($, seq)) + 1
    // A choice that can't be undone or reaches others is picked before the recommendation shows.
    const blind: HcpCard['blind'] =
      picked.length === 0
        ? undefined
        : floorOf({ reach, reversible }) !== undefined
          ? 'stakes'
          : !isMulti && hashToUnit(`${sessionId}:c${n}:probe`) < PROBE_RATE
            ? 'probe'
            : undefined
    const isWaiting = floorOf({ reach, reversible }) !== undefined
    const kind = typeof input.kind === 'string' && input.kind.trim() ? input.kind.trim() : 'general'
    const changed = typeof input.changed === 'string' && input.changed.trim() ? clip(input.changed.trim(), 300) : undefined
    const detail = [typeof input.detail === 'string' ? input.detail : '', changed ? `Asked again: ${changed}` : ''].filter(Boolean).join(' ')
    // A yes to something final or shared is for that once, so those are always asked.
    const before =
      isWaiting || changed
        ? undefined
        : await settledBefore($, { title: input.title, ...(detail ? { detail } : {}), kind, options: options.map(o => o.label) }).catch(() => undefined)
    if (before !== undefined) {
      const { answer: was, runId } = before
      const at = await $.clock.now()
      const decision = await recordDecision($, {
        id: await nextDecidedId($),
        source: 'decided',
        kind,
        title: input.title,
        choice: was.answer,
        alternatives: options.map(o => o.label),
        why: `you said so before: ${clip(was.title, 80)}`,
        settled: { key: was.key, ...(runId ? { runId } : {}), toolUseId: e.tool_use_id },
      })

      return { result: settledText(decision.id, was, at) }
    }
    const meanwhile = !isWaiting && typeof input.meanwhile === 'string' && input.meanwhile.trim() ? clip(input.meanwhile.trim(), 200) : undefined
    const pictures = await mediaFields($, input)
    const card = await postCard($, {
      ...blank,
      kind: 'ask',
      ...(isWaiting ? { isWaiting } : {}),
      ...(meanwhile ? { meanwhile } : {}),
      toolUseId: e.tool_use_id,
      ...(e.agentId !== undefined ? { agentId: e.agentId } : {}),
      title: input.title,
      ...(detail ? { detail } : {}),
      ...(typeof input.draft === 'string' ? { draft: input.draft } : {}),
      options,
      isMulti,
      picked: blind ? [] : isMulti ? picked : picked.slice(0, 1),
      ...(blind ? { blind, recommended: isMulti ? picked : picked.slice(0, 1) } : {}),
      ...pictures.fields,
      ...linkFields(input),
    })
    const evidenceIds = await keepCardLinks($, card, card.draft)
    const recommended = options.find(o => (card.recommended ?? card.picked).includes(o.value))
    await recordDecision($, {
      ...(evidenceIds.length > 0 ? { evidence: evidenceIds } : {}),
      id: card.id,
      source: 'ask',
      kind,
      title: card.title,
      ...(recommended ? { choice: recommended.label } : {}),
      alternatives: options.map(o => o.label),
      ...(reach ? { reach } : {}),
      ...(reversible !== undefined ? { reversible } : {}),
      ...(meanwhile ? { meanwhile } : {}),
      ...(blind ? { blind } : {}),
    })
    void markScope($, card.id, { title: card.title, ...(card.detail ? { detail: card.detail } : {}), options: options.map(o => o.label) }, 'card').catch(() => undefined)

    return { result: ((await inDialog($, card.id, c => askInDialog($, c))) ?? (await unansweredText($, card))) + pictures.note }
  }).catch(() => ({ deny: 'hcp could not post the card; ask in prose this time.' }))

  on('tool.call', { tool: /^mcp__hcp__decided$/ }, async ($, e) => {
    const input = e as unknown as Record<string, unknown>
    if (typeof input.title !== 'string' || typeof input.choice !== 'string' || typeof input.kind !== 'string') {
      return { deny: 'decided needs `title`, `choice` and `kind`.' }
    }
    const id = await nextDecidedId($)
    const evidenceIds = await keepCardLinks($, { id, ...linkFields(input) })
    const decision = await recordDecision($, {
      ...(evidenceIds.length > 0 ? { evidence: evidenceIds } : {}),
      id,
      source: 'decided',
      kind: input.kind.trim() || 'general',
      title: input.title,
      choice: input.choice,
      alternatives: Array.isArray(input.alternatives) ? input.alternatives.filter((a): a is string => typeof a === 'string') : [],
      ...(typeof input.why === 'string' ? { why: input.why } : {}),
      ...(typeof input.reversible === 'boolean' ? { reversible: input.reversible } : {}),
      ...(['local', 'own', 'shared', 'notifies'].includes(input.reach as string) ? { reach: input.reach as HcpDecision['reach'] } : {}),
    })

    void markScope($, decision.id, { title: decision.title, choice: input.choice, ...(decision.why ? { why: decision.why } : {}) }, 'decided').catch(() => undefined)

    return { result: `Recorded ${decision.id}. Carry on; the person can disagree from the pane ("[HCP ${decision.id}] I disagree …").` }
  }).catch(() => ({ result: 'hcp could not record it; carry on.' }))

  on('tool.call', { tool: /^mcp__hcp__pipeline$/ }, async ($, e) => ({
    result: await pipelineTool($, e as unknown as Record<string, unknown>, judge()),
  })).catch(() => ({ deny: 'hcp could not run the pipeline action.' }))

  on('tool.call', { tool: 'mcp__hcp__handoff' }, async ($, e) => {
    const input = e as unknown as Record<string, unknown>
    if (typeof input.title !== 'string') return { deny: 'handoff needs a `title`.' }
    const pictures = await mediaFields($, input)
    const card = await postCard($, {
      ...blank,
      kind: 'handoff',
      toolUseId: e.tool_use_id,
      ...(e.agentId !== undefined ? { agentId: e.agentId } : {}),
      title: input.title,
      ...(typeof input.detail === 'string' ? { detail: input.detail } : {}),
      ...(typeof input.fix === 'string' ? { fix: input.fix } : {}),
      ...pictures.fields,
      ...linkFields(input),
    })
    await keepCardLinks($, card)
    void $.ui.notify(card.title, { title: 'Claude needs you' })

    return { result: ((await inDialog($, card.id, c => handoffInDialog($, c))) ?? (await unansweredText($, card))) + pictures.note }
  }).catch(() => ({ deny: 'hcp could not post the card; ask in prose this time.' }))

  on('tool.call', { tool: 'mcp__hcp__share' }, async ($, e) => {
    const input = e as unknown as Record<string, unknown>
    if (typeof input.title !== 'string' || typeof input.text !== 'string') {
      return { deny: 'share needs a `title` and the `text` to paste.' }
    }
    const pictures = await mediaFields($, input)
    const card = await postCard($, {
      ...blank,
      kind: 'share',
      toolUseId: e.tool_use_id,
      ...(e.agentId !== undefined ? { agentId: e.agentId } : {}),
      title: input.title,
      draft: input.text,
      ...(typeof input.audience === 'string' ? { audience: input.audience } : {}),
      ...pictures.fields,
      ...linkFields(input),
    })
    await keepCardLinks($, card, input.text)

    return { result: ((await read($, isPhone)) ? phoneShareText(card) : postedText(card)) + pictures.note }
  }).catch(() => ({ deny: 'hcp could not post the card; print the text this time.' }))

  // Pictures pasted into the prompt box also show in the pane. The prompt passes on unchanged
  // and unawaited work; the reads start first, since the engine answers them only in flight.
  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer' && !e.command) void noteRedirect($, e.text).catch(() => undefined)
    // The desktop app, VS Code and the phone hand the person's words over as `sdk` or `bridge`.
    if (['composer', 'sdk', 'bridge'].includes(e.origin.kind) && !e.command && !e.text.startsWith('[HCP')) {
      await noteAsked($, e.text).catch(() => undefined)
      noteTold($, e.text)
      await update($, nextStep, () => null)
    }
    const images = (e.attachments ?? []).filter(a => a.type === 'image')
    if (images.length === 0 || e.origin.kind !== 'composer') return next(e)
    const reads = images.map(a =>
      a.id === undefined
        ? Promise.resolve(undefined)
        : $.prompt.media({ id: a.id }).then(
            media => (media.base64 === undefined ? undefined : media),
            () => undefined,
          ),
    )
    const result = await next(e)
    void mirrorPasted($, images, reads).catch(() => undefined)

    return result
  })

  // Searching for an unauthorized server's tools is the moment it matters: raise its handoff then.
  on('tool.call', { tool: 'ToolSearch' }, async ($, e, next) => {
    const ran = await next(e)
    const query = e.query.toLowerCase()
    for (const server of await readNeedsAuth($)) {
      if (query.includes(server.toLowerCase())) await raiseMcpHandoff($, server, e.agentId)
    }

    return ran
  }).catch(($, e, next) => next(e))

  // An expired login fails a Bash call: raise a handoff instead of letting Claude debug it.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined) return ran
    const result = ran.result as { stdout?: unknown; stderr?: unknown } | undefined
    const scanned = ran.isError ? (ran.text ?? '') : typeof result?.stderr === 'string' ? result.stderr : ''
    const name = detectService(e.command, scanned)
    if (name !== undefined) await raiseAuthHandoff($, name, e.tool_use_id, e.command, e.agentId)
    // A PR, issue or deploy a CLI just made prints its URL once: keep it.
    if (LINK_COMMANDS.test(e.command) && !ran.isError) {
      const out = [typeof result?.stdout === 'string' ? result.stdout : '', typeof result?.stderr === 'string' ? result.stderr : ''].join('\n')
      const label = commandLabel(e.command)
      await addEvidence(
        $,
        harvestLinks(out).map(l => ({ ...l, label: l.label === l.href || /^[\w.-]+\//.test(l.label) ? `${label}: ${l.label}` : l.label })),
        { source: 'tool', toolUseId: e.tool_use_id },
      ).catch(() => undefined)
    }

    return ran
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'hcp' }, async ($, e) => {
    const arg = e.args.trim()
    if (arg === 'pairing' || arg === 'heads-down' || arg === 'away' || arg === 'rest') {
      actionsFor($).setMode(arg as HcpMode)

      return { text: `HCP mode: ${arg}.` }
    }
    if (arg === 'phone' || arg === 'phone on' || arg === 'phone off') {
      const isOn = arg === 'phone' ? !(await read($, isPhone)) : arg === 'phone on'
      await setPhone($, isOn)

      return {
        text: isOn
          ? "HCP phone is on: questions, handoffs and held calls also open Claude Code's question dialog, which reaches your phone. /hcp phone turns it off."
          : 'HCP phone is off: cards only.',
      }
    }
    if (arg === 'shadow') return { text: shadowReport(liveDecisions) }
    if (arg === 'areas' || arg === 'areas look') {
      const text = arg === 'areas' ? areasText($, pastDecisions()) : growAreas($, true)

      return { text: await text.catch((error: unknown) => (error as Error).message) }
    }
    if (arg === 'clear') {
      await update($, cards, list => list.filter(c => c.status === 'open'))

      return { text: 'HCP history cleared.' }
    }
    // Asked for, the pane takes the keyboard so its keys work at once; new cards never take it.
    const opened = await $.ui.open({ id: PANE, title: 'HCP', focus: true })

    return { text: opened.isPlaced ? 'HCP pane opened.' : 'HCP' }
  })

  on('command.run', { command: 'nntr' }, async ($, e) => {
    const note = e.args.trim()
    if (!note) return { text: 'Usage: /nntr <note>. Claude takes it in without replying.' }

    return { text: `[HCP · NNTR] ${note}` }
  })

  on('command.run', { command: 'later' }, async ($, e) => {
    const [first = '', ...rest] = e.args.trim().split(/\s+/)
    const at = await $.clock.now()
    const parsed = parseWhen(first, at, offset)
    const when = parsed ?? smartLater(at, offset)
    const text = (parsed ? rest.join(' ') : e.args).trim()
    if (!text) return { text: 'Usage: /later [30m|2h|9am|14:30|tomorrow] <message>' }
    await schedule($, { kind: 'prompt', text, dueAt: when.dueAt })

    return { text: `Scheduled for ${when.label}, not for now: "${clip(text, 80)}"` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    inbox($.ui.resolve(e), await snapshot($, e.surface), actionsFor($)),
  )

  // Where no surface places the pane (VS Code may not), /hcp draws the inbox inline.
  on('ui.render', { component: 'CommandOutput', props: { command: 'hcp' } }, async ($, e, next) => {
    const isPlaced = (await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)
    if (isPlaced || e.props.text !== 'HCP') return next(e)

    return inbox($.ui.resolve(e), await snapshot($, e.surface), actionsFor($))
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.props.isExpanded) return next(e)
    if (!e.props.tool.startsWith(TOOL_PREFIX)) {
      const row = (await read($, outward)).find(o => o.toolUseId === e.props.tool_use_id)
      if (!row || row.verdict === 'pass') return next(e)
      const els = $.ui.resolve(e)
      const { Box } = els

      return (
        <Box flexDirection="column">
          {await next(e)}
          {reachBadge(els, row, await $.clock.now())}
        </Box>
      )
    }
    const card = (await read($, cards)).find(c => c.toolUseId === e.props.tool_use_id)
    const spared = card ? undefined : (await read($, decisions)).find(d => d.settled?.toolUseId === e.props.tool_use_id)
    if (spared) return settledRow($.ui.resolve(e), spared, actionsFor($))
    if (!card) return next(e)
    return cardView($.ui.resolve(e), card, actionsFor($), {
      openImage: path => void openFile($, path, true, e.surface),
      surface: e.surface,
      laterLabel: smartLater(await $.clock.now(), offset).label,
      thumbs: await thumbsFor($, e.surface, card.media ?? []),
    })
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (e.props.isExpanded) return next(e)
    if (e.props.tool.startsWith(TOOL_PREFIX)) {
      const { Box } = $.ui.resolve(e)

      return <Box />
    }
    if (!handoffCalls.has(e.props.tool_use_id) && !heldCalls.has(e.props.tool_use_id)) return next(e)
    const card = (await read($, cards)).find(c => c.toolUseId === e.props.tool_use_id)
    if (!card) return next(e)
    const els = $.ui.resolve(e)
    const { Box } = els

    const laterLabel = smartLater(await $.clock.now(), offset).label

    return (
      <Box flexDirection="column">
        {await next(e)}
        {cardView(els, card, actionsFor($), { surface: e.surface, laterLabel, thumbs: new Map(), openImage: path => void openFile($, path, true, e.surface) })}
      </Box>
    )
  })
}
