import fs_ from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import type {
  ActivityCategory,
  AttachmentResult,
  City,
  Input,
  ItemKind,
  ItemsDoc,
  Journey,
  LodgingOrder,
  Place,
  PlaceKind,
  TransportMode,
  Trip,
  TripFare,
  TripItem,
  TripLeg,
  TripMeta,
} from './types.ts'

export const SCHEMA_VERSION = 4

export const ITEM_KINDS: readonly ItemKind[] = ['place', 'transport', 'lodging', 'activity', 'note']

export const TRANSPORT_MODES: Readonly<Record<TransportMode, string>> = {
  flight: '飞机',
  rail: '高铁',
  drive: '自驾',
  metro: '市域轨道',
  bus: '公交',
  taxi: '打车',
}

export const ACTIVITY_CATEGORIES: Readonly<Record<ActivityCategory, string>> = {
  food: '吃饮',
  sight: '游玩',
}

/** 地点类型：景点 / 机场 / 酒店 / 车站 / 餐饮（顺序就是界面上 chip 的顺序） */
export const PLACE_KINDS: Readonly<Record<PlaceKind, string>> = {
  sight: '景点',
  airport: '机场',
  hotel: '酒店',
  station: '车站',
  food: '餐饮',
}

/** 旧数据里地点类型是 城市 / 地点，读进来统一并到景点 */
const LEGACY_PLACE_KINDS: Readonly<Record<string, PlaceKind>> = { city: 'sight', other: 'sight' }

/** 地点类型：先认白名单，再认旧值，最后回落景点 */
function cleanPlaceKind(value: unknown, fallback: PlaceKind = 'sight'): PlaceKind {
  if (typeof value === 'string') {
    if (Object.hasOwn(PLACE_KINDS, value)) return value as PlaceKind
    if (Object.hasOwn(LEGACY_PLACE_KINDS, value)) return LEGACY_PLACE_KINDS[value]
  }
  return fallback
}

const ID_RE = /^[A-Za-z0-9_-]+$/
const FILE_RE = /^[A-Za-z0-9._-]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^\d{2}:\d{2}$/

/** 只接受白名单里的字符串键，其余一律回落默认值。 */
function pick<T extends string>(
  value: unknown,
  table: Readonly<Record<string, string>>,
  fallback: T,
): T {
  return (typeof value === 'string' && Object.hasOwn(table, value) ? value : fallback) as T
}

/**
 * 1.0.0-rc1 之前的目录名与元数据文件名。只在老数据还在、新名字还没出现时改一次名，
 * 迁移成功之后这些常量不会再被用到。
 */
const LEGACY_HOME = '.we-travel'
const LEGACY_META = '.we-travel.json'

export function defaultDataDir(): string {
  const home = os.homedir()
  const next = path.join(home, '.wetravel', 'data')
  const legacy = path.join(home, LEGACY_HOME, 'data')
  try {
    if (!fs_.existsSync(next) && fs_.existsSync(legacy)) {
      fs_.mkdirSync(path.dirname(next), { recursive: true })
      fs_.renameSync(legacy, next)
      fs_.rmSync(path.join(home, LEGACY_HOME), { recursive: true, force: true })
    }
  } catch {
    // 改名失败（占用、跨盘）就退回到旧目录，不打断启动
    if (fs_.existsSync(legacy)) return legacy
  }
  return next
}

/** 老版本把元数据写在 `.we-travel.json`，首次打开时改名成新名字。 */
function migrateMeta(dir: string): void {
  try {
    const next = path.join(dir, '.wetravel.json')
    const legacy = path.join(dir, LEGACY_META)
    if (!fs_.existsSync(next) && fs_.existsSync(legacy)) fs_.renameSync(legacy, next)
  } catch {
    // 只读目录或无权限时保持原样
  }
}

export function resolveDataDir(explicit?: string | null): string {
  return path.resolve(explicit || process.env.WETRAVEL_DATA || defaultDataDir())
}

const tripsRoot = (dir: string): string => path.join(dir, 'trips')
const tripDir = (dir: string, id: string): string => path.join(tripsRoot(dir), id)

function safeId(id: unknown): string {
  const value = String(id ?? '')
  if (!ID_RE.test(value)) throw new Error('非法的行程 id')
  return value
}

/** ENOENT 当「文件不存在」处理，语法错误给出可读提示，其它错误原样抛。 */
async function readJson<T>(file: string, fallback: T | null = null): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    if (error instanceof SyntaxError) throw new Error(`${file} 不是合法的 JSON`, { cause: error })
    throw error
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8')
  await fs.rename(tmp, file)
}

export async function ensureDataDir(dir: string): Promise<string> {
  await fs.mkdir(tripsRoot(dir), { recursive: true })
  migrateMeta(dir)
  const file = path.join(dir, '.wetravel.json')
  if (!(await readJson<TripMeta>(file))) {
    await writeJson(file, {
      schemaVersion: SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
    } satisfies TripMeta)
  }
  return dir
}

const newId = (prefix: string): string => `${prefix}_${crypto.randomBytes(5).toString('hex')}`

const metaFile = (dir: string): string => path.join(dir, '.wetravel.json')

const baseMeta = (): TripMeta => ({
  schemaVersion: SCHEMA_VERSION,
  createdAt: new Date().toISOString(),
})

/** 手机扫码用的只读 token；第一次被问到时生成，之后一直复用。 */
export async function getReadToken(dir: string): Promise<string> {
  const meta = (await readJson<TripMeta>(metaFile(dir))) ?? baseMeta()
  if (typeof meta.readToken === 'string' && meta.readToken.length >= 16) return meta.readToken
  return rotateReadToken(dir)
}

/** 换一个新 token，旧二维码立刻失效。 */
export async function rotateReadToken(dir: string): Promise<string> {
  const file = metaFile(dir)
  const meta = (await readJson<TripMeta>(file)) ?? baseMeta()
  meta.schemaVersion ??= SCHEMA_VERSION
  meta.readToken = crypto.randomBytes(12).toString('base64url')
  meta.pairedAt = new Date().toISOString()
  await writeJson(file, meta)
  return meta.readToken
}

const cleanText = (value: unknown, max = 2000): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

const cleanPhotoList = (value: unknown, max = 10): string[] => {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => cleanText(entry, 120))
    .filter((name) => FILE_RE.test(name))
    .slice(0, max)
}

const cleanFares = (list: unknown): TripFare[] => {
  if (!Array.isArray(list)) return []
  return (list as unknown[])
    .map((raw, index) => {
      const fare = (raw ?? {}) as Input
      const priceText = String(fare.price ?? '')
      const price = Number.parseFloat(priceText)
      return {
        id: typeof fare.id === 'string' && fare.id.trim() ? fare.id.trim() : `fare_${index + 1}`,
        name: cleanText(fare.name, 24),
        seat: cleanText(fare.seat, 12),
        price: Number.isFinite(price) ? Math.max(0, Math.round(price * 100) / 100) : null,
        payer: cleanText(fare.payer, 24),
      }
    })
    .filter((fare) => fare.name || fare.price !== null)
}

const cleanCoord = (value: unknown, min: number, max: number): number | null => {
  const raw = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  if (!Number.isFinite(raw)) return null
  return Math.min(Math.max(Math.round(raw * 1e6) / 1e6, min), max)
}

const cleanDate = (value: unknown): string => {
  const text = cleanText(value, 10)
  return DATE_RE.test(text) ? text : ''
}

const cleanMoney = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null
  const raw =
    typeof value === 'number' ? value : Number.parseFloat(String(value).replace(/[^\d.]/g, ''))
  if (!Number.isFinite(raw) || raw < 0) return null
  return Math.min(Math.round(raw * 100) / 100, 10_000_000)
}

const cleanTime = (value: unknown): string => {
  const text = cleanText(value, 5)
  return TIME_RE.test(text) ? text : ''
}

const stablePlaceId = (name: string): string =>
  `place_${crypto.createHash('sha1').update(name).digest('hex').slice(0, 10)}`

const cleanPlaces = (value: unknown, max = 120): Place[] => {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const places: Place[] = []
  for (const raw of value as unknown[]) {
    const source = (raw ?? {}) as Input
    const name = cleanText(source.name, max)
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const id = String(source.id ?? '')
    places.push({ id: ID_RE.test(id) ? id : stablePlaceId(name), name })
    if (places.length >= 12) break
  }
  return places
}

/** 两个日期之间差几晚（给住宿订单算总价用） */
function nightsBetween(from: string, to: string): number {
  if (!from || !to) return 0
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  const days = Math.round((b - a) / 86400000)
  return days > 0 ? days : 0
}

/** 住宿可以拆成几单：不同人订不同天数，各自有区间、每晚价、订房人 */
function cleanOrders(value: unknown): LodgingOrder[] {
  const list = Array.isArray(value) ? (value as unknown[]) : []
  const out: LodgingOrder[] = []
  for (const entry of list.slice(0, 12)) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Input
    const from = cleanDate(raw.from)
    const to = cleanDate(raw.to)
    const price = cleanMoney(raw.price)
    const bookedBy = cleanText(raw.bookedBy, 60)
    const confirmation = cleanText(raw.confirmation, 120)
    const payer = cleanText(raw.payer, 24)
    if (!from && !to && price === null && !bookedBy && !confirmation && !payer) continue
    out.push({
      id: typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newId('order'),
      from,
      to,
      price,
      bookedBy,
      confirmation,
      payer,
    })
  }
  return out
}

interface FoldedOrders {
  date: string
  endDate: string
  price: number | null
}

/** 用订单推导整体区间与总价（有订单时 item.date/endDate/price 都由订单算） */
function foldOrders(orders: LodgingOrder[]): FoldedOrders | null {
  if (!orders.length) return null
  const froms = orders
    .map((order) => order.from)
    .filter(Boolean)
    .sort()
  const tos = orders
    .map((order) => order.to)
    .filter(Boolean)
    .sort()
  const priced = orders.filter((order) => order.price !== null)
  const total = priced.reduce(
    (sum, order) => sum + (order.price ?? 0) * nightsBetween(order.from, order.to),
    0,
  )
  return {
    date: froms[0] ?? '',
    endDate: tos[tos.length - 1] ?? '',
    price: priced.length ? Math.round(total * 100) / 100 : null,
  }
}

/** 市内交通的乘车段：一段一条线路，段间填换乘站 */
function cleanLegs(value: unknown): TripLeg[] {
  if (!Array.isArray(value)) return []
  const out: TripLeg[] = []
  for (const entry of (value as unknown[]).slice(0, 8)) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Input
    const line = cleanText(raw.line, 60)
    const transfer = cleanText(raw.transfer, 60)
    const cityId = ID_RE.test(cleanText(raw.cityId, 40)) ? cleanText(raw.cityId, 40) : ''
    const from = cleanText(raw.from, 60)
    const to = cleanText(raw.to, 60)
    if (!line && !transfer && !from && !to) continue
    out.push({
      id: typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newId('leg'),
      cityId,
      line,
      from,
      to,
      transfer,
    })
  }
  // 换乘站统一取自下一段的上车站，保证每段一致
  for (let i = 0; i < out.length; i += 1) {
    const next = out[i + 1]
    if (next?.from) out[i].transfer = next.from
    else if (!next) out[i].transfer = ''
  }
  return out
}

function cleanCities(value: unknown): City[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const cities: City[] = []
  for (const entry of value as unknown[]) {
    const raw = (entry ?? {}) as Input
    const name = cleanText(raw.name, 60)
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const id = String(raw.id ?? '')
    const photo = cleanText(raw.photo, 120)
    cities.push({
      id: ID_RE.test(id) ? id : newId('city'),
      name,
      note: cleanText(raw.note, 300),
      photo: FILE_RE.test(photo) ? photo : '',
      open: raw.open !== false,
    })
    if (cities.length >= 40) break
  }
  return cities
}

/** 一段「行程」= 按顺序串起来的一串子项 id。 */
function cleanJourneys(value: unknown): Journey[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const journeys: Journey[] = []
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Input
    const stops: string[] = []
    for (const id of Array.isArray(raw.itemIds) ? (raw.itemIds as unknown[]) : []) {
      if (typeof id !== 'string' || !ID_RE.test(id)) continue
      if (stops.includes(id)) continue
      stops.push(id)
      if (stops.length >= 40) break
    }
    const id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newId('journey')
    if (seen.has(id)) continue
    seen.add(id)
    journeys.push({
      id,
      title: cleanText(raw.title, 80),
      itemIds: stops,
      notes: cleanText(raw.notes, 2000),
    })
    if (journeys.length >= 20) break
  }
  return journeys
}

/** 读取时就地补齐数组字段，避免旧文件让界面炸掉。 */
function withPlaces(trip: Trip | null): Trip | null {
  if (!trip || typeof trip !== 'object') return trip
  return {
    ...trip,
    origins: Array.isArray(trip.origins) ? trip.origins : [],
    destinations: Array.isArray(trip.destinations) ? trip.destinations : [],
    returns: Array.isArray(trip.returns) ? trip.returns : [],
    cities: Array.isArray(trip.cities) ? trip.cities : [],
    journeys: Array.isArray(trip.journeys) ? trip.journeys : [],
  }
}

export async function listTrips(dir: string): Promise<Trip[]> {
  const root = tripsRoot(dir)
  let entries: Awaited<ReturnType<typeof fs.readdir>> extends never
    ? never
    : import('node:fs').Dirent[]
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }

  const trips: Trip[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const trip = withPlaces(await readJson<Trip>(path.join(root, entry.name, 'trip.json')))
    if (!trip) continue
    const itemsDoc = await readJson<ItemsDoc>(path.join(root, entry.name, 'items.json'), {
      schemaVersion: SCHEMA_VERSION,
      items: [],
    })
    const items = Array.isArray(itemsDoc?.items) ? itemsDoc.items : []
    trips.push({ ...trip, itemCount: items.length })
  }

  trips.sort(
    (a, b) =>
      (b.startDate || '').localeCompare(a.startDate || '') ||
      (b.createdAt || '').localeCompare(a.createdAt || ''),
  )
  return trips
}

export async function createTrip(dir: string, input: Input = {}): Promise<Trip> {
  const title = cleanText(input.title, 120)
  if (!title) throw new Error('行程名称不能为空')

  const now = new Date().toISOString()
  const trip: Trip = {
    id: newId('trip'),
    schemaVersion: SCHEMA_VERSION,
    title,
    origins: cleanPlaces(input.origins),
    destinations: cleanPlaces(input.destinations),
    returns: cleanPlaces(input.returns),
    cities: cleanCities(input.cities),
    journeys: cleanJourneys(input.journeys),
    startDate: cleanDate(input.startDate),
    endDate: cleanDate(input.endDate),
    notes: cleanText(input.notes, 4000),
    createdAt: now,
    updatedAt: now,
  }

  const base = tripDir(dir, trip.id)
  await writeJson(path.join(base, 'trip.json'), trip)
  await writeJson(path.join(base, 'items.json'), {
    schemaVersion: SCHEMA_VERSION,
    items: [],
  } satisfies ItemsDoc)
  return trip
}

export async function getTrip(
  dir: string,
  tripId: string,
): Promise<{ trip: Trip; items: TripItem[] } | null> {
  const base = tripDir(dir, safeId(tripId))
  const trip = withPlaces(await readJson<Trip>(path.join(base, 'trip.json')))
  if (!trip) return null
  const itemsDoc = await readJson<ItemsDoc>(path.join(base, 'items.json'), {
    schemaVersion: SCHEMA_VERSION,
    items: [],
  })
  return { trip, items: Array.isArray(itemsDoc?.items) ? itemsDoc.items : [] }
}

export async function updateTrip(
  dir: string,
  tripId: string,
  patch: Input = {},
): Promise<Trip | null> {
  const base = tripDir(dir, safeId(tripId))
  const trip = await readJson<Trip>(path.join(base, 'trip.json'))
  if (!trip) return null

  if (typeof patch.title === 'string') {
    const title = cleanText(patch.title, 120)
    if (!title) throw new Error('行程名称不能为空')
    trip.title = title
  }
  if (Array.isArray(patch.origins)) trip.origins = cleanPlaces(patch.origins)
  if (Array.isArray(patch.destinations)) trip.destinations = cleanPlaces(patch.destinations)
  if (Array.isArray(patch.returns)) trip.returns = cleanPlaces(patch.returns)
  if (Array.isArray(patch.cities)) trip.cities = cleanCities(patch.cities)
  if (Array.isArray(patch.journeys)) trip.journeys = cleanJourneys(patch.journeys)
  if (typeof patch.startDate === 'string') trip.startDate = cleanDate(patch.startDate)
  if (typeof patch.endDate === 'string') trip.endDate = cleanDate(patch.endDate)
  if (typeof patch.notes === 'string') trip.notes = cleanText(patch.notes, 4000)

  trip.schemaVersion = SCHEMA_VERSION
  trip.updatedAt = new Date().toISOString()
  await writeJson(path.join(base, 'trip.json'), trip)
  return trip
}

export async function deleteTrip(dir: string, tripId: string): Promise<void> {
  const base = tripDir(dir, safeId(tripId))
  await fs.rm(base, { recursive: true, force: true })
}

async function readItems(base: string): Promise<ItemsDoc> {
  const doc = await readJson<ItemsDoc>(path.join(base, 'items.json'), {
    schemaVersion: SCHEMA_VERSION,
    items: [],
  })
  return { schemaVersion: SCHEMA_VERSION, items: Array.isArray(doc?.items) ? doc.items : [] }
}

export async function addItem(
  dir: string,
  tripId: string,
  input: Input = {},
): Promise<TripItem | null> {
  const base = tripDir(dir, safeId(tripId))
  const trip = await readJson<Trip>(path.join(base, 'trip.json'))
  if (!trip) return null

  const now = new Date().toISOString()
  const kind = pick<ItemKind>(
    input.kind,
    { place: '1', transport: '1', lodging: '1', activity: '1', note: '1' },
    'activity',
  )
  const from = cleanText(input.from, 200)
  const to = cleanText(input.to, 200)
  // 交通项的标题就是「起点 → 终点」，客户端不必再拼一遍
  const title =
    cleanText(input.title, 160) ||
    (kind === 'transport' ? `${from || '起点'} → ${to || '终点'}` : '')
  if (!title) throw new Error('标题不能为空')
  const item: TripItem = {
    id: newId('item'),
    kind,
    title,
    // 地点只是地理位置，不挂在时间上
    date: kind === 'place' ? '' : cleanDate(input.date),
    startTime: kind === 'place' ? '' : cleanTime(input.startTime),
    endTime: kind === 'place' ? '' : cleanTime(input.endTime),
    mode: kind === 'transport' ? pick<TransportMode>(input.mode, TRANSPORT_MODES, 'flight') : '',
    category:
      kind === 'activity'
        ? pick<ActivityCategory>(input.category, ACTIVITY_CATEGORIES, 'sight')
        : '',
    placeKind: kind === 'place' ? cleanPlaceKind(input.placeKind) : '',
    cityId:
      kind === 'place' && typeof input.cityId === 'string' && ID_RE.test(input.cityId)
        ? input.cityId
        : '',
    placeId:
      kind === 'activity' && typeof input.placeId === 'string' && ID_RE.test(input.placeId)
        ? input.placeId
        : '',
    fares: kind === 'transport' ? cleanFares(input.fares) : [],
    backup: kind === 'transport' ? input.backup === true : false,
    lat: kind === 'place' ? cleanCoord(input.lat, -90, 90) : null,
    lng: kind === 'place' ? cleanCoord(input.lng, -180, 180) : null,
    from,
    to,
    fromTerminal: cleanText(input.fromTerminal, 60),
    toTerminal: cleanText(input.toTerminal, 60),
    code: cleanText(input.code, 60),
    address: cleanText(input.address, 200),
    confirmation: cleanText(input.confirmation, 120),
    counter: cleanText(input.counter, 60),
    gate: cleanText(input.gate, 60),
    seat: cleanText(input.seat, 60),
    baggage: cleanText(input.baggage, 60),
    boardingTime: cleanTime(input.boardingTime),
    plate: cleanText(input.plate, 30),
    legs: cleanLegs(input.legs),
    entrance: cleanText(input.entrance, 40),
    exit: cleanText(input.exit, 40),
    endDate: kind === 'lodging' ? cleanDate(input.endDate) : '',
    orders: kind === 'lodging' ? cleanOrders(input.orders) : [],
    price: cleanMoney(input.price),
    photo: FILE_RE.test(cleanText(input.photo, 120)) ? cleanText(input.photo, 120) : '',
    photos: kind === 'activity' ? cleanPhotoList(input.photos) : [],
    bookedBy: kind === 'lodging' ? cleanText(input.bookedBy, 60) : '',
    payer: kind === 'transport' || kind === 'lodging' ? cleanText(input.payer, 24) : '',
    notes: cleanText(input.notes, 4000),
    createdAt: now,
    updatedAt: now,
  }

  if (item.orders.length) {
    const folded = foldOrders(item.orders)
    if (folded) {
      if (folded.date) item.date = folded.date
      if (folded.endDate) item.endDate = folded.endDate
      if (folded.price !== null) item.price = folded.price
    }
  }

  const doc = await readItems(base)
  doc.items.push(item)
  await writeJson(path.join(base, 'items.json'), doc)
  return item
}

export async function updateItem(
  dir: string,
  tripId: string,
  itemId: string,
  patch: Input = {},
): Promise<TripItem | null> {
  const base = tripDir(dir, safeId(tripId))
  const doc = await readItems(base)
  const item = doc.items.find((entry) => entry.id === itemId)
  if (!item) return null

  if (typeof patch.title === 'string') {
    const title = cleanText(patch.title, 160)
    if (title) item.title = title
  }
  if (typeof patch.kind === 'string' && (ITEM_KINDS as readonly string[]).includes(patch.kind))
    item.kind = patch.kind as ItemKind
  if (typeof patch.date === 'string') item.date = cleanDate(patch.date)
  if (typeof patch.startTime === 'string') item.startTime = cleanTime(patch.startTime)
  if (typeof patch.endTime === 'string') item.endTime = cleanTime(patch.endTime)
  // 地点不挂在时间上，改完 kind 或时间后统一清掉
  if (item.kind === 'place') {
    item.date = ''
    item.startTime = ''
    item.endTime = ''
  }
  if (typeof patch.mode === 'string')
    item.mode = pick<TransportMode>(
      patch.mode,
      TRANSPORT_MODES,
      (item.mode || 'flight') as TransportMode,
    )
  if (typeof patch.category === 'string')
    item.category = pick<ActivityCategory>(
      patch.category,
      ACTIVITY_CATEGORIES,
      (item.category || 'sight') as ActivityCategory,
    )
  if (typeof patch.placeKind === 'string')
    item.placeKind = cleanPlaceKind(patch.placeKind, (item.placeKind || 'sight') as PlaceKind)
  if (typeof patch.cityId === 'string') item.cityId = ID_RE.test(patch.cityId) ? patch.cityId : ''
  if (typeof patch.placeId === 'string')
    item.placeId = ID_RE.test(patch.placeId) ? patch.placeId : ''
  if (patch.fares !== undefined) item.fares = cleanFares(patch.fares)
  if (patch.backup !== undefined) item.backup = patch.backup === true
  if (patch.lat !== undefined) item.lat = cleanCoord(patch.lat, -90, 90)
  if (patch.lng !== undefined) item.lng = cleanCoord(patch.lng, -180, 180)
  if (typeof patch.from === 'string') item.from = cleanText(patch.from, 200)
  if (typeof patch.fromTerminal === 'string') item.fromTerminal = cleanText(patch.fromTerminal, 60)
  if (typeof patch.toTerminal === 'string') item.toTerminal = cleanText(patch.toTerminal, 60)
  if (typeof patch.to === 'string') item.to = cleanText(patch.to, 200)
  if (typeof patch.code === 'string') item.code = cleanText(patch.code, 60)
  if (typeof patch.address === 'string') item.address = cleanText(patch.address, 200)
  if (typeof patch.confirmation === 'string') item.confirmation = cleanText(patch.confirmation, 120)
  if (typeof patch.counter === 'string') item.counter = cleanText(patch.counter, 60)
  if (typeof patch.gate === 'string') item.gate = cleanText(patch.gate, 60)
  if (typeof patch.seat === 'string') item.seat = cleanText(patch.seat, 60)
  if (typeof patch.baggage === 'string') item.baggage = cleanText(patch.baggage, 60)
  if (typeof patch.boardingTime === 'string') item.boardingTime = cleanTime(patch.boardingTime)
  if (typeof patch.plate === 'string') item.plate = cleanText(patch.plate, 30)
  if (Array.isArray(patch.legs)) item.legs = cleanLegs(patch.legs)
  if (typeof patch.entrance === 'string') item.entrance = cleanText(patch.entrance, 40)
  if (typeof patch.exit === 'string') item.exit = cleanText(patch.exit, 40)
  if (typeof patch.endDate === 'string') item.endDate = cleanDate(patch.endDate)
  if (patch.price !== undefined) item.price = cleanMoney(patch.price)
  if (patch.photos !== undefined) item.photos = cleanPhotoList(patch.photos)
  if (patch.photo !== undefined) {
    const name = cleanText(patch.photo, 120)
    item.photo = FILE_RE.test(name) ? name : ''
  }
  if (typeof patch.bookedBy === 'string') item.bookedBy = cleanText(patch.bookedBy, 60)
  if (typeof patch.payer === 'string') item.payer = cleanText(patch.payer, 24)
  if (Array.isArray(patch.orders) && item.kind === 'lodging')
    item.orders = cleanOrders(patch.orders)
  if (typeof patch.notes === 'string') item.notes = cleanText(patch.notes, 4000)

  // 住宿以外的方式不留住宿字段（price 交通票也用，保留）
  if (item.kind !== 'lodging') {
    item.endDate = ''
    item.bookedBy = ''
    if (item.kind !== 'transport') item.payer = ''
    item.orders = []
  } else if (item.orders.length) {
    const folded = foldOrders(item.orders)
    if (folded) {
      if (folded.date) item.date = folded.date
      if (folded.endDate) item.endDate = folded.endDate
      item.price = folded.price
    }
  }

  if (item.kind === 'transport' && (!item.title || item.title.includes('→'))) {
    item.title = `${item.from || '起点'} → ${item.to || '终点'}`
  }

  item.updatedAt = new Date().toISOString()
  await writeJson(path.join(base, 'items.json'), doc)
  return item
}

export async function deleteItem(dir: string, tripId: string, itemId: string): Promise<boolean> {
  const base = tripDir(dir, safeId(tripId))
  const doc = await readItems(base)
  const next = doc.items.filter((entry) => entry.id !== itemId)
  if (next.length === doc.items.length) return false
  doc.items = next
  await writeJson(path.join(base, 'items.json'), doc)

  // 子项被删掉后，把它从所有「行程」的节点链里摘掉
  const trip = withPlaces(await readJson<Trip>(path.join(base, 'trip.json')))
  if (trip?.journeys.some((journey) => journey.itemIds.includes(itemId))) {
    trip.journeys = trip.journeys.map((journey) => ({
      ...journey,
      itemIds: journey.itemIds.filter((id) => id !== itemId),
    }))
    trip.updatedAt = new Date().toISOString()
    await writeJson(path.join(base, 'trip.json'), trip)
  }
  return true
}

/** 城市是地点模块的一级分组：先建城市，再把地点放进去。 */
export async function addCity(
  dir: string,
  tripId: string,
  input: Input = {},
): Promise<City | null> {
  const base = tripDir(dir, safeId(tripId))
  const trip = withPlaces(await readJson<Trip>(path.join(base, 'trip.json')))
  if (!trip) return null

  const name = cleanText(input.name, 60)
  if (!name) throw new Error('城市名称不能为空')

  const cities = trip.cities
  const existing = cities.find((city) => city.name.toLowerCase() === name.toLowerCase())
  if (existing) return existing

  const city: City = { id: newId('city'), name, note: '', photo: '', open: true }
  cities.push(city)
  trip.cities = cities
  trip.updatedAt = new Date().toISOString()
  await writeJson(path.join(base, 'trip.json'), trip)
  return city
}

export async function deleteCity(
  dir: string,
  tripId: string,
  cityId: string,
): Promise<{ ok: true } | null> {
  const base = tripDir(dir, safeId(tripId))
  const trip = withPlaces(await readJson<Trip>(path.join(base, 'trip.json')))
  if (!trip) return null

  const id = safeId(cityId)
  const before = trip.cities.length
  trip.cities = trip.cities.filter((city) => city.id !== id)
  if (trip.cities.length !== before) {
    trip.updatedAt = new Date().toISOString()
    await writeJson(path.join(base, 'trip.json'), trip)
  }

  // 城市没了，原来挂在它下面的地点退回「未分配」，不连带删掉
  const doc = await readItems(base)
  let changed = false
  for (const item of doc.items) {
    if (item.cityId === id) {
      item.cityId = ''
      item.updatedAt = new Date().toISOString()
      changed = true
    }
  }
  if (changed) await writeJson(path.join(base, 'items.json'), doc)
  return { ok: true }
}

export async function updateCity(
  dir: string,
  tripId: string,
  cityId: string,
  patch: Input = {},
): Promise<City | null> {
  const { trip } = (await getTrip(dir, tripId)) ?? {}
  if (!trip) return null
  const city = (trip.cities || []).find((entry) => entry.id === cityId)
  if (!city) return null
  if (typeof patch.note === 'string') city.note = cleanText(patch.note, 300)
  if (typeof patch.name === 'string' && patch.name.trim()) city.name = cleanText(patch.name, 60)
  if (typeof patch.open === 'boolean') city.open = patch.open
  await writeJson(path.join(tripDir(dir, tripId), 'trip.json'), { ...trip, cities: trip.cities })
  return city
}

export async function saveCityPhoto(
  dir: string,
  tripId: string,
  cityId: string,
  buffer: Uint8Array,
  ext: string,
): Promise<City | null> {
  const { trip } = (await getTrip(dir, tripId)) ?? {}
  if (!trip) return null
  const city = (trip.cities || []).find((entry) => entry.id === cityId)
  if (!city) return null
  const safeExt = /^(jpg|jpeg|png|webp|gif)$/i.test(ext) ? ext.toLowerCase() : 'jpg'
  const name = `city-${cityId}.${safeExt}`
  const folder = path.join(tripDir(dir, tripId), 'attachments')
  await fs.mkdir(folder, { recursive: true })
  const target = path.join(folder, name)
  const tmp = `${target}.tmp`
  await fs.writeFile(tmp, buffer)
  await fs.rename(tmp, target)
  city.photo = name
  await writeJson(path.join(tripDir(dir, tripId), 'trip.json'), { ...trip, cities: trip.cities })
  return city
}

export async function addItemPhotoFile(
  dir: string,
  tripId: string,
  itemId: string,
  buffer: Uint8Array,
  ext: string,
): Promise<{ item: TripItem; photo: string | null; error?: string } | null> {
  const { items } = (await getTrip(dir, tripId)) ?? {}
  if (!items) return null
  const item = items.find((entry) => entry.id === itemId)
  if (!item) return null
  const photos = Array.isArray(item.photos) ? item.photos : []
  if (photos.length >= 10) return { item, photo: null, error: '最多 10 张' }
  const safeExt = /^(jpg|jpeg|png|webp|gif)$/i.test(ext) ? ext.toLowerCase() : 'jpg'
  const name = `item-${itemId}-${Date.now().toString(36)}.${safeExt}`
  const folder = path.join(tripDir(dir, tripId), 'attachments')
  await fs.mkdir(folder, { recursive: true })
  const target = path.join(folder, name)
  const tmp = `${target}.tmp`
  await fs.writeFile(tmp, buffer)
  await fs.rename(tmp, target)
  item.photos = [...photos, name]
  await writeJson(path.join(tripDir(dir, tripId), 'items.json'), { items })
  return { item, photo: name }
}

export async function removeItemPhotoFile(
  dir: string,
  tripId: string,
  itemId: string,
  name: string,
): Promise<TripItem | null> {
  const { items } = (await getTrip(dir, tripId)) ?? {}
  if (!items) return null
  const item = items.find((entry) => entry.id === itemId)
  if (!item) return null
  const photos = Array.isArray(item.photos) ? item.photos : []
  if (!photos.includes(name)) return item
  item.photos = photos.filter((entry) => entry !== name)
  const file = path.join(tripDir(dir, tripId), 'attachments', name)
  await fs.rm(file, { force: true })
  await writeJson(path.join(tripDir(dir, tripId), 'items.json'), { items })
  return item
}

export async function saveItemPhoto(
  dir: string,
  tripId: string,
  itemId: string,
  buffer: Uint8Array,
  ext: string,
): Promise<TripItem | null> {
  const { items } = (await getTrip(dir, tripId)) ?? {}
  if (!items) return null
  const item = items.find((entry) => entry.id === itemId)
  if (!item) return null
  const safeExt = /^(jpg|jpeg|png|webp|gif)$/i.test(ext) ? ext.toLowerCase() : 'jpg'
  const name = `item-${itemId}.${safeExt}`
  const folder = path.join(tripDir(dir, tripId), 'attachments')
  await fs.mkdir(folder, { recursive: true })
  const target = path.join(folder, name)
  const tmp = `${target}.tmp`
  await fs.writeFile(tmp, buffer)
  await fs.rename(tmp, target)
  item.photo = name
  await writeJson(path.join(tripDir(dir, tripId), 'items.json'), { items })
  return item
}

export async function readAttachment(
  dir: string,
  tripId: string,
  name: string,
): Promise<AttachmentResult | null> {
  if (!FILE_RE.test(name)) return null
  const file = path.join(tripDir(dir, tripId), 'attachments', name)
  try {
    const buffer = await fs.readFile(file)
    const ext = path.extname(name).slice(1).toLowerCase()
    const type =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : 'image/jpeg'
    return { buffer, type }
  } catch {
    return null
  }
}
