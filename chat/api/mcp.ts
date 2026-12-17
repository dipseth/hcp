import { createMcpHandler } from '@modelcontextprotocol/server'

import { createServer } from '../src/server.js'

const handler = createMcpHandler(() => createServer(), { legacy: 'stateless', maxRequestBodySize: 262_144 })
const serve = (req: Request) => handler.fetch(req)

export { serve as GET, serve as POST, serve as DELETE }
