// 打发布包：web 静态资源 + 单文件 CLI bundle，产出零依赖的 npm tarball。
// 用法：node scripts/release.mjs
import { cp, mkdir, rm, rename, writeFile, readFile, readdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = path.join(root, 'dist')

const run = (cmd, args, cwd = root) =>
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' })

console.log('1/4 构建 web')
run('pnpm', ['--filter', '@maanfa/wetravel-web', 'build'])
console.log('2/4 构建 core/cli')
run('pnpm', ['build:core'])
run('pnpm', ['build:cli'])
console.log('3/4 打包 CLI bundle')
run('node', ['packages/cli/scripts/bundle.mjs'])

console.log('4/4 组装发布目录')
const pkgDir = path.join(out, 'package')
await rm(pkgDir, { recursive: true, force: true })
await mkdir(path.join(pkgDir, 'bin'), { recursive: true })
await mkdir(path.join(pkgDir, 'bundle'), { recursive: true })
await cp(path.join(root, 'packages/cli/dist/web'), path.join(pkgDir, 'dist', 'web'), {
  recursive: true,
})
await cp(
  path.join(root, 'packages/cli/bundle/wetravel.mjs'),
  path.join(pkgDir, 'bundle', 'wetravel.mjs'),
)

await writeFile(
  path.join(pkgDir, 'bin', 'wetravel.js'),
  `#!/usr/bin/env node
import { main } from '../bundle/wetravel.mjs'

main(process.argv.slice(2)).catch((error) => {
  console.error(\`\\n  wetravel: \${error instanceof Error ? error.message : String(error)}\\n\`)
  process.exitCode = 1
})
`,
  'utf8',
)

const cliPkg = JSON.parse(await readFile(path.join(root, 'packages/cli/package.json'), 'utf8'))
// 内部包名是 @maanfa/wetravel-cli，对外发布仍用产品名 @maanfa/wetravel
const PUBLISH_NAME = '@maanfa/wetravel'
const publishPkg = {
  name: PUBLISH_NAME,
  version: cliPkg.version,
  type: 'module',
  description: cliPkg.description,
  // npm 会丢弃写成 "./bin/x.js" 的 bin 值，必须不带前导 ./
  bin: { wetravel: 'bin/wetravel.js' },
  main: './bundle/wetravel.mjs',
  exports: { '.': './bundle/wetravel.mjs' },
  files: ['bin', 'bundle', 'dist/web'],
  engines: cliPkg.engines,
  license: cliPkg.license ?? 'MIT',
  // scope 包默认私有，必须显式声明公开
  publishConfig: { access: 'public' },
  // 发布包把依赖全部打进 bundle，安装时不需要再拉任何包
  dependencies: {},
}
await writeFile(
  path.join(pkgDir, 'package.json'),
  JSON.stringify(publishPkg, null, 2) + '\n',
  'utf8',
)
// npm 只自动收录包目录里的 README/LICENSE，从仓库根带过去，npmjs 页面才有说明
for (const extra of ['README.md', 'LICENSE', 'LICENSE.md']) {
  try {
    await cp(path.join(root, extra), path.join(pkgDir, extra))
  } catch {
    // 没有就跳过
  }
}

const tgz = execFileSync('npm', ['pack', '--silent'], {
  cwd: pkgDir,
  encoding: 'utf8',
  shell: process.platform === 'win32',
})
  .trim()
  .split('\n')
  .pop()
const packed = path.join(pkgDir, tgz)
const finalTgz = path.join(out, tgz)
await rename(packed, finalTgz)
console.log(`\n发布包：${finalTgz}`)
const entries = await readdir(pkgDir)
console.log(`内容：${entries.join(', ')}`)
