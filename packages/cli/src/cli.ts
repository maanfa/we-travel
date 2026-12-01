import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { startServer } from './server.ts'
import {
  defaultDataDir,
  ensureDataDir,
  exportTrips,
  importArchive,
  resolveDataDir,
} from '@maanfa/wetravel-core'

// 版本：bundle 时由 esbuild define 注入；源码运行时回落到同包的 package.json
declare const __WETRAVEL_VERSION__: string | undefined

function packageVersion(): string {
  try {
    const raw = fsSync.readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    return String(JSON.parse(raw).version ?? '')
  } catch {
    return ''
  }
}

const VERSION = typeof __WETRAVEL_VERSION__ === 'string' ? __WETRAVEL_VERSION__ : packageVersion()

const HELP = `
  wetravel ${VERSION}

  用法:
    wetravel [选项]            启动本地 WebUI（也可写 wetravel serve）
    wetravel export [选项]     把行程打包成 ZIP
    wetravel import <zip>      从 ZIP 导入行程
    wetravel where             打印当前数据目录
    wetravel help              显示本帮助

  serve 选项:
    -d, --data <dir>   数据目录（默认 ${defaultDataDir()}）
    -p, --port <port>  端口（默认 7788）
        --host <host>  监听地址（默认 0.0.0.0，供局域网手机访问）

  export 选项:
    -d, --data <dir>   数据目录
    -o, --out <file>   输出文件（默认按日期命名，写进当前目录）
        --trip <id>    只导出某一趟行程

  import 选项:
    -d, --data <dir>   数据目录
`

function localAddresses(port: number): string[] {
  const found: string[] = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) found.push(`http://${net.address}:${port}`)
    }
  }
  return found
}

async function serveCommand(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      data: { type: 'string', short: 'd' },
      port: { type: 'string', short: 'p' },
      host: { type: 'string' },
    },
  })

  const dataDir = resolveDataDir(values.data)
  const port = Number(values.port ?? process.env.WETRAVEL_PORT ?? 7788)
  const host = values.host ?? '0.0.0.0'

  await ensureDataDir(dataDir)
  const info = await startServer({ dataDir, port, host })

  console.log(`\n  wetravel 已启动\n`)
  console.log(`  数据目录  ${dataDir}`)
  console.log(`  本机      http://127.0.0.1:${info.port}`)
  const lan = localAddresses(info.port)
  for (const url of lan) console.log(`  局域网    ${url}`)
  if (process.platform === 'win32' && lan.length) {
    console.log(`\n  手机同网但连不上时，可检查 Windows 防火墙是否阻止了 TCP ${info.port} 入站。`)
    console.log(`  若当前是可信的专用网络，请用管理员 PowerShell 运行（只需一次）：\n`)
    console.log(
      `    New-NetFirewallRule -DisplayName "WeTravel ${info.port} 局域网" -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${info.port} -RemoteAddress LocalSubnet -Profile Private`,
    )
  }
  console.log(`\n  按 Ctrl+C 停止\n`)
}

async function exportCommand(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      data: { type: 'string', short: 'd' },
      out: { type: 'string', short: 'o' },
      trip: { type: 'string' },
    },
  })

  const dataDir = resolveDataDir(values.data)
  await ensureDataDir(dataDir)

  const result = await exportTrips(dataDir, {
    tripIds: values.trip ? [values.trip] : undefined,
  })
  const target = path.resolve(values.out ?? result.filename)
  await fs.writeFile(target, result.buffer)
  console.log(`已导出 ${result.tripCount} 趟行程 → ${target}`)
}

async function importCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { data: { type: 'string', short: 'd' } },
  })

  const file = positionals[0]
  if (!file) {
    console.error('请给出要导入的 ZIP 文件路径')
    process.exitCode = 1
    return
  }

  const dataDir = resolveDataDir(values.data)
  await ensureDataDir(dataDir)

  const buffer = await fs.readFile(path.resolve(file))
  const result = await importArchive(dataDir, buffer)
  for (const trip of result.trips) {
    console.log(`  ${trip.copy ? '副本' : '导入'}  ${trip.title}  (${trip.id})`)
  }
  console.log(`共 ${result.trips.length} 趟行程、${result.itemCount} 条日程`)
}

export async function main(argv: string[]): Promise<void> {
  const [first, ...rest] = argv
  if (first === undefined || (first.startsWith('-') && !['--help', '-h'].includes(first))) {
    await serveCommand(argv)
    return
  }
  const command = first

  if (['help', '--help', '-h'].includes(command)) {
    console.log(HELP)
    return
  }

  if (command === 'where') {
    console.log(resolveDataDir())
    return
  }

  if (command === 'export') {
    await exportCommand(rest)
    return
  }

  if (command === 'import') {
    await importCommand(rest)
    return
  }

  if (command !== 'serve') {
    console.error(`未知命令: ${command}`)
    console.log(HELP)
    process.exitCode = 1
    return
  }

  await serveCommand(rest)
}
