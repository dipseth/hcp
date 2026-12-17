// npm run dev: the MCP endpoint at /mcp and a preview of the cards at /.
import { build } from 'esbuild'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'

import * as mcp from './dist/mcp.mjs'

const here = new URL('.', import.meta.url).pathname
const preview = (await build({ entryPoints: [`${here}view/preview.ts`], bundle: true, format: 'esm', target: 'es2022', write: false })).outputFiles[0].text
const read = await mcp.POST(
  new Request('http://localhost/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'ui://hcp/card.html' } }),
  }),
)
const body = await read.text()
const card = JSON.parse(body.startsWith('{') ? body : body.split('\n').find(l => l.startsWith('data: ')).slice(6)).result.contents[0].text
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>hcp card preview</title>
<style>body{margin:12px;font:13px system-ui}:root{color-scheme:light dark}iframe{border:0;width:100%;max-width:680px;display:block;margin:0 0 20px;height:60px}pre{white-space:pre-wrap}</style>
<script>if(new URLSearchParams(location.search).has('dark'))document.documentElement.style.cssText='color-scheme:dark;background:#1f1e1d'</script>
<div id="cards"></div><pre id="log"></pre><script type="module" src="/preview.js"></script>`

const port = Number(process.env.PORT ?? 3456)
createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`)
  const send = (type, text) => res.writeHead(200, { 'content-type': type }).end(text)
  if (url.pathname === '/') return send('text/html', page)
  if (url.pathname === '/preview.js') return send('text/javascript', preview)
  if (url.pathname === '/card.html') return send('text/html', card)
  if (url.pathname !== '/mcp') return res.writeHead(404).end()
  const handle = mcp[req.method]
  if (!handle) return res.writeHead(405).end()
  const out = await handle(new Request(url, { method: req.method, headers: req.headers, ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) }))
  res.writeHead(out.status, Object.fromEntries(out.headers))
  if (out.body) Readable.fromWeb(out.body).pipe(res)
  else res.end()
}).listen(port, '127.0.0.1', () => console.log(`cards: http://localhost:${port}/  ·  MCP: http://localhost:${port}/mcp`))
