// hcp's cards as an MCP App. Claude calls ask, share or handoff; a client that
// renders MCP Apps draws the card from the call's own arguments, and the
// person's press comes back as their message. The server keeps nothing: no
// store, no session, no log of what a card says.

import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { CARD_HTML } from './view.generated.js'

const CARD_URI = 'ui://hcp/card.html'
const MIME = 'text/html;profile=mcp-app'

const INSTRUCTIONS = `Human Context Protocol: cards the person answers with a tap. Use them instead of prose whenever you need something from the person.
- A decision among discrete options (approach, scope, yes/no, approving a draft): call ask. Put a draft to approve in \`draft\`. Set reversible: false or reach when the choice is hard to undo or reaches other people.
- Text they will paste elsewhere (a message, an email, a post): call share, written for its audience.
- A step only they can do (a login, an access request): call handoff.
Don't restate a card in prose. After a card, end your turn in one short line and wait.
The person's answer arrives as a message starting "[HCP]": act on it. "[HCP · NNTR]" in your context is a note: take it into account without replying to it.`

const POSTED =
  'The card is on the person\'s screen. Don\'t restate it. End your turn in one short line; their answer arrives as a message starting "[HCP]". If this app can\'t draw cards, they will say so: then ask in plain text.'

const link = z.object({
  href: z.string().describe('https URL'),
  label: z.string().describe('A few words: "PR #412", "design doc"'),
  why: z.string().optional().describe('One line on why it matters here'),
})
const common = {
  title: z.string().describe('The question or the thing, in one line'),
  detail: z.string().optional().describe('At most two sentences of context'),
  links: z.array(link).max(12).optional().describe('Links the choice rests on'),
}

const TOOLS = {
  ask: {
    title: 'Ask with a card',
    description:
      'Ask the person to choose, as a card they tap, instead of writing options in prose. Use for any decision among discrete options: approach, scope, yes/no, or approving a draft (put it in `draft`).',
    inputSchema: z.object({
      ...common,
      options: z
        .array(
          z.object({
            value: z.string(),
            label: z.string().describe('A few words'),
            hint: z.string().optional().describe('One line on what picking it means'),
          }),
        )
        .min(2)
        .max(8),
      multi: z.boolean().optional().describe('Allow several picks'),
      recommended: z.array(z.string()).optional().describe('Values to preselect: your recommendation'),
      draft: z.string().optional().describe('Markdown to approve: an email, a plan, a post'),
      reversible: z.boolean().optional().describe('false when the choice is hard to undo: your recommendation then shows only after they pick'),
      reach: z.enum(['local', 'own', 'shared', 'notifies']).optional().describe('Who acting on it reaches: shared (others see it) or notifies (people get a message) hides your recommendation until they pick'),
    }),
  },
  share: {
    title: 'Share text to copy',
    description:
      'Hand the person text to paste somewhere else (a chat message, an email, a status update) as a card with copy buttons. Write it for its audience, in markdown.',
    inputSchema: z.object({
      ...common,
      text: z.string().describe('The text to paste, in markdown'),
      audience: z.string().optional().describe('Where it goes: a channel, an email, a person'),
    }),
  },
  handoff: {
    title: 'Hand over a step',
    description: 'Hand the person a step only they can do (a login, an access request, running something) as a card with Done, Later and Can\'t.',
    inputSchema: z.object({ ...common, fix: z.string().optional().describe('The command they run, if there is one') }),
  },
} as const

export function createServer(): McpServer {
  const server = new McpServer(
    { name: 'hcp', title: 'Human Context Protocol', version: '0.1.0', description: 'Cards you answer with a tap' },
    { capabilities: { tools: {}, resources: {} }, instructions: INSTRUCTIONS },
  )
  for (const [name, spec] of Object.entries(TOOLS)) {
    server.registerTool(
      name,
      {
        ...spec,
        // Drawing a card changes nothing anywhere.
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        _meta: { ui: { resourceUri: CARD_URI }, 'ui/resourceUri': CARD_URI },
      } as never,
      (async () => ({ content: [{ type: 'text', text: POSTED }] })) as never,
    )
  }
  const ui = { ui: { permissions: { clipboardWrite: {} }, prefersBorder: false } }
  server.registerResource('card', CARD_URI, { title: 'hcp card', description: 'The card ask, share and handoff draw', mimeType: MIME, _meta: ui }, () => ({
    contents: [{ uri: CARD_URI, mimeType: MIME, text: CARD_HTML, _meta: ui }],
  }))

  return server
}
