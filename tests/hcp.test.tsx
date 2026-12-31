import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { withNewSections } from '../hooks/layout'
import { FADE_MS, addParked, freshSessionUrl, nextGate, scopeGate, splitFaded, withAsked } from '../hooks/pace'
import { harvestLinks, kindOf, parseTypedLink } from '../hooks/evidence'
import { readGhCall, repoOfRemotes, whoHears } from '../hooks/hears'
import { answersLike, inForce, isTellable, toldGate, weigh, withBest, withTold, wordsOf } from '../hooks/told'
import type { HcpDecision, HcpTold } from '../types'
import { callKey, classifyCall, gateOf, parseTags, recordOf, redact } from '../hooks/reach'
import { DEFAULT_STEERS, needsBuild, notesFor, rankSteers, saidOf, withDefaults } from '../hooks/steers'
import { ruleFor } from '../hooks/memory'
import { askPages, reachPage, readReply } from '../hooks/phone'
import { relabelled } from '../hooks/decide'
import { AREA_CASES } from '../hooks/area-cases'
import { AREAS, areaOptions, areaQuestion, areasVersion, flipBack, flipped, placeOf, readingOf, withLocal } from '../hooks/areas'
import type { Reading } from '../hooks/areas'
import { addProposal, answered, pileOf, unusedKind } from '../hooks/grow'
import type { GrowthState } from '../hooks/grow'
import { mixedUp, ranked, readActions, weighTrial } from '../hooks/growth'
import { SURFACE_SPEC, areaEvidence, betaLower, evidenceOf, similarPrecedents, withFloor } from '../hooks/surface'
import {
  detectService,
  markdownToHtml,
  markdownToPlain,
  needsAuthServers,
  nextWorkMorning,
  parseWhen,
  smartLater,
  splitPaths,
} from '../hooks/model'

// The test runner has a real timer; the hooks environment's types don't name it.
declare const setTimeout: (fn: () => void, ms: number) => unknown
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 50))

/** Stands in for the engine beneath the plugin, and records what it was asked to send. */
function engine(on: On, env: Record<string, string> = { HOME: '/nonexistent' }) {
  const submitted: string[] = []
  const registered: Record<string, string> = {}
  const toasts: string[] = []
  on('tool.register', (_, e) => {
    registered[e.name] = e.description

    return { value: { tool: `mcp__hcp__${e.name}` } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: false as const, reason: 'no-surface' as const } }))
  const clock = mock.clock(on, { now: Date.UTC(2026, 9, 22, 16, 0) })
  mock.env(on, env)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)

    return { text: e.text }
  })

  return Object.assign(submitted, { registered, toasts, clock })
}

const PANE = {
  plugin: 'hcp',
  component: 'Pane',
  requestId: 'hcp',
  props: {
    title: 'HCP',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

/**
 * Stands in for the host's files, sips and ffmpeg: every path exists unless it
 * says "missing", a thumbnail is 640x400, and a video holds three frames.
 */
function pictures(on: On) {
  const ran: string[][] = []
  const done = (stdout = '') => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('session.id', () => ({ value: 'session-1' }))
  on('fs.stat', (_, e) =>
    e.path.includes('missing') ? { deny: `ENOENT: ${e.path}` } : { value: { kind: 'file' as const, size: 10, mtimeMs: 0, isLink: false } },
  )
  on('fs.read', (_, e) => (e.as === 'bytes' ? { value: { base64: 'AAAA' } } : { deny: `ENOENT: ${e.path}` }))
  on('fs.list', () => ({
    value: ['frame-01.png', 'frame-02.png', 'frame-03.png'].map(name => ({ name, kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    if (e.argv[0] === 'sips' && e.argv[1] === '-g') return done('pixelWidth: 640\npixelHeight: 400')
    if (e.argv[0] === 'ffprobe') return done('9.0\n')

    return done()
  })

  return ran
}

const shots = (count: number) => Array.from({ length: count }, (_, at) => ({ path: `/shots/shot-${at + 1}.png`, caption: `shot ${at + 1}` }))

/** The card id from what the tool told Claude. */
const idOf = (posted: { text?: string; result?: unknown }) =>
  /card (\w+)/.exec(posted.text ?? String(posted.result))?.[1] ?? '?'

test('an ask card draws in the pane and sends the pick, on every surface', async ($, on) => {
  const submitted = engine(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const posted = await $.tool.call({
      tool: 'mcp__hcp__ask',
      title: 'Which environment?',
      options: [
        { value: 'nprod', label: 'nprod' },
        { value: 'prod', label: 'prod', hint: 'Reads production' },
      ],
      recommended: ['nprod'],
    })
    const card = { id: idOf(posted) }
    expect(card.id).toMatch(/^c\d+$/)
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: /Which environment\?/ })).toBeDefined()
    await ui.press({ key: `${card.id}-opt-prod` })
    await ui.press({ key: `${card.id}-send` })

    expect(submitted[submitted.length - 1]).toBe(`[HCP ${card.id}] Which environment? → prod.`)
    expect(await ui.find({ type: 'Text', text: /\(sent\)/ })).toBeDefined()
    await ui.unmount()
  }
})

test('a press mid-turn shows the card as queued at once and ignores repeat presses', async ($, on) => {
  const submitted: string[] = []
  let release = () => {}
  const held = new Promise<void>(resolve => (release = resolve))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__hcp__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: false as const, reason: 'no-surface' as const } }))
  mock.clock(on, { now: Date.UTC(2026, 9, 22, 16, 0) })
  mock.env(on, { HOME: '/nonexistent' })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // A prompt submitted while Claude works resolves only once the running turn ends.
  on('prompt.submit', async (_, e) => {
    submitted.push(e.text)
    await held

    return { text: e.text }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const posted = await $.tool.call({ tool: 'mcp__hcp__handoff', title: 'Sign in to the VPN' })
  const card = { id: idOf(posted) }
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  void ui.press({ key: `${card.id}-done` })
  void ui.press({ key: `${card.id}-done` })
  void ui.press({ key: `${card.id}-done` })
  await settle()

  expect(submitted.length).toBe(1)
  expect(await ui.find({ type: 'Text', text: /Queued/ })).toBeDefined()
  expect(await ui.find({ key: `${card.id}-done` })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /Nothing waiting on you/ })).toBeDefined()

  release()
  await settle()
  expect(submitted.length).toBe(1)
  expect(await ui.find({ type: 'Text', text: /\(sent\)/ })).toBeDefined()
  await ui.unmount()
})

test('Noted sends no prompt and appends a note Claude reads', async ($, on) => {
  const submitted = engine(on)
  const session = mock.session(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const posted = await $.tool.call({
    tool: 'mcp__hcp__ask',
    title: 'Ship it?',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
    ],
    recommended: ['yes'],
  })
  const card = { id: idOf(posted) }
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: `${card.id}-nntr` })

  expect(submitted).toEqual([])
  const texts = session.appended().map(row => JSON.stringify(row.message.content))
  expect(texts.some(t => t.includes(`[HCP ${card.id} · NNTR] Ship it? → Yes.`))).toBe(true)
  await ui.unmount()
})

test('a share card draws its text with copy buttons and sends a requested change', async ($, on) => {
  const submitted = engine(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const posted = await $.tool.call({
    tool: 'mcp__hcp__share',
    title: 'Release note',
    text: '**Shipped** the new dock',
    audience: 'Slack channel',
  })
  const card = { id: idOf(posted) }
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })

  expect(await ui.find({ type: 'Text', text: /Release note/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /For: Slack channel/ })).toBeDefined()
  expect(await ui.find({ key: `${card.id}-copy-rich` })).toBeDefined()
  await ui.input({ key: `${card.id}-note`, text: 'Mention the rollback plan' })

  expect(submitted[0]).toBe(`[HCP ${card.id}] Change "Release note": Mention the rollback plan`)
  await ui.unmount()
})

test('an expired gcloud login raises one handoff and tells Claude to stop retrying', async ($, on) => {
  engine(on)
  const session = mock.session(on)
  on('tool.call', () => ({
    isError: true as const,
    result: 'Reauthentication failed. cannot prompt during non-interactive execution.',
    text: 'Reauthentication failed. cannot prompt during non-interactive execution.',
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: "bq query --use_legacy_sql=false 'SELECT 1'" })
  await $.tool.call({ tool: 'Bash', command: "bq query --use_legacy_sql=false 'SELECT 2'" })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Re-authenticate gcloud/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /gcloud auth login --update-adc/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Waiting on you \(1\)/ })).toBeDefined()
  await ui.unmount()
  const notes = session.appended().map(row => JSON.stringify(row.message.content))
  expect(notes.filter(t => t.includes("Don't retry the command")).length).toBe(1)
})

test('a grep that prints the login hint is not an auth failure', () => {
  expect(detectService('grep -rn "gcloud auth login" skills', '')).toBe(undefined)
  expect(detectService("bq query 'SELECT 1'", 'ERROR: Reauthentication failed. cannot prompt during non-interactive execution.')).toBe('gcloud')
  expect(detectService('ls', 'Error: not logged in')).toBe(undefined)
  // A failed sed that printed hcp's own login table is not a login failure either.
  expect(detectService('cd ~/x; sed -n 1,9p hooks/model.ts', "fix: 'gcloud auth login --update-adc'")).toBe(undefined)
})

test('later is five minutes in working hours and the next workday morning outside them', () => {
  const cdt = -300
  const thuAfternoon = Date.UTC(2026, 9, 22, 19, 0) // 14:00 CDT, Thursday
  expect(smartLater(thuAfternoon, cdt).label).toBe('in 5 min')

  const friEvening = Date.UTC(2026, 9, 23, 23, 30) // 18:30 CDT, Friday
  const monday = nextWorkMorning(friEvening, cdt)
  expect(monday).toBe(Date.UTC(2026, 9, 26, 14, 0)) // Monday 09:00 CDT
  expect(smartLater(friEvening, cdt).label).toBe('Mon 09:00')

  expect(parseWhen('30m', thuAfternoon, cdt)?.dueAt).toBe(thuAfternoon + 30 * 60_000)
  expect(parseWhen('9am', thuAfternoon, cdt)?.label).toBe('Fri 09:00')
  expect(parseWhen('15:30', thuAfternoon, cdt)?.label).toBe('15:30')
  expect(parseWhen('check', thuAfternoon, cdt)).toBe(undefined)
})

test("an hcp tool's raw result row is hidden, and other rows are left to the engine", async ($, on) => {
  engine(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine row</Text>
  })
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const row = (tool: string) =>
    ({
      plugin: 'hcp',
      component: 'ToolResult',
      requestId: 't1',
      props: { tool_use_id: 't1', tool, output: 'Posted as card c1.', isErrored: false },
    }) as const

  for (const surface of ['terminal', 'vscode'] as const) {
    const hidden = await $.ui.mount({ ...row('mcp__hcp__ask'), surface })
    expect(await hidden.find({ type: 'Text', text: /engine row|Posted/ })).toBe(undefined)
    await hidden.unmount()

    const left = await $.ui.mount({ ...row('Bash'), surface })
    expect(await left.find({ type: 'Text', text: /engine row/ })).toBeDefined()
    await left.unmount()
  }
})

test('pictures on a card draw as Image on the terminal and Svg elsewhere', async ($, on) => {
  const submitted = engine(on)
  pictures(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const posted = await $.tool.call({
      tool: 'mcp__hcp__ask',
      title: 'Which layout?',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
      media: [...shots(2), { path: '/shots/missing.png' }],
    })
    const card = { id: idOf(posted) }
    expect(String(posted.result)).toMatch(/no such image or video file: \/shots\/missing\.png/)
    const ui = await $.ui.mount({ ...PANE, surface })

    const drawn = await ui.findAll({ type: surface === 'terminal' ? 'Image' : 'Svg' })
    expect(drawn.length).toBe(2)
    if (surface !== 'terminal') expect(String(drawn[0]?.props.source)).toContain('data:image/jpeg;base64,AAAA')
    expect(await ui.find({ type: 'Text', text: /shot 2/ })).toBeDefined()
    await ui.press({ key: `${card.id}-opt-b` })
    await ui.press({ key: `${card.id}-send` })
    expect(submitted[submitted.length - 1]).toBe(`[HCP ${card.id}] Which layout? → B.`)
    await ui.unmount()
  }
})

test('slides flip, keep a note per slide, and only the active card carries hotkeys', async ($, on) => {
  const submitted = engine(on)
  pictures(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const first = { id: idOf(await $.tool.call({ tool: 'mcp__hcp__share', title: 'Release note', text: 'Shipped', media: shots(6) })) }
  const second = {
    id: idOf(
      await $.tool.call({
        tool: 'mcp__hcp__ask',
        title: 'Ship it?',
        options: [
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
        ],
      }),
    ),
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ key: `${first.id}-next` }))?.props.hotkey).toBe('l')
  expect((await ui.find({ key: `${second.id}-opt-yes` }))?.props.hotkey).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /Keys once the pane has focus/ })).toBeDefined()

  // j moves the hotkeys to the next card, k back.
  await ui.press({ key: 'nav-next' })
  await settle()
  expect((await ui.find({ key: `${second.id}-opt-yes` }))?.props.hotkey).toBe('1')
  expect((await ui.find({ key: `${first.id}-next` }))?.props.hotkey).toBe(undefined)
  await ui.press({ key: 'nav-prev' })
  await settle()

  await ui.press({ key: `${first.id}-next` })
  expect(await ui.find({ type: 'Text', text: /^2\/6$/ })).toBeDefined()
  await ui.input({ key: `${first.id}-slide-note-1`, text: 'crop the header' })
  expect(await ui.find({ type: 'Text', text: /crop the header/ })).toBeDefined()
  await ui.input({ key: `${first.id}-note`, text: 'Add the date' })
  expect(submitted[0]).toBe(`[HCP ${first.id}] Change "Release note": Add the date On image 2 ("shot 2"): "crop the header"`)
  await ui.unmount()
})

test('a picture dropped into the message field is attached, then sent with the next message', async ($, on) => {
  const submitted = engine(on)
  pictures(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })

  await ui.input({ key: 'quick-0', text: "'/Users/me/shot one.png'" })
  await settle()
  expect(submitted).toEqual([])
  expect(await ui.find({ type: 'Text', text: /Sent with your next message \(1\)/ })).toBeDefined()

  await ui.input({ key: 'quick-1', text: 'what is off here?' })
  await settle()
  expect(submitted[0]).toBe('what is off here?\nAttached, view each with Read before acting:\n- /Users/me/shot one.png')
  expect(await ui.find({ type: 'Text', text: /Sent with your next message/ })).toBe(undefined)
  await ui.unmount()
})

test('a video on a card is sampled into captioned frames that play the video', async ($, on) => {
  engine(on)
  const ran = pictures(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const posted = await $.tool.call({ tool: 'mcp__hcp__handoff', title: 'Check the recording', media: [{ path: '/rec/demo.mov' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(ran.some(argv => argv[0] === 'ffmpeg' && argv.includes('/rec/demo.mov'))).toBe(true)
  expect((await ui.findAll({ type: 'Svg' })).length).toBe(3)
  expect(await ui.find({ type: 'Text', text: /demo\.mov at 1\.1s/ })).toBeDefined()
  expect((await ui.find({ key: `${idOf(posted)}-open-0` }))?.props.label).toBe('▶ Play')
  await ui.unmount()
})

test('typed text yields the image and video paths in it, quoted, escaped or as file URLs', () => {
  expect(splitPaths("look '/a b/c.png' and /x/y\\ z.MOV, ok")).toEqual({ paths: ['/a b/c.png', '/x/y z.MOV'], rest: 'look and ok' })
  expect(splitPaths('file:///tmp/s%20s.jpg')).toEqual({ paths: ['/tmp/s s.jpg'], rest: '' })
  expect(splitPaths('see /etc/hosts and ~/d/p.webp.')).toEqual({ paths: ['~/d/p.webp'], rest: 'see /etc/hosts and' })
})

test('a share copies as paste-ready HTML and plain text, and MCP auth parses', () => {
  expect(markdownToHtml('**Deployed** to `preview`\n- one\n- [PR](https://example.com/1)')).toBe(
    '<p><b>Deployed</b> to <code>preview</code></p><ul><li>one</li><li><a href="https://example.com/1">PR</a></li></ul>',
  )
  expect(markdownToPlain('**Deployed**: [PR](https://example.com/1)')).toBe('Deployed: PR (https://example.com/1)')
  const now = Date.UTC(2026, 9, 22)
  expect(needsAuthServers(`{"gitlab":{"timestamp":${now - 1000}},"old":{"timestamp":0}}`, now)).toEqual(['gitlab'])
  expect(needsAuthServers('not json', now)).toEqual([])
})

test('an extension file adds a watched login, protocol rules and wording', async ($, on) => {
  const { registered, toasts } = engine(on, { HOME: '/home/me', HCP_EXTENSIONS: '~/team.json' })
  on('fs.read', (_, e) =>
    e.path === '/home/me/team.json'
      ? {
          value: JSON.stringify({
            protocol: ['- Shared text names no customers.'],
            services: {
              twg: { label: 'twg', fix: 'twg login', verify: ['twg', 'whoami'], command: '\\btwg\\b', pattern: 'not logged in' },
              broken: { label: 'broken' },
            },
            tools: { share: { append: 'Usually for Teams.', properties: { audience: 'Teams channel or email.' } } },
            labels: { copyRich: 'Copy for Teams' },
          }),
        }
      : { deny: `ENOENT: ${e.path}` },
  )
  on('prompt.compose', () => ({ sections: [] }))
  on('tool.call', () => ({ isError: true as const, result: 'Error: not logged in', text: 'Error: not logged in' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(registered.handoff).toContain('gcloud / bq and twg auth failures')
  expect(registered.share).toContain('Usually for Teams.')
  expect(toasts.some(t => t.includes('service broken needs'))).toBe(true)
  const protocol = (
    await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['desktop'], tools: [], outputStyle: null, traits: [] })
  ).sections.find(s => s.id === 'hcp:protocol')?.text ?? ''
  expect(protocol).toContain('- Shared text names no customers.')
  expect(protocol).toContain('Auth failures from gcloud / bq and twg in Bash')

  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await $.tool.call({ tool: 'Bash', command: 'twg jira workitem view IS-1' })
  await $.tool.call({ tool: 'mcp__hcp__share', title: 'Note', text: 'hi' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Re-authenticate twg/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Waiting on you \(2\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Copy for Teams/ })).toBeDefined()
  await ui.unmount()
})

// --- the reach contract -------------------------------------------------------

const COMMENT = "gh issue comment 12 -R dipseth/hcp --body 'Fixed in e53aa48, thanks @alice'"

/** The engine's own tools beneath hcp: every call that gets through answers "ran", and is counted. */
function tools(on: On) {
  const ran: string[] = []
  on('tool.call', (_, e) => {
    ran.push(e.tool === 'Bash' ? String((e as unknown as { command: string }).command) : e.tool)

    return { result: 'ran', text: 'ran' }
  })

  return ran
}

/** Jev over the host's fetch: answers each question asked from `p`, and records the bodies sent. */
function jev(on: On, p: Record<string, number>, status = 200) {
  const sent: { headers: Record<string, string>; body: string }[] = []
  on('http.fetch', (_, e) => {
    sent.push({ headers: { ...(e.init?.headers ?? {}) }, body: e.init?.body ?? '' })
    const asked = Object.keys((JSON.parse(e.init?.body ?? '{}') as { questions?: Record<string, unknown> }).questions ?? {})
    const answers = Object.fromEntries(asked.map(k => [k, { type: 'noul', noul: p[k] ?? 0 }]))

    return { value: { status, ok: status < 400, headers: {}, text: status < 400 ? JSON.stringify({ answers, usage: { input_tokens: 400 } }) : 'boom' } }
  })

  return sent
}

/** The ledger's writes, by file. */
function ledger(on: On) {
  const files = new Map<string, string>()
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.read', (_, e) => (files.has(e.path) ? { value: files.get(e.path)! } : { deny: `ENOENT: ${e.path}` }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)

    return { value: undefined }
  })

  return files
}

const KEYED = { HOME: '/home/me', HCP_TYPESAFE_API_KEY: 'apikey_SECRET123' }

test('the rules sort calls by who they reach, and quoted text is not a command', () => {
  const at = (tool: string, input: Record<string, unknown>) => classifyCall(tool, input)
  expect(at('Read', { file_path: '/a' }).level).toBe('local')
  expect(at('Bash', { command: 'git status && ls' }).level).toBe('local')
  expect(at('Bash', { command: 'grep -rn "gh issue comment" .' }).level).toBe('local')
  const comment = at('Bash', { command: COMMENT })
  expect(comment.level).toBe('notifies')
  expect(comment.channel).toBe('gh issue comment')
  expect(comment.audience).toEqual(['dipseth/hcp#12'])
  expect(at('Bash', { command: 'git push origin main' })).toMatchObject({ level: 'shared', audience: ['origin main'] })
  expect(at('Bash', { command: 'curl -X POST https://api.example.com/v1 -d @x.json' })).toMatchObject({ source: 'none', audience: ['api.example.com'] })
  expect(at('mcp__claude_ai_weReci__send_recipe_email', { to: 'sam@soupclub.org', body: 'Try this' })).toMatchObject({
    level: 'notifies',
    audience: ['sam@soupclub.org'],
  })
  expect(at('mcp__claude_ai_weReci__search_recipes', { query: 'soup' }).level).toBe('local')
  expect(at('mcp__claude_ai_google-workspace__execute', { code: 'x' }).source).toBe('none')
  expect(at('mcp__linear__create_issue', { title: 'Fix login', assignee: 'ana' })).toMatchObject({ level: 'notifies', why: 'sets assignee, which notifies them' })
  expect(at('mcp__linear__create_issue', { title: 'Fix login' }).source).toBe('none')
  expect(at('mcp__hcp__share', { title: 't', text: 'x' }).level).toBe('local')
  expect(at('Artifact', { file_path: '/p.html' }).level).toBe('own')
  expect(redact('token ghp_abcdef123 and Bearer xyz.abc')).toBe('token [redacted] and [redacted]')
  expect(callKey('Bash', { command: 'a', tool_use_id: 't1' })).toBe(callKey('Bash', { tool_use_id: 't2', command: 'a' }))
  const { tags, problems } = parseTags({ 'mcp__claude_ai_GroceryTrack__*': 'local', 'bash:^make deploy': 'shared', x: 'loud' })
  expect(problems.length).toBe(1)
  expect(classifyCall('Bash', { command: 'make deploy' }, tags).level).toBe('shared')
})

test('the gate holds a call that notifies people unless it fits a grant on every count', () => {
  const t = { same_kind: 0.7, same_audience: 0.8, sensitive: 0.4 }
  expect(gateOf('local', {}, false, t).branch).toBe('pass')
  expect(gateOf('shared', {}, false, t).branch).toBe('badge')
  expect(gateOf(undefined, {}, false, t).branch).toBe('badge')
  expect(gateOf('notifies', {}, false, t).branch).toBe('hold')
  const fits = { same_kind: [0.95], same_audience: [0.9], sensitive: [0.05] }
  expect(gateOf('notifies', fits, true, t).branch).toBe('grant')
  expect(gateOf('notifies', { ...fits, sensitive: [0.6] }, true, t).reason).toContain('new sensitive material')
  expect(gateOf('notifies', { ...fits, same_kind: [0.4] }, true, t).branch).toBe('hold')
  expect(gateOf('notifies', { ...fits, same_audience: [0.75] }, true, t).reason).toContain('a new audience')
})

test('a comment is held with its exact content on a card, and Send lets the same call through once', async ($, on) => {
  const submitted = engine(on, KEYED)
  const ran = tools(on)
  const sent = jev(on, {})
  ledger(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  const held = await $.tool.call({ tool: 'Bash', command: COMMENT })
  expect(held.deny).toMatch(/^\[hcp\] Held: this gh issue comment call notifies people \(dipseth\/hcp#12\)\. Card r1 is up\./)
  expect(ran).toEqual([])
  expect(sent.length).toBe(0) // a rule knew: no judge asked

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Send this gh issue comment\?/ })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /Fixed in e53aa48, thanks @alice/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /held · card r1/ })).toBeDefined()
  await ui.press({ key: 'r1-send' })
  // It notifies people: the first press says who and that it can't be unsent; nothing goes yet.
  expect(await ui.find({ type: 'Text', text: /notifies dipseth\/hcp#12 and can't be unsent\. Press again/ })).toBeDefined()
  expect(submitted.some(t => t.startsWith('[HCP r1]'))).toBe(false)
  await ui.press({ key: 'r1-send' })
  expect(submitted[submitted.length - 1]).toBe('[HCP r1] Send it: make the held gh issue comment call again, unchanged.')

  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toBe(undefined)
  expect(ran).toEqual([COMMENT])
  // The approval was for one call: a third is held again.
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/Card r2 is up/)
  expect(await ui.find({ type: 'Text', text: /sent from card r1/ })).toBeDefined()
  await ui.unmount()
})

test('a change request goes back to Claude, and Not now is a note with no reply', async ($, on) => {
  const submitted = engine(on, KEYED)
  tools(on)
  jev(on, {})
  const session = mock.session(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: COMMENT })
  // Typed only where that server was connected when the types were laid.
  await $.tool.call({ tool: 'mcp__claude_ai_weReci__send_recipe_email', to: 'sam@soupclub.org', body: 'Try this soup' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.input({ key: 'r1-note', text: 'drop the thanks' })
  expect(submitted[submitted.length - 1]).toMatch(/^\[HCP r1\] Don't send the gh issue comment call as it is\. Change it: Note: "drop the thanks"/)
  await ui.press({ key: 'r2-not-now' })
  const notes = session.appended().map(row => JSON.stringify(row.message.content))
  expect(notes.some(t => t.includes("[HCP r2 · NNTR] Not now: don't make the weReci send_recipe_email call"))).toBe(true)
  expect(await ui.find({ type: 'Text', text: /Nothing waiting on you/ })).toBeDefined()
  await ui.unmount()
})

test('an untagged write is judged by Jev, then haiku when Jev fails, and badged when nobody answers', async ($, on) => {
  engine(on, KEYED)
  const ran = tools(on)
  const files = ledger(on)
  let jevUp = true
  const bodies: string[] = []
  on('http.fetch', (_, e) => {
    bodies.push(e.init?.body ?? '')
    const answers = { notifies: { type: 'noul', noul: 0.9 }, visible: { type: 'noul', noul: 0.9 }, remote: { type: 'noul', noul: 1 } }

    return { value: jevUp ? { status: 200, ok: true, headers: {}, text: JSON.stringify({ answers }) } : { status: 500, ok: false, headers: {}, text: 'down' } }
  })
  let haikuUp = true
  on('model.complete', () => ({
    value: haikuUp
      ? { isAnswered: true as const, text: '{"notifies": 0.1, "visible": 0.2, "remote": 0.9}', usage: { input_tokens: 300, output_tokens: 20 } as never }
      : { isAnswered: false as const, reason: 'empty-reply' as const, usage: {} as never },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const call = { tool: 'mcp__claude_ai_google-workspace__execute', code: 'gmail.send({to: "team@x.com"})' }
  const run = (input: Record<string, unknown>) => $.tool.call(input as never)

  expect((await run(call)).deny).toMatch(/Card r1 is up/)
  expect(bodies[0]).toContain('jev-1.16.0')
  expect(JSON.parse(bodies[0]!).state).toEqual({ call: { channel: 'google-workspace execute', audience: [], content: expect.stringContaining('gmail.send') } })

  jevUp = false
  expect((await run({ ...call, code: 'drive.list()' })).deny).toBe(undefined) // haiku: remote, nobody told
  haikuUp = false
  expect((await run({ ...call, code: 'drive.copy()' })).deny).toBe(undefined) // nobody: badge only
  expect(ran.length).toBe(2)
  const rows = [...files.values()].join('').trim().split('\n').map(line => JSON.parse(line) as Record<string, unknown>)
  expect(rows.map(r => r.judgedBy)).toEqual(['jev', 'haiku', 'none'])
  expect(rows.map(r => r.branch)).toEqual(['hold', 'pass', 'badge'])
  expect(String(rows[2]!.problems)).toContain('jev: Jev HTTP 500')
})

test('"judge": "gemini" asks Gemini\'s Decisions API in place of Jev, then haiku, and never sends anything to Jev', async ($, on) => {
  engine(on, { ...KEYED, HCP_GEMINI_API_KEY: 'AIza_GEMINI_SECRET', HCP_EXTENSIONS: '~/team.json' })
  tools(on)
  const files = ledger(on)
  files.set('/home/me/team.json', JSON.stringify({ judge: 'gemini' }))
  let geminiUp = true
  const sent: { url: string; headers: Record<string, string>; body: Record<string, any> }[] = []
  on('http.fetch', (_, e) => {
    sent.push({ url: e.url, headers: { ...(e.init?.headers ?? {}) }, body: JSON.parse(e.init?.body ?? '{}') as Record<string, any> })
    const noul = (p: number) => ({ type: 'noul', noul: p, confidence: Math.max(p, 1 - p) })
    const reply = {
      answers: { notifies: noul(0.9), visible: noul(0.9), remote: noul(0.99) },
      usage: { total_input_tokens: 400, total_output_tokens: 0, total_tokens: 400 },
    }

    return { value: geminiUp ? { status: 200, ok: true, headers: {}, text: JSON.stringify(reply) } : { status: 503, ok: false, headers: {}, text: 'down' } }
  })
  on('model.complete', () => ({
    value: { isAnswered: true as const, text: '{"notifies": 0.1, "visible": 0.2, "remote": 0.9}', usage: { input_tokens: 300, output_tokens: 20 } as never },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const call = { tool: 'mcp__claude_ai_google-workspace__execute', code: 'gmail.send({to: "team@x.com"})' }
  const run = (input: Record<string, unknown>) => $.tool.call(input as never)

  expect((await run(call)).deny).toMatch(/Card r1 is up/)
  expect(sent[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions') // the Decisions API, not generateContent
  expect(sent[0]!.headers['x-goog-api-key']).toBe('AIza_GEMINI_SECRET') // in a header, never the URL
  expect(sent[0]!.body.model).toBe('gemini-decision-1')
  expect(JSON.parse(sent[0]!.body.input as string)).toEqual({ call: { channel: 'google-workspace execute', audience: [], content: expect.stringContaining('gmail.send') } })
  expect(sent[0]!.body.questions.notifies).toMatchObject({ type: 'noul', instructions: expect.any(String) })

  geminiUp = false
  expect((await run({ ...call, code: 'drive.list()' })).deny).toBe(undefined) // haiku: remote, nobody told
  const rows = [...files.entries()]
    .filter(([path]) => path.includes('/ledger/'))
    .flatMap(([, text]) => text.trim().split('\n'))
    .map(line => JSON.parse(line) as Record<string, unknown>)
    .filter(row => row.type === 'run')
  expect(rows.map(r => r.judgedBy)).toEqual(['gemini', 'haiku'])
  expect(rows[0]!.record).toMatchObject({ cost_usd: 400 * 0.1e-6 })
  expect(String(rows[1]!.problems)).toContain('gemini: Gemini HTTP 503')
  expect(sent.every(one => one.url.startsWith('https://generativelanguage.googleapis.com/'))).toBe(true) // Jev's key is set, and Jev is never called
  expect([...files.values()].join('')).not.toContain('GEMINI_SECRET')
})

test('Send and allow similar opens a grant that lets a like call through and holds a new audience', async ($, on) => {
  const submitted = engine(on, KEYED)
  const ran = tools(on)
  const sent = jev(on, { same_kind: 0.94, same_audience: 0.92, sensitive: 0.04 })
  ledger(on)
  on('model.complete', () => ({
    value: { isAnswered: true as const, text: 'a short status note on a GitHub issue', usage: { input_tokens: 10, output_tokens: 10 } as never },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: COMMENT })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'r1-similar-1h' })
  await ui.press({ key: 'r1-similar-1h' })
  expect(submitted[submitted.length - 1]).toContain('Similar gh issue comment calls to the same audience may go through for the next hour')
  await settle()
  expect(await ui.find({ type: 'Text', text: /a short status note on a GitHub issue/ })).toBeDefined()

  await $.tool.call({ tool: 'Bash', command: COMMENT }) // the approved one
  const like = "gh issue comment 12 -R dipseth/hcp --body 'Also shipped the docs'"
  expect((await $.tool.call({ tool: 'Bash', command: like })).deny).toBe(undefined)
  expect(ran).toEqual([COMMENT, like])
  expect(JSON.parse(sent[0]!.body).state.grant.intent).toBe('a short status note on a GitHub issue')
  expect(await ui.find({ type: 'Text', text: /allowed by grant g1/ })).toBeDefined()

  // Another issue is another audience: no grant covers it.
  expect((await $.tool.call({ tool: 'Bash', command: "gh issue comment 13 -R dipseth/hcp --body 'hi'" })).deny).toMatch(/Card r2/)
  // An hour on, the grant is gone.
  await submitted.clock.advance(61 * 60_000)
  expect((await $.tool.call({ tool: 'Bash', command: like.replace('docs', 'site') })).deny).toMatch(/Card r3/)
  await ui.unmount()
})

test('a tag in hcp.json holds a tool, and the key never reaches a card, a prompt or the ledger', async ($, on) => {
  const submitted = engine(on, { HOME: '/home/me', HCP_EXTENSIONS: '~/team.json' })
  tools(on)
  const files = ledger(on)
  files.set('/home/me/team.json', JSON.stringify({ reach: { 'mcp__claude_ai_GroceryTrack__*': 'notifies' } }))
  files.set('/home/me/.claude/.env', 'OTHER=1\nHCP_TYPESAFE_API_KEY="apikey_SECRET123"\n')
  const sent = jev(on, {})
  on('prompt.compose', () => ({ sections: [] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect((await $.tool.call({ tool: 'mcp__claude_ai_GroceryTrack__list_receipts' } as never)).deny).toMatch(/Card r1/)
  const mystery = await $.tool.call({ tool: 'Bash', command: 'curl -X POST https://hooks.example.com -H "Authorization: Bearer apikey_SECRET123" -d x' })
  expect(sent[0]?.headers.authorization).toBe('Bearer apikey_SECRET123') // read from ~/.claude/.env
  expect(sent[0]?.body).not.toContain('SECRET123')
  expect(mystery.deny).toBe(undefined)
  const protocol = (
    await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })
  ).sections.find(s => s.id === 'hcp:protocol')?.text ?? ''
  expect(protocol).toContain('held by hcp until the person approves')

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /SECRET123/ })).toBe(undefined)
  expect(await ui.find({ type: 'Markdown', text: /SECRET123/ })).toBe(undefined)
  await ui.unmount()
  const written = [...files.entries()].filter(([path]) => path.includes('/ledger/')).map(([, text]) => text).join('')
  expect(written.length).toBeGreaterThan(0)
  expect(written).not.toContain('SECRET123')
  expect(submitted.join('')).not.toContain('SECRET123')
})

// --- decisions as evidence ------------------------------------------------------

/** Jev answering every question it is asked from `answer(key)`. */
function jevBy(on: On, answer: (key: string) => number) {
  const bodies: Record<string, unknown>[] = []
  on('http.fetch', (_, e) => {
    const body = JSON.parse(e.init?.body ?? '{}') as { questions?: Record<string, unknown> }
    bodies.push(body)
    const answers = Object.fromEntries(Object.keys(body.questions ?? {}).map(k => [k, { type: 'noul', noul: answer(k) }]))

    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ answers, usage: { input_tokens: 300 } }) } }
  })

  return bodies
}

/** The ledger's rows across its files. */
const rowsOf = (files: Map<string, string>) =>
  [...files.entries()]
    .filter(([path]) => path.includes('/ledger/'))
    .flatMap(([, text]) => text.trim().split('\n'))
    .filter(Boolean)
    .map(line => JSON.parse(line) as Record<string, unknown>)

const ENV_ASK = {
  tool: 'mcp__hcp__ask' as const,
  title: 'Which environment for the smoke run?',
  kind: 'env-choice',
  options: [
    { value: 'nprod', label: 'nprod' },
    { value: 'prod', label: 'prod' },
  ],
  recommended: ['nprod'],
}

test('past answers on like decisions turn the shadow verdict to tell, and an override scores it wrong', async ($, on) => {
  engine(on, KEYED)
  const files = ledger(on)
  on('fs.list', (_, e) => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${e.path}/`))
      .map(path => ({ name: path.slice(e.path!.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))
  const before = (id: string) => ({
    type: 'decision',
    decision: { id, source: 'ask', kind: 'env-choice', title: 'Which environment?', choice: 'nprod', alternatives: ['nprod', 'prod'], session: 'old', at: 1, outcome: 'took' },
  })
  // Ten kept calls: enough that even the record's cautious bound clears tell.
  const ids = Array.from({ length: 10 }, (_, at) => `c${at + 1}`)
  files.set('/home/me/.claude/hcp/ledger/2026-10-20.jsonl', ids.map(id => JSON.stringify(before(id))).join('\n') + '\n')
  const bodies = jevBy(on, key => (key.startsWith('same_kind') ? 0.92 : key === 'reversible' ? 0.9 : 0.1))
  await $.session.start({ cwd: '/work/hcp', surface: 'desktop', isInteractive: true })

  const card = { id: idOf(await $.tool.call(ENV_ASK)) }
  await settle()
  const asked = bodies.find(b => (b.questions as Record<string, unknown>).same_kind_0) as { state: { precedents: unknown[] } }
  expect(asked.state.precedents.length).toBe(10)
  expect(JSON.stringify(asked.state)).not.toContain('took') // Jev never sees how the person answered

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: `${card.id}-opt-prod` })
  await ui.press({ key: `${card.id}-send` })
  await settle()
  await ui.unmount()

  const rows = rowsOf(files)
  const shadowRow = rows.find(r => r.type === 'shadow' && r.decisionId === card.id)!
  expect(shadowRow).toMatchObject({ pipeline: 'hcp-surface', verdict: 'tell', judgedBy: 'jev' })
  // The decision is ledgered twice: pending when it was made, then with the person's answer.
  const made = rows.filter(r => r.type === 'decision' && (r.decision as { id: string; session: string }).session !== 'old').map(r => r.decision)
  expect(made.map(d => (d as { outcome: string }).outcome)).toEqual(['pending', 'overrode'])
  expect(made[1]).toMatchObject({ outcome: 'overrode', picked: 'prod', kind: 'env-choice', repo: 'hcp' })
  expect(rows.find(r => r.type === 'score' && r.decisionId === card.id)).toMatchObject({ name: 'surfaced_right', value: 0, label: 'overrode' })

  const report = (await $.command.run({ command: 'hcp', args: 'shadow', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(report).toContain('champion hcp-surface: would ask 0, tell 1, log 0. Right on 0/1')
  expect(report).toContain('1 times it would have skipped asking when the person wanted a say')
})

test('a decision Claude records shows in the pane, and Disagree sends Claude back to check', async ($, on) => {
  const submitted = engine(on, KEYED)
  const files = ledger(on)
  jevBy(on, () => 0.5)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })

  const recorded = await $.tool.call({
    tool: 'mcp__hcp__decided',
    title: 'Which date library?',
    choice: 'date-fns',
    alternatives: ['dayjs', 'luxon'],
    kind: 'library',
    why: 'already a dependency',
  } as never)
  expect(String(recorded.result)).toMatch(/^Recorded d1\./)
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Which date library\?/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /shadow would ask/ })).toBeDefined()

  await ui.input({ key: 'd1-why', text: 'we are moving to Temporal' })
  await settle()
  expect(submitted[submitted.length - 1]).toBe(
    '[HCP d1] I disagree with "Which date library?" (you chose date-fns). we are moving to Temporal Undo what you did on the strength of it where you can, tell me what you reverted, and check with me before choosing again.',
  )
  expect(await ui.find({ type: 'Text', text: /you disagreed/ })).toBeDefined()
  await ui.unmount()
  const row = rowsOf(files).find(r => r.type === 'score')
  expect(row).toMatchObject({ value: 1, label: 'disagreed' }) // the shadow said ask, and the person wanted a say
})

test('Claude writes a pipeline: problems come back to fix, a good one is saved, drawn, run, and a challenger is shadowed', async ($, on) => {
  engine(on, KEYED)
  const files = ledger(on)
  jevBy(on, key => (key === 'breaking' ? 0.85 : 0.2))
  await $.session.start({ cwd: '/work/hcp', surface: 'desktop', isInteractive: true })
  const call = (input: Record<string, unknown>) => $.tool.call({ tool: 'mcp__hcp__pipeline', ...input } as never)

  expect(String((await call({ action: 'describe' })).result)).toContain('hcp.precedents@1')
  const bad = String((await call({ action: 'define', scope: 'external', spec: { id: 'x', nodes: {} } })).result)
  expect(bad).toMatch(/^Not saved; fix every problem/)

  const spec = {
    id: 'release-risk',
    fact: 'risk',
    input: 'json',
    output: 'json',
    trigger: ['on-demand'],
    group: 'release-{version}',
    result: ['careful', 'ship'],
    nodes: {
      judge: { kind: 'decide', questions: 'release-risk', version: '1' },
      gate: {
        kind: 'code',
        role: 'gate',
        inputs: { b: 'judge.breaking' },
        branches: ['careful', 'ship'],
        thresholds: { breaking: 0.6 },
        rules: [{ when: 'b[0] >= $t.breaking', branch: 'careful', reason: "'likely breaking'" }, { branch: 'ship', reason: "'looks safe'" }],
        version: '1',
      },
      careful: { kind: 'code', role: 'derive', expr: '{ "advice": "stage it first" }', version: '1' },
      ship: { kind: 'code', role: 'derive', expr: '{ "advice": "ship it" }', version: '1' },
    },
    edges: [
      { from: 'judge', to: 'gate' },
      { from: 'gate', to: 'careful', when: { gate: 'gate', branch: 'careful' } },
      { from: 'gate', to: 'ship', when: { gate: 'gate', branch: 'ship' } },
    ],
    feedback: [
      { id: 'outcome', from: 'surface:release', to: 'gate', source: 'explicit', scope: 'user', form: 'score', latency: 'deferred', score: { name: 'risk_right', dataType: 'BOOLEAN' } },
    ],
    eval: { dataset: 'release-eval', gateMetric: 'score_positive' },
  }
  const questions = { 'release-risk': { breaking: { type: 'noul', instructions: 'Does `input.changes` remove or rename anything users call?' } } }
  const saved = String((await call({ action: 'define', scope: 'external', spec, questions })).result)
  expect(saved).toContain('Saved release-risk')
  expect(files.get('/home/me/.claude/hcp/pipelines/external/release-risk.svg')).toContain('<svg')
  const ran = String((await call({ action: 'run', name: 'release-risk', input: { version: '0.3', changes: 'renamed ask to choose' } })).result)
  expect(ran).toMatch(/^release-risk → careful, judged by jev/)
  expect(ran).toContain('likely breaking')

  // An internal challenger: the champion's spec with a stricter tell threshold, run in shadow on the next decision.
  const strict = JSON.parse(JSON.stringify(SURFACE_SPEC)) as { id: string; nodes: { gate: { thresholds: Record<string, number> } } }
  strict.id = 'hcp-surface-strict'
  strict.nodes.gate.thresholds.tell = 0.95
  expect(String((await call({ action: 'define', scope: 'internal', spec: strict })).result)).toContain('runs in shadow beside hcp-surface')
  await $.tool.call(ENV_ASK)
  await settle()
  const shadows = rowsOf(files).filter(r => r.type === 'shadow').map(r => r.pipeline)
  expect(shadows).toEqual(['hcp-surface', 'hcp-surface-areas', 'hcp-surface-strict'])
})

// Areas: the record kept by what a choice is about, not by the slug Claude gave it.

const AREA_OPTIONS = areaOptions()
const pointing = (at: Record<string, number>) => AREA_OPTIONS.map(o => at[o] ?? 0)
const TRACE = (c: string) => c.repeat(32)

test('a decision is filed under a leaf, else under its family, else nowhere', () => {
  expect(placeOf(pointing({ design_look: 0.8, design_behavior: 0.2 }))).toBe('design/look')
  expect(placeOf(pointing({ design_look: 0.4, design_behavior: 0.35, land_issue: 0.25 }))).toBe('design')
  expect(placeOf(pointing({ design_look: 0.4, plan_next: 0.35, land_issue: 0.25 }))).toBeUndefined()
  // A judge that can't answer multiple choice, or didn't: no area, so the choice is asked.
  expect(placeOf([0.9])).toBeUndefined()
  expect(placeOf(undefined)).toBeUndefined()
  expect(Object.keys((areaQuestion() as unknown as { criteria: object }).criteria)).toEqual([...AREA_OPTIONS])
})

test('the record by area pools across slugs; its leaf can only speak against it, and facts never count', () => {
  const past = (id: string, area: string, outcome: HcpDecision['outcome'], at: number): HcpDecision =>
    ({ id, source: 'ask', kind: `slug-${id}`, title: id, choice: 'x', alternatives: [], session: 'old', at, outcome, area, shadow: { 'hcp-surface': { verdict: 'ask', reason: '', runId: TRACE('a') } } })
  const now = { ...past('c99', '', 'pending', 100), area: undefined, shadow: undefined } as HcpDecision
  const kept = Array.from({ length: 8 }, (_, at) => past(`c${at}`, 'design/behavior', 'took', at))
  const t = { leaf: 0.5, family: 0.6, explore: 0 }
  const look = { area: pointing({ design_look: 1 }), reversible: [0.9], others: [0.1], close: [0.1] }

  const pooled = areaEvidence(now, [...kept, past('r1', 'report/check', 'overrode', 50), past('s1', 'ship/deploy', 'overrode', 51)], look, t)
  expect(pooled).toMatchObject({ area: 'design/look', family: 'design', n: 8, nearN: 0, nearRate: 1, lastNo: false })
  expect(pooled.like[0]).toEqual({ id: 'c7', area: 'design/behavior', outcome: 'took', trace: TRACE('a') })

  // The last one in the same leaf went another way, though the family's newest was kept.
  const turned = areaEvidence(now, [...kept, past('l1', 'design/look', 'overrode', 5)], look, t)
  expect(turned).toMatchObject({ n: 9, nearN: 1, nearRate: 0, lastNo: true })
  // In the ledger and live at once, it counts once.
  expect(areaEvidence(now, [...kept, ...kept], look, t).n).toBe(8)
  expect(areaEvidence(now, kept, { ...look, area: [0.5] }, t)).toMatchObject({ family: 'none', n: 0 })
})

test('ten slugs, one area: the areas challenger tells where the champion still asks, whatever order the judge answers in', async ($, on) => {
  engine(on, { ...KEYED, HCP_LANGFUSE_PUBLIC_KEY: 'pk', HCP_LANGFUSE_SECRET_KEY: 'sk', HCP_LANGFUSE_BASE_URL: 'https://lf.test' })
  const files = ledger(on)
  on('fs.list', (_, e) => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${e.path}/`))
      .map(path => ({ name: path.slice(e.path!.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))
  const ids = Array.from({ length: 10 }, (_, at) => `c${at + 1}`)
  files.set(
    '/home/me/.claude/hcp/ledger/2026-10-20.jsonl',
    ids
      .map((id, at) =>
        JSON.stringify({
          type: 'decision',
          decision: { id, source: 'ask', kind: `slug-${id}`, title: `Choice ${id}`, choice: 'a', alternatives: ['a', 'b'], session: 'old', at, outcome: 'took', shadow: { 'hcp-surface': { verdict: 'ask', reason: '', runId: TRACE('b') } } },
        }),
      )
      .join('\n') + '\n',
  )
  files.set('/home/me/.claude/hcp/areas.json', JSON.stringify(Object.fromEntries(ids.map(id => [`old:${id}`, 'design/tooling']))))
  const states: Record<string, unknown>[] = []
  on('http.fetch', (_, e) => {
    if (e.url.includes('/v2/observations')) {
      const data = e.url.includes(TRACE('b')) ? [{ name: 'gate', projectId: 'p1', startTime: '2', output: 'late' }, { name: 'judge', projectId: 'p1', startTime: '1', output: { area: 1 } }] : []

      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data }) } }
    }
    const body = JSON.parse(e.init?.body ?? '{}') as { state?: Record<string, unknown>; questions?: Record<string, { type: string }> }
    if (body.questions?.area) states.push(body.state!)
    const answers = Object.fromEntries(
      Object.entries(body.questions ?? {}).map(([k, q]) => [
        k,
        q.type === 'choice'
          ? { type: 'choice', choice: 'design_tooling', probabilities: Object.fromEntries([...AREA_OPTIONS].reverse().map(o => [o, o === 'design_tooling' ? 1 : 0])) }
          : { type: 'noul', noul: k === 'reversible' ? 0.9 : 0.1 },
      ]),
    )

    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ answers, usage: { input_tokens: 300 } }) } }
  })
  await $.session.start({ cwd: '/work/hcp', surface: 'desktop', isInteractive: true })
  const card = idOf(await $.tool.call(ENV_ASK))
  await settle()

  const shadows = rowsOf(files).filter(r => r.type === 'shadow')
  expect(shadows.find(r => r.pipeline === 'hcp-surface')).toMatchObject({ verdict: 'ask' })
  expect(shadows.find(r => r.pipeline === 'hcp-surface-areas')).toMatchObject({ verdict: 'tell', area: 'design/tooling' })
  expect(JSON.stringify(states[0])).not.toContain('env-choice') // filed by what it decides, not by Claude's slug

  const report = (await $.command.run({ command: 'hcp', args: 'shadow', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(report).toContain('- design: 10/10 (tooling 10/10)')

  // Why it was judged so: from Langfuse while the trace lasts, else from the ledger.
  const trace = async (name: string) => String((await $.tool.call({ tool: 'mcp__hcp__pipeline', action: 'trace', name } as never)).result)
  expect(await trace(TRACE('b'))).toBe('https://lf.test/project/p1/traces/' + TRACE('b') + '\n  judge: {"area":1}\n  gate: late')
  expect(await trace(card)).toMatch(/^hcp-surface-areas → tell .*from the ledger/)
  expect(await trace('nope')).toContain('No run nope')
})

// The tree grows: what fits nowhere piles up, a loop suggests, an entry test filters, the person decides.

const reads = (leaf: string, familyP = 1): Reading => ({ leaf, leafP: familyP, family: leaf.split('/')[0]!, familyP })

test("the person's tree adds and folds kinds, under a version of its own, and leaves the shipped one alone", () => {
  const mine = withLocal(AREAS, { added: [{ family: 'plan', leaf: 'recover', what: 'How to recover', at: 1 }, { family: 'health', leaf: 'care', what: 'Care', at: 1 }], merged: { 'plan/scope': 'plan/next', 'life/choice': 'plan/next' } })
  expect(Object.keys(mine.plan!.leaves)).toEqual(['next', 'recover'])
  expect(mine.health).toEqual({ what: 'Care', leaves: { care: 'Care' } })
  expect(mine.life).toBeUndefined() // its only kind was folded away
  expect(Object.keys(AREAS.plan!.leaves)).toEqual(['scope', 'next'])
  expect(areasVersion(mine)).not.toBe(areasVersion(AREAS))
  expect(AREA_CASES.every(c => areaOptions(AREAS).includes(c.area.replace('/', '_')))).toBe(true)

  // A second reading with the options reversed comes back in the first one's order.
  const asked = { area: areaQuestion(AREAS), yes: { type: 'noul' as const, instructions: 'x' } }
  const back = Object.keys(flipped(asked).area!.criteria as object).map(o => (o === 'plan_next' ? 1 : 0))
  expect(readingOf(flipBack({ area: back, yes: [0.3] }, asked).area, areaOptions(AREAS))?.leaf).toBe('plan/next')
  expect(flipBack({ area: back, yes: [0.3] }, asked).yes).toEqual([0.3])
})

test('a suggestion is read only when it could stand as a kind, and tried only when it marks the poor fits', () => {
  const q = (name: string, about: string) => ({ op: 'add', target: '', name, kind: 'presence', question: `Is \`decision\` about ${about}?` })
  const reply = `Here:\n${JSON.stringify([q('recover', 'how to repair something broken'), { ...q('Bad Name', 'how to repair something broken') }, { ...q('vague', ''), question: 'Is it vague?' }, { op: 'drop', target: 'old' }])}`
  expect(readActions(reply).map(a => `${a.op} ${a.name || a.target}`)).toEqual(['add recover', 'drop old'])
  expect(readActions('no json')).toEqual([])
  expect(readActions('[{]')).toEqual([])

  const poor = [true, true, true, true, false, false, false, false]
  const says: Record<string, boolean[]> = { recover: [true, true, true, false, false, false, false, false], common: poor.map(() => true), rare: [true, true, false, false, false, false, false, false] }
  const questions = Object.keys(says).map(name => ({ name, kind: 'presence' as const, round: 1, question: `Is \`decision\` about how to ${name} something broken?` }))
  expect(ranked(questions, (name, at) => says[name]![at]!, poor)).toEqual([{ name: 'recover', what: 'How to recover something broken' }])
})

test('the entry test: enough decisions, sessions and agreement, fewer poor fits, and nothing pulled out of place', () => {
  const choices = Array.from({ length: 12 }, (_, at) => ({ key: `k${at}`, session: `s${at % 4}`, title: `t${at}`, alternatives: [] }))
  const unsure = [reads('plan/next', 0.5), reads('plan/next', 0.5)] as const
  const inNew = [reads('new/recover'), reads('new/recover')] as const
  const home = { area: 'land/merge', before: [reads('land/merge'), reads('land/merge')] as const, after: [reads('land/merge'), reads('land/issue')] as const }
  const s = { name: 'recover', what: 'How to recover' }
  const good = weighTrial(s, choices, choices.map(() => unsure), choices.map(() => inNew), [home])
  expect(good).toMatchObject({ parent: 'plan', filed: 12, sessions: 4, agree: 1, poorBefore: 12, poorAfter: 0, moved: 0, missed: [] })
  expect(good.examples).toEqual(['t11', 't10', 't9', 't8', 't7'])

  // Drawn evenly from two families, it is one of its own.
  const spread = weighTrial(s, choices, choices.map((_, at) => (at % 2 ? unsure : [reads('operate/config', 0.5), reads('plan/next', 0.5)] as const)), choices.map(() => inNew), [])
  expect(spread.parent).toBeUndefined()

  const few = weighTrial(s, choices, choices.map(() => unsure), choices.map((_, at) => (at < 4 ? inNew : at < 8 ? ([reads('new/recover'), reads('plan/next')] as const) : unsure)), [{ ...home, after: inNew }])
  expect(few.missed).toEqual(['4 of 8 decisions', 'the two readings agree on 50%, not 70%', 'poor fits went 12 to 8, not down 5', 'it moved 1 invented case'])

  const swapped = Array.from({ length: 6 }, () => [reads('design/approach'), reads('design/behavior')] as const)
  expect(mixedUp([...swapped, [reads('design/approach'), reads('design/approach')]])).toEqual([{ a: 'design/behavior', b: 'design/approach', n: 6, of: 7 }])
  expect(mixedUp(swapped.slice(0, 4))).toEqual([])
})

test('the answer names it, places it, turns it down for good, or gives a kind back', () => {
  const state: GrowthState = { added: [], merged: {}, watch: [{ name: 'recover', what: 'w', missed: [] }], declined: [], lookedAt: 0 }
  const { area } = addProposal({ name: 'recover', what: 'How to recover', parent: 'plan', filed: 9, sessions: 4, agree: 0.9, poorBefore: 40, poorAfter: 30, moved: 0, examples: ['x'], missed: [] })
  expect(answered(state, area, 'add', '', 5)).toMatchObject({ kind: 'plan/recover', state: { watch: [], added: [{ family: 'plan', leaf: 'recover', what: 'How to recover', at: 5 }] } })
  expect(answered(state, area, 'family', '', 5).kind).toBe('recover/recover')
  expect(answered(state, area, 'add', 'operate/fix', 5).kind).toBe('operate/fix')
  expect(answered(state, area, 'add', 'yes, this one makes sense', 5).kind).toBe('plan/recover') // a remark is not a name
  expect(answered(state, area, 'no', '', 5)).toEqual({ state: { ...state, watch: [], declined: ['recover'] } })
  expect(answered(state, { op: 'merge', name: 'plan/scope', into: 'plan/next' }, 'merge', '', 5)).toMatchObject({ kind: 'plan/next', state: { merged: { 'plan/scope': 'plan/next' } } })

  const added = [{ family: 'plan', leaf: 'recover', what: 'w', at: 0 }]
  const day = 24 * 3_600_000
  expect(unusedKind({ added, declined: [] }, [], 91 * day)).toEqual(added[0])
  expect(unusedKind({ added, declined: [] }, [], 89 * day)).toBeUndefined()
  expect(unusedKind({ added, declined: ['plan/recover drop'] }, [], 91 * day)).toBeUndefined()
  expect(answered({ ...state, added }, { op: 'drop', name: 'plan/recover' }, 'drop', '', 5).state.added).toEqual([])
})

/** A judge that finds repairs homeless until the tree has a place for them, and everything else at home. */
function areaJudge(on: On, urls: string[] = []) {
  const at = new Map(AREA_CASES.map(c => [c.title, c.area.replace('/', '_')]))
  on('http.fetch', (_, e) => {
    urls.push(e.url)
    const body = JSON.parse(e.init?.body ?? '{}') as { state?: { decision?: { title?: string } }; input?: string; questions?: Record<string, { type: string; criteria?: object }> }
    const state = body.state ?? (JSON.parse(body.input ?? '{}') as { decision?: { title?: string } })
    const title = state.decision?.title ?? ''
    const isRepair = title.startsWith('Repair')
    const answers = Object.fromEntries(
      Object.entries(body.questions ?? {}).map(([k, q]) => {
        if (q.type !== 'choice') return [k, { type: 'noul', noul: k === 'recover' ? (isRepair ? 0.95 : 0.05) : k === 'reversible' ? 0.9 : 0.1 }]
        const options = Object.keys(q.criteria!)
        const home = options.find(o => o.endsWith('_recover'))
        const p = (o: string) => (isRepair ? (home ? Number(o === home) : o === 'plan_next' || o === 'operate_config' ? 0.5 : 0) : Number(o === (at.get(title) ?? 'design_tooling')))

        return [k, { type: 'choice', choice: options[0], probabilities: Object.fromEntries(options.map(o => [o, p(o)])) }]
      }),
    )

    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ answers, usage: { input_tokens: 300 } }) } }
  })
}

test('ten poor fits start a look; what passes comes on a card, and the answer changes the tree without telling Claude', async ($, on) => {
  const submitted = engine(on, KEYED)
  const files = ledger(on)
  on('fs.list', (_, e) => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${e.path}/`))
      .map(path => ({ name: path.slice(e.path!.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))
  const urls: string[] = []
  areaJudge(on, urls)
  const wrote: string[] = []
  on('model.complete', (_, e) => {
    wrote.push(String(e.prompt))

    return { value: { isAnswered: true as const, text: '[{"op":"add","target":"","name":"recover","kind":"presence","question":"Is `decision` about how to repair something that stopped working?"}]', usage: { input_tokens: 1, output_tokens: 1 } as never } }
  })
  const past = (n: number, title: string, poor: boolean) => ({
    type: 'decision',
    decision: { id: `c${n}`, source: 'ask', kind: `k${n}`, title: `${title} ${n}`, choice: 'a', alternatives: ['a', 'b'], session: `s${n % 4}`, at: n + 1, outcome: 'took', shadow: { 'hcp-surface-areas': { verdict: 'ask', reason: '', ...(poor ? { poor: true } : { area: 'design/tooling' }) } } },
  })
  const rows = Array.from({ length: 24 }, (_, n) => (n < 12 ? past(n, 'Repair', true) : past(n, 'Pick', false)))
  files.set('/home/me/.claude/hcp/ledger/2026-10-20.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  // Older than the 30 files a session loads: a look still reads them.
  files.set('/home/me/.claude/hcp/ledger/2026-01-01.jsonl', JSON.stringify(past(90, 'Repair', false)) + '\n')
  for (let n = 10; n < 39; n++) files.set(`/home/me/.claude/hcp/ledger/2026-05-${n}.jsonl`, '\n')
  // Three left waiting must not crowd out what this look finds.
  const waiting = ['one', 'two', 'three'].map(name => ({ name, what: `Kind ${name}`, missed: ['x'] }))
  files.set('/home/me/.claude/hcp/areas-local.json', JSON.stringify({ watch: waiting }))
  await $.session.start({ cwd: '/work/hcp', surface: 'desktop', isInteractive: true })
  expect(pileOf(rows.map(r => r.decision as unknown as HcpDecision), { lookedAt: 0 })).toBe(12)
  const before = (await $.command.run({ command: 'hcp', args: 'areas', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(before).toContain('Poor fits since the last look: 12 of the 10')

  await $.tool.call(ENV_ASK)
  await settle()
  await settle()
  await settle()
  expect(wrote.length).toBeGreaterThan(0)
  expect(urls.every(u => u.includes('typesafe'))).toBe(true) // with no second judge named, nothing goes to another one
  const look = rowsOf(files).find(r => r.type === 'areas-look') as { read: number; trials: { name: string; missed: string[]; parent: string }[] }
  expect(look.read).toBe(26)
  expect(look.trials.map(t => t.name)).toEqual(['one', 'two', 'recover'])
  expect(look.trials[2]).toMatchObject({ parent: 'plan', filed: 13, missed: [] })
  expect(wrote[0]).toContain('one (Kind one)')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Add "recover" as a new kind of choice under plan\?/ })).toBeDefined()
  await ui.press({ key: 'c2-send' })
  await settle()
  await settle()
  await ui.unmount()
  expect(submitted.join(' ')).not.toContain('recover')
  expect(JSON.parse(files.get('/home/me/.claude/hcp/areas-local.json')!)).toMatchObject({ added: [{ family: 'plan', leaf: 'recover' }], watch: [{ name: 'three' }] }) // the two retried drew nothing, so they are dropped
  const filed = JSON.parse(files.get('/home/me/.claude/hcp/areas.json')!) as Record<string, string>
  expect(filed['s0:c0']).toBe('plan/recover')
  expect(filed['s2:c90']).toBe('plan/recover')
  expect(filed['s0:c12']).toBe('design/tooling')
  const after = (await $.command.run({ command: 'hcp', args: 'areas', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(after).toContain('recover (yours)')
  expect(after).toContain('Poor fits since the last look: 0')
  const report = (await $.command.run({ command: 'hcp', args: 'shadow', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(report).toContain('- plan: 12/12 (recover 12/12)')
})

test('a second judge is asked only when hcp.json names it, and a choice the two place differently is a poor fit', async ($, on) => {
  engine(on, { ...KEYED, HCP_GEMINI_API_KEY: 'gem' })
  const files = ledger(on)
  files.set('/home/me/.claude/hcp.json', JSON.stringify({ secondJudge: 'gemini' }))
  on('http.fetch', (_, e) => {
    const isGemini = e.url.includes('generativelanguage')
    const { questions = {} } = JSON.parse(e.init?.body ?? '{}') as { questions?: Record<string, { type: string; criteria?: object }> }
    const answers = Object.fromEntries(
      Object.entries(questions).map(([k, q]) => [
        k,
        q.type === 'choice' ? { type: 'choice', probabilities: Object.fromEntries(Object.keys(q.criteria!).map(o => [o, Number(o === (isGemini ? 'operate_config' : 'design_tooling'))])) } : { type: 'noul', noul: 0.1 },
      ]),
    )

    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ answers, usage: {} }) } }
  })
  await $.session.start({ cwd: '/work/hcp', surface: 'desktop', isInteractive: true })
  await $.tool.call(ENV_ASK)
  await settle()
  const row = rowsOf(files).find(r => r.type === 'shadow' && r.pipeline === 'hcp-surface-areas')!
  expect(row).toMatchObject({ poor: true, tree: areasVersion(AREAS) })
  expect(row.area).toBeUndefined()
})

test('with Langfuse set, a run is one v4 OTLP trace with a span per node, and the card answer is a score on its root observation', async ($, on) => {
  engine(on, {
    ...KEYED,
    HCP_LANGFUSE_PUBLIC_KEY: 'pk-lf-1',
    HCP_LANGFUSE_SECRET_KEY: 'sk-lf-1',
    HCP_LANGFUSE_BASE_URL: 'https://lf.example.com/',
  })
  tools(on)
  ledger(on)
  const posts: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
  on('http.fetch', (_, e) => {
    posts.push({ url: e.url, headers: { ...(e.init?.headers ?? {}) }, body: JSON.parse(e.init?.body ?? '{}') as Record<string, unknown> })

    return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: COMMENT })
  await settle()

  expect(posts.some(p => p.url.endsWith('/api/public/ingestion'))).toBe(false)
  const otel = posts.find(p => p.url === 'https://lf.example.com/api/public/otel/v1/traces')!
  expect(otel.headers.authorization).toBe('Basic cGstbGYtMTpzay1sZi0x') // base64("pk-lf-1:sk-lf-1")
  expect(otel.headers['x-langfuse-ingestion-version']).toBe('4')
  type Span = {
    traceId: string
    spanId: string
    parentSpanId?: string
    name: string
    startTimeUnixNano: string
    endTimeUnixNano: string
    attributes: { key: string; value: { stringValue?: string; arrayValue?: { values: { stringValue: string }[] } } }[]
  }
  const spans = (otel.body as { resourceSpans: { scopeSpans: { spans: Span[] }[] }[] }).resourceSpans[0]!.scopeSpans[0]!.spans
  const value = (s: Span, key: string) => s.attributes.find(a => a.key === key)?.value
  const [root, ...nodes] = spans
  expect(root!.name).toBe('pipeline:hcp-reach')
  expect(root!.parentSpanId).toBe(undefined)
  expect(root!.traceId).toMatch(/^[0-9a-f]{32}$/)
  expect(root!.spanId).toBe(root!.traceId.slice(0, 16))
  expect(value(root!, 'langfuse.observation.input')).toBeDefined()
  expect(value(root!, 'langfuse.observation.output')).toBeDefined()
  expect(nodes.length).toBeGreaterThan(0)
  for (const span of spans) {
    expect(span.traceId).toBe(root!.traceId)
    expect(span.spanId).toMatch(/^[0-9a-f]{16}$/)
    expect(Number(span.endTimeUnixNano)).toBeGreaterThanOrEqual(Number(span.startTimeUnixNano))
    // Trace-wide context is on every observation, so each one filters alike.
    expect(value(span, 'langfuse.trace.name')?.stringValue).toBe('pipeline:hcp-reach')
    expect(value(span, 'langfuse.session.id')?.stringValue).toMatch(/^channel-/)
    expect(value(span, 'langfuse.trace.tags')?.arrayValue?.values.map(v => v.stringValue)).toEqual(expect.arrayContaining(['hcp', 'reach']))
  }
  expect(nodes.every(n => n.parentSpanId === root!.spanId)).toBe(true)
  // Each span is sent once: one request per run.
  expect(posts.filter(p => p.url.endsWith('/otel/v1/traces')).length).toBe(1)

  // Tags say what sort of run it was: this call was held for the person, it notifies people, and who judged.
  const tagsOf = (s: Span) => value(s, 'langfuse.trace.tags')?.arrayValue?.values.map(v => v.stringValue) ?? []
  expect(tagsOf(root!)).toEqual(expect.arrayContaining(['asked-person', 'reach:notifies', 'route:hold']))
  expect(tagsOf(root!)).not.toContain('decided-alone')
  expect(tagsOf(root!).filter(t => t.startsWith('judge:')).length).toBe(1)

  // A choice Claude made alone: its surface run says so, and why the gate went the way it did. The kind is the session, not a tag.
  await $.tool.call({ tool: 'mcp__hcp__decided', title: 'Which date library?', choice: 'date-fns', kind: 'library' } as never)
  await settle()
  const rootsOf = (name: string) =>
    posts
      .filter(p => p.url.endsWith('/otel/v1/traces'))
      .map(p => (p.body as { resourceSpans: { scopeSpans: { spans: Span[] }[] }[] }).resourceSpans[0]!.scopeSpans[0]!.spans[0]!)
      .filter(s => s.name === name)
  const [surface] = rootsOf('pipeline:hcp-surface')
  expect(tagsOf(surface!)).toEqual(expect.arrayContaining(['hcp', 'surface', 'hcp-surface', 'decided-alone', 'route:ask', 'why:thin-precedent']))
  expect(tagsOf(surface!)).not.toContain('asked-person')
  expect(tagsOf(surface!).some(t => t.startsWith('kind:'))).toBe(false)
  expect(value(surface!, 'langfuse.session.id')?.stringValue).toBe('decision-library')
  // The gate's own span keeps the tags its verdict earned.
  const surfaceSpans = posts
    .filter(p => p.url.endsWith('/otel/v1/traces'))
    .flatMap(p => (p.body as { resourceSpans: { scopeSpans: { spans: Span[] }[] }[] }).resourceSpans[0]!.scopeSpans[0]!.spans)
    .filter(s => s.traceId === surface!.traceId)
  expect(value(surfaceSpans.find(s => s.name === 'gate')!, 'langfuse.observation.metadata.tags')?.arrayValue?.values.map(v => v.stringValue)).toEqual(['why:thin-precedent'])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'r1-not-now' })
  await settle()
  await ui.unmount()
  const score = posts.find(p => p.url === 'https://lf.example.com/api/public/scores')!
  expect(score.body).toMatchObject({ traceId: root!.traceId, observationId: root!.spanId, name: 'hold_needed', value: 1, dataType: 'BOOLEAN', comment: 'not-now' })
})

test('with no environment, the Jev key comes from the plugin settings', { options: { typesafe_api_key: 'apikey_FROMCONFIG' } }, async ($, on) => {
  engine(on, { HOME: '/home/me' })
  tools(on)
  ledger(on)
  const sent = jev(on, {})
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'curl -X POST https://hooks.example.com -d x' })
  expect(sent[0]?.headers.authorization).toBe('Bearer apikey_FROMCONFIG')
})

test(
  'Langfuse keys from the plugin settings turn tracing on, and the environment wins over them',
  { options: { langfuse_public_key: 'pk-cfg', langfuse_secret_key: 'sk-cfg', langfuse_base_url: 'https://lf.example.com' } },
  async ($, on) => {
    engine(on, { ...KEYED, HCP_LANGFUSE_SECRET_KEY: 'sk-env' })
    tools(on)
    ledger(on)
    const posts: { url: string; auth: string }[] = []
    on('http.fetch', (_, e) => {
      posts.push({ url: e.url, auth: e.init?.headers?.authorization ?? '' })

      return { value: { status: 207, ok: true, headers: {}, text: '{}' } }
    })
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.tool.call({ tool: 'Bash', command: COMMENT })
    await settle()

    const batch = posts.find(p => p.url === 'https://lf.example.com/api/public/otel/v1/traces')
    expect(batch?.auth).toBe('Basic cGstY2ZnOnNrLWVudg==') // base64("pk-cfg:sk-env")
  },
)

const past = (id: string, outcome: string, at = 1, session = 'old') =>
  ({ id, source: 'ask', kind: 'env-choice', title: 'Which environment?', choice: 'nprod', alternatives: [], session, at, outcome }) as never

test('the record promotes only on enough evidence, a Disagree outweighs a Fine, and silence is not agreement', () => {
  const decision = past('c99', 'pending', 99, 'now') as { id: string; session: string }
  const matchAll = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, at) => [`same_kind_${at}`, [0.95]]))
  const t = { match: 0.7, explore: 0 }
  const evidence = (items: never[]) => evidenceOf(decision as never, items, matchAll(items.length), t)

  // Three kept calls look like 80% kept, but the cautious bound stays low.
  const three = evidence([past('a', 'took'), past('b', 'took'), past('c', 'took')])
  expect(three.rate).toBe(0.8)
  expect(three.lower).toBeLessThan(0.6)
  const ten = evidence(Array.from({ length: 10 }, (_, at) => past(`k${at}`, 'took', at)))
  expect(ten.lower).toBeGreaterThan(0.7)

  // One Disagree among ten Fines pulls the record down as much as three Fines push it up.
  const withNo = evidence([...Array.from({ length: 9 }, (_, at) => past(`k${at}`, 'agreed', at)), past('no', 'disagreed', 0)])
  expect(withNo.rate).toBe(Math.round((10 / 14) * 1000) / 1000)
  expect(withNo.lastNo).toBe(false)
  // The newest going against Claude asks again at once.
  expect(evidence([past('k1', 'took', 1), past('no', 'overrode', 5)]).lastNo).toBe(true)

  // Unanswered and dismissed cards never become precedents.
  const pool = [past('p', 'pending'), past('d', 'dismissed'), past('t', 'took')]
  expect((similarPrecedents(decision as never, pool) as { id: string }[]).map(d => d.id)).toEqual(['t'])
  expect(betaLower(1, 1)).toBeLessThan(0.1)
})

test('the floor turns any verdict back to ask for choices that reach people or are hard to undo', () => {
  const tell = { verdict: 'tell', reason: 'your record: at least 80% kept' }
  expect(withFloor({ reach: 'notifies' } as never, tell)).toEqual({ verdict: 'ask', reason: 'floor: it notifies people', wanted: 'tell' })
  expect(withFloor({ reach: 'shared' } as never, { verdict: 'log', reason: 'x' })).toMatchObject({ verdict: 'ask', wanted: 'log' })
  expect(withFloor({ reversible: false } as never, tell)).toMatchObject({ verdict: 'ask', reason: 'floor: hard to undo' })
  expect(withFloor({ reach: 'own', reversible: true } as never, tell)).toEqual(tell)
})

test('a hard-to-undo ask hides the recommendation until the person picks, and the answer time is kept', async ($, on) => {
  const submitted = engine(on, KEYED)
  const files = ledger(on)
  jevBy(on, () => 0.5)
  await $.session.start({ cwd: '/work/hcp', surface: 'desktop', isInteractive: true })
  const card = { id: idOf(await $.tool.call({ ...ENV_ASK, reversible: false } as never)) }
  await settle()

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /pick first; Claude's recommendation shows after you choose/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Claude recommended/ })).toBe(undefined)
  await ui.press({ key: `${card.id}-opt-nprod` })
  expect(await ui.find({ type: 'Text', text: /Claude recommended: nprod/ })).toBeDefined()
  await submitted.clock.advance(12_000)
  await ui.press({ key: `${card.id}-send` })
  await settle()
  await ui.unmount()

  const rows = rowsOf(files)
  const decided = rows.filter(r => r.type === 'decision').pop()!.decision as Record<string, unknown>
  expect(decided).toMatchObject({ outcome: 'took', blind: 'stakes', reversible: false, answeredMs: 12_000 })
  // Hard to undo: the floor keeps the shadow at ask.
  expect(rows.find(r => r.type === 'shadow')).toMatchObject({ verdict: 'ask' })
})

test('a card that recommends nothing is not an override, the note is kept without its secrets, and an unanswered decision still reaches the ledger', async ($, on) => {
  const submitted = engine(on, KEYED)
  const files = ledger(on)
  jevBy(on, () => 0.5)
  await $.session.start({ cwd: '/work/hcp', surface: 'desktop', isInteractive: true })
  const { recommended: _none, ...open } = ENV_ASK
  const card = { id: idOf(await $.tool.call({ ...open, title: 'What does the display show now?', kind: 'verify-device' } as never)) }
  await $.tool.call({ tool: 'mcp__hcp__decided', title: 'Which date library?', choice: 'date-fns', kind: 'library' } as never)
  await settle()

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: `${card.id}-opt-prod` })
  await submitted.clock.advance(5000)
  // Enter in the note field sends the card with the note.
  await ui.input({ key: `${card.id}-note`, text: 'it shows 35, and the key is apikey_SECRET123' })
  await settle()
  await ui.unmount()

  const rows = rowsOf(files)
  const decisions = rows.filter(r => r.type === 'decision').map(r => r.decision as Record<string, unknown>)
  const answered = decisions.filter(d => d.id === card.id).pop()!
  expect(answered).toMatchObject({ outcome: 'picked', picked: 'prod', note: 'it shows 35, and the key is [redacted]' })
  // Nothing of Claude's to keep or override: no pipeline is scored on it.
  expect(rows.some(r => r.type === 'score' && r.decisionId === card.id)).toBe(false)
  // The choice Claude made alone was never clicked, and is in the ledger all the same.
  expect(decisions.filter(d => d.id === 'd1')).toMatchObject([{ source: 'decided', outcome: 'pending', choice: 'date-fns' }])

  const report = (await $.command.run({ command: 'hcp', args: 'shadow', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(report).toContain('No recommendation: 1 cards were answered with nothing recommended')
  expect(report).toContain('Unanswered: 1 choices Claude made alone were never marked Fine or Disagree')

  // Ledger rows from before `picked` existed are read the same way; a real override stays one.
  expect(relabelled({ source: 'ask', outcome: 'overrode' } as never).outcome).toBe('picked')
  expect(relabelled({ source: 'ask', choice: 'nprod', outcome: 'overrode' } as never).outcome).toBe('overrode')
})

test('a Fine can turn into a Disagree, Change replaces the choice, and the report counts what escaped', async ($, on) => {
  const submitted = engine(on, KEYED)
  ledger(on)
  jevBy(on, () => 0.5)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  const decide = (title: string, choice: string) =>
    $.tool.call({ tool: 'mcp__hcp__decided', title, choice, kind: 'library' } as never)
  await decide('Which date library?', 'date-fns')
  await decide('Which test runner?', 'vitest')
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })

  await submitted.clock.advance(1000)
  await ui.press({ key: 'd1-agree' })
  await settle()
  await ui.press({ key: 'd1-disagree' })
  await settle()
  expect(submitted[submitted.length - 1]).toMatch(/^\[HCP d1\] I disagree with "Which date library\?"/)

  await ui.input({ key: 'd2-change', text: 'use bun test, it is already set up.' })
  await settle()
  expect(submitted[submitted.length - 1]).toBe(
    '[HCP d2] Change "Which test runner?": instead of vitest, use bun test, it is already set up. Rework what you built on vitest to match, and say what changed.',
  )
  expect(await ui.find({ type: 'Text', text: /you changed it: use bun test/ })).toBeDefined()
  await ui.unmount()

  const report = (await $.command.run({ command: 'hcp', args: 'shadow', origin: { kind: 'composer' } } as never)).text ?? ''
  expect(report).toContain('Attention (are answers judgments or rubber stamps?):')
  expect(report).toContain('- library: 2 answered')
  expect(report).toContain('Escaped: 1 of 1 Fines were later reversed.')
})

test('the person can edit a held message: the edited call goes through, the original does not', async ($, on) => {
  const submitted = engine(on, KEYED)
  const ran = tools(on)
  jev(on, {})
  ledger(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: COMMENT })
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  const edited = "gh issue comment 12 -R dipseth/hcp --body 'Fixed in e53aa48.'"

  await ui.input({ key: 'r1-edit', text: edited })
  await ui.input({ key: 'r1-edit', text: edited })
  expect(submitted[submitted.length - 1]).toContain("[HCP r1] Send it with the person's edits")
  expect(submitted[submitted.length - 1]).toContain(edited)

  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/Card r2/)
  expect((await $.tool.call({ tool: 'Bash', command: edited })).deny).toBe(undefined)
  expect(ran).toEqual([edited])
  await ui.unmount()
})

/** The engine beneath a turn: a test calls it before its first `$` call. */
function turns(on: On) {
  on('turn.start', (_, e) => ({ turnId: e.turnId ?? 'turn-1' }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
}

/** A turn Claude finished with `answer` as its reply, as the engine would raise it. */
async function replied($: { turn: { start: (e: never) => Promise<unknown>; complete: (e: never) => Promise<unknown> } }, answer: string) {
  await $.turn.start({ turnId: 'turn-1' } as never)
  await $.turn.complete({ turnId: 'turn-1', answer, durationMs: 1, isAborted: false, reason: 'answer' } as never)
  await settle()
}

/** The labels of the Links drawn, in order. */
const linkLabels = async (ui: { findAll: (q: { type: string }) => Promise<{ props: Record<string, unknown> }[]> }) =>
  (await ui.findAll({ type: 'Link' })).map(l => String(l.props.label))

test('links on a card draw on it and in the reel, Open runs the browser, and the same href merges into one entry', async ($, on) => {
  engine(on)
  const ran = pictures(on)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })

  const posted = await $.tool.call({
    tool: 'mcp__hcp__ask',
    title: 'Merge it?',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
    ],
    links: [
      { href: 'https://github.com/dipseth/hcp/pull/41', label: 'PR #41', why: 'the change under review' },
      { href: 'https://github.com/dipseth/hcp/actions/runs/9', label: 'CI run' },
    ],
  } as never)
  expect(idOf(posted)).toBe('c1')
  await settle()

  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /Evidence \(2\)/ })).toBeDefined()
    // Once in the reel, once on the card itself.
    expect((await linkLabels(ui)).filter(l => l === 'PR #41').length).toBe(2)
    expect(await ui.find({ type: 'Text', text: /github · for c1/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /the change under review/ })).toBeDefined()
    await ui.press({ key: 'e1-open' })
    await settle()
    expect(ran.some(argv => argv[0] === 'open' && argv[1] === 'https://github.com/dipseth/hcp/pull/41')).toBe(true)
    await ui.unmount()
  }

  const decided = await $.tool.call({
    tool: 'mcp__hcp__decided',
    title: 'Which runner?',
    choice: 'ubuntu-latest',
    kind: 'ci',
    links: [{ href: 'https://github.com/dipseth/hcp/pull/41/', label: 'PR #41 again' }],
  } as never)
  expect(String(decided.result)).toMatch(/^Recorded d1\./)
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  // The same place with a trailing slash merged into e1: still two entries, backing the card it met first.
  expect(await ui.find({ type: 'Text', text: /Evidence \(2\)/ })).toBeDefined()
  expect(await ui.find({ key: 'e3-open' })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /github · for c1/ })).toBeDefined()
  await ui.unmount()
})

test('the evidence tool adds, updates in place with history, and drops; replies and CLI output are harvested without duplicates', async ($, on) => {
  engine(on)
  pictures(on)
  turns(on)
  on('tool.call', { tool: 'Bash' }, () => ({
    result: { stdout: '', stderr: 'remote: Create a pull request by visiting:\nremote:   https://github.com/dipseth/hcp/pull/new/main\n', exitCode: 0 },
    text: 'pushed',
  }))
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })

  const added = await $.tool.call({
    tool: 'mcp__hcp__evidence',
    action: 'add',
    items: [
      { href: 'https://github.com/dipseth/hcp/issues/7', label: 'Issue #7', why: 'what we are fixing' },
      { href: 'not a link', label: 'nope' },
    ],
  } as never)
  expect(String(added.result)).toMatch(/^In the reel: e1\. Skipped not a link/)

  // A reply that names the same issue and a new doc: one new entry, no duplicate.
  await replied($, 'Filed under [the issue](https://github.com/dipseth/hcp/issues/7#top) with notes in https://docs.google.com/document/d/abc/edit.')

  // A push printed where to open the PR, once.
  await $.tool.call({ tool: 'Bash', command: 'git push origin main' } as never)
  await settle()

  let ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Evidence \(3\)/ })).toBeDefined()
  expect(await linkLabels(ui)).toEqual(['Issue #7', 'git push origin: github.com/dipseth/hcp/pull/new/main', 'docs.google.com/document/d/abc/edit'])
  expect(await ui.find({ type: 'Text', text: /doc · from a reply/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /github · from output/ })).toBeDefined()
  await ui.unmount()

  const updated = await $.tool.call({
    tool: 'mcp__hcp__evidence',
    action: 'update',
    items: [
      { id: 'e1', href: 'https://github.com/dipseth/hcp/pull/43', label: 'PR #43 (closes #7)' },
      { id: 'e9', href: 'https://x.y' },
    ],
  } as never)
  expect(String(updated.result)).toMatch(/^Updated e1\. No entry e9; use add\./)

  ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect((await linkLabels(ui))[0]).toBe('PR #43 (closes #7)')
  expect(await ui.find({ type: 'Text', text: /↻ was: Issue #7/ })).toBeDefined()
  await ui.unmount()

  const dropped = await $.tool.call({
    tool: 'mcp__hcp__evidence',
    action: 'drop',
    items: [{ href: 'https://docs.google.com/document/d/abc/edit' }],
  } as never)
  expect(String(dropped.result)).toMatch(/^Dropped e2\./)
  ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Evidence \(2\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /superseded/ })).toBe(undefined)
  await ui.press({ key: 'evidence-all' })
  expect(await ui.find({ type: 'Text', text: /superseded/ })).toBeDefined()
  await ui.press({ key: 'evidence-clear-stale' })
  expect(await ui.find({ type: 'Text', text: /superseded/ })).toBe(undefined)
  await ui.unmount()
})

test("a link the person adds is pinned first and goes to Claude as a note; a card's link ranks above a harvested one", async ($, on) => {
  engine(on)
  pictures(on)
  turns(on)
  const session = mock.session(on)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })

  await replied($, 'See https://sentry.io/issues/1 for the trace.')
  await $.tool.call({
    tool: 'mcp__hcp__handoff',
    title: 'Approve the deploy',
    links: [{ href: 'https://vercel.com/dipseth/hcp/deployments/d1', label: 'the deploy' }],
  } as never)
  await settle()

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  // The field hides behind a quiet + link until asked for.
  expect(await ui.find({ key: 'add-link-0' })).toBe(undefined)
  await ui.press({ key: 'evidence-add' })
  await ui.input({ key: 'add-link-0', text: 'https://mail.google.com/mail/u/0/#inbox/abc the thread with ops' })
  await settle()
  const notes = session.appended().map(row => JSON.stringify(row.message.content))
  expect(
    notes.some(t =>
      t.includes('[HCP e3 · NNTR] The person added evidence to the reel: the thread with ops https://mail.google.com/mail/u/0/#inbox/abc'),
    ),
  ).toBe(true)

  // The waiting handoff draws its link first; then the reel: pinned, the open card's link, what a reply mentioned.
  expect(await linkLabels(ui)).toEqual(['the deploy', 'the thread with ops', 'the deploy', 'sentry.io/issues/1'])
  expect(await ui.find({ type: 'Text', text: /you added/ })).toBeDefined()
  await ui.unmount()
})

test('harvest finds markdown and bare links once each, kinds come from the host, and typed text splits into a link and label', () => {
  const found = harvestLinks(
    'Opened [PR #5](https://github.com/o/r/pull/5). CI at https://github.com/o/r/actions/runs/1, and again https://github.com/o/r/pull/5/. ```https://example.com/in-a-fence```',
  )
  expect(found).toEqual([
    { href: 'https://github.com/o/r/pull/5', label: 'PR #5' },
    { href: 'https://github.com/o/r/actions/runs/1', label: 'github.com/o/r/actions/runs/1' },
  ])
  expect(kindOf('https://dipseth.atlassian.net/browse/HCP-1')).toBe('jira')
  expect(kindOf('https://mail.google.com/mail/u/0/')).toBe('email')
  expect(kindOf('https://claude.ai/artifact/abc')).toBe('artifact')
  expect(kindOf('https://example.com')).toBe('app')
  expect(parseTypedLink('the design doc https://docs.google.com/document/d/1/edit, final')).toEqual({
    href: 'https://docs.google.com/document/d/1/edit',
    label: 'the design doc final',
  })
  expect(parseTypedLink('no link here')).toBe(undefined)
})

test('the pane follows a layout spec: evidence under the waiting cards by default, and ✎ layout asks Claude, who sets, undoes and resets it', async ($, on) => {
  const submitted = engine(on)
  const files = ledger(on)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })

  const headings = async (ui: { findAll: (q: { type: string }) => Promise<{ text: string }[]> }) =>
    (await ui.findAll({ type: 'Text' })).map(t => t.text).filter(t => /^(Evidence|Nothing waiting on you|Steer the current run)/.test(t))

  let ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await headings(ui)).toEqual(['Nothing waiting on you', 'Evidence', 'Steer the current run'])

  // The quiet row at the bottom opens a field; Enter sends the person's words to Claude.
  await ui.press({ key: 'layout-ask' })
  await ui.input({ key: 'layout-request', text: 'put evidence first and drop the steers' })
  await settle()
  expect(submitted[submitted.length - 1]).toBe('[HCP layout] put evidence first and drop the steers (Change the pane with mcp__hcp__layout: get, then set.)')
  await ui.unmount()

  expect(String((await $.tool.call({ tool: 'mcp__hcp__layout', action: 'get' } as never)).result)).toMatch(/Sections:\n- mode:/)
  const set = await $.tool.call({
    tool: 'mcp__hcp__layout',
    action: 'set',
    spec: { order: ['evidence', 'waiting'], hidden: ['steer', 'waiting', 'bogus'], request: 'put evidence first and drop the steers' },
  } as never)
  expect(String(set.result)).toMatch(/problems.*unknown sections in hidden: bogus; waiting stays/)
  ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await headings(ui)).toEqual(['Evidence', 'Nothing waiting on you'])
  expect(await ui.find({ type: 'Text', text: /layout: “put evidence first/ })).toBeDefined()
  expect(JSON.parse(files.get('/nonexistent/.claude/hcp/layout.json')!).current.hidden).toEqual(['steer'])

  await ui.press({ key: 'layout-ask' })
  await ui.press({ key: 'layout-undo' })
  await settle()
  expect(await headings(ui)).toEqual(['Nothing waiting on you', 'Evidence', 'Steer the current run'])
  await ui.unmount()

  expect(String((await $.tool.call({ tool: 'mcp__hcp__layout', action: 'reset' } as never)).result)).toBe('Back to the default layout.')
})

/** Lists the in-memory files under a folder, as the host's fs.list would. */
function listing(on: On, files: Map<string, string>) {
  on('fs.list', (_, e) => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${e.path}/`) && !path.slice(e.path.length + 1).includes('/'))
      .map(path => ({ name: path.slice(e.path.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))
}

const COMMIT = `git commit -F - <<'EOF'
Send mail to the list when the job ends

Co-Authored-By: Claude <noreply@anthropic.com>
EOF`

test('a heredoc body is text: a commit message saying mail is not mail, and its addresses are not an audience', () => {
  expect(classifyCall('Bash', { command: COMMIT }).level).toBe('local')
  expect(classifyCall('Bash', { command: `${COMMIT}\ngit push origin main` })).toMatchObject({ level: 'shared', audience: ['origin main'] })
  const pr = classifyCall('Bash', { command: 'gh pr create -R "dipseth/hcp" --body "ping someone@example.com"' })
  expect(pr).toMatchObject({ level: 'notifies', audience: ['dipseth/hcp'] })
  expect(ruleFor(pr)).toBe('Bash(gh pr create *)')
  expect(ruleFor({ tool: 'Bash', channel: 'mail' })).toBe(undefined)
  expect(ruleFor({ tool: 'mcp__claude_ai_weReci__send_recipe_email', channel: 'weReci send_recipe_email' })).toBe('mcp__claude_ai_weReci__send_recipe_email')
})

test("the gate takes the person's settings as their word, and lets a call stand on a long clean record the classifier agrees with", () => {
  const t = { same_kind: 0.7, same_audience: 0.8, sensitive: 0.4, unusual: 0.5, stopped_like: 0.5 }
  expect(gateOf('notifies', {}, false, t, { settings: { decision: 'allow', rule: 'Bash(gh issue *)' } })).toMatchObject({ branch: 'standing' })
  expect(gateOf('notifies', {}, false, t, { settings: { decision: 'ask', rule: 'Bash(gh pr *)' } }).branch).toBe('badge')
  const rows = (labels: string[]) => labels.map((label, at) => ({ at, channel: 'gh pr create', scope: 'dipseth/hcp', label, content: 'gh pr create' }))
  const clean = recordOf(rows(['send', 'send', 'similar-1h', 'send', 'send']), 'gh pr create', 'dipseth/hcp')
  expect(clean).toMatchObject({ sent: 5, held: 0, lastHeld: false })
  expect(clean.lower).toBeGreaterThanOrEqual(0.65)
  expect(gateOf('notifies', { unusual: [0.1], stopped_like: [0.1] }, false, t, { record: clean })).toMatchObject({
    branch: 'standing',
    reason: expect.stringContaining('you sent 5 of 5'),
  })
  expect(gateOf('notifies', { unusual: [0.8], stopped_like: [0.1] }, false, t, { record: clean }).reason).toContain('this one looks different')
  // No judge answered: the record alone never lets a call through.
  expect(gateOf('notifies', {}, false, t, { record: clean }).branch).toBe('hold')
  expect(recordOf(rows(['send', 'send', 'send', 'send', 'send', 'draft']), 'gh pr create', 'dipseth/hcp').lastHeld).toBe(true)
  expect(recordOf(rows(['send', 'send', 'send', 'send']), 'gh pr create', 'dipseth/hcp').lower).toBeLessThan(0.65)
  // Another repo is another record; rows from before scopes count everywhere.
  expect(recordOf([...rows(['send']), { at: 9, channel: 'gh pr create', label: 'send' }], 'gh pr create', 'other/repo').sent).toBe(1)
})

test('a settings rule that allows the command lets it through with no card and no judge', async ($, on) => {
  engine(on, KEYED)
  const ran = tools(on)
  const sent = jev(on, {})
  ledger(on)
  on('tool.check', () => ({ decision: 'allow' as const, rule: 'Bash(gh issue *)' }))
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toBe(undefined)
  expect(ran).toEqual([COMMENT])
  expect(sent.length).toBe(0)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /no card: your Claude Code settings allow it \(Bash\(gh issue \*\)\)/ })).toBeDefined()
  await ui.unmount()
})

test('five clean sends here let the next like call stand, one press undoes that, and a familiar card sends on one press', async ($, on) => {
  engine(on, KEYED)
  const ran = tools(on)
  const files = ledger(on)
  listing(on, files)
  const day = '/home/me/.claude/hcp/ledger/2026-10-21.jsonl'
  const sends = [1, 2, 3, 4, 5].map(at =>
    JSON.stringify({ at, type: 'score', channel: 'gh issue comment', scope: 'dipseth/hcp', name: 'hold_needed', value: 0, label: 'send', content: 'thanks' }),
  )
  files.set(day, `${sends.join('\n')}\n`)
  const bodies = jevBy(on, () => 0.1)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })

  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toBe(undefined)
  expect(Object.keys(bodies[0]!.questions as object).sort()).toEqual(['stopped_like', 'unusual'])
  expect((bodies[0]!.state as { context: { recent: string[] } }).context.recent).toEqual(['thanks', 'thanks', 'thanks'])
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /no card: you sent 5 of 5 like it in dipseth\/hcp/ })).toBeDefined()
  const undo = (await ui.findAll({ type: 'Button' })).find(b => b.props.label === '↺ card next time')
  await ui.press({ key: undo!.key! })
  await settle()

  // Undone: the next one is held.
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/Card r1 is up/)
  // The person just asked for cards here: Send asks to be pressed twice again.
  await ui.press({ key: 'r1-send' })
  expect(await ui.find({ type: 'Text', text: /Press again/ })).toBeDefined()
  expect(ran).toEqual([COMMENT])
  await ui.unmount()
})

test('a held call the person has sent like before, keeping none back, sends on one press', async ($, on) => {
  const submitted = engine(on, KEYED)
  tools(on)
  jev(on, {})
  const files = ledger(on)
  listing(on, files)
  const sends = [1, 2, 3].map(at => JSON.stringify({ at, type: 'score', channel: 'gh issue comment', name: 'hold_needed', value: 0, label: 'send' }))
  files.set('/home/me/.claude/hcp/ledger/2026-10-21.jsonl', `${sends.join('\n')}\n`)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  // Three sends: too few to stand on, enough to drop the second press.
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/Card r1 is up/)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'r1-send' })
  expect(submitted[submitted.length - 1]).toBe('[HCP r1] Send it: make the held gh issue comment call again, unchanged.')
  await ui.unmount()
})

test('Always here saves a Claude Code permission rule in the project and lets like calls through from then on', async ($, on) => {
  const submitted = engine(on, KEYED)
  const ran = tools(on)
  jev(on, {})
  const files = ledger(on)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: COMMENT })
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'r1-always' })
  await ui.press({ key: 'r1-always' })
  await settle()
  expect(JSON.parse(files.get('/work/hcp/.claude/settings.local.json')!).permissions.allow).toEqual(['Bash(gh issue comment *)'])
  expect(submitted[submitted.length - 1]).toContain('allowed calls like it in this project from now on (Bash(gh issue comment *)')
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toBe(undefined)
  expect((await $.tool.call({ tool: 'Bash', command: "gh issue comment 40 -R dipseth/hcp --body 'shipped'" })).deny).toBe(undefined)
  expect(ran.length).toBe(2)
  await ui.unmount()
})

test('stopping a run keeps what was on screen and what the person said next; typing mid-run is kept too', async ($, on) => {
  engine(on, KEYED)
  tools(on)
  turns(on)
  jev(on, {})
  const files = ledger(on)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  await $.turn.start({ turnId: 't1' } as never)
  await $.tool.call({ tool: 'Edit', file_path: '/work/hcp/hooks/reach.ts', old_string: 'a', new_string: 'b' } as never)
  await $.turn.complete({ turnId: 't1', answer: 'Refactoring the reach gate', durationMs: 1, isAborted: true, reason: 'aborted' } as never)
  await $.prompt.submit({ text: "don't refactor, just fix the regex. token ghp_abcdef123", origin: { kind: 'composer' } } as never)
  await settle()
  await $.turn.start({ turnId: 't2' } as never)
  await $.prompt.submit({ text: 'also run the tests', origin: { kind: 'composer' } } as never)
  await settle()
  const rows = [...files.entries()]
    .filter(([path]) => path.includes('/interrupts/'))
    .flatMap(([, text]) => text.trim().split('\n'))
    .map(line => JSON.parse(line) as Record<string, unknown>)
  expect(rows.map(r => [r.kind, r.said, r.project])).toEqual([
    ['aborted', "don't refactor, just fix the regex. token [redacted]", 'hcp'],
    ['mid-turn', 'also run the tests', 'hcp'],
  ])
  expect(rows[0]!.doing).toBe('Refactoring the reach gate')
  expect(rows[0]!.calls).toEqual([{ tool: 'Edit', channel: 'Edit', summary: '/work/hcp/hooks/reach.ts' }])
})

test('steers are drafted from redirects, ranked by code, topped up with the defaults, and the classifier sees interrupts as notes', () => {
  const input = {
    project: 'hcp',
    redirects: [1, 2, 3, 4].map(n => ({ n, ago: '1h ago', doing: 'Edit', said: 'run the tests first' })),
    presses: {},
  }
  const draft = JSON.stringify([
    { label: '🧪 Tests first', text: 'Run claude plugin test before anything else.', covers: [1, 2, 3] },
    { label: '🌀 One-off', text: 'x', covers: [4] },
    { label: 'bad' },
  ])
  const { steers } = rankSteers(draft, input, { min_covers: 2, half_life: 10, press: 0.5 })
  expect(steers.map(t => [t.label, t.source, t.covers])).toEqual([['🧪 Tests first', 'learned', 3]])
  expect(withDefaults(steers).map(t => t.label)).toEqual(['🧪 Tests first', ...DEFAULT_STEERS.slice(0, 3).map(t => t.label)])
  expect(rankSteers('not json', input, {}).steers).toEqual([])
  expect(needsBuild(undefined, 2)).toBe(false)
  expect(needsBuild(undefined, 3)).toBe(true)
  expect(needsBuild({ project: 'hcp', steers: [], builtFrom: 3, builtAt: 0 }, 5)).toBe(false)
  expect(saidOf('[HCP c1] Send')).toBe(undefined)
  // As VS Code sends it: the host's blocks first, and the paste's id on both of its tags.
  const fromVsCode = `<ide_opened_file>The user opened a.ts</ide_opened_file><browser_instruction># Browser automation\n${'Use the tools. '.repeat(80)}</browser_instruction>test our changes\n\n<pasted_content id="b146">\nprivate words\n</pasted_content id="b146">\nthanks`
  expect(saidOf(fromVsCode)).toBe('test our changes [paste] thanks')
  expect(saidOf('see <pasted_content>old shape</pasted_content>')).toBe('see [paste]')
  const rows = [
    { at: 0, kind: 'aborted' as const, project: 'hcp', doing: 'pushing', calls: [{ tool: 'Bash', channel: 'git push', summary: '' }], said: 'not yet', source: 'live' as const },
    { at: 50, kind: 'mid-turn' as const, project: 'hcp', doing: '', calls: [], said: 'newer', source: 'live' as const },
    { at: 60, kind: 'mid-turn' as const, project: 'other', doing: '', calls: [], said: 'elsewhere', source: 'live' as const },
  ]
  expect(notesFor(rows, 'hcp', 3_600_000, 'git push').map(n => n.said)).toEqual(['not yet', 'newer'])
})

test('a pasted picture gets a Full size button that opens it in VS Code', async ($, on) => {
  engine(on)
  const ran = pictures(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.input({ key: 'quick-0', text: "'/Users/me/shot one.png'" })
  await settle()
  await ui.press({ key: 'outbox-open-0' })
  await settle()
  expect(ran.some(argv => argv[0] === 'code' && argv[2] === '/Users/me/shot one.png')).toBe(true)
  await ui.unmount()
})

type Asked = { question: string; header: string; options: { label: string; description: string }[]; multiSelect: boolean }

/** Stands in for Claude Code's question dialog: answers each question from `reply`, and keeps what was asked. Other calls run. */
function dialog(on: On, reply: (q: Asked) => string | undefined) {
  const asked: Asked[] = []
  const ran: string[] = []
  on('tool.call', (_, e) => {
    if (e.tool !== 'AskUserQuestion') {
      ran.push(e.tool === 'Bash' ? String((e as unknown as { command: string }).command) : e.tool)

      return { result: 'ran', text: 'ran' }
    }
    const q = (e as unknown as { questions: Asked[] }).questions[0]!
    asked.push(q)
    const said = reply(q)
    if (said === undefined) return { deny: 'The user dismissed the question.' }

    return { result: { questions: [q], answers: { [q.question]: said } }, text: '' } as never
  })

  return { asked, ran }
}

const phone = ($: { command: { run: (e: never) => Promise<{ text?: string }> } }) =>
  $.command.run({ command: 'hcp', args: 'phone on', origin: { kind: 'composer' } } as never)

const ENVS = {
  tool: 'mcp__hcp__ask',
  title: 'Which environment?',
  detail: 'The job writes to it.',
  options: [
    { value: 'nprod', label: 'nprod' },
    { value: 'prod', label: 'prod', hint: 'Reads production' },
  ],
  recommended: ['nprod'],
  kind: 'env-choice',
} as const

test('with the phone switch on, an ask opens the question dialog and its result carries the answer', async ($, on) => {
  const submitted = engine(on, KEYED)
  const { asked } = dialog(on, () => 'prod')
  jev(on, {})
  const files = ledger(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // Off: no dialog, as before.
  expect(String((await $.tool.call(ENVS)).result)).toMatch(/Posted as card c1/)
  expect(asked.length).toBe(0)

  expect((await phone($ as never)).text).toMatch(/HCP phone is on/)
  expect((await $.tool.call(ENVS)).result).toBe('[HCP c2] Which environment? → prod.')
  expect(asked[0]!.question).toBe('Which environment?\n\nThe job writes to it.\n\n• prod: Reads production')
  expect(asked[0]!.options.map(o => o.label)).toEqual(['nprod (Recommended)', 'prod'])
  // The result is the answer: nothing is submitted on top of it.
  expect(submitted.some(t => t.includes('[HCP c2]'))).toBe(false)
  await settle()
  const row = rowsOf(files).map(r => r.decision as Record<string, unknown> | undefined).filter(d => d?.id === 'c2').pop()
  expect(row).toMatchObject({ outcome: 'overrode', picked: 'prod', via: 'dialog' })
})

test('a question nobody answered is not an answer: the card waits, and a held call stays held', async ($, on) => {
  const submitted = engine(on, KEYED)
  let reply: string | undefined = ''
  const { ran } = dialog(on, () => reply)
  jev(on, {})
  ledger(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await phone($ as never)

  expect(String((await $.tool.call(ENVS)).result)).toMatch(/^Card c1 was shown in the question dialog, and the person closed it without answering/)
  // Closed with nothing chosen, then dismissed: neither is the person's word.
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/Card r2 is up/)
  reply = undefined
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/Card r3 is up/)
  expect(ran).toEqual([])

  // The card takes the answer as usual.
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'c1-send' })
  expect(submitted[submitted.length - 1]).toBe('[HCP c1] Which environment? → nprod.')
  await ui.unmount()
})

test('Send in the dialog lets that one call through, and typed words become a change', async ($, on) => {
  engine(on, KEYED)
  let reply = 'Send'
  const { asked, ran } = dialog(on, () => reply)
  jev(on, {})
  ledger(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await phone($ as never)

  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/who answered: \[HCP r1\] Send it: make the held gh issue comment call again, unchanged\./)
  expect(asked[0]!.question).toContain("This notifies dipseth/hcp#12 and can't be unsent.")
  expect(asked[0]!.question).toContain('Fixed in e53aa48, thanks @alice')
  expect(ran).toEqual([])
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toBe(undefined)
  expect(ran).toEqual([COMMENT])

  // Once only: the next like call asks again.
  reply = 'drop the thanks'
  expect((await $.tool.call({ tool: 'Bash', command: COMMENT })).deny).toMatch(/Don't send the gh issue comment call as it is\. Change it: Note: "drop the thanks"/)
  expect(ran).toEqual([COMMENT])
})

test('on the phone a handoff takes Done, Later and Can\'t, and a share asks for the text in the reply', async ($, on) => {
  engine(on)
  let reply = 'Done'
  const { asked } = dialog(on, () => reply)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await phone($ as never)
  const handoff = { tool: 'mcp__hcp__handoff', title: 'Turn on the VPN', fix: 'vpn up' } as const

  expect((await $.tool.call(handoff)).result).toBe('[HCP h1] Done: Turn on the VPN. Retry what was blocked.')
  expect(asked[0]!.question).toMatch(/^Turn on the VPN\n\nCommand: vpn up\n\nLater reminds you/)
  reply = 'Later'
  expect(String((await $.tool.call(handoff)).result)).toMatch(/^\[HCP h2 · NNTR\] Will do "Turn on the VPN" around/)
  reply = "Can't"
  expect(String((await $.tool.call(handoff)).result)).toMatch(/^\[HCP h3 · NNTR\] Can't do "Turn on the VPN"/)
  expect(String((await $.tool.call({ tool: 'mcp__hcp__share', title: 'Update', text: 'Shipped' })).result)).toMatch(/one code block they can copy/)
  expect(asked.length).toBe(3)
})

test('more than four options page through the dialog, and comma-joined picks read back whole', () => {
  const options = Array.from({ length: 8 }, (_, at) => ({ value: `v${at}`, label: at === 1 ? 'Red, then blue' : `L${at}` }))
  const card = { id: 'c1', kind: 'ask' as const, title: 'Which?', options, isMulti: false, picked: ['v0'], note: '', status: 'open' as const, createdAt: 0 }
  const labels = (c: Parameters<typeof askPages>[0]) => askPages(c).map(p => p.labels)
  expect(labels(card)).toEqual([
    ['L0 (Recommended)', 'Red, then blue', 'L2', 'More options…'],
    ['L3', 'L4', 'L5', 'More options…'],
    ['L6', 'L7'],
  ])
  for (let n = 2; n <= 8; n++)
    for (const isMulti of [true, false])
      for (const p of labels({ ...card, isMulti, options: options.slice(0, n) })) expect(p.length >= 2 && p.length <= 4).toBe(true)
  // A hidden recommendation stays hidden.
  expect(labels({ ...card, picked: [], blind: 'stakes', recommended: ['v0'] })[0]![0]).toBe('L0')

  const multi = askPages({ ...card, isMulti: true, options: options.slice(0, 4), picked: [] })[0]!
  const said = (answer: string) => readReply(answer, multi)
  expect(said('L0, Red, then blue')).toEqual({ labels: ['L0', 'Red, then blue'], typed: '' })
  expect(said('L2, and tell me why')).toEqual({ labels: ['L2'], typed: 'and tell me why' })
  expect(said('')).toBe(undefined)

  const reach = { tool: 'Bash', channel: 'gh issue comment', audience: [], level: 'notifies' as const, why: '', callKey: 'k' }
  expect(reachPage({ ...card, kind: 'reach', reach: { ...reach, content: 'x'.repeat(1499) } })).toBeDefined()
  expect(reachPage({ ...card, kind: 'reach', reach: { ...reach, content: 'x'.repeat(1500) } })).toBe(undefined)
})

const ASK = {
  tool: 'mcp__hcp__ask',
  title: 'Also add a dark theme?',
  detail: 'The settings page has none.',
  options: [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
  ],
}
const typed = { origin: { kind: 'composer' as const } }
const PARKED_FILE = '/.claude/hcp/parked/hcp.json'

test('the prompt box suggests nothing until the person turns it on, and then only what stays inside the task', async ($, on) => {
  engine(on, KEYED)
  ledger(on)
  const answers: Record<string, number> = { extra: 0.9 }
  jev(on, answers)
  on('prompt.suggest', () => ({ isShown: true }))
  on('ui.offer', () => ({ isShown: true }))
  await $.session.start({ cwd: '/work/hcp', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'Fix the login redirect', ...typed } as never)
  const offer = () => $.ui.offer({ kind: 'suggestion', place: 'prompt', id: 'prompt-suggestion' } as never)
  const suggest = () => $.prompt.suggest({ text: 'add a dark theme too', origin: { kind: 'suggestion' } } as never)

  expect(await offer()).toEqual({ isShown: false })
  expect(await suggest()).toEqual({ isShown: false })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'pace-suggest' })
  await settle()
  expect(await offer()).toEqual({ isShown: true })
  expect(await suggest()).toEqual({ isShown: false })
  answers.extra = 0
  expect(await suggest()).toEqual({ isShown: true })
  await ui.unmount()
})

test('in VS Code the switch claims only the suggested sessions, and names the setting for the dim suggestion', async ($, on) => {
  engine(on, KEYED)
  ledger(on)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  for (const [surface, label, isNamed] of [['vscode', 'Suggested sessions off', true], ['terminal', 'Tab suggestions off', false]] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ key: 'pace-suggest' }))?.props.label).toBe(label)
    expect((await ui.find({ type: 'Text', text: /claudeCode\.promptSuggestions/ })) !== undefined).toBe(isNamed)
    await ui.unmount()
  }
})

test('a card beyond the task draws dark on light paper, and Park keeps its work, settles it and tells Claude to let go', async ($, on) => {
  const submitted = engine(on, KEYED)
  const session = mock.session(on)
  const files = ledger(on)
  jev(on, { extra: 0.9 })
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  await $.prompt.submit({ text: 'Fix the login redirect', ...typed } as never)
  const sent = submitted.length

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const id = idOf(await $.tool.call(ASK as never))
    await settle()
    const ui = await $.ui.mount({ ...PANE, surface })
    const heading = await ui.find({ type: 'Text', text: /^c\d+ · Also add a dark theme/ })
    expect(heading?.props.color).toBe('#0B1220')
    expect(await ui.find({ type: 'Text', text: /BEYOND WHAT YOU ASKED/ })).toBeDefined()
    await ui.press({ key: `${id}-park` })
    await settle()
    expect(await ui.find({ type: 'Text', text: /BEYOND WHAT YOU ASKED/ })).toBe(undefined)
    expect(await ui.find({ key: 'parked-toggle' })).toBeDefined()
    await ui.unmount()
  }

  // The same work four times is one item, and nothing started a turn.
  const list = JSON.parse(files.get(`/home/me${PARKED_FILE}`)!) as { id: string; prompt: string }[]
  expect(list.map(p => p.id)).toEqual(['p1'])
  expect(list[0]!.prompt).toContain('The settings page has none.')
  expect(submitted.length).toBe(sent)
  expect(session.appended().map(r => JSON.stringify(r.message.content)).some(t => t.includes("don't bring it up again"))).toBe(true)
  expect([...files.values()].join('')).toContain('"name":"scope_right"')
})

test("It's part of this clears the mark, and a card inside the task never gets one", async ($, on) => {
  engine(on, KEYED)
  ledger(on)
  const answers: Record<string, number> = { extra: 0.9 }
  jev(on, answers)
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  await $.prompt.submit({ text: 'Fix the login redirect', ...typed } as never)
  const id = idOf(await $.tool.call(ASK as never))
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: `${id}-part` })
  await settle()
  expect(await ui.find({ type: 'Text', text: /BEYOND WHAT YOU ASKED/ })).toBe(undefined)
  expect(await ui.find({ key: `${id}-send` })).toBeDefined()

  answers.needed = 0.9
  await $.tool.call({ ...ASK, title: 'Which redirect URL?' } as never)
  await settle()
  expect(await ui.find({ type: 'Text', text: /BEYOND WHAT YOU ASKED/ })).toBe(undefined)
  await ui.unmount()
})

test("Claude's park tool and VS Code's session button both land on the list, which opens, starts and drops by click", async ($, on) => {
  const submitted = engine(on)
  const files = ledger(on)
  const ran: string[][] = []
  on('process.run', (_, e) => {
    ran.push([...e.argv])

    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  await Promise.all([
    $.tool.call({ tool: 'mcp__hcp__park', title: 'Tidy the CSS', prompt: 'Tidy app.css' } as never),
    $.tool.call({ tool: 'mcp__claude-vscode__suggestSession', title: 'Upgrade React', prompt: 'Upgrade React in /work' } as never),
    $.tool.call({ tool: 'mcp__hcp__park', title: 'Write docs', prompt: 'Document the API' } as never),
  ])
  const list = JSON.parse(files.get(`/nonexistent${PARKED_FILE}`)!) as { id: string; title: string }[]
  expect(list.map(p => p.id)).toEqual(['p1', 'p2', 'p3'])
  const at = (title: string) => list.find(p => p.title === title)!.id

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  // A count, and nothing else, until it is opened.
  expect(await ui.find({ type: 'Text', text: /Tidy the CSS/ })).toBe(undefined)
  await ui.press({ key: 'parked-toggle' })
  await settle()
  expect(await ui.find({ type: 'Text', text: /Tidy the CSS/ })).toBeDefined()
  await ui.press({ key: `${at('Upgrade React')}-fresh` })
  await settle()
  expect(ran[ran.length - 1]).toEqual(['open', 'vscode://anthropic.claude-code/open?prompt=Upgrade%20React%20in%20%2Fwork'])
  expect(submitted).toEqual([])
  await ui.press({ key: `${at('Tidy the CSS')}-here` })
  await settle()
  expect(submitted).toEqual([`[HCP start ${at('Tidy the CSS')}] Tidy app.css`])
  await ui.press({ key: `${at('Write docs')}-drop` })
  await settle()
  expect(await ui.find({ key: 'parked-toggle' })).toBe(undefined)
  await ui.unmount()
})

test('What next? answers rest when nothing needs the person, and Look back opens from the records without a turn', async ($, on) => {
  const submitted = engine(on, KEYED)
  ledger(on)
  jev(on, {})
  on('process.run', (_, e) => ({
    value: { exitCode: 0, stdout: e.argv[0] === 'git' ? ' M hooks/pace.ts\n' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  await $.prompt.submit({ text: 'Fix the login redirect', ...typed } as never)
  await $.tool.call({ tool: 'mcp__hcp__decided', title: 'Which status?', choice: '302', kind: 'approach' } as never)
  await settle()
  const sent = submitted.length
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'pace-next' })
  await settle()
  expect(await ui.find({ type: 'Text', text: /good place to stop/ })).toBeDefined()
  await ui.press({ key: 'next-take' })
  await ui.press({ key: 'pace-back' })
  await settle()
  expect(await ui.find({ type: 'Text', text: /· Fix the login redirect/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Which status\? → 302 \(not reviewed\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /M hooks\/pace\.ts/ })).toBeDefined()
  expect(submitted.length).toBe(sent)
  await ui.press({ key: 'back-ask' })
  await settle()
  expect(submitted[submitted.length - 1]).toMatch(/^\[HCP look back\].*propose nothing new/)
  await ui.unmount()
})

test('the pace rules: unjudged is never beyond, finishing beats starting, items fade, and a saved layout slots new sections in place', () => {
  const t = { needed: 0.6, beyond: 0.7 }
  expect(scopeGate({}, t).branch).toBe('unsure')
  expect(scopeGate({ needed: [0.1], extra: [0.5], menu: [0] }, t).branch).toBe('unsure')
  expect(scopeGate({ needed: [0.9], extra: [0.9], menu: [0.9] }, t).branch).toBe('within')
  expect(scopeGate({ needed: [0.1], extra: [0.1], menu: [0.9] }, t).branch).toBe('beyond')

  const n = { unfinished: 0.6, unverified: 0.6, unreviewed: 3, fits: 0.7 }
  const input = { asked: ['a'], lastReply: 'done', waiting: [], parked: [{ id: 'p1', title: 'x' }], unreviewed: 0 }
  expect(nextGate(input, { unfinished: [0.9], unverified: [0.9], fits_0: [0.9] }, n).branch).toBe('finish')
  expect(nextGate(input, { unfinished: [0], unverified: [0.9], fits_0: [0.9] }, n).branch).toBe('look-back')
  expect(nextGate(input, { unfinished: [0], fits_0: [0.9] }, n).branch).toBe('parked')
  expect(nextGate(input, { unfinished: [0] }, n).branch).toBe('rest')
  expect(nextGate(input, {}, n).reason).toContain('Nobody could judge')

  const { list } = addParked([], { title: 'x', prompt: 'y', source: 'claude' }, 0)
  expect(splitFaded(list, FADE_MS).faded.length).toBe(1)
  expect(splitFaded(list, FADE_MS - 1).kept.length).toBe(1)
  expect(freshSessionUrl('terminal', '/a b', 'go')).toBe('claude-cli://open?cwd=%2Fa%20b&q=go')
  expect(freshSessionUrl('vscode', '/', 'x'.repeat(5001))).toBe(undefined)
  const asked = Array.from({ length: 30 }, (_, i) => `ask ${i}`).reduce<string[]>((l, a) => withAsked(l, a), [])
  expect([asked.length, asked[0], asked[9]]).toEqual([10, 'ask 0', 'ask 29'])

  const saved = { order: ['waiting', 'evidence', 'reply', 'decided', 'grants', 'outward', 'scheduled', 'you-sent', 'recent', 'steer', 'mode', 'auth'] }
  expect((withNewSections(saved) as { order: string[] }).order.slice(0, 7)).toEqual(['waiting', 'evidence', 'pace', 'look-back', 'parked', 'told', 'reply'])
})

// --- told once, and contact that reaches nobody -----------------------------------

const level = (command: string, me: string[] = []) => classifyCall('Bash', { command }, [], me).level

test('only what would really send counts: dry runs, words that look like mail, test addresses and this machine do not', () => {
  expect(level('gh pr create -R me/app --title x --body y')).toBe('notifies')
  expect(level('gh pr create -R me/app --title x --body y --dry-run')).toBe('local')
  expect(level('gh pr create --dry-run && gh issue comment 4 --body hi')).toBe('notifies')

  for (const safe of ['git log --author mail src', 'rg mail src', 'cd mail && ls', 'python mail send']) expect(level(safe)).toBe('local')
  for (const sends of ['mail -s hi bo@acme.org < f', 'echo hi | mail bo@acme.org', 'sudo -u www mail bo@acme.org', 'X=1 mail bo@acme.org', 'find . -exec mail bo@acme.org {} +', 'echo "$(mail bo@acme.org)" && (mail bo@acme.org)', '/usr/sbin/sendmail bo@acme.org']) {
    expect(level(sends)).toBe('notifies')
  }
  // The line that opens a heredoc goes on after it: this one does send.
  expect(level('cat <<EOF | mail bo@acme.org\nhello\nEOF')).toBe('notifies')

  expect(level('echo hi | mail someone@example.com')).toBe('local')
  expect(level('echo hi | mail "$TO" someone@example.com')).toBe('notifies')
  expect(level('echo hi | mail me@home.net', ['me@home.net'])).toBe('local')
  expect(level('echo hi | mail me@home.net bo@acme.org', ['me@home.net'])).toBe('notifies')

  const send = (input: Record<string, unknown>) => classifyCall('mcp__mail__send_email', input, [], ['me@home.net']).level
  expect(send({ to: 'me@home.net', body: 'draft for me' })).toBe('own')
  expect(send({ to: 'x@example.com', body: 'test' })).toBe('own')
  expect(send({ to: 'me@home.net', hidden_copy: 'bo@acme.org', body: 'x' })).toBe('notifies')
  expect(send({ to: 'bo@acme.org', body: 'x' })).toBe('notifies')

  expect(level('curl -X POST http://localhost:3000/api -d x')).toBe('local')
  expect(level('curl -X POST http://localhost:3000/api -d x && curl -X POST https://api.acme.org -d x')).toBe(undefined)
})

test('a GitHub call is read only when nothing about it is in doubt', () => {
  expect(readGhCall('git push -u origin x && gh pr create -R me/app --title t --body "for @bo, not \\`@types\\` or a@b.co" --reviewer cy,@me')).toEqual({
    noun: 'pr', verb: 'create', repo: 'me/app', named: ['cy', 'bo'], isShared: true,
  })
  expect(readGhCall('gh issue comment https://github.com/me/app/issues/7 --body hi')).toMatchObject({ repo: 'me/app', number: 7, named: [] })
  expect(readGhCall('cd "/w/my app" && gh issue close 9')).toMatchObject({ cd: '/w/my app', number: 9 })
  expect(readGhCall("gh pr create -R me/app --title t --body \"$(cat <<'EOF'\nCosts $5, run `x`, thanks @dee\nEOF\n)\"")).toMatchObject({ named: ['dee'] })
  expect(readGhCall("cat > b.md <<'EOF'\nhi @eve\nEOF\ngh issue create -R me/app --title t --body-file b.md")).toMatchObject({ named: ['eve'] })
  expect(readGhCall('gh issue create -R me/app --title t --body-file notes.md')).toMatchObject({ bodyFile: 'notes.md' })

  for (const doubtful of [
    'gh pr merge 3 -R me/app', // lands work: keeps its card
    'gh release create v1 -R me/app',
    'gh issue comment 3 -R me/app --body "$BODY"',
    'gh issue comment 3 -R me/app --body "$(cat notes)"',
    'gh issue comment $N -R me/app --body hi',
    'gh issue comment --body hi',
    'gh pr create -R "$REPO" --title t --body b',
    'gh pr create -Rother/app --title t --body b',
    'gh pr create -R me/app --title t --fill',
    'GH_TOKEN=x gh issue comment 3 -R me/app --body hi',
    'gh issue comment 3 -R me/app --body hi && gh issue comment 4 -R big/app --body hi',
    'gh issue comment 3 -R me/app --body hi; echo hi | mail bo@acme.org',
    'cat f | gh issue comment 3 -R me/app -F -',
    'gen > b.md && gh issue create -R me/app --title t -F b.md',
    'cd a && cd b && gh issue close 9',
  ]) expect([doubtful, readGhCall(doubtful)]).toEqual([doubtful, undefined])

  expect(repoOfRemotes('origin\tgit@github.com:me/app.git (fetch)\norigin\tgit@github.com:me/app.git (push)\n')).toBe('me/app')
  expect(repoOfRemotes('origin\thttps://github.com/me/app (fetch)\nupstream\thttps://github.com/big/app (fetch)\n')).toBe(undefined)
  expect(repoOfRemotes('origin\thttps://gitlab.com/me/app (fetch)\n')).toBe(undefined)
})

const logins = (...names: string[]) => ({ totalCount: names.length, nodes: names.map(login => ({ login })) })
/** GitHub's answer about a repo of `me`'s. */
const github = (over: Record<string, unknown> = {}) => ({
  data: { viewer: { login: 'me' }, repository: { isPrivate: true, isFork: false, owner: { login: 'me' }, watchers: logins(), collaborators: logins('me'), owners0: null, owners1: null, owners2: null, ...over } },
})

test('GitHub says who hears it: nobody on a repo of your own, the people there otherwise, and doubt changes nothing', () => {
  const create = readGhCall('gh pr create -R me/app --title t --body b')!
  const comment = readGhCall('gh issue comment 7 -R me/app --body b')!
  const at = (call: typeof create, answer: unknown) => whoHears(call, 'me/app', answer as never)

  expect(at(create, github())?.level).toBe('own')
  expect(at(create, github({ isPrivate: false }))?.level).toBe('shared')
  expect(at(create, github({ collaborators: logins('me', 'bo') }))?.level).toBe('shared') // can see it, isn't told
  expect(at(create, github({ collaborators: null }))?.level).toBe('shared')
  expect(at({ ...create, isShared: true }, github())?.level).toBe('shared')
  expect(at(create, github({ watchers: logins('me', 'bo') }))).toMatchObject({ level: 'notifies', why: 'GitHub tells bo' })
  expect(at(create, github({ watchers: { totalCount: 40, nodes: [{ login: 'me' }] } }))?.level).toBe('notifies')
  expect(at({ ...create, named: ['cy'] }, github())).toMatchObject({ level: 'notifies', why: 'GitHub tells cy' })
  expect(at(create, github({ collaborators: logins('me', 'bo'), owners1: { __typename: 'Blob' } }))?.level).toBe('notifies')

  expect(at(comment, github({ issueOrPullRequest: { participants: logins('me'), assignees: logins() } }))?.level).toBe('own')
  expect(at(comment, github({ issueOrPullRequest: { participants: logins('me', 'dee'), assignees: logins() } }))).toMatchObject({ level: 'notifies', why: 'GitHub tells dee' })
  expect(at(comment, { ...github({ issueOrPullRequest: null }), errors: [{ type: 'NOT_FOUND', path: ['repository', 'issueOrPullRequest'] }] })?.level).toBe('own')
  expect(at(create, { data: { viewer: { login: 'me' }, repository: null }, errors: [{ type: 'NOT_FOUND', path: ['repository'] }] })?.level).toBe('own')

  // Someone else's repo, a fork without -R, or an answer that isn't one: held as before.
  expect(at(create, github({ owner: { login: 'big' } }))).toBe(undefined)
  expect(at({ ...create, repo: undefined } as never, github({ isFork: true }))).toBe(undefined)
  expect(at(create, { data: { viewer: { login: 'me' }, repository: null }, errors: [{ type: 'FORBIDDEN', path: ['repository'] }] })).toBe(undefined)
  expect(at(create, {})).toBe(undefined)
})

test('a pull request on your own repo goes through with no card; one that tells someone is held and names them; no answer, held', async ($, on) => {
  engine(on, KEYED)
  const ran = tools(on)
  jev(on, {})
  const files = ledger(on)
  let answer: unknown = github()
  const asked: string[][] = []
  on('process.run', (_, e) => {
    if (e.argv[0] === 'gh') asked.push([...e.argv])

    return { value: { exitCode: 0, stdout: e.argv[0] === 'gh' ? JSON.stringify(answer) : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  const open = (repo: string) => $.tool.call({ tool: 'Bash', command: `gh pr create -R ${repo} --title t --body b` })

  expect((await open('me/app')).deny).toBe(undefined)
  expect(ran.length).toBe(1)
  expect(asked[0]).toContain('owner=me')
  expect(rowsOf(files).find(r => r.type === 'run')).toMatchObject({ branch: 'pass', level: 'own', heard: { was: 'notifies' } })

  answer = github({ watchers: logins('bo') })
  expect((await open('me/other')).deny).toMatch(/^\[hcp\] Held/)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /GitHub tells bo/ })).toBeDefined()
  await ui.unmount()
  answer = 'rate limited'
  expect((await open('me/third')).deny).toMatch(/^\[hcp\] Held/)
})

test('a yes on an ask card covers the call it was about, once, and nothing the card did not show', async ($, on) => {
  engine(on, KEYED)
  const ran = tools(on)
  ledger(on)
  const answers: Record<string, number> = { yes_0: 0.95, differs_0: 0.1 }
  jev(on, answers)
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  const id = idOf(
    await $.tool.call({
      tool: 'mcp__hcp__ask',
      title: 'Send this to Bo?',
      draft: 'To: bo@acme.org\n\nThe label is ready.',
      options: [{ value: 'send', label: 'Send it' }, { value: 'no', label: 'Hold' }],
      reach: 'notifies',
    } as never),
  )
  const mail = (to: string) => $.tool.call({ tool: 'mcp__mail__send_email', to, body: 'The label is ready.' } as never)
  expect((await mail('bo@acme.org')).deny).toMatch(/Held/) // nobody has answered yet

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: `${id}-opt-send` })
  await ui.press({ key: `${id}-send` })
  await ui.unmount()

  expect((await mail('cy@acme.org')).deny).toMatch(/Held/) // the card never showed this address
  answers.differs_0 = 0.9
  expect((await mail('bo@acme.org')).deny).toMatch(/Held/)
  answers.differs_0 = 0.1
  expect((await mail('bo@acme.org')).deny).toBe(undefined)
  expect(ran.length).toBe(1)
  expect((await mail('bo@acme.org')).deny).toMatch(/Held/) // a second message needs its own yes
})

test('a card parked, or set aside, is not a yes', async ($, on) => {
  engine(on, KEYED)
  tools(on)
  mock.session(on)
  ledger(on)
  jev(on, { yes_0: 0.95, differs_0: 0 })
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  const id = idOf(await $.tool.call({ tool: 'mcp__hcp__ask', title: 'Open the PR?', options: [{ value: 'y', label: 'Open it' }, { value: 'n', label: 'No' }], recommended: ['y'] } as never))
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: `${id}-park` })
  await settle()
  await ui.unmount()
  expect((await $.tool.call({ tool: 'Bash', command: 'gh pr create -R big/app --title t --body b' })).deny).toMatch(/Held/)
})

const TOLD = '/home/me/.claude/hcp/told.json'
const composes = (on: On) => on('prompt.compose', () => ({ sections: [] }) as never)
const protocolOf = async ($: { prompt: { compose: (e: never) => Promise<{ sections: { id: string; text: string }[] }> } }) =>
  (await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] } as never)).sections.find(s => s.id === 'hcp:protocol')?.text ?? ''

test('said twice, it is kept: the next session starts with it in the person\'s words, and Forget lets it go', async ($, on) => {
  engine(on, KEYED)
  composes(on)
  const session = mock.session(on)
  const files = ledger(on)
  const answers: Record<string, number> = { lasting: 0.9 }
  jev(on, answers)
  const say = async (text: string) => {
    await $.prompt.submit({ text, ...typed } as never)
    await settle()
  }
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  await say('we can ssh into the pi as admin')
  const once = JSON.parse(files.get(TOLD)!) as { told: { times: number }[] }
  expect(once.told.map(t => t.times)).toEqual([1])
  expect(await protocolOf($ as never)).not.toContain('ssh into the pi')

  // Again on another day.
  files.set(TOLD, JSON.stringify({ ...once, told: once.told.map(t => ({ ...t, lastAt: 0 })) }))
  Object.assign(answers, { same_0: 0.95, again_0: 0.95, best_1: 0.9 })
  await say('remember we can ssh in to the pi, user admin')
  expect((JSON.parse(files.get(TOLD)!) as { told: { times: number }[] }).told.map(t => t.times)).toEqual([2])
  // This session has just heard it; its system prompt stays as it was, so its cache holds.
  expect(await protocolOf($ as never)).not.toContain('ssh in')

  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  expect(await protocolOf($ as never)).toContain('- "remember we can ssh in to the pi, user admin" (said 2 times)')

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'told-toggle' })
  expect(await ui.find({ type: 'Text', text: /said 2 times/ })).toBeDefined()
  await ui.press({ key: 't1-forget' })
  await settle()
  expect(await ui.find({ key: 'told-toggle' })).toBe(undefined)
  await ui.unmount()
  expect((JSON.parse(files.get(TOLD)!) as { told: unknown[] }).told).toEqual([])
  expect(session.appended().map(r => JSON.stringify(r.message.content)).some(t => t.includes('No longer holds'))).toBe(true)
  expect(rowsOf(files).some(r => r.name === 'told_right' && r.value === 0)).toBe(true)
})

test('a script\'s prompts, credentials, long tasks and unjudged words teach nothing', async ($, on) => {
  engine(on, KEYED)
  const files = ledger(on)
  jev(on, { lasting: 0.9, same_0: 0.9, again_0: 0.9 })
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: false })
  await $.prompt.submit({ text: 'always use the staging database', ...typed } as never)
  await settle()
  expect(files.has(TOLD)).toBe(false)

  expect(isTellable('my password is hunter2 for the pi')).toBe(false)
  expect(isTellable('api_key: abc123 goes there')).toBe(false)
  expect(isTellable('yes please')).toBe(false)
  expect(isTellable('x '.repeat(200))).toBe(false)
  expect(isTellable('use the workspace tools for mail')).toBe(true)

  expect(toldGate(weigh({ known: [] }, {}), { same: 0.7, again: 0.7, lasting: 0.5 }).branch).toBe('skip')
})

test('what counts as said again: not a resend, not a hunch, and two projects make it hold everywhere', () => {
  const t = { same: 0.7, again: 0.7, lasting: 0.5 }
  const day = 86_400_000
  const hear = (list: HcpTold[], said: string, project: string, at: number, same = 0): HcpTold[] => {
    const input = { said, project, at, known: list }

    return withTold(list, input, toldGate(weigh(input, { lasting: [0.9], same_0: [same], again_0: [same] }), t))
  }
  let list = hear([], 'use pnpm here', 'a', 0)
  list = hear(list, 'use pnpm here!', 'a', 60_000, 0.9) // a minute later: the same moment
  expect([list[0]!.times, inForce(list, 'a').length]).toEqual([1, 0])
  list = hear(list, 'pnpm, not npm', 'a', day, 0.9)
  expect([list[0]!.times, inForce(list, 'a').length, inForce(list, 'b').length]).toEqual([2, 1, 0])
  list = hear(list, 'use pnpm', 'b', 2 * day, 0.9)
  expect(inForce(list, 'c').length).toBe(1)
  expect(hear(list, 'use bun', 'a', 3 * day, 0.6).length).toBe(2) // near isn't the same
  // Heard once and never again, it goes; what is in force stays.
  const later = hear(hear(list, 'use bun', 'a', 3 * day), 'x y z', 'a', 200 * day)
  expect(later.map(x => x.said[0])).toEqual(['use pnpm here!', 'x y z'])
})

test('"don\'t ask me this again" sends the answer and keeps it, but never for a choice that reaches others', async ($, on) => {
  composes(on)
  const submitted = engine(on, KEYED)
  const files = ledger(on)
  jev(on, {})
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  const ask = (more: Record<string, unknown>) =>
    $.tool.call({ tool: 'mcp__hcp__ask', title: 'Tabs or spaces?', options: [{ value: 't', label: 'Tabs' }, { value: 's', label: 'Spaces' }], recommended: ['t'], ...more } as never)

  const posted = await ask({ meanwhile: 'Using tabs; a formatter can switch it' })
  expect(String(posted.result)).toContain('Until then: Using tabs')
  const id = idOf(posted)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Until you answer: Using tabs/ })).toBeDefined()
  await ui.press({ key: `${id}-good` })
  await settle()
  expect(submitted[submitted.length - 1]).toMatch(/Tabs or spaces\? → Tabs\. This is a standing answer/)
  expect((JSON.parse(files.get(TOLD)!) as { told: { said: string[]; source: string }[] }).told).toMatchObject([{ said: ['Tabs or spaces? → Tabs'], source: 'standing' }])

  const risky = await ask({ reach: 'shared', meanwhile: 'Pushing it now' })
  expect(String(risky.result)).toContain("don't act on it before the answer")
  expect(String(risky.result)).not.toContain('Pushing it now')
  expect(await ui.find({ type: 'Text', text: /Until you answer, Claude waits/ })).toBeDefined()
  expect(await ui.find({ key: `${idOf(risky)}-good` })).toBe(undefined)
  await ui.unmount()

  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  expect(await protocolOf($ as never)).toContain('"Tabs or spaces? → Tabs" (their standing answer: act on it without asking)')
})

test('hcp reads back once through older redirects, so what was already said twice counts', async ($, on) => {
  engine(on, KEYED)
  const files = ledger(on)
  composes(on)
  jev(on, { lasting: 0.9, same_0: 0.9, again_0: 0.9 })
  on('fs.list', (_, e) => ({ value: [...files.keys()].filter(f => f.startsWith(`${e.path}/`)).map(f => ({ name: f.slice(e.path.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })) }))
  const row = (at: number, project: string, said: string) => JSON.stringify({ at, kind: 'mid-turn', project, doing: '', calls: [], said, source: 'live' })
  const day = Date.UTC(2026, 9, 1)
  files.set('/home/me/.claude/hcp/interrupts/2026-10-01.jsonl', `${row(day, 'app', 'use the workspace tools for mail')}\n${row(day + 86_400_000, 'site', 'the workspace tools can do mail')}\n`)
  await $.session.start({ cwd: '/work/other', surface: 'vscode', isInteractive: true })
  for (let i = 0; i < 40 && !/"readTo": \d{2,}/.test((files.get(TOLD) ?? '"readingAt"').replace(/[\s\S]*"readingAt"[\s\S]*/, '')); i++) await settle()
  const file = JSON.parse(files.get(TOLD)!) as { told: { times: number; projects: string[] }[]; readTo: number; readingAt?: number }
  expect(file.told.map(t => [t.times, t.projects])).toEqual([[2, ['app', 'site']]])
  expect([file.readTo, file.readingAt]).toEqual([day + 86_400_000, undefined])

  await $.session.start({ cwd: '/work/other', surface: 'vscode', isInteractive: true })
  await settle()
  expect((JSON.parse(files.get(TOLD)!) as { told: { times: number }[] }).told[0]!.times).toBe(2)
  expect(await protocolOf($ as never)).toContain('(said 2 times)')
})

test('parking an unmarked card tells the scope judge it missed one, and what the person parked never fades', async ($, on) => {
  engine(on, KEYED)
  mock.session(on)
  const files = ledger(on)
  jev(on, { needed: 0.9 })
  await $.session.start({ cwd: '/work/hcp', surface: 'vscode', isInteractive: true })
  await $.prompt.submit({ text: 'Fix the login redirect', ...typed } as never)
  const id = idOf(await $.tool.call(ASK as never))
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: `${id}-park` })
  await settle()
  await ui.unmount()
  expect(rowsOf(files).find(r => r.name === 'scope_right')).toMatchObject({ value: 0, label: 'parked-unmarked' })

  const mine = addParked([], { title: 'x', prompt: 'y', source: 'card' }, 0).list
  expect(splitFaded(mine, FADE_MS * 10).kept.length).toBe(1)
  // Claude noticing it again doesn't make it Claude's.
  expect(addParked(mine, { title: 'X', prompt: 'z', source: 'claude' }, 5).item.source).toBe('card')
})

test('the tenth that is always asked is drawn per session, not from the same few card numbers', () => {
  const at = (session: string, id: string) => evidenceOf({ session, id, kind: 'scope', outcome: 'pending' } as never, [], {}, { match: 0.7, explore: 0.1 }).explore
  const picked = Array.from({ length: 400 }, (_, i) => at(`s${i}`, 'c1')).filter(Boolean).length
  expect(picked).toBeGreaterThan(15)
  expect(picked).toBeLessThan(70)
})

test('Claude is told to ask freely, and what not to ask twice', async ($, on) => {
  engine(on)
  composes(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = await protocolOf($ as never)
  expect(text).toContain('Ask freely')
  expect(text).toContain('repetition, not questions')
  expect(text).toContain('never about questions on how to do what they asked')
  expect(text).toContain('never warn them about contact that reaches nobody')
})

const PREFER = {
  tool: 'mcp__hcp__ask',
  title: 'Where do unit tests live here?',
  kind: 'layout',
  options: [{ value: 'near', label: 'Next to the source' }, { value: 'dir', label: 'In tests/' }],
  recommended: ['near'],
}

/** Answers `PREFER` with "In tests/", from the pane. */
async function answerOnce($: { tool: { call: (e: never) => Promise<{ result?: unknown }> }; ui: { mount: (e: never) => Promise<{ press: (e: { key: string }) => Promise<unknown>; unmount: () => Promise<unknown> }> } }) {
  const id = idOf(await $.tool.call(PREFER as never))
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' } as never)
  await ui.press({ key: `${id}-opt-dir` })
  await ui.press({ key: `${id}-send` })
  await settle()
  await ui.unmount()
}

test('a card an earlier answer settles goes back to Claude with that answer; Ask me brings the question back for good', async ($, on) => {
  const submitted = engine(on, KEYED)
  const files = ledger(on)
  jev(on, { settles_0: 0.95, taste: 0.95 })
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  await answerOnce($ as never)

  const again = { ...PREFER, title: 'Where should the parser tests go?', tool_use_id: 'again-1' }
  const spared = await $.tool.call(again as never)
  expect(String(spared.result)).toMatch(/^Not asked again: the person already answered this .* "Where do unit tests live here\?" → In tests\/\. Go with that\. It is recorded as d1/)
  await settle()
  expect(rowsOf(files).filter(r => r.type === 'settled').map(r => r.branch)).toEqual(['settled'])

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Nothing waiting on you/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /you said so before: Where do unit tests live here/ })).toBeDefined()
  await ui.unmount()

  const row = await $.ui.mount({ plugin: 'hcp', component: 'ToolUse', requestId: 'again-1', surface: 'vscode', props: { tool_use_id: 'again-1', tool: 'mcp__hcp__ask', input: {}, isExpanded: false } } as never)
  expect(await row.find({ type: 'Text', text: /Not asked again: Where should the parser tests go\? → In tests\// })).toBeDefined()
  await row.press({ key: 'd1-ask-me' })
  await settle()
  await row.unmount()
  expect(submitted[submitted.length - 1]).toMatch(/^\[HCP d1\] I disagree with "Where should the parser tests go\?"/)
  expect(rowsOf(files).some(r => r.name === 'settled_right' && r.value === 0)).toBe(true)
  // That answer settles nothing from here on: the next one is asked.
  expect(idOf(await $.tool.call(again as never))).toMatch(/^c\d+$/)
})

test('doubt, a change since, a choice that reaches others, or no judge: the card is shown', async ($, on) => {
  engine(on, KEYED)
  ledger(on)
  const answers: Record<string, number> = { settles_0: 0.95, taste: 0.95 }
  let isUp = true
  on('http.fetch', (_, e) => {
    const asked = Object.keys((JSON.parse(e.init?.body ?? '{}') as { questions?: Record<string, unknown> }).questions ?? {})

    return { value: { status: isUp ? 200 : 500, ok: isUp, headers: {}, text: JSON.stringify({ answers: Object.fromEntries(asked.map(k => [k, { type: 'noul', noul: answers[k] ?? 0 }])) }) } }
  })
  on('model.complete', () => ({ value: { isAnswered: false as const, reason: 'empty-reply' as const, usage: {} as never } }))
  await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true })
  await answerOnce($ as never)
  const isAsked = async (more: Record<string, unknown> = {}) => /^c\d+$/.test(idOf(await $.tool.call({ ...PREFER, ...more } as never)))

  expect(await isAsked()).toBe(false)
  expect(await isAsked({ reach: 'shared' })).toBe(true)
  expect(await isAsked({ reversible: false })).toBe(true)
  expect(await isAsked({ changed: 'the tests/ folder is gone' })).toBe(true)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Asked again: the tests\/ folder is gone/ })).toBeDefined()
  await ui.unmount()

  answers.now = 0.6
  expect(await isAsked()).toBe(true)
  Object.assign(answers, { now: 0, taste: 0.7 })
  expect(await isAsked()).toBe(true)
  Object.assign(answers, { taste: 0.95, settles_0: 0.7 })
  expect(await isAsked()).toBe(true)
  answers.settles_0 = 0.95
  isUp = false
  expect(await isAsked()).toBe(true)
})

test('only answers that can stand are offered: this project, nothing final, nothing unanswered or disowned', () => {
  const d = (id: string, more: Partial<HcpDecision>) => ({ id, session: 's', source: 'ask', kind: 'layout', title: `Where do tests live ${id}?`, alternatives: ['a', 'b'], at: 1, repo: 'app', outcome: 'took', picked: 'a', ...more }) as HcpDecision
  const past = [
    d('c1', {}),
    d('c2', { repo: 'site' }),
    d('c3', { reach: 'shared' }),
    d('c4', { reversible: false }),
    d('c5', { outcome: 'pending', picked: undefined }),
    d('c6', { outcome: 'dismissed', picked: undefined }),
    d('c7', {}),
    d('d1', { source: 'decided', outcome: 'disagreed', picked: undefined, settled: { key: 's:c7' } }),
    d('d2', { source: 'decided', outcome: 'disagreed', picked: undefined, change: 'use c' }),
    d('c8', { outcome: 'no-pick', picked: undefined, note: 'neither, keep them out' }),
  ]
  expect(answersLike({ title: 'Where do tests live?', kind: 'layout' }, past, 'app').map(a => [a.key, a.answer]).sort()).toEqual([
    ['s:c1', 'a'],
    ['s:c8', 'neither, keep them out'],
    ['s:d2', 'use c'],
  ])
})

test('the wording Claude is told is the clear one, and it outlasts later typos', () => {
  const item: HcpTold = { id: 't1', said: ['ssh to 10.1.1.9 as admin', 'its 10.,1.1.9 remember'], projects: ['a'], times: 2, firstAt: 0, lastAt: 0, source: 'repeated' }
  expect(wordsOf(item)).toBe('its 10.,1.1.9 remember') // nobody judged yet: the latest
  const judged = withBest(item, { best_0: [0.9], best_1: [0.3], slip_1: [0.9] })
  expect(wordsOf(judged)).toBe('ssh to 10.1.1.9 as admin')
  let list = [judged]
  for (let i = 1; i <= 4; i++) list = withTold(list, { said: `teh pi again ${i}`, project: 'a', at: i * 86_400_000 }, { branch: 'again', reason: '', id: 't1' })
  expect([wordsOf(list[0]!), list[0]!.said.length, list[0]!.times]).toEqual(['ssh to 10.1.1.9 as admin', 4, 6])
})
