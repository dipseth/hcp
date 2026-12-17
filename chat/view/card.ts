// The card, in the iframe an MCP Apps host gives it. It draws from the tool
// call's own arguments; a press goes back as the person's message (Send) or as
// context Claude reads without replying (Note).

import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps'
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps'

import { markdownToHtml, markdownToPlain } from '../../hooks/markdown'

type Link = { href: string; label: string; why?: string }
type Option = { value: string; label: string; hint?: string }
type Args = {
  title?: string
  detail?: string
  links?: Link[]
  options?: Option[]
  multi?: boolean
  recommended?: string[]
  draft?: string
  reversible?: boolean
  reach?: string
  text?: string
  audience?: string
  fix?: string
}

/** What Claude accepts in one message, less some room for the frame around a note. */
const NOTE_MAX = 4000

const root = document.getElementById('root')!
const app = new App({ name: 'hcp card', version: '0.1.0' })

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string | null | undefined | false)[]) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'class') node.className = String(v)
    else node.setAttribute(k, v === true ? '' : String(v))
  }
  node.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false))

  return node
}

const isHttp = (href: string) => /^https?:\/\//i.test(href)

// Links open through the host, never inside the card's own frame.
document.addEventListener('click', e => {
  const a = (e.target as Element).closest?.('a')
  if (!a) return
  e.preventDefault()
  if (isHttp(a.href)) void app.openLink({ url: a.href })
})

const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' })
const say = (text: string) => (status.textContent = text)

async function send(text: string) {
  say('Sending…')
  try {
    const { isError } = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: `[HCP] ${text}` }] })
    // No error doesn't mean Claude has it: the app may still be asking the person to allow or send it.
    say(isError ? "Claude didn't take it. Try again, or type your answer." : 'Handed to Claude. If it is waiting in your message box, press send.')
  } catch {
    say("Couldn't tell whether that arrived. Check the chat before you send it again.")
  }
}

async function note(text: string) {
  try {
    await app.updateModelContext({ content: [{ type: 'text', text: `[HCP · NNTR] ${text}` }] })
    say('Noted. Claude reads it with your next message.')
  } catch {
    say("This app can't take a note. Use Send instead.")
  }
}

async function copy(markdown: string, isRich: boolean) {
  const plain = isRich ? markdown : markdownToPlain(markdown)
  try {
    if (isRich) {
      const html = new Blob([markdownToHtml(markdown)], { type: 'text/html' })
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': html, 'text/plain': new Blob([markdownToPlain(markdown)], { type: 'text/plain' }) })])
    } else await navigator.clipboard.writeText(plain)
    say(isRich ? 'Copied with formatting.' : 'Copied as plain text.')
  } catch {
    // The host may not allow the clipboard here: the older way still works on a press.
    const area = el('textarea', { class: 'copy', readonly: true })
    area.value = plain
    document.body.append(area)
    area.select()
    const isCopied = document.execCommand('copy')
    area.remove()
    say(isCopied ? 'Copied as text.' : "Couldn't copy here. Press and hold the text to select it.")
  }
}

function rich(markdown: string) {
  const box = el('div', { class: 'draft' })
  // markdownToHtml escapes the text first, so this is only its own tags.
  box.innerHTML = markdownToHtml(markdown)

  return box
}

const head = (a: Args) => el('header', {}, el('h1', {}, a.title ?? ''), a.detail ? el('p', { class: 'detail' }, a.detail) : null)

const links = (a: Args) => {
  const list = (a.links ?? []).filter(l => isHttp(l.href))

  return list.length === 0
    ? null
    : el('ul', { class: 'links' }, ...list.map(l => el('li', {}, el('a', { href: l.href }, l.label), l.why ? el('span', { class: 'why' }, ` · ${l.why}`) : null)))
}

const noteField = (placeholder: string) => el('textarea', { rows: 1, maxlength: NOTE_MAX, placeholder, 'aria-label': placeholder })
const quoted = (field: HTMLTextAreaElement) => (field.value.trim() ? ` Note: "${field.value.trim()}"` : '')

function askCard(a: Args) {
  const options = a.options ?? []
  const recommended = new Set(a.recommended ?? [])
  // As in the terminal: a choice that can't be undone or reaches others is picked before the recommendation shows.
  const isBlind = recommended.size > 0 && (a.reversible === false || a.reach === 'shared' || a.reach === 'notifies')
  const picked = new Set(isBlind ? [] : options.filter(o => recommended.has(o.value)).map(o => o.value).slice(0, a.multi ? undefined : 1))
  const field = noteField('Add a note (optional)')
  const list = el('div', { class: `options${a.multi ? ' multi' : ''}`, role: a.multi ? 'group' : 'radiogroup', 'aria-label': a.title ?? 'Options' })
  const sendIt = el('button', { class: 'primary', type: 'button', onclick: () => void send(answer()) }, 'Send')
  const noteIt = el('button', { type: 'button', title: 'Claude takes it in without replying', onclick: () => void note(answer()) }, 'Note, no reply')

  const answer = () => {
    const labels = options.filter(o => picked.has(o.value)).map(o => o.label)

    return `${a.title} → ${labels.length > 0 ? labels.join(', ') : 'no option picked'}.${quoted(field)}`
  }
  const rows = options.map(o => {
    const rec = el('span', { class: 'rec' }, ' · Recommended')
    const row = el(
      'button',
      {
        class: 'option',
        type: 'button',
        role: a.multi ? 'checkbox' : 'radio',
        onclick: () => {
          if (picked.has(o.value) && a.multi) picked.delete(o.value)
          else {
            if (!a.multi) picked.clear()
            picked.add(o.value)
          }
          refresh()
        },
      },
      el('span', { class: 'mark', 'aria-hidden': 'true' }),
      el('span', {}, el('span', { class: 'label' }, o.label), rec, o.hint ? el('span', { class: 'hint' }, el('br'), o.hint) : null),
    )

    return { o, row, rec }
  })
  const refresh = () => {
    for (const { o, row, rec } of rows) {
      row.setAttribute('aria-checked', String(picked.has(o.value)))
      rec.hidden = !recommended.has(o.value) || (isBlind && picked.size === 0)
    }
    const isEmpty = picked.size === 0 && !field.value.trim()
    sendIt.disabled = isEmpty
    noteIt.disabled = isEmpty
  }
  field.addEventListener('input', refresh)
  list.append(...rows.map(r => r.row))
  refresh()

  return [head(a), a.draft ? rich(a.draft) : null, links(a), list, field, el('div', { class: 'row' }, sendIt, noteIt)]
}

function shareCard(a: Args) {
  const text = a.text ?? ''
  const field = noteField('Ask Claude for a change')
  const change = el('button', { type: 'button', disabled: true, onclick: () => void send(`Change "${a.title}": ${field.value.trim()}`) }, 'Send change')
  field.addEventListener('input', () => (change.disabled = !field.value.trim()))

  return [
    head({ ...a, detail: [a.audience ? `For ${a.audience}` : '', a.detail ?? ''].filter(Boolean).join('. ') || undefined }),
    rich(text),
    links(a),
    el(
      'div',
      { class: 'row' },
      el('button', { class: 'primary', type: 'button', onclick: () => void copy(text, true) }, 'Copy formatted'),
      el('button', { type: 'button', onclick: () => void copy(text, false) }, 'Copy plain'),
    ),
    field,
    el('div', { class: 'row' }, change),
  ]
}

function handoffCard(a: Args) {
  const field = noteField('Add a note (optional)')

  return [
    head(a),
    a.fix ? el('div', { class: 'fix' }, a.fix) : null,
    a.fix ? el('div', { class: 'row' }, el('button', { type: 'button', onclick: () => void copy(a.fix!, false) }, 'Copy command')) : null,
    links(a),
    field,
    el(
      'div',
      { class: 'row' },
      el('button', { class: 'primary', type: 'button', onclick: () => void send(`Done: ${a.title}.${quoted(field)} Carry on with what was blocked.`) }, 'Done'),
      el('button', { type: 'button', onclick: () => void note(`Will do "${a.title}" later.${quoted(field)} Don't wait on it.`) }, 'Later'),
      el('button', { type: 'button', onclick: () => void send(`Can't do "${a.title}" right now.${quoted(field)} Work around it.`) }, "Can't"),
    ),
  ]
}

function draw(a: Args) {
  const parts = a.options ? askCard(a) : a.text !== undefined ? shareCard(a) : handoffCard(a)
  root.replaceChildren(el('main', { class: 'card' }, ...parts, status))
}

function theme(ctx: McpUiHostContext | undefined) {
  if (!ctx) return
  if (ctx.theme) applyDocumentTheme(ctx.theme)
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts)
  const inset = ctx.safeAreaInsets
  if (inset) document.body.style.padding = `${inset.top}px ${inset.right}px ${inset.bottom}px ${inset.left}px`
}

// Handlers first: the arguments may arrive as soon as the handshake ends.
app.ontoolinput = ({ arguments: args }) => draw((args ?? {}) as Args)
app.onhostcontextchanged = ctx => theme(ctx as McpUiHostContext)
void app.connect().then(() => theme(app.getHostContext()))
