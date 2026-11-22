#!/usr/bin/env node
// 校验 apps/web/src/data/metro/*.json：字段齐全、颜色格式、站名不重复、线路别名不撞车
import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '..', 'apps', 'web', 'src', 'data', 'metro')
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()

if (!files.length) {
  console.error('没有找到城市数据文件')
  process.exit(1)
}

let problems = 0
const fail = (msg) => {
  problems += 1
  console.error(`  ✗ ${msg}`)
}

const norm = (s) =>
  s
    .trim()
    .toLowerCase()
    .replace(/(号线|线)$/g, '')
    .replace(/\s+/g, '')

console.log(`校验 ${files.length} 个城市`)
for (const file of files) {
  const data = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  const label = file.replace('.json', '')
  const lines = data.lines || []
  const stationTotal = lines.reduce((sum, l) => sum + (l.stations?.length || 0), 0)
  console.log(`\n${label}  ${data.city}  线路 ${lines.length} 条 / 站点条目 ${stationTotal}`)

  for (const field of ['cityId', 'city', 'lineNetworkName', 'updated']) {
    if (!data[field]) fail(`${label}: 缺字段 ${field}`)
  }
  if (!lines.length) fail(`${label}: 没有任何线路`)

  const seenNames = new Map()
  const seenAliases = new Map()
  for (const line of lines) {
    if (!line.name) {
      fail(`${label}: 有线路没有 name`)
      continue
    }
    if (!Array.isArray(line.stations) || line.stations.length < 2) {
      fail(`${label} ${line.name}: 站点太少（${line.stations?.length ?? 0}）`)
    }
    if (line.color && !/^#[0-9A-Fa-f]{6}$/.test(line.color)) {
      fail(`${label} ${line.name}: 颜色格式不对 ${line.color}`)
    }
    if (!line.color && !line.incomplete) {
      console.warn(`  · ${label} ${line.name}: 没有颜色（会走兜底色）`)
    }
    const key = norm(line.name)
    if (seenNames.has(key)) fail(`${label}: 线路名重复 ${line.name}`)
    seenNames.set(key, line.name)
    for (const alias of line.aliases || []) {
      const akey = norm(alias)
      if (seenAliases.has(akey))
        fail(`${label}: 别名冲突 ${alias}（${seenAliases.get(akey)} / ${line.name}）`)
      seenAliases.set(akey, line.name)
      if (seenNames.has(akey)) fail(`${label}: 别名与线路名重复 ${alias}`)
    }
    const stations = line.stations || []
    const dup = stations.filter((s, i) => stations.indexOf(s) !== i)
    if (dup.length) fail(`${label} ${line.name}: 站名重复 ${[...new Set(dup)].join('、')}`)
    const bad = stations.filter((s) =>
      !s || s !== s.trim() || s.endsWith('站') === false ? !s : false,
    )
    if (bad.length) fail(`${label} ${line.name}: 空站名`)
  }
}

if (problems) {
  console.error(`\n${problems} 个问题`)
  process.exit(1)
}
console.log('\n全部通过')
