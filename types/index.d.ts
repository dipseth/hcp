export type HcpOption = { value: string; label: string; hint?: string }

/** A link on a card or in the reel: where it goes, a few words, and why it matters. */
export type HcpLink = { href: string; label: string; why?: string }

/** What a link is about, from its host; the reel's icon. */
export type HcpLinkKind = 'github' | 'gitlab' | 'jira' | 'email' | 'doc' | 'deploy' | 'monitor' | 'artifact' | 'local' | 'file' | 'app'

/** Who put a link in the reel: Claude's evidence tool, a card's `links`, a reply, a CLI's output, or the person. */
export type HcpEvidenceSource = 'claude' | 'card' | 'harvest' | 'tool' | 'you'

/**
 * One entry of the Evidence reel: a link the session's decisions rest on,
 * kept current as the work moves (`update` keeps the id and the history).
 */
export type HcpEvidence = HcpLink & {
  /** `e<n>`: what Claude names in update and drop. */
  id: string
  kind: HcpLinkKind
  source: HcpEvidenceSource
  /** The card or decision it supports (`c3`, `d2`). */
  cardId?: string
  /** The tool call whose output printed it. */
  toolUseId?: string
  at: number
  updatedAt: number
  /** Pinned: first in the reel, never aged out. */
  isPinned?: boolean
  /** `stale`: dropped or superseded, drawn dim under show all. */
  status: 'live' | 'stale'
  /** Earlier versions after an update, newest first. */
  was?: HcpLink[]
}

/**
 * A picture on a card, or one the person sent: the file Claude reads, and the
 * thumbnails the mod made of it. Only paths live here; thumbnail bytes are
 * read when drawn, so `$.state` stays small.
 */
export type HcpMedia = {
  /** The file Claude reads: an image, or a frame sampled from `video`. */
  path: string
  caption?: string
  /** The video a frame was sampled from; Open plays it. */
  video?: string
  /** A jpeg of at most 640px, drawn as an Svg on desktop, VS Code and mobile. */
  thumbPath?: string
  /** A 200px jpeg for grids. */
  miniPath?: string
  /** A png the terminal's Image reads itself. */
  pngPath?: string
  /** `thumbPath`'s size in pixels. */
  width?: number
  height?: number
}

/** How an answer reaches Claude: a prompt now, a silent note, or a prompt at `dueAt`. */
export type HcpDelivery = 'now' | 'nntr' | 'later'

/** `local`: this machine. `own`: the person's accounts, nobody told. `shared`: others see it. `notifies`: a person gets a message. */
export type ReachLevel = 'local' | 'own' | 'shared' | 'notifies'

/** A steer button: its label, what it tells Claude, and whether it was learned from the person's redirects. */
export type HcpSteer = { id: string; label: string; text: string; source: 'default' | 'learned'; covers?: number }

/** A held call that reaches people, as its card shows it. */
export type HcpReach = {
  tool: string
  /** `gh issue comment`, `weReci send_recipe_email`. */
  channel: string
  audience: string[]
  level: ReachLevel
  /** Why hcp thinks so: the rule, the tag, or the judge's numbers. */
  why: string
  /** What goes out, redacted and clipped. */
  content: string
  /** The exact call: Send approves this key once. */
  callKey: string
  /** The reach run that held it: the card's answer is its feedback. */
  runId?: string
  /** The grant it nearly fit, by id. */
  nearGrant?: string
  /** The person has sent calls like it here before: one press sends, no second "are you sure". */
  isFamiliar?: boolean
  /** The Claude Code permission rule "Always" would add (`Bash(gh pr create *)`); no Always without one. */
  rule?: string
  /** The project or repo the person's record on this channel is kept under. */
  scope?: string
}

/** A change to the tree of areas, put to the person by hcp itself: the answer changes the tree and never goes to Claude. */
export type HcpAreaCard = { op: 'add' | 'merge' | 'drop'; name: string; what?: string; parent?: string; into?: string }

export type HcpCard = {
  /** `c<n>` for asks and shares, `h<n>` for handoffs, `r<n>` for held calls; what Claude refers to. */
  id: string
  kind: 'ask' | 'handoff' | 'share' | 'reach'
  /** Reach: the held call. */
  reach?: HcpReach
  /** Ask, from hcp itself: a new kind of choice, or two to fold together. */
  area?: HcpAreaCard
  /** The tool call that posted it, or the Bash call whose failure raised it. */
  toolUseId?: string
  /** The subagent whose call raised it; its notes go to that loop. */
  agentId?: string
  title: string
  detail?: string
  /** Markdown shown above the options (an issue body, a plan), or a share's text. */
  draft?: string
  /** Share: who the text is for (`Slack channel`). */
  audience?: string
  options: HcpOption[]
  isMulti: boolean
  picked: string[]
  /** Handoff: the known service (`gcloud`), or `mcp:<server>`. */
  service?: string
  /** Handoff: the command the person runs to clear it. */
  fix?: string
  note: string
  /** Being asked in Claude Code's question dialog (the phone switch): the card's own buttons wait. */
  isInDialog?: boolean
  /** A transient line under the card: verifying, still failing, running login. */
  progress?: string
  /** `queued`: the answer is handed to the engine and waits behind Claude's running turn. */
  status: 'open' | 'queued' | 'answered' | 'dismissed'
  delivery?: HcpDelivery
  answer?: string
  createdAt: number
  /** When the person answered it; absent on a card parked or dismissed. A call it covers needs no second yes. */
  answeredAt?: number
  /** Ask: what Claude is doing until the answer comes. */
  meanwhile?: string
  /** Ask: hard to undo or reaches others, so Claude waits for the answer, and none stands for next time. */
  isWaiting?: boolean
  /** Pictures Claude attached, side by side (`grid`) or one at a time (`slides`). */
  media?: HcpMedia[]
  layout?: 'grid' | 'slides'
  /** The slide on show. */
  slide?: number
  /**
   * Ask: the recommendation, held back until the person picks. `stakes`: the
   * choice is hard to undo or reaches others; `probe`: a sampled low-stakes card,
   * so the ledger can compare picks with and without the default.
   */
  blind?: 'stakes' | 'probe'
  recommended?: string[]
  /** Reach: when Send was first pressed on a call that notifies people; a second press sends. */
  armedAt?: number
  /** The person's note on a slide, by its index. */
  slideNotes?: Record<string, string>
  /** Links Claude attached: the evidence for the choice, also kept in the reel. */
  links?: HcpLink[]
  /** Ask: whether it goes past what the person asked for; absent until judged. */
  fit?: HcpFit
}

export type HcpScheduled = {
  id: string
  /** `prompt` submits `text` to Claude; `remind` only nudges the person. */
  kind: 'prompt' | 'remind'
  text: string
  dueAt: number
  cardId?: string
}

/** Standing approval for calls like one the person sent, on one channel, to one audience. */
export type HcpGrant = {
  id: string
  channel: string
  audience: string[]
  /** A model's one line on what kind of message it covers; the example's start until written. */
  intent: string
  /** The approved call's content, redacted and clipped. */
  example: string
  cardId: string
  createdAt: number
  expiresAt: number
  uses: number
}

/** A call that left the machine this session, or was held: the pane's ledger and the row badge. */
export type HcpOutward = {
  toolUseId: string
  at: number
  tool: string
  channel: string
  audience: string[]
  /** Absent when nothing could tell. */
  level?: ReachLevel
  /** `standing`: let through by the person's settings or record on like calls, with a way to undo that. */
  verdict: 'pass' | 'badge' | 'standing' | 'grant' | 'hold' | 'approved'
  why: string
  /** The reach run, for a standing call's "hold these again". */
  runId?: string
  scope?: string
  /** The person said a standing call should have been held: like calls get a card again. */
  isUndone?: boolean
  grantId?: string
  cardId?: string
  /** Which judge answered: `jev`, `haiku`, `rules`, `none`. */
  judgedBy?: string
}

/**
 * Send on a reach card: this exact call may run once, until `expiresAt`. An
 * edited send approves the person's text instead: a call on the same channel,
 * to no one new, whose content is that text.
 */
export type HcpApproval = { callKey: string; cardId: string; expiresAt: number; content?: string; channel?: string; audience?: string[] }

/**
 * A decision Claude made or asked about: the surface pipeline's input, and a
 * precedent for the next one once the person's answer says how it went.
 */
export type HcpDecision = {
  /** The ask card's id, or `d<n>` for one Claude recorded with mcp__hcp__decided. */
  id: string
  source: 'ask' | 'decided'
  /** Claude's slug for the sort of choice: `env-choice`, `library`, `scope`. */
  kind: string
  title: string
  /** Claude's pick: the recommended option on an ask, the choice made on a decided. */
  choice?: string
  alternatives: string[]
  why?: string
  reversible?: boolean
  /** Who the choice reaches, when Claude said: `shared` or `notifies` always asks, whatever the record says. */
  reach?: ReachLevel
  /** Asked with the recommendation hidden (see HcpCard.blind). */
  blind?: 'stakes' | 'probe'
  /** The working directory's last segment. */
  repo?: string
  session: string
  at: number
  /**
   * `took`: the person kept Claude's pick; `overrode`: picked another; `picked`: answered an ask
   * that recommended nothing, so there was no pick to keep or override; `no-pick`: answered with a
   * note only; `agreed` / `disagreed`: on a recorded decision; `dismissed`, `pending`: nothing
   * telling yet.
   */
  outcome: 'pending' | 'took' | 'overrode' | 'picked' | 'no-pick' | 'dismissed' | 'agreed' | 'disagreed'
  picked?: string
  /** What the person typed with their answer, redacted: often where the real correction is. */
  note?: string
  /** Milliseconds from the card appearing to the person's answer: near-instant answers may be rubber stamps. */
  answeredMs?: number
  /** Answered in the question dialog (the phone switch), not on the card. */
  via?: 'dialog'
  /** A Fine later turned into a Disagree: an error the first review let through. */
  reversedFrom?: 'agreed'
  /** The person's replacement for Claude's choice, from Change on a decided card. */
  change?: string
  /** Whether it goes past what the person asked for; absent until judged. */
  fit?: HcpFit
  /** A question hcp didn't ask again, since the person had answered one like it: which answer, and the run that matched them. */
  settled?: { key: string; runId?: string; toolUseId?: string }
  /** Ask: what Claude did while it waited, so an answer that came late still cost no time. */
  meanwhile?: string
  /** The reel entries (`e<n>`) that back it. */
  evidence?: string[]
  /**
   * What each surface pipeline would have done, by pipeline id: the champion and
   * any challenger. `wanted`: the pipeline's own verdict when the floor overrode it. By area:
   * the `area` two readings agree on, or `poor` when they don't, under the `tree` of that version.
   */
  shadow?: Record<string, { verdict: string; reason: string; runId?: string; wanted?: string; area?: string; poor?: true; tree?: string }>
  /** `family/leaf` (hooks/areas.ts), as last filed in ~/.claude/hcp/areas.json: it outranks the shadow run's own. */
  area?: string
}

export type HcpMode = 'pairing' | 'heads-down' | 'away' | 'rest'

/** Whether a card or a recorded choice stays inside what the person asked for, as the scope pipeline judged it. */
export type HcpFit = {
  verdict: 'within' | 'beyond' | 'unsure'
  reason: string
  /** The scope run: the person's press is its feedback. */
  runId?: string
}

/** Work noticed in one session and kept for another, per project, in ~/.claude/hcp/parked/. */
export type HcpParked = {
  /** `p<n>` within its project. */
  id: string
  title: string
  /** What would start it in a session that has seen none of this one. */
  prompt: string
  why?: string
  source: 'claude' | 'card' | 'suggestion'
  at: number
  /** Parked, or kept, last at: untouched for three weeks, it fades. */
  touchedAt: number
  /** Opened in a session of its own: no longer counted. */
  startedAt?: number
}

/** Something the person told Claude, kept in ~/.claude/hcp/told.json so they needn't say it again. */
export type HcpTold = {
  /** `t<n>`. */
  id: string
  /** Their own words: the clearest wording and the latest ones. */
  said: string[]
  /** The wording that says it best on its own, as the judge picked it: the one Claude is told. */
  best?: string
  /** Where they said it; in two projects, it holds everywhere. */
  projects: string[]
  /** How many separate times: from the second on, every session starts with it. */
  times: number
  firstAt: number
  lastAt: number
  /** `repeated`: noticed in what they typed. `standing`: "don't ask me this again" on a card. */
  source: 'repeated' | 'standing'
  /** The run that last counted it: Forget is its feedback. */
  runId?: string
}

/** The one answer to What next?, until it is taken or dismissed. */
export type HcpNext = {
  verdict: 'answer' | 'finish' | 'look-back' | 'parked' | 'rest'
  reason: string
  /** The card or parked item it points at. */
  target?: string
  runId?: string
}

/** The look-back section, open: what git had uncommitted when it opened. */
export type HcpLookBack = { at: number; uncommitted?: string[] }

/** A section of the HCP pane, as a layout spec names it. */
export type HcpSectionId =
  | 'mode'
  | 'auth'
  | 'waiting'
  | 'evidence'
  | 'pace'
  | 'look-back'
  | 'parked'
  | 'told'
  | 'reply'
  | 'steer'
  | 'decided'
  | 'grants'
  | 'outward'
  | 'scheduled'
  | 'you-sent'
  | 'recent'

/** The pane's layout: which sections draw, in what order, and a few options. Claude writes it with mcp__hcp__layout. */
export type HcpLayout = {
  /** Sections in draw order; any left out follow in the default order. */
  order: HcpSectionId[]
  /** Sections not drawn. `waiting` can't be hidden: cards must reach the person. */
  hidden: HcpSectionId[]
  /** The mode blurb under the mode buttons. */
  modeBlurb: boolean
  evidence: {
    /** Entries shown before "show all". */
    size: number
    /** The add-a-link field: behind a small `+ link` button, always open, or not at all. */
    add: 'button' | 'field' | 'off'
    /** The one-line explanation while the reel is empty. */
    hint: boolean
  }
  /** The person's words that produced this spec, shown on the ✎ layout row. */
  request?: string
}

/** The spec on disk: the one in force and the one before it, for undo. */
export type HcpLayoutFile = { current: HcpLayout; previous?: HcpLayout }

declare module 'claude-code' {
  interface PluginState {
    hcp: {
      cards: HcpCard[]
      queue: HcpScheduled[]
      mode: HcpMode
      isConcise: boolean
      /** The phone switch: cards that need an answer are asked in Claude Code's question dialog too. */
      isPhone: boolean
      seq: number
      /** The last `d<n>` given out. */
      decidedSeq: number
      /** Bumped after each quick message, so its field draws empty again. */
      quickSent: number
      /** The card j/k moved to: its buttons carry the hotkeys. Empty: the first open one. */
      active: string
      /** Pictures the person attached, sent with their next quick message. */
      outbox: HcpMedia[]
      /** Pictures the person pasted into the prompt box, newest first, drawn in the pane. */
      fromYou: HcpMedia[]
      grants: HcpGrant[]
      outward: HcpOutward[]
      approvals: HcpApproval[]
      /** This session's decisions; earlier sessions' are read from the ledger. */
      decisions: HcpDecision[]
      /** The Evidence reel: links the decisions rest on. */
      evidence: HcpEvidence[]
      /** This project's steer buttons: learned from its redirects (hooks/steers.ts), else the defaults. */
      steers: HcpSteer[]
      evidenceSeq: number
      /** Whether the reel shows every entry, stale ones included, or the top of the ranking. */
      showAllEvidence: boolean
      /** The pane's layout spec in force, and the one before it for undo. */
      layout: HcpLayoutFile
      /** The reel's add-a-link field, open behind `+ link`. */
      isAddingLink: boolean
      /** The ✎ layout field, open. */
      isAskingLayout: boolean
      /** The person's own words this session, the first and the newest: what "beyond" is measured against. */
      asked: string[]
      /** This project's parked work, as last read from disk. */
      parked: HcpParked[]
      isShowingParked: boolean
      /** Everything the person has told Claude that hcp keeps, as last read from disk. */
      told: HcpTold[]
      isShowingTold: boolean
      /** Tab suggestions, off unless the person turns them on; kept across sessions. */
      isSuggesting: boolean
      /** The answer to What next?, or null. */
      next: HcpNext | null
      /** The look-back section, or null while closed. */
      lookBack: HcpLookBack | null
    }
  }
}
