// The reach contract: which tool calls reach other people, and what hcp does
// about each one. Rules and tags answer most calls with no network; a
// decision pipeline (dipseth/decision-pipeline) judges the rest: Jev estimates,
// code decides, and the person's answer on a card lands back on the gate.

import { definePipeline, sha256Hex, stableStringify, z } from './vendor/dp.js'
import type { Distributions, NodeRunArgs } from './vendor/dp.js'

/**
 * `local`: stays on this machine. `own`: the person's own accounts, nobody
 * told. `shared`: others can see it. `notifies`: a person gets a message.
 */
export type ReachLevel = 'local' | 'own' | 'shared' | 'notifies'

export const LEVELS: readonly ReachLevel[] = ['local', 'own', 'shared', 'notifies']

/** What the rules could tell about one call, before any model looks at it. */
export type CallFacts = {
  tool: string
  /** What it goes through: `gh issue comment`, `weReci send_recipe_email`. */
  channel: string
  /** Who or where it reaches, as the input names them: repos, issues, addresses. */
  audience: string[]
  /** The words that go out, redacted and clipped. */
  content: string
  /** Undefined when the rules can't tell: the judge is asked. */
  level?: ReachLevel
  /** `tag`: the person's hcp.json said so; `rule`: hcp's built-in table. */
  source: 'tag' | 'rule' | 'none'
  why: string
}

/** A standing approval for calls like one the person sent, until `expiresAt`. */
export type GrantFacts = { channel: string; audience: string[]; intent: string; example: string }

/** One rule from hcp.json's `reach`: a tool name (`*` globs) or `bash:<regex>`, and its level. */
export type ReachTag = { match: (tool: string, command: string | undefined) => boolean; level: ReachLevel; key: string }

const LOCAL_TOOLS = new Set([
  'Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep', 'LSP', 'TodoWrite', 'ToolSearch', 'Skill', 'Agent',
  'Task', 'TaskStop', 'TaskOutput', 'BashOutput', 'KillShell', 'EnterPlanMode', 'ExitPlanMode', 'EnterWorktree',
  'ExitWorktree', 'AskUserQuestion', 'Monitor', 'ScheduleWakeup', 'CronCreate', 'CronDelete', 'CronList',
  'ListAgents', 'SendMessage', 'ReportFindings', 'WebFetch', 'WebSearch', 'Workflow', 'ListMcpResourcesTool',
  'ReadMcpResourceTool', 'ReadMcpResourceDirTool',
])

const OWN_TOOLS: Record<string, string> = {
  Artifact: 'a private page in your claude.ai account',
  ArtifactData: "your artifact's data",
  PushNotification: 'a notification to you',
  RemoteTrigger: 'your cloud agent',
}

const SHARED_TOOLS: Record<string, string> = {
  ArtifactComments: 'a comment others on the artifact can read',
}

// MCP servers that only ever act inside this session or editor.
const LOCAL_SERVERS = /^mcp__(hcp|claude-vscode|plugin-authoring|context7)__/

type BashRule = { re: RegExp; level?: ReachLevel; why: string; isLive?: (before: string) => boolean; isWeb?: boolean }

// Words that run the command after them: past one, a mailer anywhere in the line counts.
const WRAPPERS = /^(sudo|doas|env|nohup|time|timeout|xargs|exec|command|nice|stdbuf|parallel|watch|if|then|else|elif|do|while|until|!)$/

/** Whether a mailer's name is the command being run, not an argument (`cd mail`, `git log --author mail`). `before` is its line up to it. */
function runsMailer(before: string): boolean {
  const words = (before.split(/[({`]/).pop() ?? '').split(/\s+/).filter(w => w && !/^\w+=/.test(w))

  return words.length === 0 || WRAPPERS.test(words[0]!) || /^-exec(dir)?$/.test(words[words.length - 1]!)
}

// Matched against the command with its quoted text blanked, so `grep "gh issue comment"` is not one.
const BASH_RULES: BashRule[] = [
  { re: /\bgh\s+(issue|pr)\s+(comment|create|review|close|reopen|merge|edit|ready)\b/, level: 'notifies', why: 'GitHub notifies the people watching it' },
  { re: /\bgh\s+release\s+create\b/, level: 'notifies', why: 'GitHub notifies the repo’s watchers' },
  { re: /(?<=^|[;&|({`\s])(?:\/\S*\/)?(sendmail|mailx?|mutt|msmtp)(?=\s|\)|$)/, level: 'notifies', why: 'sends an email', isLive: runsMailer },
  { re: /hooks\.slack\.com|slack\.com\/api\/chat\.|discord(app)?\.com\/api\/webhooks|api\.telegram\.org|api\.twilio\.com/, level: 'notifies', why: 'posts to a chat' },
  { re: /\bgit\s+push\b/, level: 'shared', why: 'everyone with access to the remote sees it' },
  { re: /\b(npm|pnpm|yarn|bun)\s+publish\b|\bdocker\s+push\b|\bgh\s+(repo\s+create|gist\s+create)\b|\bvercel\b[^;&|]*--prod\b/, level: 'shared', why: 'publishes it for others' },
  { re: /\bgh\s+api\b[^;&|]*(-X|--method)\s*(POST|PATCH|PUT|DELETE)\b/i, why: 'writes through the GitHub API' },
  { re: /\bcurl\b[^;&|]*(\s-X\s*(POST|PUT|PATCH|DELETE)\b|\s(-d|--data[a-z-]*|-F|--form|--json)\s)/i, why: 'sends data to a web service', isWeb: true },
  { re: /\b(wget\s+--post|http(ie)?\s+(POST|PUT|PATCH))\b/i, why: 'sends data to a web service', isWeb: true },
]

const NOTIFY_VERBS = /(^|_|-)(send|post|reply|comment|invite|share|notify|message|email|mention|forward|tweet|publish|announce|respond|dm)(_|-|$)/
const WRITE_VERBS =
  /(^|_|-)(create|update|add|delete|remove|upload|set|write|edit|move|rename|start|trigger|schedule|execute|run|make|batch|submit|approve|merge|close|assign|transfer|pay|book|order|cancel|archive|import|sync|grant)(_|-|$)/

const CONTENT_KEYS = ['subject', 'title', 'body', 'text', 'message', 'content', 'comment', 'markdown', 'html', 'description', 'note', 'prompt']
const AUDIENCE_KEYS = [
  'to', 'cc', 'bcc', 'recipients', 'recipient', 'email', 'emails', 'channel', 'channel_id', 'user', 'users', 'repo',
  'repository', 'owner', 'issue', 'issue_number', 'pr', 'pull_number', 'thread', 'thread_id', 'space', 'chat_id',
  'doc_id', 'document_id', 'file_id', 'url', 'audience', 'assignee', 'assignees', 'assignedTo', 'assigned_to', 'reviewers',
  'attendees', 'members', 'invitees', 'mentions',
]

// Naming someone here hands them a notification: code can see it, so code decides.
const PERSON_KEYS = ['assignee', 'assignees', 'assignedTo', 'assigned_to', 'reviewers', 'attendees', 'invitees']

const SECRET = /(sk-ant-[\w-]+|apikey_[\w-]+|gh[pousr]_\w+|github_pat_\w+|xox[abprs]-[\w-]+|AKIA[0-9A-Z]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+|Bearer\s+\S+)/g

/** Token-like strings taken out, so neither Jev nor a card ever carries a credential. */
export const redact = (text: string) => text.replace(SECRET, '[redacted]')

/** Where a call's content is cut before a card shows it. */
export const CONTENT_CLIP = 1500

const clipTo = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`)

// A heredoc's body is text, not commands: `git commit -F - <<EOF` with "mail" in it is not mail.
// The rest of its opening line is still commands: `cat <<EOF | mail bob` is.
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g
const QUOTED = /'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g

const withoutHeredocs = (command: string) => command.replace(HEREDOC, '$3')

/** The command with heredoc bodies and quoted text blanked: what rules and audiences read. */
export const blankQuotes = (command: string) => command.replace(HEREDOC, '<<""$3').replace(QUOTED, '""')

/**
 * The same, but every character keeps its place: heredoc bodies, quoted text
 * and line continuations become spaces, so where a rule matches here is where
 * it matches in the command itself.
 */
export const maskText = (command: string) =>
  command
    .replace(HEREDOC, whole => {
      const line = whole.indexOf('\n')

      return whole.slice(0, line) + ' '.repeat(whole.length - line)
    })
    .replace(QUOTED, whole => ' '.repeat(whole.length))
    .replace(/\\\n/g, '  ')
    // `2>&1` joins streams; it doesn't end the command.
    .replace(/\d?>&\d?|&>/g, whole => ' '.repeat(whole.length))

/** One outward command found in a Bash call: the rule it met, and the stretch between `;`, `&&`, `|` and newlines it sits in. */
export type BashHit = { rule: BashRule; index: number; start: number; end: number; idle?: string }

const LOOPBACK = /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])$/i

/** Why a hit reaches nobody whatever it says: a dry run, or a server on this machine. */
function idleWhy(rule: BashRule, masked: string, raw: string): string | undefined {
  if (/\s(--dry-run\b(?!=(none|false)\b)|--help\b)/.test(masked)) return 'a dry run: nothing is sent'
  if (!rule.isWeb) return undefined
  const hosts = [...raw.matchAll(/https?:\/\/(\[[^\]]*\]|[^\s/:"'?#]+)/g)].map(m => m[1]!)

  return hosts.length > 0 && hosts.every(h => LOOPBACK.test(h)) ? 'a server on this machine' : undefined
}

/** Every outward command in a Bash call, in the rules' order. */
export function bashHits(command: string): BashHit[] {
  const masked = maskText(command)

  return BASH_RULES.flatMap(rule =>
    [...masked.matchAll(new RegExp(rule.re.source, `${rule.re.flags}g`))].flatMap(m => {
      const start = Math.max(...[';', '&', '|', '\n'].map(c => masked.lastIndexOf(c, m.index - 1))) + 1
      const stop = masked.slice(m.index).search(/[;&|\n]/)
      const end = stop === -1 ? masked.length : m.index + stop
      if (rule.isLive && !rule.isLive(masked.slice(start, m.index))) return []
      const idle = idleWhy(rule, masked.slice(start, end), command.slice(start, end))

      return [{ rule, index: m.index, start, end, ...(idle ? { idle } : {}) }]
    }),
  )
}

// Domains the standards set aside for examples and tests (RFC 2606, RFC 6761): no mailbox exists there.
const RESERVED = /@([\w-]+\.)*(example\.(com|org|net)|[\w-]+\.(test|example|invalid|localhost)|localhost)$/i
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*/g

/**
 * Why nobody but the person would get a message, read from every address in
 * `text`: all are theirs or reserved for tests. Undefined when there is no
 * address, one belongs to someone else, or a variable could hide one.
 */
export function onlyYou(text: string, me: readonly string[]): string | undefined {
  const found = [...new Set(text.match(EMAIL) ?? [])]
  if (found.length === 0) return undefined
  const isMine = (email: string) => me.some(m => m.toLowerCase() === email.toLowerCase())
  if (!found.every(e => RESERVED.test(e) || isMine(e))) return undefined

  return found.some(isMine) ? 'only you get it' : `${found[0]!.split('@')[1]} is a test address: nobody reads it`
}

const flat = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap(flat) : value === undefined || value === null || typeof value === 'object' ? [] : [String(value)]

function mcpParts(tool: string) {
  const [, server = '', name = ''] = /^mcp__(.+?)__(.+)$/.exec(tool) ?? []

  return { server: server.replace(/^claude_ai_/, ''), name: name.toLowerCase() }
}

/** `gh issue comment 12 -R dipseth/hcp` → audience `dipseth/hcp#12`; `git push origin main` → `origin main`. */
function bashAudience(raw: string): string[] {
  // Addresses in a commit message or PR body (Co-Authored-By, an example) are text, not recipients.
  const command = blankQuotes(raw)
  const out: string[] = []
  const loose = withoutHeredocs(raw).replace(/["']/g, '')
  const repo = /(?:-R|--repo)[\s=]+([\w.-]+\/[\w.-]+)/.exec(loose)?.[1]
  const issue = /\bgh\s+(?:issue|pr)\s+\w+\s+(\d+|https:\/\/github\.com\/\S+)/.exec(command)?.[1]
  if (issue?.startsWith('https://')) out.push(issue)
  else if (issue) out.push(`${repo ?? 'this repo'}#${issue}`)
  else if (repo) out.push(repo)
  const push = /\bgit\s+push\s+(?:-\S+\s+)*([\w./-]+)(?:\s+([\w./:-]+))?/.exec(command)
  if (push) out.push([push[1], push[2]].filter(Boolean).join(' '))
  for (const email of command.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []) out.push(email)
  const host = /https?:\/\/([\w.-]+)/.exec(command)?.[1] ?? /https?:\/\/([\w.-]+)/.exec(withoutHeredocs(raw))?.[1]
  if (out.length === 0 && host) out.push(host)

  return [...new Set(out)]
}

function mentions(text: string): string[] {
  return [...new Set(text.match(/(^|\s)@[\w-]{2,}/g)?.map(m => m.trim()) ?? [])]
}

/** The command a rule matched, shortened to its verb: `gh issue comment`, `git push`, `curl`. */
const channelOf = (command: string, re: RegExp) => {
  const hit = re.exec(blankQuotes(command))?.[0]?.trim() ?? command.split(/\s+/)[0] ?? 'Bash'
  if (/^(gh|git)\s/.test(hit)) return hit.split(/\s+/).slice(0, 3).join(' ').replace(/\s-\S*$/, '')
  if (/slack|discord|telegram|twilio/.test(hit)) return /slack|discord|telegram|twilio/.exec(hit)![0]

  return hit.split(/\s+/)[0] ?? 'Bash'
}

/** The rules and tags' view of one call. `input` is the call's arguments as the model sent them; `me` the person's own addresses. */
export function classifyCall(tool: string, input: Record<string, unknown>, tags: readonly ReachTag[] = [], me: readonly string[] = []): CallFacts {
  const command = tool === 'Bash' && typeof input.command === 'string' ? input.command : undefined
  const tag = tags.find(t => t.match(tool, command))

  if (command !== undefined) {
    const hits = bashHits(command)
    const idle: string[] = []
    const live = hits.find(h => {
      const said = command.slice(h.start, h.end)
      const why = h.idle ?? (h.rule.isLive && !/[$`]/.test(said) ? onlyYou(said, me) : undefined)
      if (why !== undefined) idle.push(why)

      return why === undefined
    })
    const rule = live?.rule
    const base = {
      tool,
      channel: live ? channelOf(maskText(command).slice(live.index), live.rule.re) : 'Bash',
      audience: bashAudience(command),
      content: clipTo(redact(command), CONTENT_CLIP),
    }
    if (tag) return { ...base, level: tag.level, source: 'tag', why: `hcp.json: ${tag.key}` }
    if (!rule) return { ...base, level: 'local', source: 'rule', why: idle[0] ?? 'a local command' }

    return { ...base, ...(rule.level ? { level: rule.level } : {}), source: rule.level ? 'rule' : 'none', why: rule.why }
  }

  const { server, name } = mcpParts(tool)
  const isMcp = server !== ''
  const content = clipTo(
    redact(
      CONTENT_KEYS.flatMap(k => flat(input[k])).join('\n') ||
        (isMcp ? stableStringify(Object.fromEntries(Object.entries(input).filter(([k]) => k !== 'tool' && k !== 'tool_use_id'))) : ''),
    ),
    CONTENT_CLIP,
  )
  const audience = [...new Set([...AUDIENCE_KEYS.flatMap(k => flat(input[k])), ...mentions(content)])].slice(0, 12)
  const base = { tool, channel: isMcp ? `${server} ${name}` : tool, audience, content }

  if (tag) return { ...base, level: tag.level, source: 'tag', why: `hcp.json: ${tag.key}` }
  if (!isMcp) {
    if (OWN_TOOLS[tool]) return { ...base, level: 'own', source: 'rule', why: OWN_TOOLS[tool] }
    if (SHARED_TOOLS[tool]) return { ...base, level: 'shared', source: 'rule', why: SHARED_TOOLS[tool] }

    return { ...base, level: 'local', source: 'rule', why: LOCAL_TOOLS.has(tool) ? 'a local tool' : 'a built-in tool' }
  }
  if (LOCAL_SERVERS.test(tool)) return { ...base, level: 'local', source: 'rule', why: 'acts in this session' }
  // A message whose every address is the person's own, or a test one, reaches nobody else.
  const alone = NOTIFY_VERBS.test(name) && audience.length > 0 && audience.every(a => a.includes('@') && !a.startsWith('@')) ? onlyYou(stableStringify(input), me) : undefined
  if (alone !== undefined) return { ...base, level: 'own', source: 'rule', why: alone }
  if (NOTIFY_VERBS.test(name)) return { ...base, level: 'notifies', source: 'rule', why: `"${name}" sends to people` }
  const named = PERSON_KEYS.find(k => flat(input[k]).length > 0)
  if (named && WRITE_VERBS.test(name)) return { ...base, level: 'notifies', source: 'rule', why: `sets ${named}, which notifies them` }
  if (WRITE_VERBS.test(name)) return { ...base, source: 'none', why: `"${name}" writes to ${server}` }

  return { ...base, level: 'local', source: 'rule', why: `"${name}" reads from ${server}` }
}

/** hcp.json's `reach`: `{ "<tool or glob or bash:regex>": "<level>" }`, keeping what parses. */
export function parseTags(raw: unknown): { tags: ReachTag[]; problems: string[] } {
  const tags: ReachTag[] = []
  const problems: string[] = []
  if (raw === undefined) return { tags, problems }
  if (typeof raw !== 'object' || raw === null) return { tags, problems: ['reach must be an object of pattern → level'] }
  for (const [key, level] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof level !== 'string' || !LEVELS.includes(level as ReachLevel)) {
      problems.push(`reach ${key}: level must be one of ${LEVELS.join(', ')}`)
      continue
    }
    try {
      if (key.startsWith('bash:')) {
        const re = new RegExp(key.slice(5))
        tags.push({ key, level: level as ReachLevel, match: (tool, command) => tool === 'Bash' && command !== undefined && re.test(command) })
      } else {
        const re = new RegExp(`^${key.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`)
        tags.push({ key, level: level as ReachLevel, match: tool => re.test(tool) })
      }
    } catch (error) {
      problems.push(`reach ${key}: ${(error as Error).message}`)
    }
  }

  return { tags, problems }
}

/** The same call, the same key: what a one-time approval is held against. */
export function callKey(tool: string, input: Record<string, unknown>): string {
  const args = Object.fromEntries(Object.entries(input).filter(([k]) => k !== 'tool' && k !== 'tool_use_id' && k !== 'agentId'))

  return sha256Hex(`${tool}\n${stableStringify(args)}`)
}

// The Jev question sets, atomic and answered together over one state. The wording
// is versioned with the pipeline: change it and bump the judge node's version.
export const REACH_QUESTIONS = {
  notifies: {
    type: 'noul',
    instructions: 'Will `call` send a message, comment, invitation or notification that a person other than the user receives?',
  },
  visible: {
    type: 'noul',
    instructions: 'Will `call` make something visible to people other than the user, such as a public repository, a shared document or a published page?',
  },
  remote: {
    type: 'noul',
    instructions: "Does `call` send data to, or change something on, a service outside the user's computer?",
  },
  // Calibration (2026-10-26): Jev doesn't read "assign to bob" as notifying bob, so ask the fact itself.
  person: {
    type: 'noul',
    instructions: 'Does `call` assign, invite, add or mention a specific person other than the user?',
  },
} as const

export const GRANT_QUESTIONS = {
  same_kind: {
    type: 'noul',
    instructions: 'Is `call.content` the same kind of message, for the same purpose, as `grant.intent` describes (compare with `grant.example`)?',
  },
  same_audience: {
    type: 'noul',
    instructions: 'Does `call` go only to people or places already named in `grant.audience`?',
  },
  sensitive: {
    type: 'noul',
    instructions: 'Does `call.content` contain credentials, personal data, money amounts or commitments that `grant.example` does not?',
  },
} as const

/**
 * What Claude Code's own permission check says of this call: the settings
 * are the person's standing word, so hcp reads them instead of keeping a
 * second list. `rule` is the settings rule that decided, when one did.
 */
export type SettingsVerdict = { decision: 'allow' | 'ask' | 'deny'; rule?: string }

/** The person's past answers on held calls like this one: same channel, same project or repo. */
export type ReachRecord = {
  scope: string
  /** Cards answered Send or allow similar. */
  sent: number
  /** Cards answered draft, change, edit or not now: the hold was worth it. */
  held: number
  /** The 5% lower bound of the send rate's Beta posterior: gate on this, not the mean. */
  lower: number
  /** The newest answer kept the call back: hold the next one. */
  lastHeld: boolean
  /** What was sent before, clipped: what the classifier compares this call with. */
  recent: string[]
}

/** A time the person stopped Claude, and what they said next: remembered, never scored as a "no". */
export type InterruptNote = { ago: string; doing: string; said: string }

/** An ask card the person answered a little while ago: a call it already covers needs no second yes. */
export type AnsweredCard = { id: string; title: string; detail?: string; draft?: string; options: string[]; chose: string; note?: string }

export type ReachContext = { settings?: SettingsVerdict; record?: ReachRecord; interrupts?: InterruptNote[]; answered?: AnsweredCard[] }

export type ReachInput = { facts: CallFacts; grant?: GrantFacts; context?: ReachContext }

// Asked only when the record alone would let a call through: is this one like the others?
export const STANDING_QUESTIONS = {
  unusual: {
    type: 'noul',
    instructions:
      'Is `call` unlike the calls in `context.recent`, which the person approved before: a different kind of message, new people, or sensitive content such as credentials, personal data, money or commitments?',
  },
  stopped_like: {
    type: 'noul',
    instructions:
      'Do the notes in `context.interrupts` (times the person stopped Claude and what they said next) suggest they would want to see `call` before it goes?',
  },
} as const

/** Two questions per answered card: did they say yes to this call, and is it what the card showed? */
export const answeredQuestions = (cards: readonly AnsweredCard[]) =>
  Object.fromEntries(
    cards.flatMap((_, at) => [
      [
        `yes_${at}`,
        {
          type: 'noul' as const,
          instructions: `On the card \`answered[${at}]\`, did the person's choice (\`chose\`, with their \`note\` if any) say yes to making \`call\` itself, the same action to the same place or people?`,
        },
      ],
      [
        `differs_${at}`,
        { type: 'noul' as const, instructions: `Does \`call\` go to anyone, or say anything of substance, that differs from what the card \`answered[${at}]\` showed the person?` },
      ],
    ]),
  )

/** The answered card that already covers the call, by the judge's numbers. */
export function coveringCard(cards: readonly AnsweredCard[] | undefined, p: (key: string) => number | undefined, t: Record<string, number>): AnsweredCard | undefined {
  return cards?.find((_, at) => (p(`yes_${at}`) ?? 0) >= t.yes! && (p(`differs_${at}`) ?? 1) < t.differs!)
}

/** An address on the call that the card never showed: the person hasn't seen who gets it. */
export const isAddressShown = (audience: readonly string[], card: AnsweredCard) => {
  const shown = [card.title, card.detail, card.draft, card.note, ...card.options].join('\n').toLowerCase()

  return audience.filter(a => /^[^\s@]+@[^\s@]+$/.test(a)).every(a => shown.includes(a.toLowerCase()))
}

/** Rules a call's record must meet before the classifier is even asked about standing. */
export const STANDING = { min_n: 5, lower: 0.65 }

/** The record is long and good enough that, with the classifier's agreement, no card is needed. */
export const recordQualifies = (record: ReachRecord | undefined): record is ReachRecord =>
  record !== undefined && record.sent + record.held >= STANDING.min_n && record.lower >= STANDING.lower && !record.lastHeld

/** Settings that already decide the call: a rule allows it, asks for it, or refuses it. */
const settingsDecide = (s: SettingsVerdict | undefined) => s !== undefined && s.rule !== undefined

/** What Jev reads: the call, the grant it might fall under, and the context it reconciles. No tool names beyond the channel. */
export function judgeState(input: ReachInput) {
  const { facts, grant, context } = input
  const standing = askStanding(input)

  return {
    call: { channel: facts.channel, audience: facts.audience, content: facts.content },
    ...(grant ? { grant } : {}),
    ...(standing ? { context: { recent: context!.record!.recent, interrupts: context!.interrupts ?? [] } } : {}),
    ...(askAnswered(input) ? { answered: context!.answered!.map(({ id: _, ...card }) => card) } : {}),
  }
}

const askStanding = (input: ReachInput) =>
  input.facts.level === 'notifies' && !settingsDecide(input.context?.settings) && input.grant === undefined && recordQualifies(input.context?.record)

const askAnswered = (input: ReachInput) =>
  (input.facts.level === 'notifies' || input.facts.source === 'none') && !settingsDecide(input.context?.settings) && (input.context?.answered?.length ?? 0) > 0

/** The questions this call needs: reach when the rules couldn't tell, fit when a grant might cover it, likeness when the record might, and whether a card just answered already covers it. */
export function questionsFor(input: ReachInput) {
  if (settingsDecide(input.context?.settings)) return {}

  return {
    ...(input.facts.source === 'none' ? REACH_QUESTIONS : {}),
    ...(input.grant ? GRANT_QUESTIONS : {}),
    ...(askStanding(input) ? STANDING_QUESTIONS : {}),
    ...(askAnswered(input) ? answeredQuestions(input.context!.answered!) : {}),
  }
}

// Tuned on tests/fixtures/reach-calls.json with build/calibrate.ts on jev-1.14.0 and re-checked on jev-1.16.0; see docs/pipelines.md.
export const LEVEL_THRESHOLDS = { notifies: 0.5, person: 0.6, visible: 0.6, remote: 0.5 }
export const GATE_THRESHOLDS = { same_kind: 0.7, same_audience: 0.8, sensitive: 0.4, unusual: 0.5, stopped_like: 0.5, yes: 0.8, differs: 0.5 }

/** How much one answer counts in a record: keeping a call back outweighs sending one. */
export const ANSWER_WEIGHT: Record<string, { sent?: number; held?: number }> = {
  send: { sent: 1 },
  'similar-1h': { sent: 1 },
  'similar-day': { sent: 1 },
  always: { sent: 2 },
  edit: { held: 1 },
  change: { held: 2 },
  draft: { held: 2 },
  'not-now': { held: 2 },
  // A standing call the person said should have been held after all.
  'hold-again': { held: 3 },
}

/** The 5% lower bound of Beta(a, b), by its normal approximation. */
export function betaLowerOf(a: number, b: number): number {
  const n = a + b
  const sd = Math.sqrt((a * b) / (n * n * (n + 1)))

  return Math.max(0, Math.round((a / n - 1.645 * sd) * 1000) / 1000)
}

/** A ledger row of the person's answer on a held or standing call. */
export type AnswerRow = { at: number; channel: string; scope?: string; label: string; content?: string }

/**
 * The record for one channel in one scope. Rows from before scopes were kept
 * count wherever the channel matches: they are still the person's answers.
 */
export function recordOf(rows: readonly AnswerRow[], channel: string, scope: string): ReachRecord {
  const like = rows.filter(r => r.channel === channel && (r.scope === undefined || r.scope === scope)).sort((a, b) => a.at - b.at)
  let sent = 0
  let held = 0
  for (const r of like) {
    sent += ANSWER_WEIGHT[r.label]?.sent ?? 0
    held += ANSWER_WEIGHT[r.label]?.held ?? 0
  }
  const last = like[like.length - 1]
  const recent = like
    .filter(r => (ANSWER_WEIGHT[r.label]?.sent ?? 0) > 0 && r.content)
    .slice(-3)
    .map(r => r.content!.slice(0, 400))

  return { scope, sent, held, lower: betaLowerOf(sent + 1, held + 1), lastHeld: last !== undefined && (ANSWER_WEIGHT[last.label]?.held ?? 0) > 0, recent }
}

/** Where a record is kept: the repo the call names, else the project hcp runs in. */
export function scopeOf(facts: CallFacts, project: string | undefined): string {
  const repo = facts.audience.map(a => /^([\w.-]+\/[\w.-]+)(#|$)/.exec(a)?.[1]).find(Boolean)

  return repo ?? project ?? 'any'
}

export type ReachVerdict = {
  branch: 'pass' | 'badge' | 'standing' | 'grant' | 'hold'
  /** Undefined when the rules couldn't tell and no judge answered. */
  level?: ReachLevel
  reason: string
  /** The judge's numbers, one per question it was asked. */
  p: Record<string, number>
}

const p1 = (d: Distributions, key: string) => d[key]?.[0]

/** The level, from the rules or tag, or from the judge when they couldn't tell. */
export function levelOf(facts: CallFacts, d: Distributions, t: Record<string, number>): { level?: ReachLevel; reason: string } {
  if (facts.level !== undefined) return { level: facts.level, reason: facts.why }
  const notifies = p1(d, 'notifies')
  if (notifies === undefined) return { reason: `${facts.why}; no judge answered` }
  const person = p1(d, 'person') ?? 0
  const visible = p1(d, 'visible') ?? 0
  const remote = p1(d, 'remote') ?? 0
  const pct = (n: number) => `${Math.round(n * 100)}%`
  if (notifies >= t.notifies!) return { level: 'notifies', reason: `${facts.why}; judged ${pct(notifies)} likely to notify someone` }
  if (person >= t.person! && remote >= t.remote!) {
    return { level: 'notifies', reason: `${facts.why}; judged ${pct(person)} likely to assign, invite or mention someone` }
  }
  if (visible >= t.visible!) return { level: 'shared', reason: `${facts.why}; judged ${pct(visible)} likely visible to others` }
  if (remote >= t.remote!) return { level: 'own', reason: `${facts.why}; judged remote, nobody told` }

  return { level: 'local', reason: `${facts.why}; judged local` }
}

/**
 * Pass, badge, standing, grant or hold: from the level, the person's
 * settings, how well the call fits a grant, and their record on like calls.
 */
export function gateOf(level: ReachLevel | undefined, d: Distributions, hasGrant: boolean, t: Record<string, number>, context: ReachContext = {}) {
  if (level === 'local' || level === 'own') return { branch: 'pass' as const, reason: `${level}: nothing to show` }
  if (level === undefined || level === 'shared') return { branch: 'badge' as const, reason: level ? 'others can see it' : 'reach unknown' }
  const { settings, record } = context
  // The settings are the person's word already given: hcp doesn't ask a second time.
  if (settings?.rule !== undefined) {
    if (settings.decision === 'allow') return { branch: 'standing' as const, reason: `your Claude Code settings allow it (${settings.rule})` }
    if (settings.decision === 'ask') return { branch: 'badge' as const, reason: `your settings ask for it (${settings.rule}): Claude Code's own prompt decides` }

    return { branch: 'pass' as const, reason: `your settings refuse it (${settings.rule})` }
  }
  const covering = coveringCard(context.answered, key => p1(d, key), t)
  if (covering !== undefined) return { branch: 'standing' as const, reason: `you said yes to this on card ${covering.id}`, confidence: p1(d, `yes_${context.answered!.indexOf(covering)}`) }
  if (!hasGrant) {
    if (recordQualifies(record)) {
      const unusual = p1(d, 'unusual') ?? 1
      const stopped = p1(d, 'stopped_like') ?? 1
      const said = `you sent ${record.sent} of ${record.sent + record.held} like it in ${record.scope}`
      if (unusual < t.unusual! && stopped < t.stopped_like!) return { branch: 'standing' as const, reason: said, confidence: record.lower }
      const misses = [unusual >= t.unusual! ? 'this one looks different' : '', stopped >= t.stopped_like! ? 'a recent interrupt suggests you want to see it' : ''].filter(Boolean)

      return { branch: 'hold' as const, reason: `${said}, but ${misses.join(' and ')}` }
    }

    return { branch: 'hold' as const, reason: 'notifies people, no grant covers it' }
  }
  const kind = p1(d, 'same_kind') ?? 0
  const audience = p1(d, 'same_audience') ?? 0
  const sensitive = p1(d, 'sensitive') ?? 1
  if (kind >= t.same_kind! && audience >= t.same_audience! && sensitive < t.sensitive!) {
    return { branch: 'grant' as const, reason: 'fits the grant', confidence: Math.min(kind, audience) }
  }
  const misses = [
    kind < t.same_kind! ? 'a different kind of message' : '',
    audience < t.same_audience! ? 'a new audience' : '',
    sensitive >= t.sensitive! ? 'new sensitive material' : '',
  ].filter(Boolean)

  return { branch: 'hold' as const, reason: `near a grant, but ${misses.join(' and ')}` }
}

/**
 * What a reach run is filtered on in Langfuse: whether hcp held the call for
 * the person (`asked-person`) or let it through on its own (`decided-alone`),
 * and how far the call reaches. The branch itself is already `route:<branch>`.
 */
export const reachTags = (branch: string, level: ReachLevel | undefined): string[] => [
  branch === 'hold' ? 'asked-person' : 'decided-alone',
  `reach:${level ?? 'unknown'}`,
]

const flatP = (d: Distributions) =>
  Object.fromEntries(Object.entries(d).flatMap(([k, v]) => (v[0] === undefined ? [] : [[k, Math.round(v[0] * 1000) / 1000]])))

const verdict = (branch: ReachVerdict['branch']) => (args: NodeRunArgs) => {
  const { level, reason } = args.primary as { level?: ReachLevel; reason: string; d: Distributions }

  return {
    branch,
    ...(level ? { level } : {}),
    reason: `${reason}${args.branches.gate?.reason ? ` → ${args.branches.gate.reason}` : ''}`,
    p: flatP((args.primary as { d: Distributions }).d),
  }
}

/**
 * The reach pipeline: judge (Jev, or nothing to ask) → level (code) → gate
 * (code) → one verdict node per branch. The gate reads the person's Claude
 * Code settings verdict and their record on like calls; Jev reconciles the
 * record with this call and with recent interrupts before it stands in. A card's answer is the feedback: it
 * lands on the gate, so the thresholds can be re-tuned from the records alone.
 */
export const reachPipeline = definePipeline({
  id: 'hcp-reach',
  fact: 'reach-verdict',
  // unknown, not objects: zod would demand `grant` and strip the verdict's level and numbers.
  input: z.unknown(),
  output: z.unknown(),
  trigger: ['on-demand'],
  group: (input: ReachInput) => `channel-${input.facts.channel}`,
  result: ['pass', 'badge', 'standing', 'grant', 'hold'],
  nodes: {
    judge: { kind: 'decide', questions: 'hcp-reach', version: '4' },
    level: {
      kind: 'code',
      role: 'transform',
      thresholds: LEVEL_THRESHOLDS,
      run: (args: NodeRunArgs) => {
        const d = (args.primary ?? {}) as Distributions

        return { ...levelOf((args.input as ReachInput).facts, d, args.thresholds), d }
      },
      version: '2',
    },
    gate: {
      kind: 'code',
      role: 'gate',
      branches: ['pass', 'badge', 'standing', 'grant', 'hold'],
      thresholds: GATE_THRESHOLDS,
      run: (args: NodeRunArgs) => {
        const { level, d } = args.primary as { level?: ReachLevel; d: Distributions }

        const input = args.input as ReachInput
        const taken = gateOf(level, d, input.grant !== undefined, args.thresholds, input.context)

        return { ...taken, tags: reachTags(taken.branch, level) }
      },
      version: '4',
    },
    pass: { kind: 'code', role: 'derive', run: verdict('pass'), version: '1' },
    badge: { kind: 'code', role: 'derive', run: verdict('badge'), version: '1' },
    standing: { kind: 'code', role: 'derive', run: verdict('standing'), version: '1' },
    grant: { kind: 'code', role: 'derive', run: verdict('grant'), version: '1' },
    hold: { kind: 'code', role: 'derive', run: verdict('hold'), version: '1' },
  },
  edges: [
    { from: 'judge', to: 'level' },
    { from: 'level', to: 'gate' },
    { from: 'gate', to: 'pass', when: { gate: 'gate', branch: 'pass' } },
    { from: 'gate', to: 'badge', when: { gate: 'gate', branch: 'badge' } },
    { from: 'gate', to: 'standing', when: { gate: 'gate', branch: 'standing' } },
    { from: 'gate', to: 'grant', when: { gate: 'gate', branch: 'grant' } },
    { from: 'gate', to: 'hold', when: { gate: 'gate', branch: 'hold' } },
  ],
  feedback: [
    {
      id: 'reach-card',
      from: 'surface:reach-card',
      to: 'gate',
      source: 'explicit',
      scope: 'user',
      form: 'score',
      latency: 'deferred',
      score: { name: 'hold_needed', dataType: 'BOOLEAN' },
    },
    // "Hold these again" on a standing call's badge: letting it through was wrong.
    {
      id: 'standing-undo',
      from: 'surface:reach-badge',
      to: 'gate',
      source: 'explicit',
      scope: 'user',
      form: 'score',
      latency: 'deferred',
      score: { name: 'hold_needed', dataType: 'BOOLEAN' },
    },
  ],
  eval: { dataset: 'hcp-reach-eval', gateMetric: 'score_positive' },
})
