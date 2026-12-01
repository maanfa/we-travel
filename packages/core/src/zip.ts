import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate'
import { SCHEMA_VERSION } from './store.ts'
import type { ImportResult, Place, Trip, TripItem } from './types.ts'

const tripsRoot = (dir: string): string => path.join(dir, 'trips')
const tripDir = (dir: string, id: string): string => path.join(tripsRoot(dir), id)

const ID_RE = /^[A-Za-z0-9_-]+$/
const ENTRY_RE = /^trips\/([A-Za-z0-9_-]+)\/(trip|items)\.json$/
const ATTACHMENT_RE = /^trips\/([A-Za-z0-9_-]+)\/attachments\/([A-Za-z0-9][A-Za-z0-9._-]*)$/
const ATTACHMENT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const MAX_ATTACHMENTS = 200

export const MANIFEST_NAME = 'wetravel-export.json'

const pad = (value: number): string => String(value).padStart(2, '0')

function stamp(date: Date = new Date()): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

function slug(title: unknown): string {
  return String(title ?? '')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}

/** 读一趟行程的附件（照片）。目录不存在时返回空。 */
async function readAttachments(dir: string): Promise<[string, Uint8Array][]> {
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch (error) {
    if (isEnoent(error)) return []
    throw error
  }
  const out: [string, Uint8Array][] = []
  for (const name of names.slice(0, MAX_ATTACHMENTS)) {
    if (!ATTACHMENT_NAME_RE.test(name)) continue
    try {
      out.push([name, await fs.readFile(path.join(dir, name))])
    } catch (error) {
      if (isEnoent(error)) continue
      throw error
    }
  }
  return out
}

async function readJson<T>(file: string, fallback: T | null = null): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T
  } catch (error) {
    if (isEnoent(error)) return fallback
    throw error
  }
}

async function listTripIds(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(tripsRoot(dir), { withFileTypes: true })
    return entries
      .filter((entry) => entry.isDirectory() && ID_RE.test(entry.name))
      .map((entry) => entry.name)
  } catch (error) {
    if (isEnoent(error)) return []
    throw error
  }
}

export interface ExportOptions {
  tripIds?: string[]
}

/**
 * 把若干行程打包成 ZIP。结构与数据目录一致，便于人工解压核对。
 */
export async function exportTrips(
  dir: string,
  options: ExportOptions = {},
): Promise<{ filename: string; buffer: Buffer; tripCount: number }> {
  const wanted =
    Array.isArray(options.tripIds) && options.tripIds.length
      ? options.tripIds.filter((id) => ID_RE.test(String(id)))
      : await listTripIds(dir)

  if (!wanted.length) throw new Error('没有可导出的行程')

  const files: Record<string, Uint8Array> = {}
  const manifest = {
    app: 'wetravel',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    trips: [] as { id: string; title: string }[],
  }

  for (const id of wanted) {
    const base = tripDir(dir, id)
    const trip = await readJson<Trip>(path.join(base, 'trip.json'))
    if (!trip) continue
    const itemsDoc = await readJson(path.join(base, 'items.json'), {
      schemaVersion: SCHEMA_VERSION,
      items: [],
    })
    files[`trips/${id}/trip.json`] = strToU8(JSON.stringify(trip, null, 2) + '\n')
    files[`trips/${id}/items.json`] = strToU8(JSON.stringify(itemsDoc, null, 2) + '\n')
    for (const [name, bytes] of await readAttachments(path.join(base, 'attachments'))) {
      files[`trips/${id}/attachments/${name}`] = bytes
    }
    manifest.trips.push({ id, title: trip.title ?? '' })
  }

  if (!manifest.trips.length) throw new Error('没有可导出的行程')

  files[MANIFEST_NAME] = strToU8(JSON.stringify(manifest, null, 2) + '\n')

  const name =
    manifest.trips.length === 1
      ? `wetravel-${slug(manifest.trips[0].title) || 'trip'}-${stamp()}.zip`
      : `wetravel-all-${stamp()}.zip`

  return {
    filename: name,
    buffer: Buffer.from(zipSync(files, { level: 6, mtime: new Date() })),
    tripCount: manifest.trips.length,
  }
}

const stablePlaceId = (name: string): string =>
  `place_${crypto.createHash('sha1').update(name).digest('hex').slice(0, 10)}`

function normalizePlaces(value: unknown): Place[] {
  if (!Array.isArray(value)) return []
  const out: Place[] = []
  const seen = new Set<string>()
  for (const raw of value as { id?: unknown; name?: unknown }[]) {
    const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : ''
    if (!name || seen.has(name)) continue
    seen.add(name)
    const id = ID_RE.test(String(raw?.id ?? '')) ? String(raw.id) : stablePlaceId(name)
    out.push({ id, name })
    if (out.length >= 12) break
  }
  return out
}

function cleanTrip(raw: unknown, fallbackId: string): Trip | null {
  if (!raw || typeof raw !== 'object') return null
  const source = raw as Record<string, unknown>
  const title = typeof source.title === 'string' ? source.title.trim().slice(0, 120) : ''
  if (!title) return null
  const id = ID_RE.test(String(source.id ?? '')) ? String(source.id) : fallbackId
  return {
    ...(source as unknown as Trip),
    id,
    schemaVersion: SCHEMA_VERSION,
    title,
    origins: normalizePlaces(source.origins),
    destinations: normalizePlaces(source.destinations),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(source.startDate ?? ''))
      ? String(source.startDate)
      : '',
    endDate: /^\d{4}-\d{2}-\d{2}$/.test(String(source.endDate ?? '')) ? String(source.endDate) : '',
    notes: typeof source.notes === 'string' ? source.notes.slice(0, 4000) : '',
    createdAt: typeof source.createdAt === 'string' ? source.createdAt : new Date().toISOString(),
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : new Date().toISOString(),
  }
}

function cleanItems(doc: unknown): TripItem[] {
  const items = Array.isArray((doc as { items?: unknown } | null)?.items)
    ? ((doc as { items: unknown[] }).items as Record<string, unknown>[])
    : []
  return items
    .filter((item) => item && typeof item.title === 'string' && item.title.trim())
    .map((item) => ({
      ...(item as unknown as TripItem),
      id: ID_RE.test(String(item.id ?? ''))
        ? String(item.id)
        : `item_${crypto.randomBytes(5).toString('hex')}`,
      title: String(item.title).trim().slice(0, 160),
    }))
}

async function writeJson(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8')
  await fs.rename(tmp, file)
}

/**
 * 从 ZIP 导入。已存在的行程 id 不覆盖，改为新建一份副本。
 */
export async function importArchive(
  dir: string,
  buffer: Buffer | Uint8Array,
): Promise<ImportResult> {
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(new Uint8Array(buffer))
  } catch {
    throw new Error('这个文件不是有效的 ZIP 压缩包')
  }

  const byTrip = new Map<string, { trip?: string; items?: string }>()
  for (const [name, bytes] of Object.entries(entries)) {
    if (name.endsWith('/')) continue
    const match = ENTRY_RE.exec(name)
    if (!match) continue
    const [, id, kind] = match
    const bucket = byTrip.get(id) ?? {}
    bucket[kind as 'trip' | 'items'] = strFromU8(bytes)
    byTrip.set(id, bucket)
  }

  const filesByTrip = new Map<string, Map<string, Uint8Array>>()
  for (const [name, bytes] of Object.entries(entries)) {
    const match = ATTACHMENT_RE.exec(name)
    if (!match) continue
    const [, id, file] = match
    const bucket = filesByTrip.get(id) ?? new Map<string, Uint8Array>()
    if (bucket.size >= MAX_ATTACHMENTS) continue
    bucket.set(file, bytes)
    filesByTrip.set(id, bucket)
  }

  if (!byTrip.size) throw new Error('压缩包里没有找到行程数据')

  const existing = new Set(await listTripIds(dir))
  const imported: ImportResult['trips'] = []
  let itemCount = 0

  for (const [sourceId, bucket] of byTrip) {
    if (!bucket.trip) continue
    let rawTrip: unknown
    try {
      rawTrip = JSON.parse(bucket.trip)
    } catch {
      continue
    }
    const trip = cleanTrip(rawTrip, sourceId)
    if (!trip) continue

    const copy = existing.has(trip.id)
    if (copy) {
      trip.importedFrom = trip.id
      trip.id = `trip_${crypto.randomBytes(5).toString('hex')}`
      trip.title = trip.title.includes('（副本）') ? trip.title : `${trip.title}（副本）`
    }

    let itemsDoc: { schemaVersion: number; items: TripItem[] } = {
      schemaVersion: SCHEMA_VERSION,
      items: [],
    }
    if (bucket.items) {
      try {
        itemsDoc = { schemaVersion: SCHEMA_VERSION, items: cleanItems(JSON.parse(bucket.items)) }
      } catch {
        itemsDoc = { schemaVersion: SCHEMA_VERSION, items: [] }
      }
    }

    const base = tripDir(dir, trip.id)
    await writeJson(path.join(base, 'trip.json'), trip)
    await writeJson(path.join(base, 'items.json'), itemsDoc)

    const attachments = filesByTrip.get(sourceId)
    if (attachments?.size) {
      const attDir = path.join(base, 'attachments')
      await fs.mkdir(attDir, { recursive: true })
      for (const [file, bytes] of attachments) {
        await fs.writeFile(path.join(attDir, file), bytes)
      }
    }

    existing.add(trip.id)
    itemCount += itemsDoc.items.length
    imported.push({ id: trip.id, title: trip.title, copy })
  }

  if (!imported.length) throw new Error('压缩包里没有可用的行程')
  return { trips: imported, itemCount }
}
