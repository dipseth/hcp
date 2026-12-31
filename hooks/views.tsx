// What the hcp surface draws: one card (inline at its tool row, or in the
// inbox), and the inbox the pane and the /hcp output row share. Every press
// goes through `Actions`, so these functions only read. The mode's color is
// the inbox's accent, and each kind of card has its own.

import type { ElementTable, RenderChildren, RenderNode, RenderSurface } from 'claude-code'

import type { HcpCard, HcpDecision, HcpDelivery, HcpEvidence, HcpFit, HcpGrant, HcpLink, HcpLookBack, HcpMedia, HcpMode, HcpNext, HcpOutward, HcpParked, HcpScheduled, HcpTold } from '../types'
import { KIND_ICON } from './evidence'
import { drawnSections } from './layout'
import type { Layout, SectionId } from './layout'
import { clip, labels, services } from './model'
import type { ReachChoice } from './model'
import type { SteerDef } from './steers'
import { isEverywhere, wordsOf } from './told'

export type Actions = {
  pick: (id: string, value: string) => void
  draft: (id: string, text: string) => void
  answer: (id: string, delivery: HcpDelivery, note?: string) => void
  /** Send, and keep the answer for next time: Claude won't ask it again in this project. */
  answerForGood: (id: string) => void
  /** What the person has told Claude: show it, or let one go. */
  toggleTold: () => void
  forgetTold: (id: string) => void
  dismiss: (id: string) => void
  fill: (id: string) => void
  runFix: (id: string) => void
  done: (id: string) => void
  cant: (id: string) => void
  copy: (id: string, isRich: boolean) => void
  finish: (id: string) => void
  authorizeMcp: () => void
  setMode: (mode: HcpMode) => void
  toggleConcise: () => void
  togglePhone: () => void
  steer: (steer: SteerDef) => void
  /** A standing call should have been held: like calls get a card again. */
  holdAgain: (toolUseId: string) => void
  quick: (kind: 'yes' | 'no' | 'yes-nntr' | 'no-nntr' | 'ack') => void
  quickDraft: (text: string) => void
  quickSend: (delivery: HcpDelivery, text?: string) => void
  sendQueued: (id: string) => void
  cancelQueued: (id: string) => void
  clearHistory: () => void
  slide: (id: string, step: number) => void
  /** Keystrokes in a slide's note field; `isKept` on Enter, which shows it under the slide. */
  slideNote: (id: string, at: number, text: string, isKept?: boolean) => void
  openMedia: (media: HcpMedia) => void
  openImage: (path: string) => void
  unattach: (at: number) => void
  clearAttachments: () => void
  clearFromYou: () => void
  /** j/k: the next or previous open card takes the hotkeys and the focus. */
  move: (step: number) => void
  /** The person's answer to a held call. */
  reach: (id: string, choice: ReachChoice, note?: string) => void
  revokeGrant: (id: string) => void
  /** A decision Claude recorded: keep it, or tell Claude to stop and check. */
  agree: (id: string) => void
  disagree: (id: string) => void
  /** Replace Claude's recorded choice with the person's own. */
  change: (id: string, text?: string) => void
  /** The Evidence reel: open a link in the browser, keep one on top, retire one, add your own. */
  openLink: (href: string) => void
  pinEvidence: (id: string) => void
  dropEvidence: (id: string) => void
  /** `url label words` typed into the reel's field. */
  addLink: (text: string) => void
  toggleAllEvidence: () => void
  clearStale: () => void
  /** Open or close the reel's add-a-link field, where the layout keeps it behind `+ link`. */
  toggleAddLink: () => void
  /** Open or close the ✎ layout field; send what the person wants the pane to look like; undo or reset the spec. */
  toggleLayoutAsk: () => void
  askLayout: (text: string) => void
  undoLayout: () => void
  resetLayout: () => void
  /** Keep a card's work for another session; or say a card marked beyond the task belongs to it. */
  park: (id: string) => void
  partOfThis: (id: string) => void
  toggleParked: () => void
  /** Open parked work in a new session, start it here, keep it from fading, or let it go. */
  startFresh: (id: string) => void
  startHere: (id: string) => void
  keepParked: (id: string) => void
  dropParked: (id: string) => void
  /** One answer to "what next?", only when asked; take it or close it. */
  whatNext: () => void
  takeNext: () => void
  closeNext: () => void
  toggleLookBack: () => void
  askLookBack: () => void
  toggleSuggesting: () => void
}

export type Snapshot = {
  cards: HcpCard[]
  queue: HcpScheduled[]
  mode: HcpMode
  isConcise: boolean
  /** The phone switch. */
  isPhone: boolean
  quickSent: number
  laterLabel: string
  /** MCP servers the engine says need authorizing. */
  needsAuth: string[]
  formatAt: (ms: number) => string
  /** The open card that carries the hotkeys, if any is open. */
  active: string | undefined
  outbox: HcpMedia[]
  fromYou: HcpMedia[]
  /** Grants still live. */
  grants: HcpGrant[]
  /** Calls that left the machine or were held this session, newest first. */
  outward: HcpOutward[]
  now: number
  /** Decisions Claude recorded itself, newest first. */
  decided: HcpDecision[]
  /** The Evidence reel in the order it draws: pinned, backing an open card, explicit, found, stale. */
  evidence: HcpEvidence[]
  showAllEvidence: boolean
  /** Bumped after each link the person adds, so the field draws empty again. */
  linkSent: number
  /** The pane's layout spec, and whether there's an earlier one to undo to. */
  layout: Layout
  canUndoLayout: boolean
  /** Which tucked-away fields are open. */
  isAddingLink: boolean
  isAskingLayout: boolean
  /** This project's steer buttons: learned from its redirects, or the defaults. */
  steers: SteerDef[]
  project: string
  asked: string[]
  /** Parked and not started yet, newest first. */
  parked: HcpParked[]
  isShowingParked: boolean
  /** What this project's sessions start with: things said more than once, and standing answers. */
  told: HcpTold[]
  isShowingTold: boolean
  isSuggesting: boolean
  next: HcpNext | null
  lookBack: HcpLookBack | null
  /** Every choice Claude recorded this session, oldest first. */
  alone: HcpDecision[]
} & Pictures

/** How pictures draw: the terminal's Image reads files, other surfaces' Svg carries bytes. */
export type Pictures = {
  surface: RenderSurface
  /** Thumbnail base64 by thumbnail path, for the surfaces that draw an Svg. */
  thumbs: ReadonlyMap<string, string>
  /** Opens the full-size picture: VS Code's image viewer in the editor, Preview elsewhere. */
  openImage?: (path: string) => void
}

/** What a card draws with besides itself. */
export type CardContext = Pictures & {
  laterLabel: string
  /** This card carries the hotkeys: drawn in the pane, and the one j/k moved to. */
  hasKeys?: boolean
}

export const THEME = {
  pairing: '#14B8A6',
  'heads-down': '#8B5CF6',
  away: '#F59E0B',
  rest: '#94A3B8',
  ask: '#38BDF8',
  handoff: '#FB7185',
  share: '#34D399',
  reach: '#F97316',
  on: '#22C55E',
  ink: '#0B1220',
  /** Beyond the task: dark words on light paper, unlike anything else in the pane. */
  beyond: '#EAB308',
  paper: '#FEF3C7',
} as const

export const MODES: Record<HcpMode, { label: string; icon: string; blurb: string }> = {
  pairing: { label: 'Pairing', icon: '◆', blurb: 'Claude asks freely, with a card whenever a decision comes up.' },
  'heads-down': {
    label: 'Heads-down',
    icon: '◉',
    blurb: 'Questions batched into one card, updates kept to a line, reversible calls made without asking.',
  },
  away: {
    label: 'Away',
    icon: '☾',
    blurb: "Claude won't wait: safe, reversible defaults, questions left as cards, no issue, PR, Slack or deploy writes.",
  },
  rest: { label: 'Rest', icon: '☕', blurb: 'Claude finishes the step it is on, leaves things tidy and starts nothing new. Ideas get parked.' },
}

const DELIVERED: Record<HcpDelivery, string> = { now: 'sent', nntr: 'noted, no reply', later: 'scheduled' }

/** A label drawn larger and heavier than a Button's own, where the surface sizes text. */
function big(els: ElementTable, text: string, color?: string) {
  const { Text } = els

  return (
    <Text size="title" weight="semibold" color={color}>
      {text}
    </Text>
  )
}

function badge(els: ElementTable, text: string, color: string) {
  const { Text } = els

  return (
    <Text backgroundColor={color} color={THEME.ink} bold>
      {` ${text} `}
    </Text>
  )
}

function answeredRow(els: ElementTable, card: HcpCard) {
  const { Text } = els
  const how =
    card.status === 'dismissed' ? 'dismissed' : card.kind === 'share' && !card.delivery ? 'done' : DELIVERED[card.delivery ?? 'now']
  const what = card.answer?.replace(/^\[HCP [^\]]*\]\s*/, '') ?? ''

  return (
    <Text dimColor>
      <Text color={THEME[card.kind]}>✓</Text> {card.id} · {clip(what || card.title, 90)} ({how})
    </Text>
  )
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** One link as the surface draws it: a Link (OSC 8 on the terminal, an anchor elsewhere), else its label and dim href. */
function linkText(els: ElementTable, link: HcpLink, isDim = false) {
  const { Text } = els
  if ('Link' in els) {
    const { Link } = els

    return (
      <Text dimColor={isDim} underline={!isDim}>
        <Link href={link.href} label={link.label} />
      </Text>
    )
  }

  return (
    <Text dimColor={isDim}>
      {link.label} <Text dimColor>{clip(link.href, 60)}</Text>
    </Text>
  )
}

/** A card's links under its detail: the evidence next to the choice. */
function linksRow(els: ElementTable, id: string, links: readonly HcpLink[] | undefined, act: Actions) {
  if (!links || links.length === 0) return null
  const { Box, Text, Button } = els

  return (
    <Box flexDirection="column">
      {links.map((l, at) => (
        <Box key={`${id}-link-${at}`} flexDirection="row" gap={1} flexWrap="wrap">
          <Text dimColor>🔗</Text>
          {linkText(els, l)}
          {l.why && <Text dimColor>· {clip(l.why, 70)}</Text>}
          <Button key={`${id}-link-open-${at}`} label="⤢" plain dimColor onPress={() => act.openLink(l.href)} />
        </Box>
      ))}
    </Box>
  )
}

const SOURCE_LABEL = { claude: 'Claude', card: 'card', harvest: 'from a reply', tool: 'from output', you: 'you added' } as const

const agoText = (at: number, now: number) => {
  const m = Math.round((now - at) / 60_000)

  return m < 1 ? 'now' : m < 90 ? `${m}m ago` : `${Math.round(m / 60)}h ago`
}

/** One entry of the reel: the link, what it is, what it backs, and pin / drop. */
function evidenceRow(els: ElementTable, e: HcpEvidence, act: Actions, now: number) {
  const { Box, Text, Button } = els
  const isStale = e.status === 'stale'
  const was = e.was?.[0]
  const context = [
    e.kind !== 'app' ? e.kind : '',
    e.cardId !== undefined ? `for ${e.cardId}` : '',
    e.source === 'card' || e.source === 'claude' ? '' : SOURCE_LABEL[e.source],
    agoText(e.updatedAt, now),
  ].filter(Boolean)

  return (
    <Box key={`evidence-${e.id}`} flexDirection="column">
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        <Text dimColor={isStale}>
          {e.isPinned ? '📌' : KIND_ICON[e.kind]} {badge(els, e.id, isStale ? '#64748B' : THEME.ask)}
        </Text>
        {linkText(els, e, isStale)}
        <Text dimColor>
          · {isStale ? 'superseded · ' : ''}
          {context.join(' · ')}
        </Text>
        <Button key={`${e.id}-open`} label="⤢ Open" plain dimColor onPress={() => act.openLink(e.href)} />
        {!isStale && (
          <Button key={`${e.id}-pin`} label={e.isPinned ? 'Unpin' : '📌 Pin'} plain dimColor onPress={() => act.pinEvidence(e.id)} />
        )}
        {!isStale && <Button key={`${e.id}-drop`} label="×" plain dimColor onPress={() => act.dropEvidence(e.id)} />}
      </Box>
      {e.why && <Text dimColor>   {clip(e.why, 100)}</Text>}
      {was && (
        <Text dimColor>
          {'   '}↻ was: {clip(was.label, 50)} <Text dimColor>{clip(was.href, 50)}</Text>
        </Text>
      )}
    </Box>
  )
}

/** The reel: the links the session's decisions rest on, always in view, never scrolled for. */
function evidenceReel(els: ElementTable, s: Snapshot, act: Actions, section: (title: string) => RenderNode) {
  const { Box, Text, Button } = els
  const Input = 'Input' in els ? els.Input : undefined
  const live = s.evidence.filter(e => e.status === 'live')
  const stale = s.evidence.length - live.length
  const shown = s.showAllEvidence ? s.evidence : live.slice(0, s.layout.evidence.size)
  const hidden = s.evidence.length - shown.length
  const add = s.layout.evidence.add
  const isFieldOpen = Input !== undefined && (add === 'field' || (add === 'button' && s.isAddingLink))

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        {section(live.length === 0 ? 'Evidence' : `Evidence (${live.length})`)}
        {hidden > 0 && (
          <Button key="evidence-all" label={`show all ${s.evidence.length}`} plain dimColor onPress={act.toggleAllEvidence} />
        )}
        {s.showAllEvidence && s.evidence.length > 0 && <Button key="evidence-top" label="show top" plain dimColor onPress={act.toggleAllEvidence} />}
        {s.showAllEvidence && stale > 0 && <Button key="evidence-clear-stale" label="Clear stale" plain dimColor onPress={act.clearStale} />}
        {Input && add === 'button' && (
          <Button key="evidence-add" label={s.isAddingLink ? '− link' : '+ link'} plain dimColor onPress={act.toggleAddLink} />
        )}
      </Box>
      {s.evidence.length === 0 && s.layout.evidence.hint && <Text dimColor>Links behind decisions collect here.</Text>}
      {shown.map(e => evidenceRow(els, e, act, s.now))}
      {isFieldOpen && Input && (
        <Input
          key={`add-link-${s.linkSent}`}
          placeholder="URL then a label; Enter keeps it and tells Claude"
          submitLabel="keep"
          onSubmit={act.addLink}
        />
      )}
    </Box>
  )
}

/** The pane's last row: a quiet way to ask Claude to lay it out differently. */
function layoutRow(els: ElementTable, s: Snapshot, act: Actions) {
  const { Box, Text, Button } = els
  const Input = 'Input' in els ? els.Input : undefined
  if (!Input) return null

  return (
    <Box key="layout-row" flexDirection="column">
      <Box flexDirection="row" gap={1} flexWrap="wrap" justifyContent="flex-end">
        {s.layout.request && !s.isAskingLayout && <Text dimColor>layout: “{clip(s.layout.request, 50)}”</Text>}
        <Button key="layout-ask" label={s.isAskingLayout ? '✎ close' : '✎ layout'} plain dimColor onPress={act.toggleLayoutAsk} />
        {s.isAskingLayout && s.canUndoLayout && <Button key="layout-undo" label="↶ undo" plain dimColor onPress={act.undoLayout} />}
        {s.isAskingLayout && <Button key="layout-reset" label="reset" plain dimColor onPress={act.resetLayout} />}
      </Box>
      {s.isAskingLayout && (
        <Input
          key="layout-request"
          placeholder="Describe how this pane should look; Enter sends it to Claude"
          submitLabel="send"
          rows={2}
          onSubmit={act.askLayout}
        />
      )}
    </Box>
  )
}

const svgOf = (base64: string, width: number, height: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
  `<image href="data:image/jpeg;base64,${base64}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet"/></svg>`

/**
 * One picture as the surface can draw it: the terminal's Image reading the png
 * itself, an Svg carrying the jpeg elsewhere, or its caption where neither can.
 * Pictures take no press (only a Button does, and it holds text): the
 * "⤢ Full size" button beside each one opens it.
 */
function picture(els: ElementTable, m: HcpMedia, on: Pictures, isSmall: boolean) {
  const { Text } = els
  const { surface, thumbs } = on
  const alt = m.caption ?? baseName(m.path)
  const ratio = m.width && m.height ? m.height / m.width : 0.6
  // The resolved table names every element and a surface draws the ones it lacks as nothing,
  // so the surface, not the table, says which picture element there is.
  if (surface === 'terminal' && 'Image' in els) {
    const { Image } = els
    if (m.pngPath) {
      const columns = isSmall ? 18 : 48
      // A terminal cell is about twice as tall as it is wide.
      const rows = Math.max(2, Math.min(40, Math.round((columns * ratio) / 2)))

      return <Image source={{ file: m.pngPath, format: 'png' }} columns={columns} rows={rows} alt={alt} />
    }
  } else if (surface !== 'terminal' && 'Svg' in els) {
    const { Svg } = els
    const path = isSmall ? (m.miniPath ?? m.thumbPath) : m.thumbPath
    const base64 = path === undefined ? undefined : thumbs.get(path)
    if (base64 !== undefined) {
      const width = isSmall ? 160 : Math.min(480, m.width ?? 480)
      const height = Math.round(width * ratio)

      return <Svg source={svgOf(base64, width, height)} alt={alt} width={width} height={height} />
    }
  }

  return <Text dimColor>🖼 {clip(alt, 60)}</Text>
}

/** A card's pictures: one large, a grid of small ones, or slides with a note each. */
function mediaBlock(els: ElementTable, card: HcpCard, act: Actions, ctx: CardContext) {
  const media = card.media ?? []
  if (media.length === 0) return null
  const { Box, Text, Button } = els
  const Input = 'Input' in els ? els.Input : undefined
  const id = card.id
  const key = (hotkey: string) => (ctx.hasKeys ? { hotkey } : {})

  if (media.length === 1 || card.layout !== 'slides') {
    const isSmall = media.length > 1

    return (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        {media.map((m, at) => (
          <Box key={`${id}-media-${at}`} flexDirection="column">
            {picture(els, m, ctx, isSmall)}
            <Box flexDirection="row" gap={1}>
              {m.caption && <Text dimColor>{clip(m.caption, isSmall ? 22 : 80)}</Text>}
              <Button
                key={`${id}-open-${at}`}
                label={m.video ? '▶ Play' : '⤢ Full size'}
                plain
                {...(media.length === 1 ? key('o') : {})}
                onPress={() => act.openMedia(m)}
              />
            </Box>
          </Box>
        ))}
      </Box>
    )
  }

  const at = Math.min(Math.max(card.slide ?? 0, 0), media.length - 1)
  const m = media[at]!
  const kept = card.slideNotes?.[String(at)]

  return (
    <Box flexDirection="column">
      {picture(els, m, ctx, false)}
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Button key={`${id}-prev`} label="‹ prev" {...key('h')} onPress={() => act.slide(id, -1)} />
        <Text bold>
          {at + 1}/{media.length}
        </Text>
        <Button key={`${id}-next`} label="next ›" {...key('l')} onPress={() => act.slide(id, 1)} />
        <Button key={`${id}-open`} label={m.video ? '▶ Play video' : '⤢ Open'} dimColor {...key('o')} onPress={() => act.openMedia(m)} />
      </Box>
      {m.caption && <Text dimColor>{m.caption}</Text>}
      {kept && <Text dimColor>📝 {kept}</Text>}
      {Input && (
        <Input
          key={`${id}-slide-note-${at}`}
          placeholder={`Note on image ${at + 1} (optional), Enter keeps it`}
          submitLabel="keep"
          onInput={value => act.slideNote(id, at, value)}
          onSubmit={value => act.slideNote(id, at, value, true)}
        />
      )}
    </Box>
  )
}

/** A row of small pictures with a remove button each, or one clear for the row. */
function thumbRow(els: ElementTable, media: HcpMedia[], on: Pictures, prefix: string, remove?: (at: number) => void) {
  const { Box, Text, Button } = els

  return (
    <Box flexDirection="row" flexWrap="wrap" gap={1}>
      {media.map((m, at) => (
        <Box key={`${prefix}-${at}`} flexDirection="column">
          {picture(els, m, on, true)}
          <Box flexDirection="row" gap={1}>
            <Text dimColor>{clip(m.caption ?? baseName(m.path), 22)}</Text>
            {on.openImage && <Button key={`${prefix}-open-${at}`} label="⤢ Full size" plain onPress={() => on.openImage!(m.path)} />}
            {remove && <Button key={`${prefix}-x-${at}`} label="×" plain dimColor onPress={() => remove(at)} />}
          </Box>
        </Box>
      ))}
    </Box>
  )
}

/** The press landed and the engine holds the answer until Claude's running turn ends. */
function queuedRow(els: ElementTable, card: HcpCard) {
  const { Box, Text } = els
  const color = THEME[card.kind]
  const what = card.answer?.replace(/^\[HCP [^\]]*\]\s*/, '') ?? ''

  return (
    <Box key={`card-${card.id}`} flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
      <Text>
        {badge(els, card.id, color)} <Text color={color}>⏳ Queued</Text> <Text dimColor>{clip(what || card.title, 90)}</Text>
      </Text>
      <Text dimColor>Claude picks it up when its current turn ends. No need to press again.</Text>
    </Box>
  )
}

/**
 * The phone switch is asking this one in the question dialog: no buttons here, so
 * there is one place to answer. What the dialog can't hold (pictures, all of a long draft) stays in view.
 */
function dialogRow(els: ElementTable, card: HcpCard, ctx: CardContext) {
  const { Box, Text, Markdown } = els
  const color = THEME[card.kind]

  return (
    <Box key={`card-${card.id}`} flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
      <Text>
        {badge(els, card.id, color)} <Text weight="bold">{card.title}</Text>
      </Text>
      {card.draft && <Markdown text={card.draft} />}
      {(card.media ?? []).map((m, at) => (
        <Box key={`${card.id}-dialog-${at}`} flexDirection="column">
          {picture(els, m, ctx, true)}
        </Box>
      ))}
      <Text color={color}>📱 Answer in the question dialog, here or on your phone. Dismiss it to answer on this card.</Text>
    </Box>
  )
}

const LEVEL_LABEL = { local: 'local', own: 'your account', shared: 'others can see', notifies: 'notifies people' } as const

const minutesLeft = (until: number, now: number) => {
  const m = Math.max(0, Math.round((until - now) / 60_000))

  return m >= 90 ? `${Math.round(m / 60)}h left` : `${m}m left`
}

/** One line under a tool row, or in the pane's ledger: where the call went and on whose say-so. */
/** A verdict's reason is the level's, then the gate's after " → ": the gate's is what decided. */
const gateReason = (why: string) => why.split(' → ').pop() ?? why

export function reachBadge(els: ElementTable, row: HcpOutward, now: number) {
  const { Text } = els
  const level = row.level ? LEVEL_LABEL[row.level] : 'reach unknown'
  const to = row.audience.length > 0 ? ` → ${clip(row.audience.join(', '), 60)}` : ''
  const how =
    row.verdict === 'hold'
      ? `held · card ${row.cardId}`
      : row.verdict === 'approved'
        ? `sent from card ${row.cardId}`
        : row.verdict === 'grant'
          ? `allowed by grant ${row.grantId}`
          : row.verdict === 'standing'
            ? row.isUndone
              ? 'standing undone: cards again'
              : `no card: ${clip(gateReason(row.why), 80)}`
            : level
  const color = row.level === 'notifies' ? THEME.reach : undefined
  const ago = Math.round((now - row.at) / 60_000)

  return (
    <Text dimColor={color === undefined}>
      <Text color={color}>{row.verdict === 'hold' ? '⏸' : '↗'}</Text> {row.channel}
      {to} · {how}
      {row.verdict === 'hold' || row.verdict === 'badge' || row.verdict === 'standing' ? '' : ` · ${level}`}
      {ago > 0 ? ` · ${ago}m ago` : ''}
    </Text>
  )
}

/** A held call: the exact content, who it reaches, and how to answer. */
function reachCard(els: ElementTable, card: HcpCard, act: Actions, ctx: CardContext) {
  const { Box, Text, Button, Markdown } = els
  const Input = 'Input' in els ? els.Input : undefined
  const r = card.reach!
  const id = card.id
  const color = THEME.reach
  const key = (hotkey: string) => (ctx.hasKeys ? { hotkey } : {})
  const fence = r.content.includes('```') ? '~~~' : '```'

  return (
    <Box key={`card-${id}`} flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
      <Box flexDirection="row" justifyContent="space-between">
        <Text>
          {ctx.hasKeys && <Text color={color}>▸ </Text>}
          {badge(els, id, color)}{' '}
          <Text weight="bold" size="title">
            ✉ {card.title}
          </Text>
        </Text>
        <Button key={`${id}-x`} label="×" role="dismiss" plain dimColor {...key('x')} onPress={() => act.reach(id, 'not-now')} />
      </Box>
      <Text dimColor>
        {LEVEL_LABEL[r.level]}
        {r.audience.length > 0 ? ` · to ${clip(r.audience.join(', '), 120)}` : ''}
      </Text>
      {card.detail && <Text dimColor>Why: {card.detail}</Text>}
      {linksRow(els, id, card.links, act)}
      <Markdown text={`${fence}\n${r.content}\n${fence}`} />
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Button key={`${id}-send`} label="Send" variant="primary" {...key('s')} onPress={() => act.reach(id, 'send')}>
          {big(els, '➤ Send', color)}
        </Button>
        <Button key={`${id}-similar-1h`} label="Send · allow similar 1h" onPress={() => act.reach(id, 'similar-1h')}>
          {big(els, '➤ Send · allow similar 1h')}
        </Button>
        <Button key={`${id}-similar-day`} label="… for today" onPress={() => act.reach(id, 'similar-day')} />
        {r.rule && <Button key={`${id}-always`} label={`Always here · ${r.rule}`} onPress={() => act.reach(id, 'always')} />}
        <Button key={`${id}-draft`} label="Save as draft" onPress={() => act.reach(id, 'draft')} />
        <Button key={`${id}-not-now`} label="Not now" dimColor onPress={() => act.reach(id, 'not-now')} />
      </Box>
      {Input && (
        <Input
          key={`${id}-edit`}
          label="Edit:"
          value={r.content}
          rows={Math.min(8, Math.max(2, r.content.split('\n').length))}
          submitLabel="send edited"
          onInput={value => act.draft(`${id}:edit`, value)}
          onSubmit={value => act.reach(id, 'edit', value)}
        />
      )}
      {Input && (
        <Input
          key={`${id}-note`}
          placeholder="Or tell Claude what to change, Enter sends"
          submitLabel="send"
          onInput={value => act.draft(id, value)}
          onSubmit={value => act.reach(id, 'change', value)}
        />
      )}
      {card.progress && <Text color={color}>{card.progress}</Text>}
    </Box>
  )
}

const isBeyond = (fit: HcpFit | undefined) => fit?.verdict === 'beyond'

/**
 * The top of a card that goes past what the person asked for: light paper with
 * dark words. Only words sit on it, each with its own color, since buttons,
 * fields and markdown draw in the theme's colors and would vanish on it.
 */
function paper(els: ElementTable, card: HcpCard) {
  const { Box, Text } = els

  return (
    <Box key={`${card.id}-paper`} flexDirection="column" flexGrow={1} backgroundColor={THEME.paper} paddingX={1}>
      <Text color={THEME.ink} bold>
        ↗ BEYOND WHAT YOU ASKED
      </Text>
      <Text color={THEME.ink}>{card.fit!.reason}</Text>
      <Text color={THEME.ink} weight="bold" size="title">
        {card.id} · {card.title}
      </Text>
      {card.detail && <Text color={THEME.ink}>{card.detail}</Text>}
    </Box>
  )
}

export function cardView(els: ElementTable, card: HcpCard, act: Actions, ctx: CardContext) {
  if (card.status === 'queued') return queuedRow(els, card)
  if (card.status !== 'open') return answeredRow(els, card)
  if (card.isInDialog) return dialogRow(els, card, ctx)
  if (card.kind === 'reach') return reachCard(els, card, act, ctx)

  const { Box, Text, Button, Markdown } = els
  const Input = 'Input' in els ? els.Input : undefined
  const id = card.id
  const beyond = isBeyond(card.fit)
  const color = beyond ? THEME.beyond : THEME[card.kind]
  const service = card.service === undefined ? undefined : services()[card.service]

  const laterLabel = ctx.laterLabel
  const key = (hotkey: string) => (ctx.hasKeys ? { hotkey } : {})
  const later = (
    <Button key={`${id}-later`} label={`⏰ Later · ${laterLabel}`} onPress={() => act.answer(id, 'later')}>
      {big(els, `⏰ Later · ${laterLabel}`)}
    </Button>
  )

  const options =
    card.kind === 'ask' ? (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        {card.options.map((o, at) => {
          const isPicked = card.picked.includes(o.value)
          const mark = isPicked ? '✓' : card.isMulti ? '☐' : '○'

          return (
            <Button
              key={`${id}-opt-${o.value}`}
              label={`${mark} ${o.label}`}
              variant={isPicked ? 'primary' : 'secondary'}
              {...key(String(at + 1))}
              onPress={() => act.pick(id, o.value)}
            >
              {big(els, `${mark} ${o.label}`, isPicked ? color : undefined)}
            </Button>
          )
        })}
      </Box>
    ) : null

  const hints = card.options.filter(o => card.picked.includes(o.value) && o.hint)

  // A blind card shows Claude's recommendation only once the person has picked.
  const recommendedLabels = card.options.filter(o => card.recommended?.includes(o.value)).map(o => o.label)
  const blindLine =
    card.kind === 'ask' && card.blind ? (
      card.picked.length === 0 ? (
        <Text dimColor>
          {card.blind === 'stakes' ? 'Hard to undo or reaches others: ' : ''}pick first; Claude's recommendation shows after you choose.
        </Text>
      ) : (
        <Text dimColor>Claude recommended: {recommendedLabels.join(', ') || 'nothing'}</Text>
      )
    ) : null

  const fix =
    card.kind === 'handoff' && card.fix ? (
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        <Text dimColor>Run:</Text>
        <Text mono bold>
          {card.fix}
        </Text>
        {service?.isRunnable && (
          <Button key={`${id}-run`} label="▶ Run it (opens browser)" onPress={() => act.runFix(id)}>
            {big(els, '▶ Run it (opens browser)', color)}
          </Button>
        )}
        <Button key={`${id}-fill`} label="Put in prompt" dimColor onPress={() => act.fill(id)} />
      </Box>
    ) : null

  const footer =
    card.kind === 'ask' ? (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Button key={`${id}-send`} label="Send" variant="primary" {...key('s')} onPress={() => act.answer(id, 'now')}>
          {big(els, '➤ Send', color)}
        </Button>
        <Button key={`${id}-nntr`} label="Noted · no reply" onPress={() => act.answer(id, 'nntr')}>
          {big(els, '✓ Noted · no reply')}
        </Button>
        {!beyond && later}
        {!beyond && !card.isWaiting && <Button key={`${id}-good`} label="Send · don't ask me this again" dimColor onPress={() => act.answerForGood(id)} />}
        {!beyond && <Button key={`${id}-park`} label="🅿 Park" dimColor onPress={() => act.park(id)} />}
      </Box>
    ) : card.kind === 'share' ? (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Button key={`${id}-copy-rich`} label={labels().copyRich} variant="primary" {...key('s')} onPress={() => act.copy(id, true)}>
          {big(els, `📋 ${labels().copyRich}`, color)}
        </Button>
        <Button key={`${id}-copy-plain`} label="Copy plain" onPress={() => act.copy(id, false)} />
        <Button key={`${id}-finish`} label="Done" dimColor onPress={() => act.finish(id)} />
      </Box>
    ) : (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Button key={`${id}-done`} label="Done" variant="primary" {...key('s')} onPress={() => act.done(id)}>
          {big(els, service ? '✓ Done · verify & retry' : '✓ Done', color)}
        </Button>
        {later}
        <Button key={`${id}-cant`} label="Can't now" dimColor onPress={() => act.cant(id)} />
      </Box>
    )

  const placeholder =
    card.kind === 'handoff'
      ? 'Why not, or what you found (optional)'
      : card.kind === 'share'
        ? 'Ask for a change, Enter sends'
        : 'Add a note (optional), Enter sends'

  return (
    <Box key={`card-${id}`} flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
      <Box flexDirection="row" justifyContent="space-between">
        {beyond ? (
          paper(els, card)
        ) : (
          <Text>
            {ctx.hasKeys && <Text color={color}>▸ </Text>}
            {badge(els, id, color)}{' '}
            <Text weight="bold" size="title">
              {card.kind === 'handoff' ? '⛔ ' : ''}
              {card.title}
            </Text>
          </Text>
        )}
        <Button key={`${id}-x`} label="×" role="dismiss" plain dimColor {...key('x')} onPress={() => act.dismiss(id)} />
      </Box>
      {beyond && (
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          <Button key={`${id}-park`} label="🅿 Park for another session" variant="primary" onPress={() => act.park(id)}>
            {big(els, '🅿 Park for another session', color)}
          </Button>
          <Button key={`${id}-part`} label="It's part of this" onPress={() => act.partOfThis(id)} />
        </Box>
      )}
      {!beyond && card.detail && <Text dimColor>{card.detail}</Text>}
      {card.audience && <Text dimColor>For: {card.audience}</Text>}
      {linksRow(els, id, card.links, act)}
      {card.draft && <Markdown text={card.draft} />}
      {mediaBlock(els, card, act, ctx)}
      {card.kind === 'ask' && (card.isWaiting || card.meanwhile) && (
        <Text dimColor>{card.isWaiting ? 'Until you answer, Claude waits.' : `Until you answer: ${card.meanwhile}`}</Text>
      )}
      {blindLine}
      {options}
      {hints.map(o => (
        <Text dimColor>
          {o.label}: {o.hint}
        </Text>
      ))}
      {fix}
      {Input && (
        <Input
          key={`${id}-note`}
          placeholder={placeholder}
          submitLabel="send"
          onInput={value => act.draft(id, value)}
          onSubmit={value => (card.kind === 'handoff' ? act.cant(id) : act.answer(id, 'now', value))}
        />
      )}
      {footer}
      {card.progress && <Text color={color}>{card.progress}</Text>}
    </Box>
  )
}

/** A question hcp answered from the person's own record: what it went with, and the way to be asked after all. */
export function settledRow(els: ElementTable, d: HcpDecision, act: Actions) {
  const { Box, Text, Button } = els

  return (
    <Box key={`settled-${d.id}`} flexDirection="row" flexWrap="wrap" gap={1}>
      <Text dimColor>
        ↩ Not asked again: {clip(d.title, 90)} → {clip(d.choice ?? '', 80)}
      </Text>
      {d.outcome === 'pending' || d.outcome === 'agreed' ? (
        <Button key={`${d.id}-ask-me`} label="Ask me" plain dimColor onPress={() => act.disagree(d.id)} />
      ) : (
        <Text dimColor>· you changed it</Text>
      )}
    </Box>
  )
}

const NEXT_LABEL: Record<HcpNext['verdict'], string> = {
  answer: 'Take me to it',
  finish: 'Finish it, then stop',
  'look-back': 'Look back',
  parked: 'Open the parked list',
  rest: 'Good. Rest here',
}

/** Rest, one next step on request, looking back, and whether the prompt box may suggest. */
function paceSection(els: ElementTable, s: Snapshot, act: Actions, section: (title: string) => RenderNode) {
  const { Box, Text, Button } = els
  const isResting = s.mode === 'rest'

  return (
    <Box flexDirection="column">
      {section('Pace')}
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Button key="pace-rest" label={isResting ? '☕ Resting' : '☕ Rest here'} variant={isResting ? 'primary' : 'secondary'} onPress={() => act.setMode(isResting ? 'pairing' : 'rest')}>
          {big(els, isResting ? '✓ ☕ Resting' : '☕ Rest here', isResting ? THEME.rest : undefined)}
        </Button>
        <Button key="pace-back" label="↩ Look back" variant={s.lookBack ? 'primary' : 'secondary'} onPress={act.toggleLookBack}>
          {big(els, '↩ Look back')}
        </Button>
        <Button key="pace-next" label="What next?" onPress={act.whatNext}>
          {big(els, 'What next?')}
        </Button>
        <Button key="pace-suggest" label={`${s.surface === 'vscode' ? 'Suggested sessions' : 'Tab suggestions'} ${s.isSuggesting ? 'ON' : 'off'}`} plain dimColor onPress={act.toggleSuggesting} />
      </Box>
      {s.surface === 'vscode' && <Text dimColor>The dim suggestion in the message box is VS Code's own: its setting claudeCode.promptSuggestions turns it off.</Text>}
      {s.next && (
        <Box key="next" flexDirection="column">
          <Text>{s.next.reason}</Text>
          <Box flexDirection="row" gap={1}>
            <Button key="next-take" label={NEXT_LABEL[s.next.verdict]} variant="primary" onPress={act.takeNext} />
            <Button key="next-close" label="Not that" plain dimColor onPress={act.closeNext} />
          </Box>
        </Box>
      )}
    </Box>
  )
}

const DECIDED_HOW: Partial<Record<HcpDecision['outcome'], string>> = { pending: 'not reviewed', agreed: 'you kept it', disagreed: 'you disagreed' }

/** The session so far, from hcp's own records: no model writes any of it. */
function lookBackSection(els: ElementTable, s: Snapshot, act: Actions, section: (title: string) => RenderNode) {
  if (!s.lookBack) return null
  const { Box, Text, Button } = els
  const open = s.cards.filter(c => c.status === 'open')
  const files = s.lookBack.uncommitted
  const rows = (title: string, lines: string[], none: string) => (
    <Box key={`back-${title}`} flexDirection="column">
      <Text bold>{title}</Text>
      {lines.length === 0 ? <Text dimColor>{none}</Text> : lines.map(line => <Text>· {line}</Text>)}
    </Box>
  )

  return (
    <Box flexDirection="column" gap={1}>
      {section('Looking back')}
      {rows('You asked for', s.asked.map(a => clip(a, 140)), 'Nothing recorded yet.')}
      {rows(
        'Claude decided alone',
        s.alone.map(d => `${d.id} ${clip(d.title, 70)} → ${clip(d.choice ?? '', 60)} (${DECIDED_HOW[d.outcome] ?? d.outcome}${isBeyond(d.fit) ? ', beyond what you asked' : ''})`),
        'Nothing it recorded.',
      )}
      {rows('Went out', s.outward.map(o => `${o.channel}${o.verdict === 'hold' ? ' (held)' : ''}`), 'Nothing left this machine that hcp saw.')}
      {rows('Still open', open.map(c => `${c.id} ${clip(c.title, 90)}`), 'No cards.')}
      {files !== undefined &&
        rows(`Uncommitted in git (${files.length})`, [...files.slice(0, 10), ...(files.length > 10 ? [`and ${files.length - 10} more`] : [])], 'Nothing.')}
      <Box flexDirection="row" gap={1}>
        <Button key="back-ask" label="Ask Claude for its account" onPress={act.askLookBack} />
        <Button key="back-close" label="Close" plain dimColor onPress={act.toggleLookBack} />
      </Box>
    </Box>
  )
}

/** A count, until the person opens it: parked work asks for nothing. */
function parkedSection(els: ElementTable, s: Snapshot, act: Actions) {
  if (s.parked.length === 0) return null
  const { Box, Text, Button } = els

  return (
    <Box flexDirection="column">
      <Button key="parked-toggle" label={`🅿 ${s.parked.length} parked ${s.isShowingParked ? '▾' : '▸'}`} plain dimColor onPress={act.toggleParked} />
      {s.isShowingParked &&
        s.parked.map(p => (
          <Box key={`parked-${p.id}`} flexDirection="column">
            <Text>
              {badge(els, p.id, THEME.rest)} {p.title}
            </Text>
            {p.why && <Text dimColor>{clip(p.why, 120)}</Text>}
            <Box flexDirection="row" flexWrap="wrap" gap={1}>
              <Button key={`${p.id}-fresh`} label="Start in a new session" onPress={() => act.startFresh(p.id)} />
              <Button key={`${p.id}-here`} label="Start here" dimColor onPress={() => act.startHere(p.id)} />
              <Button key={`${p.id}-keep`} label="Keep" plain dimColor onPress={() => act.keepParked(p.id)} />
              <Button key={`${p.id}-drop`} label="Drop" plain dimColor onPress={() => act.dropParked(p.id)} />
            </Box>
          </Box>
        ))}
      {s.isShowingParked && <Text dimColor>Left alone for three weeks, Claude's ideas fade from the list. What you parked stays.</Text>}
    </Box>
  )
}

/** A count, until the person opens it: what they needn't say again, in their own words. */
function toldSection(els: ElementTable, s: Snapshot, act: Actions) {
  if (s.told.length === 0) return null
  const { Box, Text, Button } = els

  return (
    <Box flexDirection="column">
      <Button key="told-toggle" label={`💡 ${s.told.length} you won't have to say again ${s.isShowingTold ? '▾' : '▸'}`} plain dimColor onPress={act.toggleTold} />
      {s.isShowingTold &&
        s.told.map(t => (
          <Box key={`told-${t.id}`} flexDirection="row" flexWrap="wrap" gap={1}>
            <Text>"{clip(wordsOf(t), 160)}"</Text>
            <Text dimColor>
              {t.source === 'standing' ? 'your standing answer' : `said ${t.times} times`} · {isEverywhere(t) ? 'every project' : s.project}
            </Text>
            <Button key={`${t.id}-forget`} label="Forget" plain dimColor onPress={() => act.forgetTold(t.id)} />
          </Box>
        ))}
      {s.isShowingTold && <Text dimColor>Each new session starts with these, quoted as you typed them.</Text>}
    </Box>
  )
}

export function inbox(els: ElementTable, s: Snapshot, act: Actions) {
  const { Box, Text, Button } = els
  const Input = 'Input' in els ? els.Input : undefined
  const accent = THEME[s.mode]
  const open = s.cards.filter(c => c.status === 'open')
  // Queued cards keep their place in the list, so the ⏳ shows where the buttons were.
  const live = s.cards.filter(c => c.status === 'open' || c.status === 'queued')
  const recent = s.cards.filter(c => c.status === 'answered' || c.status === 'dismissed').slice(-5)
  // The terminal is where the keys are the way in.
  const isTerminal = s.surface === 'terminal'
  const section = (title: string): RenderNode => (
    <Text size="heading" weight="bold" color={accent}>
      {title}
    </Text>
  )

  const sections: Record<SectionId, RenderChildren> = {
    'mode': (<Box flexDirection="column">
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {(Object.keys(MODES) as HcpMode[]).map(m => {
            const isOn = s.mode === m
            const label = `${isOn ? '✓ ' : ''}${MODES[m].icon} ${MODES[m].label}`

            return (
              <Button key={`mode-${m}`} label={label} variant={isOn ? 'primary' : 'secondary'} onPress={() => act.setMode(m)}>
                {big(els, label, isOn ? THEME[m] : undefined)}
              </Button>
            )
          })}
          <Button
            key="concise"
            label={s.isConcise ? 'Concise ON' : 'Concise off'}
            variant={s.isConcise ? 'primary' : 'secondary'}
            onPress={act.toggleConcise}
          >
            {big(els, s.isConcise ? '● Concise ON' : '○ Concise off', s.isConcise ? THEME.on : undefined)}
          </Button>
          <Button
            key="phone"
            label={s.isPhone ? 'Phone ON' : 'Phone off'}
            variant={s.isPhone ? 'primary' : 'secondary'}
            onPress={act.togglePhone}
          >
            {big(els, s.isPhone ? '● 📱 Phone ON' : '○ 📱 Phone off', s.isPhone ? THEME.on : undefined)}
          </Button>
        </Box>
        {s.layout.modeBlurb && (
          <Text>
            {badge(els, MODES[s.mode].label.toUpperCase(), accent)} <Text dimColor>{MODES[s.mode].blurb}</Text>
          </Text>
        )}
      </Box>),
    'auth': (s.needsAuth.length > 0 && (
        <Box flexDirection="row" gap={1} flexWrap="wrap">
          <Text color={THEME.handoff}>🔑 MCP needs auth: {s.needsAuth.join(', ')}</Text>
          <Button key="mcp-auth" label="Authorize" dimColor onPress={act.authorizeMcp} />
        </Box>
      )),
    'waiting': (<Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          {section(open.length === 0 ? 'Nothing waiting on you' : `Waiting on you (${open.length})`)}
          {open.length > 1 && <Button key="nav-prev" label="↑ k" plain dimColor hotkey="k" onPress={() => act.move(-1)} />}
          {open.length > 1 && <Button key="nav-next" label="↓ j" plain dimColor hotkey="j" onPress={() => act.move(1)} />}
        </Box>
        {isTerminal && open.length > 0 && (
          <Text dimColor>
            Keys once the pane has focus (ctrl+x tab, or /hcp; Tab off a text field first): j/k card · 1-8 pick · s send ·
            x dismiss · h/l slide · o open · y/n reply
          </Text>
        )}
        {live.map(card =>
          cardView(els, card, act, { surface: s.surface, laterLabel: s.laterLabel, thumbs: s.thumbs, hasKeys: card.id === s.active }),
        )}
      </Box>),
    'evidence': (evidenceReel(els, s, act, section)),
    'pace': paceSection(els, s, act, section),
    'look-back': lookBackSection(els, s, act, section),
    'parked': parkedSection(els, s, act),
    'told': toldSection(els, s, act),
    'reply': (<Box flexDirection="column">
        {section("Reply to Claude's last message")}
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          <Button key="q-yes" label="Yes" variant="primary" hotkey="y" onPress={() => act.quick('yes')}>
            {big(els, '👍 Yes', accent)}
          </Button>
          <Button key="q-no" label="No" hotkey="n" onPress={() => act.quick('no')}>
            {big(els, '👎 No')}
          </Button>
          <Button key="q-yes-nntr" label="Yes · NNTR" onPress={() => act.quick('yes-nntr')}>
            {big(els, 'Yes · NNTR')}
          </Button>
          <Button key="q-no-nntr" label="No · NNTR" onPress={() => act.quick('no-nntr')}>
            {big(els, 'No · NNTR')}
          </Button>
          <Button key="q-ack" label="👀 Seen" onPress={() => act.quick('ack')}>
            {big(els, '👀 Seen')}
          </Button>
        </Box>
        {Input && (
          <Input
            key={`quick-${s.quickSent}`}
            placeholder="Message for Claude, Enter sends now (drop an image or video file in to attach it)"
            submitLabel="send"
            onInput={act.quickDraft}
            onSubmit={value => act.quickSend('now', value)}
          />
        )}
        {s.outbox.length > 0 && (
          <Box flexDirection="column">
            <Box flexDirection="row" gap={1}>
              <Text color={accent}>📎 Sent with your next message ({s.outbox.length})</Text>
              <Button key="outbox-clear" label="Clear" plain dimColor onPress={act.clearAttachments} />
            </Box>
            {thumbRow(els, s.outbox, s, 'outbox', act.unattach)}
          </Box>
        )}
        {Input && (
          <Box flexDirection="row" gap={1}>
            <Button key="q-note-nntr" label="Send as NNTR" onPress={() => act.quickSend('nntr')}>
              {big(els, '✓ Send as NNTR')}
            </Button>
            <Button key="q-note-later" label={`⏰ Send later · ${s.laterLabel}`} onPress={() => act.quickSend('later')}>
              {big(els, `⏰ Send later · ${s.laterLabel}`)}
            </Button>
          </Box>
        )}
      </Box>),
    'steer': (<Box flexDirection="column">
        {section(s.steers.some(t => t.source === 'learned') ? `Steer the current run · learned from your redirects in ${s.project}` : 'Steer the current run')}
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {s.steers.map(t => (
            <Button key={`steer-${t.id}`} label={t.label} onPress={() => act.steer(t)}>
              {big(els, t.label)}
            </Button>
          ))}
        </Box>
      </Box>),
    'decided': (s.decided.length > 0 && (
        <Box flexDirection="column">
          {section('Claude decided')}
          {s.decided.map(d => {
            const surface = d.shadow?.['hcp-surface']

            return (
              <Box key={`decided-${d.id}`} flexDirection="column">
                <Text>
                  {badge(els, d.id, THEME.ask)} {d.title} <Text bold>→ {d.choice}</Text>
                  {d.why ? <Text dimColor> · {clip(d.why, 80)}</Text> : ''}
                </Text>
                {isBeyond(d.fit) && (
                  <Text backgroundColor={THEME.paper} color={THEME.ink}>
                    {` ↗ Beyond what you asked: ${d.fit!.reason} `}
                  </Text>
                )}
                {surface && (
                  <Text dimColor>
                    shadow would {surface.verdict}: {clip(surface.reason, 90)}
                  </Text>
                )}
                {linksRow(
                  els,
                  d.id,
                  s.evidence.filter(e => e.cardId === d.id && e.status === 'live'),
                  act,
                )}
                {d.outcome === 'pending' || d.outcome === 'agreed' ? (
                  <Box flexDirection="column">
                    <Box flexDirection="row" gap={1} flexWrap="wrap">
                      {d.outcome === 'pending' ? (
                        <Button key={`${d.id}-agree`} label="👍 Fine" onPress={() => act.agree(d.id)} />
                      ) : (
                        <Text dimColor>✓ you kept it</Text>
                      )}
                      <Button
                        key={`${d.id}-disagree`}
                        label={d.outcome === 'agreed' ? '✋ Disagree after all' : '✋ Disagree'}
                        onPress={() => act.disagree(d.id)}
                      />
                      {Input && (
                        <Input
                          key={`${d.id}-why`}
                          placeholder="Why not (optional), Enter disagrees"
                          submitLabel="disagree"
                          onInput={value => act.draft(d.id, value)}
                          onSubmit={value => {
                            act.draft(d.id, value)
                            act.disagree(d.id)
                          }}
                        />
                      )}
                    </Box>
                    {Input && (
                      <Input
                        key={`${d.id}-change`}
                        placeholder={`Do this instead of ${clip(d.choice ?? 'it', 40)}, Enter sends`}
                        submitLabel="change"
                        onInput={value => act.draft(`${d.id}:change`, value)}
                        onSubmit={value => act.change(d.id, value)}
                      />
                    )}
                  </Box>
                ) : (
                  <Text dimColor>
                    {d.outcome === 'disagreed' ? (d.change ? `✎ you changed it: ${clip(d.change, 80)}` : '✋ you disagreed') : d.outcome}
                  </Text>
                )}
              </Box>
            )
          })}
        </Box>
      )),
    'grants': (s.grants.length > 0 && (
        <Box flexDirection="column">
          {section('Active grants')}
          {s.grants.map(g => (
            <Box key={`grant-${g.id}`} flexDirection="row" gap={1} flexWrap="wrap">
              <Text>
                {badge(els, g.id, THEME.reach)} {g.channel}
                {g.audience.length > 0 ? ` → ${clip(g.audience.join(', '), 50)}` : ''}{' '}
                <Text dimColor>
                  · {minutesLeft(g.expiresAt, s.now)} · used {g.uses}× · "{clip(g.intent, 80)}"
                </Text>
              </Text>
              <Button key={`${g.id}-revoke`} label="Revoke" dimColor onPress={() => act.revokeGrant(g.id)} />
            </Box>
          ))}
        </Box>
      )),
    'outward': (s.outward.length > 0 && (
        <Box flexDirection="column">
          {section('Outward this session')}
          {s.outward.map(o => (
            <Box key={`outward-${o.toolUseId}`} flexDirection="row" gap={1}>
              {reachBadge(els, o, s.now)}
              {o.verdict === 'standing' && !o.isUndone && gateReason(o.why).startsWith('you sent') && (
                <Button key={`outward-${o.toolUseId}-hold`} label="↺ card next time" plain dimColor onPress={() => act.holdAgain(o.toolUseId)} />
              )}
            </Box>
          ))}
        </Box>
      )),
    'scheduled': (s.queue.length > 0 && (
        <Box flexDirection="column">
          {section('Scheduled')}
          {s.queue.map(item => (
            <Box key={`queued-${item.id}`} flexDirection="row" gap={1} flexWrap="wrap">
              <Text>
                ⏰ <Text bold>{s.formatAt(item.dueAt)}</Text>{' '}
                <Text dimColor>{item.kind === 'remind' ? 'remind you:' : 'send:'}</Text> {clip(item.text, 60)}
              </Text>
              {item.kind === 'prompt' && (
                <Button key={`${item.id}-now`} label="Send now" dimColor onPress={() => act.sendQueued(item.id)} />
              )}
              <Button key={`${item.id}-cancel`} label="Cancel" dimColor onPress={() => act.cancelQueued(item.id)} />
            </Box>
          ))}
        </Box>
      )),
    'you-sent': (s.fromYou.length > 0 && (
        <Box flexDirection="column">
          <Box flexDirection="row" gap={1}>
            {section('You sent')}
            <Button key="from-you-clear" label="Clear" plain dimColor onPress={act.clearFromYou} />
          </Box>
          {thumbRow(els, s.fromYou, s, 'from-you')}
        </Box>
      )),
    'recent': (recent.length > 0 && (
        <Box flexDirection="column">
          <Box flexDirection="row" gap={1}>
            {section('Recent')}
            <Button key="clear-history" label="Clear" plain dimColor onPress={act.clearHistory} />
          </Box>
          {recent.map(card => answeredRow(els, card))}
        </Box>
      )),
  }

  return (
    <Box flexDirection="column" gap={2} borderStyle="round" borderColor={accent} paddingX={1} paddingY={1}>
      {drawnSections(s.layout)
        .filter(id => sections[id])
        .map(id => (
          <Box key={`section-${id}`} flexDirection="column">
            {sections[id]}
          </Box>
        ))}
      {layoutRow(els, s, act)}
    </Box>
  )
}
