// A stand-in host for `npm run dev`: draws the three cards and prints what each press sends.
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'

const SAMPLES = {
  ask: {
    title: 'Which environment should the backfill run in?',
    detail: 'It rewrites 40 days of rows. The job takes about 20 minutes either way.',
    options: [
      { value: 'staging', label: 'Staging first', hint: 'Safe to rerun; production waits until you have looked' },
      { value: 'prod', label: 'Straight to production', hint: 'Rewrites live rows' },
      { value: 'wait', label: 'Not yet' },
    ],
    recommended: ['staging'],
    links: [{ href: 'https://example.com/pr/412', label: 'PR #412', why: 'the job and its dry run' }],
  },
  blind: {
    title: 'Send this to the team?',
    draft: '**Backfill is done**\n\n- 40 days rewritten\n- No rows lost, see [the run](https://example.com/run)\n\nTell me if a chart looks off. <img src=x onerror=alert(1)>',
    options: [{ value: 'send', label: 'Send it' }, { value: 'hold', label: 'Hold it' }],
    recommended: ['send'],
    reach: 'notifies',
  },
  share: { title: 'Status update', audience: 'the #data channel', text: '## Backfill\n\nRan **clean** overnight.\n\n1. Rows match\n2. Alerts are back on' },
  handoff: { title: 'Sign in to the warehouse', detail: 'The export needs fresh credentials.', fix: 'gcloud auth login --update-adc' },
}

const dark = new URLSearchParams(location.search).has('dark')
const log = document.getElementById('log')!
const html = await (await fetch('/card.html')).text()
for (const [name, args] of Object.entries(SAMPLES)) {
  const frame = document.createElement('iframe')
  frame.id = name
  frame.title = name
  // As a host does: scripts, and no access to the page around it.
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('allow', 'clipboard-write')
  document.getElementById('cards')!.append(frame)
  const bridge = new AppBridge(null, { name: 'preview', version: '0' }, { openLinks: {}, message: { text: {} }, updateModelContext: { text: {} } }, { hostContext: { theme: dark ? 'dark' : 'light' } })
  const print = (kind: string, value: unknown) => log.append(`${name} ${kind}: ${JSON.stringify(value)}\n`)
  bridge.oninitialized = () => void bridge.sendToolInput({ arguments: args })
  bridge.onsizechange = ({ height }) => void (height && (frame.style.height = `${height}px`))
  bridge.onmessage = async ({ content }) => (print('message', content), {})
  bridge.onupdatemodelcontext = async ({ content }) => (print('context', content), {})
  bridge.onopenlink = async ({ url }) => (print('link', url), {})
  await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!))
  frame.srcdoc = html
}
