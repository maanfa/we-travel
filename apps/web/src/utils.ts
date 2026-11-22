const MONTHS = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
]
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function parseDate(value?: string): Date | null {
  if (!value) return null
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

export function formatDate(value?: string): string {
  const date = parseDate(value)
  return date ? `${MONTHS[date.getMonth()]}${date.getDate()}日` : ''
}

export function formatDateWithYear(value?: string): string {
  const date = parseDate(value)
  return date ? `${date.getFullYear()}年${MONTHS[date.getMonth()]}${date.getDate()}日` : ''
}

export function weekday(value?: string): string {
  const date = parseDate(value)
  return date ? WEEKDAYS[date.getDay()] : ''
}

export function formatRange(start?: string, end?: string): string {
  const from = parseDate(start)
  const to = parseDate(end)
  if (!from && !to) return '未定日期'
  if (from && !to) return `${formatDateWithYear(start)}`
  if (!from && to) return `${formatDateWithYear(end)}`
  if (!from || !to) return ''
  if (from.getTime() === to.getTime()) return formatDateWithYear(start)
  if (from.getFullYear() === to.getFullYear()) {
    return `${from.getFullYear()}年${formatDate(start)} – ${formatDate(end)}`
  }
  return `${formatDateWithYear(start)} – ${formatDateWithYear(end)}`
}

export function dayCount(start?: string, end?: string): number {
  const from = parseDate(start)
  const to = parseDate(end)
  if (!from || !to) return 0
  const diff = Math.round((to.getTime() - from.getTime()) / 86400000)
  return diff >= 0 ? diff + 1 : 0
}

/** 住几晚：退房日期 - 入住日期 */
export function nightCount(from?: string, to?: string): number {
  if (!from || !to) return 0
  const a = new Date(`${from}T00:00:00`)
  const b = new Date(`${to}T00:00:00`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0
  const nights = Math.round((b.getTime() - a.getTime()) / 86_400_000)
  return nights > 0 ? nights : 0
}

export type TripStatus = 'upcoming' | 'ongoing' | 'past' | 'undated'

export function tripStatus(start?: string, end?: string): TripStatus {
  const from = parseDate(start)
  const to = parseDate(end) ?? from
  if (!from) return 'undated'
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (from.getTime() > today.getTime()) return 'upcoming'
  if (to && to.getTime() >= today.getTime()) return 'ongoing'
  return 'past'
}

export const STATUS_LABEL: Record<TripStatus, string> = {
  upcoming: '未出发',
  ongoing: '进行中',
  past: '已结束',
  undated: '未定日期',
}

export function formatTimeRange(start?: string, end?: string): string {
  if (start && end) return `${start} – ${end}`
  return start || end || ''
}

/** 把地点名压成可比较的形态：去空白、全角转半角、去掉「市/省/特别行政区」。 */
export function normalizePlaceName(value?: string): string {
  if (!value) return ''
  return value
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
    .replace(/(市|省|特别行政区|自治区)$/u, '')
    .toLowerCase()
}

/** 两个地名是不是同一个地方（按城市级比较：「深圳市」=「深圳」）。 */
export function samePlace(a?: string, b?: string): boolean {
  const left = normalizePlaceName(a)
  const right = normalizePlaceName(b)
  return Boolean(left) && left === right
}

/** 两个 HH:mm 之间的分钟数，跨天按第二天算 */
export function minutesBetween(start: string, end: string): number {
  if (!start || !end) return 0
  const [h1, m1] = start.split(':').map(Number)
  const [h2, m2] = end.split(':').map(Number)
  if ([h1, m1, h2, m2].some((n) => Number.isNaN(n))) return 0
  const diff = h2 * 60 + m2 - (h1 * 60 + m1)
  return diff >= 0 ? diff : diff + 24 * 60
}

/** 「2 小时 25 分」这类时长文案 */
export function formatDuration(start?: string, end?: string): string {
  const total = minutesBetween(start ?? '', end ?? '')
  if (total <= 0) return ''
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? `${h} 小时${m ? ` ${m} 分` : ''}` : `${m} 分钟`
}

/** 上传前把图片缩到最长边 max，统一转 JPEG 0.82 */
export async function shrinkImage(file: File, max = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')
  if (!context) return file
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((value) => resolve(value), 'image/jpeg', 0.82),
  )
  return blob ?? file
}

/** 从剪贴板事件里取第一张图片 */
export function imageFromClipboard(event: ClipboardEvent): File | null {
  const items = event.clipboardData?.items
  if (!items) return null
  for (let i = 0; i < items.length; i += 1) {
    const entry = items[i]
    if (entry.kind !== 'file' || !entry.type.startsWith('image/')) continue
    const file = entry.getAsFile()
    if (file) return file
  }
  return null
}
