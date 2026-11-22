#!/usr/bin/env node
// 生成一份离线的「线路色卡」HTML，方便肉眼检查颜色与站序；不参与应用构建
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '..', 'apps', 'web', 'src', 'data', 'metro')
const out = join(here, '..', '.tmp', 'metro-preview.html')
const cities = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))

/** 与黑色/白色分别算对比度，取更高的那个 */
function textOn(hex) {
  const v = (hex || '').replace('#', '')
  if (v.length !== 6) return '#ffffff'
  const rgb = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255)
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const bg = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
  const with_ = (l) => (Math.max(bg, l) + 0.05) / (Math.min(bg, l) + 0.05)
  return with_(1) >= with_(0.014) ? '#ffffff' : '#111827'
}

const chip = (line) => {
  const color = line.color || '#9ca3af'
  return `<span class="pill" style="background:${color};color:${textOn(color)}">${line.name}</span>`
}

const card = (line) => `
  <article class="line">
    <header>
      ${chip(line)}
      ${(line.aliases || []).map((a) => `<span class="alias">${a}</span>`).join('')}
      <span class="count">${line.stations.length} 站${line.incomplete ? ' · 站序待补' : ''}</span>
      <code>${line.color || '—'}</code>
    </header>
    <p class="stations">${line.stations.join(' · ')}</p>
  </article>`

const city = (c) => `
  <section>
    <h2>${c.city}<small>${c.lineNetworkName} · 更新 ${c.updated} · ${c.lines.length} 条线</small></h2>
    ${c.lines.map(card).join('')}
    ${c.notes ? `<p class="notes">${c.notes}</p>` : ''}
  </section>`

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>轨道交通线路色卡</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; padding: 32px 40px 60px; background: #fafafa; color: #111827;
         font-family: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif; }
  h1 { font-size: 22px; margin: 0 0 4px; letter-spacing: -0.01em; }
  .lede { margin: 0 0 28px; color: #6b7280; font-size: 13px; }
  section { margin-bottom: 34px; }
  h2 { font-size: 16px; margin: 0 0 12px; padding-bottom: 8px; border-bottom: 1px solid #e5e7eb; }
  h2 small { font-weight: 400; color: #4b5563; font-size: 12px; margin-left: 10px; }
  .line { background: #fff; border: 1px solid #ececec; border-radius: 10px; padding: 12px 16px; margin-bottom: 8px; }
  .line header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pill { color: #fff; font-size: 12px; font-weight: 500; padding: 2px 9px; border-radius: 999px; }
  .alias { font-size: 11.5px; color: #6b7280; border: 1px solid #e5e7eb; border-radius: 999px; padding: 1px 8px; }
  .count { margin-left: auto; font-size: 12px; color: #6b7280; }
  code { font-size: 11px; color: #4b5563; }
  .stations { margin: 8px 0 0; font-size: 12.5px; line-height: 1.9; color: #374151; }
    .notes { font-size: 12px; line-height: 1.6; color: #92400e; background: #fffbeb; border: 1px solid #fde68a;
           border-radius: 8px; padding: 8px 12px; }
</style></head>
<body>
  <h1>轨道交通线路色卡</h1>
  <p class="lede">只用于核对颜色、别名与站序；数据在 apps/web/src/data/metro/*.json</p>
  ${cities.map(city).join('')}
</body></html>`

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, html)
console.log(out)
