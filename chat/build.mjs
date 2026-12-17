// Bundles the card into one self-contained page (an MCP App's frame loads
// nothing from outside) and writes it as a module the server imports. The
// output is committed, so a deploy runs no build.
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

const here = new URL('.', import.meta.url).pathname
const { outputFiles } = await build({
  entryPoints: [`${here}view/card.ts`],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  write: false,
})
const css = await readFile(`${here}view/card.css`, 'utf8')
const js = outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>hcp card</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`
await writeFile(`${here}src/view.generated.ts`, `// Built by build.mjs from view/. Don't edit.\nexport const CARD_HTML: string = ${JSON.stringify(html)}\n`)
for (const [entry, out] of [
  ['api/mcp.ts', 'dist/mcp.mjs'],
  ['src/stdio.ts', 'dist/stdio.mjs'],
])
  await build({ entryPoints: [`${here}${entry}`], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: `${here}${out}`, banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } })
console.log(`card page: ${(html.length / 1024).toFixed(0)} KB`)
