// The server over HTTP, as a client without MCP Apps and one with it see it.
import assert from 'node:assert/strict'

import { POST, GET } from './dist/mcp.mjs'

let id = 0
async function rpc(method, params = {}) {
  const res = await POST(
    new Request('https://hcp.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    }),
  )
  const body = await res.text()
  const json = JSON.parse(body.startsWith('{') ? body : body.split('\n').find(l => l.startsWith('data: ')).slice(6))

  return json.result ?? { error: json.error }
}

const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
assert.equal(init.serverInfo.name, 'hcp')
assert.match(init.instructions, /Use them instead of prose/)

const { tools } = await rpc('tools/list')
assert.deepEqual(tools.map(t => t.name), ['ask', 'share', 'handoff'])
for (const t of tools) {
  assert.equal(t._meta.ui.resourceUri, 'ui://hcp/card.html')
  assert.equal(t.annotations.readOnlyHint, true)
  assert.ok(t.inputSchema.required.includes('title'))
}

const { contents } = await rpc('resources/read', { uri: 'ui://hcp/card.html' })
assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app')
assert.doesNotMatch(contents[0].text, /<script[^>]+src=|<link/)

const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]
const asked = await rpc('tools/call', { name: 'ask', arguments: { title: 'Which?', options } })
assert.match(asked.content[0].text, /The card is on the person's screen/)
const short = await rpc('tools/call', { name: 'ask', arguments: { title: 'Which?', options: options.slice(1) } })
assert.ok(short.isError || short.error, 'one option is refused')

assert.equal((await GET(new Request('https://hcp.test/mcp'))).status, 405)
console.log('server: ok')
