// The same cards for Claude Desktop on this machine, with nothing hosted.
import { serveStdio } from '@modelcontextprotocol/server/stdio'

import { createServer } from './server.js'

void serveStdio(() => createServer())
