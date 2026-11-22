import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// esbuild 是 workspace 的间接依赖，没被提升到顶层，用 require.resolve 按 Node 的解析规则找
const require = createRequire(import.meta.url)
const { build } = require('esbuild')

const root = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(await readFile(`${root}package.json`, 'utf8'))

await build({
  entryPoints: [`${root}src/cli.ts`],
  outfile: `${root}bundle/wetravel.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  define: { __WETRAVEL_VERSION__: JSON.stringify(pkg.version) },
  logLevel: 'info',
})
