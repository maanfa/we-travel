import harbin from './harbin.json'
import jinan from './jinan.json'
import shanghai from './shanghai.json'
import shenzhen from './shenzhen.json'

export interface MetroLine {
  /** 展示名，例如「1号线」「磁浮线」 */
  name: string
  /** 别名与曾用名，例如 10 号线 → 坂田线 */
  aliases: string[]
  /** 官方线路色，取不到时为 null */
  color: string | null
  /** 按站序排列的站名（不带「站」后缀，本身带「站」的除外） */
  stations: string[]
  /** 站序是否确认完整 */
  incomplete?: boolean
  /** 该线的补充说明，例如「某站暂缓开通」「含某支线」 */
  note?: string
  /** 数据来源，便于以后核对 */
  sources?: string[]
}

export interface MetroCity {
  cityId: string
  city: string
  lineNetworkName: string
  updated: string
  /** 城市的其他叫法，便于按用户输入匹配，例如「深圳市」 */
  cityAliases?: string[]
  lines: MetroLine[]
  notes?: string
}

/**
 * 分城市记录，加城市只要多一个 json 再在这里注册一行。
 * 数据只用于本地展示（配色、站序、别名），不含地理坐标。
 */
export const METRO_CITIES: MetroCity[] = [shenzhen, shanghai, jinan, harbin] as unknown as MetroCity[]

/** 城市名归一：去掉「市」、去空格、转小写，便于「深圳市」「shenzhen」都能命中 */
function normalize(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/(市|地铁|轨道交通)$/g, '')
}

/** 按 cityId 直接取城市 */
export function metroCityById(cityId: string | undefined | null): MetroCity | null {
  if (!cityId) return null
  return METRO_CITIES.find((c) => c.cityId === cityId) || null
}

export function findMetroCity(input: string | undefined | null): MetroCity | null {
  if (!input) return null
  const key = normalize(input)
  for (const city of METRO_CITIES) {
    if (normalize(city.cityId) === key || normalize(city.city) === key) return city
    for (const alias of city.cityAliases || []) {
      if (normalize(alias) === key) return city
    }
  }
  return null
}

/** 线路名归一：去掉「线」「号线」与常见前缀，「10号线」「地铁10号线」「坂田线」都要能对上 */
function normalizeLine(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^地铁/, '')
    .replace(/^轨道交通/, '')
    .replace(/(号线|线)$/g, '')
    .replace(/\s+/g, '')
}

export function findMetroLine(city: MetroCity | null, lineName: string | undefined | null): MetroLine | null {
  if (!city || !lineName) return null
  const key = normalizeLine(lineName)
  if (!key) return null
  for (const line of city.lines) {
    if (normalizeLine(line.name) === key) return line
    for (const alias of line.aliases || []) {
      if (normalizeLine(alias) === key) return line
    }
  }
  return null
}

/** 取不到线路色时的兜底，按线路名散列，保证同一线路每次颜色一致 */
const FALLBACK_COLORS = ['#1d4ed8', '#0e7490', '#7e22ce', '#b45309', '#0f766e', '#be123c', '#4d7c0f', '#a16207']

export function metroLineColor(line: MetroLine | null, seed = ''): string {
  if (line?.color) return line.color
  const text = `${seed}${line?.name || ''}`
  let hash = 0
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) % 9973
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length]
}

/** 站名归一：去空白、去结尾「站」、去括号里的补充说明（如「转山西路（万象城）」） */
function normalizeStation(input: string): string {
  return input
    .trim()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .replace(/站$/, '')
}

/** 线路色上的可读文字色：比较黑白两种文字的对比度，取更高的那个 */
export function metroLineTextColor(hex: string | null | undefined): string {
  const value = (hex || '').replace('#', '')
  if (value.length !== 6) return '#ffffff'
  const rgb = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const bg = 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2])
  const ratioWith = (l: number) => (Math.max(bg, l) + 0.05) / (Math.min(bg, l) + 0.05)
  return ratioWith(1) >= ratioWith(0.014) ? '#ffffff' : '#111827'
}

/** 车站是否在这座城市的某条线路上；命中就返回线路、该站序号，以及这条线上共几站 */
export function locateStation(
  city: MetroCity | null,
  stationName: string,
): { line: MetroLine; index: number; total: number } | null {
  if (!city || !stationName) return null
  const key = normalizeStation(stationName)
  if (!key) return null
  for (const line of city.lines) {
    const index = line.stations.findIndex((station) => normalizeStation(station) === key)
    if (index >= 0) return { line, index, total: line.stations.length }
  }
  return null
}

/** 一条线上从 a 到 b 要坐几站（同线且都命中时才有值） */
export function stationSpan(city: MetroCity | null, a: string, b: string): number | null {
  const from = locateStation(city, a)
  const to = locateStation(city, b)
  if (!from || !to || from.line.name !== to.line.name) return null
  return Math.abs(to.index - from.index)
}
