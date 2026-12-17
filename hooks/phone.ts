// The phone switch. Remote Control doesn't draw a mod's cards, but it does
// forward Claude Code's own question dialog (AskUserQuestion) to the phone. So
// with the switch on, a card that needs an answer is also asked there. This file
// is the plain part: what each dialog says, and what its answer means.

import type { HcpCard, HcpOption } from '../types'
import { clip } from './model'
import type { ReachChoice } from './model'
import { CONTENT_CLIP } from './reach'

/** The dialog takes 2 to 4 options. */
const PAGE = 4
const MORE = 'More options…'
const NONE = 'None of these'
/** Longest draft shown in a question. */
const DRAFT_MAX = 2000

/** One dialog: the question, its short chip, and the option value behind each label drawn. */
export type DialogPage = { question: string; header: string; labels: string[]; values: Map<string, string>; isMulti: boolean }

/** What the person said: labels they chose, and anything they typed. */
export type DialogReply = { labels: string[]; typed: string }

/** Reads a dialog's answer: the label chosen, several comma-joined, or words typed under Other. Undefined for an empty one. */
export function readReply(answer: string, page: DialogPage): DialogReply | undefined {
  const given = answer.trim()
  if (!given) return undefined
  if (page.labels.includes(given)) return { labels: [given], typed: '' }
  if (!page.isMulti) return { labels: [], typed: given }

  // A label may hold a comma itself: take whole labels off the front.
  const labels: string[] = []
  const byLength = [...page.labels].sort((a, b) => b.length - a.length)
  let rest = given
  for (;;) {
    const next = byLength.find(l => !labels.includes(l) && (rest === l || rest.startsWith(`${l},`)))
    if (next === undefined) break
    labels.push(next)
    rest = rest.slice(next.length).replace(/^,\s*/, '')
  }

  return { labels, typed: rest }
}

const mediaLine = (card: HcpCard) => {
  const count = card.media?.length ?? 0
  if (count === 0) return ''
  const captions = card.media!.flatMap(m => (m.caption ? [m.caption] : []))

  return `${count === 1 ? 'A picture is' : `${count} pictures are`} on the card on your computer${captions.length > 0 ? `: ${clip(captions.join('; '), 200)}` : ''}.`
}

/** The card in words, since the dialog draws no card: title, detail, draft, pictures, links. */
export function cardText(card: HcpCard): string {
  return [
    card.title,
    card.detail ?? '',
    card.fix ? `Command: ${card.fix}` : '',
    card.draft ? `${clip(card.draft, DRAFT_MAX)}${card.draft.length > DRAFT_MAX ? '\n(Cut here: the rest is on the card on your computer.)' : ''}` : '',
    mediaLine(card),
    (card.links ?? []).map(l => `${l.label}: ${l.href}`).join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** An ask card's options as dialogs of at most four, the last one without a way on. */
export function askPages(card: HcpCard): DialogPage[] {
  const isRecommended = (o: HcpOption) => card.blind === undefined && card.picked.includes(o.value)
  const pages: HcpOption[][] = []
  let left = card.options
  // Each of several multi pages keeps a place for "None of these"; a single page before the last, for "More".
  const lastFits = card.isMulti && left.length > PAGE ? PAGE - 1 : PAGE
  while (left.length > lastFits) {
    pages.push(left.slice(0, PAGE - 1))
    left = left.slice(PAGE - 1)
  }
  pages.push(left)

  return pages.map((options, at) => {
    const isLast = at === pages.length - 1
    const values = new Map<string, string>()
    for (const o of options) {
      const label = `${o.label}${isRecommended(o) ? ' (Recommended)' : ''}`
      values.set(values.has(label) ? `${label} [${o.value}]` : label, o.value)
    }
    const labels = [...values.keys()]
    if (card.isMulti && pages.length > 1) labels.push(NONE)
    else if (!isLast) labels.push(MORE)
    // The dialog takes labels alone, so what each option means goes in the question.
    const hints = options.flatMap(o => (o.hint ? [`• ${o.label}: ${o.hint}`] : [])).join('\n')
    const part = pages.length > 1 ? `Options ${at + 1} of ${pages.length}` : ''

    return {
      values,
      labels,
      question: [at === 0 ? cardText(card) : card.title, hints, part].filter(Boolean).join('\n\n'),
      header: `HCP ${card.id}`,
      isMulti: card.isMulti,
    }
  })
}

const page = (card: HcpCard, question: string, labels: string[]): DialogPage => ({
  question,
  header: `HCP ${card.id}`,
  labels,
  values: new Map(labels.map(l => [l, l])),
  isMulti: false,
})

export const HANDOFF_CHOICES = { done: 'Done', later: 'Later', cant: "Can't" } as const

export function handoffPage(card: HcpCard, laterLabel: string): DialogPage {
  return page(card, `${cardText(card)}\n\nLater reminds you ${laterLabel}; Can't has Claude work around it.`, Object.values(HANDOFF_CHOICES))
}

const REACH_CHOICES: Record<string, ReachChoice> = { Send: 'send', 'Save as draft': 'draft', 'Not now': 'not-now' }

/**
 * A held call, with who gets it and all of its content above the options.
 * Undefined when the content was clipped: nobody approves from a phone what they can't see whole.
 */
export function reachPage(card: HcpCard): DialogPage | undefined {
  const r = card.reach!
  if (r.content.length >= CONTENT_CLIP) return undefined
  const who = r.audience.length > 0 ? r.audience.join(', ') : 'its audience'
  const warning = r.level === 'notifies' ? `This notifies ${who} and can't be unsent.` : `This reaches ${who}.`

  // Not now comes first: it is what a stray Enter picks.
  return page(card, [card.title, warning, r.content].join('\n\n'), ['Not now', 'Send', 'Save as draft'])
}

/** The choice a held call's dialog came to; words typed instead are a change to make. */
export function reachChoice(reply: DialogReply): { choice: ReachChoice; note: string } {
  const choice = REACH_CHOICES[reply.labels[0] ?? '']

  return choice === undefined ? { choice: 'change', note: reply.typed } : { choice, note: reply.typed }
}

export const phoneShareText = (card: HcpCard) =>
  `Posted as card ${card.id}. The person is on their phone, where the card doesn't draw: also print the text in your reply, whole, in one code block they can copy. A requested change arrives as "[HCP ${card.id}] …".`

/** What Claude reads when the person closed the dialog without an answer: they may want to talk first. */
export const closedText = (card: HcpCard) =>
  `Card ${card.id} was shown in the question dialog, and the person closed it without answering. They may want to talk it over: don't ask again or decide it for them. Say in a line what you need, or carry on with work that doesn't need it. The card stays open on their computer; an answer there arrives as "[HCP ${card.id}] …" or "[HCP ${card.id} · NNTR] …".`
