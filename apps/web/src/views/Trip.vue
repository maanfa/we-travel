<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  BedDouble,
  CalendarDays,
  MapPin,
  Plane,
  Route,
  StickyNote,
  TrainFront,
  Utensils,
  Wallet,
} from 'lucide-vue-next'
import type { Component } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import TransportTicket from '../components/TransportTicket.vue'
import LodgingCard from '../components/LodgingCard.vue'
import PhotoCarousel from '../components/PhotoCarousel.vue'
import JourneyEditor from '../components/JourneyEditor.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import RouteLine from '../components/RouteLine.vue'
import RouteGraph from '../components/RouteGraph.vue'
import { Copy, ImagePlus } from 'lucide-vue-next'
import CityCard from '../components/CityCard.vue'
import PlaceMap from '../components/PlaceMap.vue'
import LedgerPane from '../components/LedgerPane.vue'
import CityDialog from '../components/CityDialog.vue'
import ItemDialog from '../components/ItemDialog.vue'
import TripDialog from '../components/TripDialog.vue'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { api } from '../api'
import { readOnly } from '../access'
import {
  CATEGORY_META,
  KIND_ICON,
  KIND_LABEL,
  MODE_META,
  PLACE_KIND_LABEL,
  categoryOf,
  iconOf,
  modeOf,
  placeKindOf,
} from '../kindMeta'
import type { City, ItemKind, Trip, TripItem } from '../types'
import {
  STATUS_LABEL,
  dayCount,
  formatDate,
  formatRange,
  nightCount,
  normalizePlaceName,
  parseDate,
  samePlace,
  tripStatus,
  weekday,
  shrinkImage,
} from '../utils'

const props = defineProps<{ tripId: string }>()

type ModuleId = 'timeline' | 'graph' | 'ledger' | ItemKind

interface ModuleDef {
  id: ModuleId
  label: string
  hint: string
  noun: string
  action: string
  icon: Component
}

const MODULES: ModuleDef[] = [
  {
    id: 'timeline',
    label: '时间线',
    hint: '按天铺开，每个时间点都是一站',
    noun: '子项',
    action: '添加子项',
    icon: CalendarDays,
  },
  {
    id: 'graph',
    label: '路线',
    hint: '行程、起点 → 沿途城市 → 终点',
    noun: '城市',
    action: '编辑路线',
    icon: Route,
  },
  {
    id: 'place',
    label: '地点',
    hint: '城市、机场、车站、酒店',
    noun: '地点',
    action: '添加地点',
    icon: MapPin,
  },
  {
    id: 'transport',
    label: '交通',
    hint: '飞机、高铁、自驾、市域轨道、公交、打车',
    noun: '交通',
    action: '添加交通',
    icon: Plane,
  },
  {
    id: 'lodging',
    label: '住宿',
    hint: '住哪几晚、地址与确认号',
    noun: '住宿',
    action: '添加住宿',
    icon: BedDouble,
  },
  {
    id: 'ledger',
    label: '记账',
    hint: '住宿与交通自动汇总，按类型看花费构成',
    noun: '账目',
    action: '添加账目',
    icon: Wallet,
  },
  {
    id: 'activity',
    label: '出行',
    hint: '去哪儿吃、去哪儿玩',
    noun: '安排',
    action: '添加安排',
    icon: Utensils,
  },
  {
    id: 'note',
    label: '备忘',
    hint: '零散的提醒与待办',
    noun: '备忘',
    action: '添加备忘',
    icon: StickyNote,
  },
]

const MODULE_VAR: Record<ModuleId, string> = {
  timeline: 'var(--m-timeline)',
  graph: 'var(--m-graph)',
  place: 'var(--m-place)',
  transport: 'var(--m-transport)',
  lodging: 'var(--m-lodging)',
  ledger: 'var(--m-ledger)',
  activity: 'var(--m-activity)',
  note: 'var(--m-note)',
}

const KIND_VAR: Record<ItemKind, string> = {
  place: 'var(--m-place)',
  transport: 'var(--m-transport)',
  lodging: 'var(--m-lodging-text)',
  activity: 'var(--m-activity-text)',
  note: 'var(--m-note)',
}

const KIND_BG: Record<ItemKind, string> = {
  ...KIND_VAR,
  lodging: 'var(--m-lodging)',
}

const trip = ref<Trip | null>(null)
const items = ref<TripItem[]>([])
const loading = ref(true)
const error = ref('')

const showTripDialog = ref(false)
const itemDialog = ref<{
  item: TripItem | null
  date?: string
  kind?: ItemKind
  cityId?: string
  duplicate?: boolean
} | null>(null)
const removing = ref<TripItem | null>(null)
const removingCity = ref<{ id: string; name: string } | null>(null)
/** undefined = 关闭，null = 新建，Journey = 编辑 */
const journeyDialog = ref<Journey | null | undefined>(undefined)
const removingJourney = ref<Journey | null>(null)

const journeys = computed(() => trip.value?.journeys ?? [])
const itemById = computed(() => new Map(items.value.map((item) => [item.id, item])))
/** 这个城市在行程里扮演什么角色：起点 / 目的地 / 终点 */
function cityRoles(name: string) {
  if (!trip.value) return []
  const has = (list?: Place[]) => Boolean(list?.some((place) => samePlace(place.name, name)))
  const origin = has(trip.value.origins)
  const dest = has(trip.value.destinations)
  const back = has(trip.value.returns)
  const roles: string[] = []
  if (origin) roles.push('起点')
  if (dest && !origin) roles.push('目的地')
  // 回到出发地的那种环线：既是起点也算终点
  if (back || (origin && dest)) roles.push('终点')
  return roles
}

const journeyStops = (journey: Journey) =>
  journey.itemIds
    .map((id) => itemById.value.get(id))
    .filter((item): item is TripItem => Boolean(item))

const active = ref<ModuleId>(readModule())

function readModule(): ModuleId {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [, , mod] = raw.split('/')
  const found = MODULES.find((entry) => entry.id === mod)
  return found ? found.id : 'timeline'
}

function syncModule() {
  active.value = readModule()
}

function setModule(id: ModuleId) {
  active.value = id
  const next = id === 'timeline' ? `#/trip/${props.tripId}` : `#/trip/${props.tripId}/${id}`
  if (window.location.hash !== next) window.history.replaceState(null, '', next)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const detail = await api.getTrip(props.tripId)
    trip.value = detail.trip
    items.value = detail.items
  } catch (err) {
    error.value = err instanceof Error ? err.message : '读取失败'
  } finally {
    loading.value = false
  }
}

/** 没有指定日期时，默认落到「今天」（在行程范围内）或行程第一天。 */
function defaultDay(): string {
  const start = trip.value?.startDate || ''
  const end = trip.value?.endDate || start
  const today = new Date()
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  if (start && iso < start) return start
  if (end && iso > end) return end
  return iso || start
}

function openCreate(date?: string, kind?: ItemKind, cityId?: string) {
  itemDialog.value = {
    item: null,
    date: date ?? defaultDay(),
    kind: kind ?? (active.value === 'timeline' ? undefined : (active.value as ItemKind)),
    cityId,
  }
}

function openEdit(item: TripItem) {
  itemDialog.value = { item, date: item.date }
}

/**
 * 复制一条子项：预填时间、线路、航班号这些「抄一遍还要改」的字段，
 * 清掉只属于原来那张票的（座位、确认号、票价、订单、照片）。
 */
function openDuplicate(item: TripItem) {
  itemDialog.value = {
    item: {
      ...item,
      id: '',
      price: null,
      fares: [],
      orders: [],
      confirmation: '',
      seat: '',
      bookedBy: '',
      photo: '',
      photos: [],
    },
    date: item.date,
    duplicate: true,
  }
}

async function moveDestination(from: number, to: number) {
  const list = [...(trip.value?.destinations ?? [])]
  if (from < 0 || to < 0 || from >= list.length || to >= list.length) return
  const [moved] = list.splice(from, 1)
  list.splice(to, 0, moved)
  try {
    await api.updateTrip(props.tripId, { destinations: list })
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '调整顺序失败'
  }
}

function editCity(city: City) {
  cityEditing.value = city
  showCityDialog.value = true
}

function closeCityDialog() {
  showCityDialog.value = false
  cityEditing.value = null
}

function askRemoveCity(id: string, name: string) {
  removingCity.value = { id, name }
}

async function confirmRemoveCity() {
  const target = removingCity.value
  removingCity.value = null
  if (!target) return
  try {
    await api.removeCity(props.tripId, target.id)
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除城市失败'
  }
}

async function afterSave() {
  itemDialog.value = null
  await load()
}

async function removeJourney() {
  const target = removingJourney.value
  removingJourney.value = null
  if (!target) return
  const next = journeys.value.filter((entry) => entry.id !== target.id)
  await api.updateTrip(props.tripId, { journeys: next })
  await load()
}

async function confirmRemove() {
  const target = removing.value
  removing.value = null
  if (!target) return
  try {
    await api.removeItem(props.tripId, target.id)
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败'
  }
}

type StayRole = 'checkin' | 'stay' | 'checkout'
interface TimelineRow {
  key: string
  item: TripItem
  stay: StayRole | null
}

/** 住宿在某一天是入住、续住还是退房 */
function stayRole(item: TripItem, date: string): StayRole | null {
  if (item.kind !== 'lodging' || !item.date) return null
  if (date === item.date) return 'checkin'
  if (item.endDate && date === item.endDate) return 'checkout'
  if (item.endDate && date > item.date && date < item.endDate) return 'stay'
  return null
}

/** 时间线排序用：入住看入住时间、退房看退房时间，续住排最后。 */
function timelineTime(row: TimelineRow) {
  if (row.stay === 'checkout') return row.item.endTime || '12:00'
  if (row.stay === 'checkin') return row.item.startTime || '15:00'
  if (row.stay === 'stay') return '23:59'
  return row.item.startTime ?? ''
}

const days = computed(() => {
  const dates = new Set<string>()
  const start = parseDate(trip.value?.startDate)
  const end = parseDate(trip.value?.endDate)
  if (start && end) {
    for (let d = new Date(start); d.getTime() <= end.getTime(); d.setDate(d.getDate() + 1)) {
      dates.add(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      )
    }
  } else if (start) {
    dates.add(trip.value!.startDate!)
  }
  for (const item of items.value) if (!item.backup && item.date) dates.add(item.date)
  // 住宿要跨天出现：入住→退房之间的每一天都铺一条
  for (const item of items.value) {
    if (item.backup || item.kind !== 'lodging' || !item.date || !item.endDate) continue
    const from = parseDate(item.date)
    const to = parseDate(item.endDate)
    if (!from || !to || to <= from) continue
    for (let d = new Date(from); d.getTime() < to.getTime(); d.setDate(d.getDate() + 1)) {
      dates.add(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      )
    }
  }

  return [...dates].sort().map((date) => {
    const parsed = parseDate(date)
    const startParsed = parseDate(trip.value?.startDate)
    const index = startParsed
      ? Math.round((parsed!.getTime() - startParsed.getTime()) / 86400000) + 1
      : 0
    const rows: TimelineRow[] = []
    for (const item of items.value) {
      if (item.backup) continue
      if (item.date === date) {
        rows.push({ key: item.id, item, stay: stayRole(item, date) })
        continue
      }
      if (
        item.kind === 'lodging' &&
        item.endDate &&
        item.date &&
        date > item.date &&
        date <= item.endDate
      ) {
        rows.push({
          key: `${item.id}@${date}`,
          item,
          stay: date === item.endDate ? 'checkout' : 'stay',
        })
      }
    }
    rows.sort((a, b) => {
      const aTime = timelineTime(a)
      const bTime = timelineTime(b)
      if (!aTime && !bTime) return a.item.createdAt.localeCompare(b.item.createdAt)
      if (!aTime) return 1
      if (!bTime) return -1
      return aTime.localeCompare(bTime)
    })
    return { date, index, rows }
  })
})

const unscheduled = computed(() =>
  items.value
    .filter((item) => !item.date && item.kind !== 'place')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
)

/** 时间线上的子项（地点是地理词条，不进时间线） */
const timelineItems = computed(() => items.value.filter((item) => item.kind !== 'place'))

/** 住宿按入住日期排，平铺成卡片，不按天拆 */
const lodgingItems = computed(() =>
  items.value
    .filter((item) => item.kind === 'lodging')
    .slice()
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')),
)

/**
 * 住宿模块顶部的汇总：总晚数与均价。多订单时按每单累加，没填价的晚数不参与均价，
 * 所以订单价格不一致也不会算歪。
 */
const lodgingStats = computed(() => {
  const list = lodgingItems.value
  if (!list.length) return null
  let nights = 0
  let priced = 0
  let total = 0
  for (const item of list) {
    const orders = item.orders ?? []
    if (orders.length) {
      for (const order of orders) {
        const each = nightCount(order.from, order.to) || 0
        nights += each
        if (order.price === null || order.price === undefined) continue
        priced += each
        total += Number(order.price) * each
      }
      continue
    }
    const each = nightCount(item.date, item.endDate) || 0
    nights += each
    if (item.price === null || item.price === undefined) continue
    priced += each
    total += Number(item.price) * each
  }
  const avg = priced ? Math.round((total / priced) * 100) / 100 : null
  return { nights, avg }
})

const current = computed(() => MODULES.find((entry) => entry.id === active.value) ?? MODULES[0])

function countOf(id: ModuleId) {
  if (id === 'timeline') return timelineItems.value.length
  if (id === 'graph') return (trip.value?.destinations ?? []).length
  if (id === 'ledger')
    return items.value.filter((item) => item.kind === 'lodging' || item.kind === 'transport').length
  return items.value.filter((item) => item.kind === id).length
}

/** 当前模块按天分组；没有日期的落到最后一组 */
const moduleGroups = computed(() => {
  // 时间线按天分组、住宿平铺成卡片，它们都不走下面的按 kind 分组
  if (active.value === 'timeline' || active.value === 'lodging') return []
  const kind = active.value
  const list = items.value
    .filter((item) => item.kind === kind)
    .sort((a, b) => {
      // 先按日期（没日期的沉到最后），当天内按开始时间，时间缺失的排后面
      const aDate = a.date || '9999-12-31'
      const bDate = b.date || '9999-12-31'
      if (aDate !== bDate) return aDate.localeCompare(bDate)
      const aTime = a.startTime || '99:99'
      const bTime = b.startTime || '99:99'
      if (aTime !== bTime) return aTime.localeCompare(bTime)
      return a.createdAt.localeCompare(b.createdAt)
    })

  const groups: { key: string; label: string; day: number; items: TripItem[] }[] = []
  const startParsed = parseDate(trip.value?.startDate)
  for (const item of list) {
    const key = item.date || ''
    let group = groups.find((entry) => entry.key === key)
    if (!group) {
      const parsed = parseDate(key)
      const day =
        parsed && startParsed
          ? Math.round((parsed.getTime() - startParsed.getTime()) / 86400000) + 1
          : 0
      group = {
        key,
        day,
        label: parsed ? `第 ${day} 天 · ${formatDate(key)} ${weekday(key)}` : '未排期',
        items: [],
      }
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
})

/** 地点模块按城市分组：先按 trip.cities 的顺序，未分配的放最后 */
const cityGroups = computed(() => {
  const cities = trip.value?.cities ?? []
  const order = new Map(cities.map((city, index) => [city.id, index]))
  const places = items.value.filter((item) => item.kind === 'place')

  const groups = new Map<
    string,
    { key: string; label: string; items: TripItem[]; city?: (typeof cities)[number] }
  >()
  for (const city of cities) {
    groups.set(city.id, { key: city.id, label: city.name, items: [], city })
  }
  groups.set('', { key: '', label: '未分配城市', items: [] })

  for (const item of places) {
    const key = item.cityId && groups.has(item.cityId) ? item.cityId : ''
    groups.get(key)!.items.push(item)
  }

  const sortItems = (list: TripItem[]) =>
    list.sort((a, b) => {
      if (!a.date && !b.date) return a.createdAt.localeCompare(b.createdAt)
      if (!a.date) return 1
      if (!b.date) return -1
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      return (a.startTime || '99:99').localeCompare(b.startTime || '99:99')
    })

  return [...groups.values()]
    .map((group) => ({ ...group, items: sortItems(group.items) }))
    .filter((group) => group.key !== '' || group.items.length)
    .sort((a, b) => {
      if (a.key === '') return 1
      if (b.key === '') return -1
      return (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99)
    })
})

const showCityDialog = ref(false)
const cityEditing = ref<City | null>(null)

/** 地点模块按城市分组，其余模块按天分组 */

const flashText = ref('')
let flashTimer: number | undefined
function flash(message: string) {
  flashText.value = message
  if (flashTimer) window.clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => (flashText.value = ''), 3200)
}

const activeCityKey = ref('')
const pickingPlace = ref<TripItem | null>(null)

/** 地图对准的城市：默认第一组（有城市的优先） */
const activeCity = computed(() => {
  const groups = cityGroups.value
  if (!groups.length) return null
  const hit = groups.find((group) => group.key && group.key === activeCityKey.value)
  return hit || groups.find((group) => group.key) || groups[0]
})

/** 某个城市「待了哪几天」：归到它的地点日期，加上进出它的交通日期，取最早与最晚 */
function cityStayDates(label: string, own: TripItem[]): string[] {
  const name = normalizePlaceName(label)
  const dates = own.map((item) => item.date).filter((date): date is string => Boolean(date))
  if (!name) return dates
  for (const item of items.value) {
    if (item.kind !== 'transport' || !item.date) continue
    const from = normalizePlaceName(item.from)
    const to = normalizePlaceName(item.to)
    if (from.includes(name) || to.includes(name)) dates.push(item.date)
  }
  return dates.sort()
}

/** 出发城市名（normalize 过）：地图上「家 → 第一站」那一段不用画 */
const mapOriginNames = computed(() =>
  (trip.value?.origins ?? []).map((place) => normalizePlaceName(place.name)),
)
const mapReturnNames = computed(() =>
  (trip.value?.returns ?? []).map((place) => normalizePlaceName(place.name)),
)

const mapCities = computed(() => {
  const cities = cityGroups.value.filter((group) => group.key)
  // 行程是从起点出发的：有起点的城市排最前，其余保持原来的顺序
  const originNames = mapOriginNames.value
  const ordered = originNames.length
    ? [...cities].sort((a, b) => {
        const ai = originNames.indexOf(a.label)
        const bi = originNames.indexOf(b.label)
        if (ai === -1 && bi === -1) return 0
        if (ai === -1) return 1
        if (bi === -1) return -1
        return ai - bi
      })
    : cities
  return ordered.map((group, index) => {
    const dates = cityStayDates(group.label, group.items)
    const from = dates[0]
    const to = dates[dates.length - 1]
    const short = (date: string) => {
      const [, month, day] = date.split('-')
      return `${Number(month)}/${Number(day)}`
    }
    const stayText = from ? (to && to !== from ? `${short(from)} – ${short(to)}` : short(from)) : ''
    return {
      key: group.key as string,
      label: group.label,
      index: index + 1,
      stayText,
      items: group.items,
    }
  })
})

watch(
  cityGroups,
  (groups) => {
    if (!groups.length) {
      activeCityKey.value = ''
      return
    }
    const stillThere = groups.some((group) => group.key && group.key === activeCityKey.value)
    if (!stillThere) activeCityKey.value = groups.find((group) => group.key)?.key || ''
  },
  { immediate: true },
)

function pickCity(key: string) {
  activeCityKey.value = key
}

/* 手机上的城市卡是横向轮播：原生滚动条藏起来，用一排小圆点指示（当前那页是短横线） */
const cityRail = ref<HTMLElement | null>(null)
const railIndex = ref(0)

function onCityRailScroll() {
  const el = cityRail.value
  if (!el || !el.clientWidth) return
  railIndex.value = Math.min(
    Math.max(Math.round(el.scrollLeft / el.clientWidth), 0),
    Math.max(cityGroups.value.length - 1, 0),
  )
}

function scrollToCity(index: number) {
  const el = cityRail.value
  if (!el) return
  el.scrollTo({ left: el.clientWidth * index, behavior: 'smooth' })
  railIndex.value = index
}

async function placeMapPick(lng: number, lat: number) {
  const target = pickingPlace.value
  if (!target) return
  try {
    await api.updateItem(props.tripId, target.id, { lat, lng })
    pickingPlace.value = null
    flash(target.title ? `已给「${target.title}」标好位置` : '已标好位置')
    await load()
  } catch (err) {
    flash(err instanceof Error ? err.message : '坐标没存上')
  }
}

function cityRoleList(name: string) {
  return name ? cityRoles(name) : []
}

/** 折叠状态存进行程：换台设备、或者下次打开还是原样 */
async function toggleCity(cityId: string, open: boolean) {
  const city = (trip.value?.cities ?? []).find((item) => item.id === cityId)
  if (!city || city.open === open) return
  city.open = open
  try {
    await api.updateCity(props.tripId, cityId, { open })
  } catch (err) {
    city.open = !open
    flash(err instanceof Error ? err.message : '折叠状态没存上')
  }
}

const activityPhotoInput = ref<HTMLInputElement | null>(null)
const activityPhotoTarget = ref<TripItem | null>(null)

function pickActivityPhoto(item: TripItem) {
  activityPhotoTarget.value = item
  activityPhotoInput.value?.click()
}

async function onActivityPhotoPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const item = activityPhotoTarget.value
  input.value = ''
  if (file && item) await addItemPhoto(item, file)
}

async function addItemPhoto(item: TripItem, file: File) {
  try {
    const blob = await shrinkImage(file, 1600)
    await api.addItemPhoto(props.tripId, item.id, blob)
    await load()
  } catch (err) {
    flash(err instanceof Error ? err.message : '图片没传上')
  }
}

async function removeItemPhoto(item: TripItem, name: string) {
  try {
    await api.removeItemPhoto(props.tripId, item.id, name)
    await load()
  } catch (err) {
    flash(err instanceof Error ? err.message : '没删掉')
  }
}

async function uploadItemPhoto(item: TripItem, file: File) {
  try {
    const blob = await shrinkImage(file, 1600)
    await api.uploadItemPhoto(props.tripId, item.id, blob)
    await load()
    flash('头图已更新')
  } catch (err) {
    flash(err instanceof Error ? err.message : '图片没传上')
  }
}

async function uploadPlacePhoto(itemId: string, file: File) {
  try {
    const blob = await shrinkImage(file)
    await api.uploadItemPhoto(props.tripId, itemId, blob)
    await load()
    flash('地点头图已更新')
  } catch (err) {
    flash(err instanceof Error ? err.message : '图片没传上')
  }
}

async function uploadCityPhoto(cityId: string, file: File) {
  try {
    const blob = await shrinkImage(file)
    await api.uploadCityPhoto(props.tripId, cityId, blob)
    await load()
    flash('城市图片已更新')
  } catch (err) {
    flash(err instanceof Error ? err.message : '图片没传上')
  }
}

function attachmentUrl(name: string) {
  return api.attachmentUrl(props.tripId, name)
}

const listGroups = computed(() => (active.value === 'place' ? [] : moduleGroups.value))

/** 备选方案还没买，不进记账 */
const ledgerItems = computed(() => items.value.filter((item) => !item.backup))

const cities = computed(() => trip.value?.cities ?? [])

const status = computed(() => tripStatus(trip.value?.startDate, trip.value?.endDate))
const statusVariant = computed(() => (status.value === 'past' ? 'secondary' : 'soft'))

async function onTripSaved() {
  showTripDialog.value = false
  await load()
}

function isTransport(item: TripItem) {
  return item.kind === 'transport'
}

/** 时间线上的「大项」用它自己的图标（lucide 单色，跟着模块色走）。 */
function bigIcon(item: TripItem) {
  return modeOf(item.mode) === 'rail' ? TrainFront : Plane
}

/** 飞机、高铁这类「大项」在时间线上占一块方形图标位。 */
function isBigTransport(item: TripItem) {
  if (item.kind !== 'transport') return false
  const mode = modeOf(item.mode)
  return mode === 'flight' || mode === 'rail'
}

function rowTitle(item: TripItem) {
  return isTransport(item) ? `${item.from || '未填起点'} → ${item.to || '未填终点'}` : item.title
}

/** 这一行卡片顶部是否还有「类型/子类/编号」那一行（住宿的入住/退房卡没有） */
function hasRowHeader(row: { item: TripItem; stay?: StayRole | null }) {
  const isStayCard = row.stay === 'checkin' || row.stay === 'checkout'
  const chip = !isStayCard && !isBigTransport(row.item)
  const sub = Boolean(rowSub(row.item)) && !isBigTransport(row.item)
  return chip || sub || Boolean(row.item.code)
}

function rowSub(item: TripItem) {
  if (item.kind === 'transport') return MODE_META[modeOf(item.mode)].label
  if (item.kind === 'activity') return CATEGORY_META[categoryOf(item.category)].label
  if (item.kind === 'place') {
    const label = PLACE_KIND_LABEL[placeKindOf(item.placeKind)]
    return label === '其他' ? '' : label
  }
  return ''
}

const placeItems = computed(() => items.value.filter((item) => item.kind === 'place'))

const placeById = computed(() => {
  const map = new Map<string, TripItem>()
  for (const item of items.value) if (item.kind === 'place') map.set(item.id, item)
  return map
})

function placeOf(item: TripItem) {
  if (!item.placeId) return undefined
  return placeById.value.get(item.placeId)
}

function rowMetaParts(item: TripItem) {
  const parts: string[] = []
  if (item.kind === 'lodging') {
    const nights = nightCount(item.date, item.endDate)
    if (item.startTime) parts.push(`${item.startTime} 入住`)
    if (item.endDate) {
      parts.push(`${formatDate(item.endDate)}${item.endTime ? ` ${item.endTime}` : ''} 退房`)
    }
    if (nights) parts.push(`住 ${nights} 晚`)
    if (item.bookedBy) parts.push(`${item.bookedBy} 订`)
  }
  const place = placeOf(item)
  if (item.address && !(place && item.address === place.title)) parts.push(item.address)
  if (item.confirmation) parts.push(`确认号 ${item.confirmation}`)
  if (item.notes) parts.push(item.notes)
  // 旧的 address 和 notes 偶尔会存同一句话，去个重
  return parts.filter((part, index) => parts.indexOf(part) === index)
}

function minutesBetween(from: string, to: string) {
  const [h1, m1] = from.split(':').map(Number)
  const [h2, m2] = to.split(':').map(Number)
  if ([h1, m1, h2, m2].some((n) => Number.isNaN(n))) return 0
  return h2 * 60 + m2 - (h1 * 60 + m1)
}

function durationOf(item: TripItem) {
  if (!item.startTime || !item.endTime) return ''
  const total = minutesBetween(item.startTime, item.endTime)
  if (total <= 0) return ''
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? `${h} 小时${m ? ` ${m} 分` : ''}` : `${m} 分钟`
}

function nightsOf(item: TripItem) {
  const total = minutesBetween(item.startTime || '00:00', item.endTime || '')
  if (total <= 0) return ''
  const nights = Math.max(1, Math.round(total / 60 / 24))
  return `${nights} 晚`
}

function moduleMeta(item: TripItem) {
  const signature = rowRight(item)
  return rowMetaParts(item).filter((part) => part !== signature)
}

function rowRight(item: TripItem) {
  if (item.kind === 'activity') {
    const place = placeOf(item)
    if (place && item.address === place.title) return ''
  }
  if (item.kind === 'transport') return durationOf(item)
  if (item.kind === 'lodging') {
    const nights = nightCount(item.date, item.endDate)
    const hasPrice = item.price !== null && item.price !== undefined
    const total =
      hasPrice && nights ? ` · ¥${Math.round(Number(item.price) * nights * 100) / 100}` : ''
    if (item.endDate) return `${formatDate(item.endDate)}退房${total}`
    return item.endTime ? `退房 ${item.endTime}` : ''
  }
  if (item.kind === 'place' || item.kind === 'activity') return item.address || ''
  return ''
}

onMounted(() => {
  load()
  window.addEventListener('hashchange', syncModule)
})
onBeforeUnmount(() => window.removeEventListener('hashchange', syncModule))

/** 浏览器标签页跟着当前行程走，回首页/退出时恢复 */
watch(
  () => trip.value?.title,
  (title) => {
    document.title = title ? `${title} · WeTravel` : 'WeTravel'
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  document.title = 'WeTravel'
})
watch(
  () => props.tripId,
  () => {
    load()
    syncModule()
  },
)
</script>

<style scoped>
.nav-item {
  color: var(--muted-foreground);
}
.nav-item .nav-icon {
  color: var(--m);
  opacity: 0.72;
  transition: opacity 150ms;
}
.nav-item:hover {
  background: color-mix(in srgb, var(--m) 7%, transparent);
  color: var(--foreground);
}
.nav-item:hover .nav-icon {
  opacity: 1;
}
.nav-item.is-active {
  background: color-mix(in srgb, var(--m) 13%, transparent);
  color: color-mix(in srgb, var(--m) 86%, #000);
  font-weight: 500;
}
.nav-item.is-active .nav-icon {
  opacity: 1;
}
.kind-chip {
  background: color-mix(in srgb, var(--k) 12%, transparent);
  color: var(--k-text, var(--k));
}
.nav-count {
  color: var(--muted-foreground);
}
.nav-item.is-active .nav-count {
  color: var(--foreground);
}
</style>

<template>
  <input
    ref="activityPhotoInput"
    type="file"
    accept="image/*"
    class="hidden"
    @change="onActivityPhotoPicked"
  />
  <div class="flex h-full min-h-0 flex-col md:flex-row">
    <!-- 左栏：模块导航 -->
    <aside
      class="shrink-0 border-b border-border md:flex md:w-[248px] md:flex-col md:overflow-y-auto md:border-r md:border-b-0"
    >
      <div class="hidden px-5 pt-6 md:block">
        <a
          class="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground no-underline hover:text-foreground"
          href="#/"
        >
          <AppIcon name="reply" :size="14" />
          全部行程
        </a>
        <h1 class="mt-3 text-[19px] leading-snug font-semibold tracking-tight">
          {{ trip?.title || '…' }}
        </h1>
        <p class="num mt-1 text-[12px] text-muted-foreground">
          {{ formatRange(trip?.startDate, trip?.endDate) }}
        </p>
        <RouteLine
          v-if="trip && (trip.origins.length || trip.destinations.length || trip.returns?.length)"
          class="mt-2 text-[12.5px]"
          :origins="trip.origins"
          :destinations="trip.destinations"
          hide-returns
        />
        <div class="mt-3 flex items-center gap-2">
          <Badge :variant="statusVariant" class="text-[11px] font-normal">{{
            STATUS_LABEL[status]
          }}</Badge>
          <span class="num text-[11.5px] text-muted-foreground">{{ items.length }} 个子项</span>
        </div>
      </div>

      <!-- 手机：一行标题 -->
      <div class="flex items-center gap-2 px-4 pt-3 pb-2 md:hidden">
        <a class="text-[12.5px] text-muted-foreground no-underline" href="#/">←</a>
        <span class="min-w-0 flex-1 truncate text-[13px] font-medium">{{
          trip?.title || '…'
        }}</span>
        <Badge :variant="statusVariant" class="text-[11px] font-normal">{{
          STATUS_LABEL[status]
        }}</Badge>
      </div>

      <nav
        class="flex gap-0.5 overflow-x-auto px-1.5 pb-2 md:flex-col md:gap-0.5 md:overflow-visible md:px-3 md:pt-5 md:pb-3"
        aria-label="行程模块"
      >
        <button
          v-for="entry in MODULES"
          :key="entry.id"
          type="button"
          class="nav-item inline-flex shrink-0 items-center justify-center gap-1 rounded-md px-2 py-2 text-[12px] whitespace-nowrap transition-colors md:w-full md:justify-start md:gap-2 md:px-[18px] md:text-[13px]"
          :class="{ 'is-active': active === entry.id }"
          :style="{ '--m': MODULE_VAR[entry.id] }"
          :aria-current="active === entry.id ? 'page' : undefined"
          @click="setModule(entry.id)"
        >
          <component :is="entry.icon" class="nav-icon hidden size-4 shrink-0 md:block" />
          <span>{{ entry.label }}</span>
          <span class="nav-count num ml-auto hidden pl-2 text-[11.5px] md:inline">{{
            countOf(entry.id)
          }}</span>
        </button>
      </nav>

      <div class="mt-auto hidden gap-2 px-4 pt-6 pb-5 md:flex">
        <Button
          variant="outline"
          size="sm"
          as="a"
          :href="api.exportUrl(props.tripId)"
          download
          aria-label="导出这趟行程"
        >
          <AppIcon name="download" :size="15" />
          导出
        </Button>
        <Button v-if="!readOnly" variant="outline" size="sm" @click="showTripDialog = true">
          <AppIcon name="pencil" :size="15" />
          编辑
        </Button>
      </div>
    </aside>

    <!-- 右栏：模块内容 -->
    <section
      class="relative flex min-h-0 flex-1 flex-col"
      :style="{ '--m': MODULE_VAR[current.id] }"
    >
      <header class="shrink-0 border-b border-border">
        <div
          class="mx-auto flex w-full max-w-[1180px] items-center justify-between gap-3 px-4 py-3 md:px-7 md:py-4"
        >
          <div class="min-w-0">
            <h2 class="flex items-center gap-2 text-[15px] font-medium">
              <span
                class="size-2 shrink-0 rounded-full"
                :style="{ background: 'var(--m)' }"
                aria-hidden="true"
              />
              {{ current.label }}
            </h2>
            <p class="mt-0.5 hidden truncate text-[12.5px] text-muted-foreground sm:block">
              {{ current.hint }}
            </p>
            <p
              v-if="active === 'lodging' && lodgingStats"
              class="num mt-1 text-[12.5px] text-muted-foreground"
            >
              共 {{ lodgingStats.nights }} 晚<template v-if="lodgingStats.avg !== null">
                · 均价 ¥{{ lodgingStats.avg }} / 晚</template
              >
            </p>
          </div>
          <div class="flex flex-none items-center gap-2">
            <Button
              v-if="!readOnly && active === 'place'"
              variant="outline"
              size="sm"
              @click="
                cityEditing = null;
                showCityDialog = true
              "
            >
              <AppIcon name="signpost" :size="15" />
              城市
            </Button>
            <Button
              v-if="!readOnly && active === 'graph'"
              variant="outline"
              size="sm"
              @click="journeyDialog = null"
            >
              <AppIcon name="route" :size="15" />
              新建行程
            </Button>
            <Button
              v-if="!readOnly && active !== 'ledger'"
              size="sm"
              :style="{ background: 'var(--m)', borderColor: 'var(--m)', color: 'var(--m-fg)' }"
              @click="active === 'graph' ? (showTripDialog = true) : openCreate()"
            >
              <AppIcon :name="active === 'graph' ? 'pencil' : 'circle-plus'" :size="16" />
              {{ current.action }}
            </Button>
          </div>
        </div>
      </header>

      <p
        v-if="error"
        class="mx-4 mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm text-destructive md:mx-7"
        role="alert"
      >
        {{ error }}
      </p>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <div v-if="loading" class="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-7">
          <div class="h-[220px] animate-pulse rounded-xl bg-secondary/60" aria-hidden="true" />
          <p class="sr-only" role="status">正在读取行程…</p>
        </div>

        <!-- 路线图 -->
        <div
          v-else-if="trip && active === 'ledger'"
          class="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-7 md:py-8"
        >
          <LedgerPane :items="ledgerItems" />
        </div>

        <div
          v-else-if="trip && active === 'graph'"
          class="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-7 md:py-8"
        >
          <section v-if="journeys.length" class="mb-8">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border pb-2">
              <h3 class="text-[14px] font-medium text-foreground">行程</h3>
              <span class="num text-[11.5px] text-muted-foreground">{{ journeys.length }}</span>
            </div>

            <ul class="mt-3 flex flex-col gap-3">
              <li
                v-for="journey in journeys"
                :key="journey.id"
                class="group rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-line-2"
              >
                <div class="flex items-center gap-2">
                  <h4 class="min-w-0 flex-1 truncate text-[14.5px] font-medium">
                    {{ journey.title || '未命名行程' }}
                  </h4>
                  <span class="num shrink-0 text-[11.5px] text-muted-foreground">
                    {{ journeyStops(journey).length }} 站
                  </span>
                  <div
                    v-if="!readOnly"
                    class="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100"
                  >
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="编辑行程"
                      @click="journeyDialog = journey"
                    >
                      <AppIcon name="pencil" :size="16" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="删除行程"
                      @click="removingJourney = journey"
                    >
                      <AppIcon name="trash" :size="16" />
                    </Button>
                  </div>
                </div>

                <div class="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
                  <template v-for="(stop, index) in journeyStops(journey)" :key="stop.id">
                    <span
                      v-if="index"
                      class="text-[11px] text-muted-foreground/70"
                      aria-hidden="true"
                      >→</span
                    >
                    <span
                      class="inline-flex max-w-[15rem] items-center gap-1 rounded-full bg-secondary/60 px-2 py-0.5 text-[12px]"
                    >
                      <component
                        :is="iconOf(stop)"
                        class="size-3.5 shrink-0 text-ink-2"
                        aria-hidden="true"
                      />
                      <span class="truncate">{{ stop.title }}</span>
                    </span>
                  </template>
                  <span
                    v-if="!journeyStops(journey).length"
                    class="text-[12px] text-muted-foreground"
                  >
                    还没有节点，点右侧铅笔排一遍。
                  </span>
                </div>
              </li>
            </ul>
          </section>

          <RouteGraph
            :origins="trip.origins"
            :destinations="trip.destinations"
            :returns="trip.returns ?? []"
            :editable="!readOnly"
            @move="moveDestination"
          />
          <p class="mt-8 text-[12px] text-muted-foreground">
            沿途城市按行程里的顺序单向串起来，用节点右上角的箭头调整先后；终点里与目的地重名的城市不重复画。起点和终点是同一个城市时，会从最后一站画一条虚线绕回起点，标着「回到起点」，不会把这座城市画两遍。
          </p>
        </div>

        <!-- 时间线 -->
        <div
          v-else-if="trip && active === 'timeline'"
          class="mx-auto w-full max-w-[1180px] px-4 py-5 md:px-7 md:py-6"
        >
          <section v-for="day in days" :key="day.date" class="mt-10 first:mt-0">
            <div
              class="sticky top-0 z-10 flex items-center gap-3 border-b border-border bg-background/95 pb-2.5 backdrop-blur-sm"
            >
              <span
                class="num text-[27px] leading-none font-medium"
                :style="{ color: 'var(--m)' }"
                >{{ day.date.slice(8, 10) }}</span
              >
              <div class="leading-tight">
                <p class="num text-[14px] font-medium">
                  <template v-if="day.index">第 {{ day.index }} 天 · </template
                  >{{ formatDate(day.date) }}
                </p>
                <p class="mt-0.5 text-[12px] text-muted-foreground">{{ weekday(day.date) }}</p>
              </div>
              <Button
                v-if="!readOnly"
                variant="ghost"
                size="sm"
                class="ml-auto text-muted-foreground hover:text-foreground"
                @click="openCreate(day.date)"
              >
                <AppIcon name="circle-plus" :size="15" />
                加在这天
              </Button>
            </div>

            <ol v-if="day.rows.length" class="mt-3">
              <li
                v-for="(row, index) in day.rows"
                :key="row.key"
                class="group grid grid-cols-[52px_20px_minmax(0,1fr)] gap-x-2.5 pb-2 md:grid-cols-[60px_22px_minmax(0,1fr)] md:gap-x-3"
              >
                <div
                  class="num pt-[14px] text-right text-[13px] leading-none font-medium text-ink-2"
                >
                  <template v-if="row.stay === 'checkout'">{{
                    row.item.endTime || '退房'
                  }}</template>
                  <span v-else-if="row.stay === 'stay'" class="text-[11.5px]">续住</span>
                  <template v-else-if="row.item.startTime">{{ row.item.startTime }}</template>
                  <span v-else-if="row.stay === 'checkin'" class="text-[11.5px]">入住</span>
                  <template v-else>—</template>
                </div>

                <div class="relative flex justify-center" aria-hidden="true">
                  <span
                    v-if="index < day.rows.length - 1"
                    class="absolute top-[26px] bottom-0 w-px bg-border"
                  />
                  <span
                    class="relative mt-[18px] size-2.5 rounded-full ring-4 ring-background"
                    :class="
                      row.item.kind === 'place'
                        ? 'bg-muted-foreground/40'
                        : row.item.kind === 'note'
                          ? 'bg-muted-foreground/25'
                          : 'bg-primary'
                    "
                  />
                </div>

                <div
                  class="relative min-w-0 max-w-[620px] justify-self-start rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-soft transition-[transform,box-shadow,border-color] hover:-translate-y-0.5 hover:border-line-2 hover:shadow-lift focus-within:border-line-2"
                >
                  <div
                    class="flex flex-wrap gap-2.5"
                    :class="row.stay === 'checkin' || row.stay === 'checkout' ? 'items-start' : ''"
                  >
                    <div
                      v-if="
                        row.stay === 'checkin' ||
                        row.stay === 'checkout' ||
                        isBigTransport(row.item)
                      "
                      class="relative size-[54px] shrink-0 overflow-hidden rounded-lg"
                      :style="{
                        background:
                          row.stay === 'checkin' || row.stay === 'checkout'
                            ? 'color-mix(in srgb, var(--m-lodging) 14%, transparent)'
                            : 'color-mix(in srgb, var(--m-transport) 14%, transparent)',
                      }"
                    >
                      <img
                        v-if="row.item.photo"
                        :src="attachmentUrl(row.item.photo)"
                        alt=""
                        class="size-full object-cover"
                      />
                      <component
                        :is="bigIcon(row.item)"
                        v-else-if="isBigTransport(row.item)"
                        class="absolute inset-x-0 top-[7px] mx-auto size-[22px]"
                        :style="{ color: 'var(--m-transport)' }"
                        :stroke-width="1.8"
                      />
                      <span
                        v-if="row.item.photo"
                        class="absolute inset-x-0 bottom-0 bg-black/55 pt-[2px] pb-[3px] text-center text-[11px] leading-[1.2] text-white"
                        >{{ row.stay === 'checkin' ? '入住' : '退房' }}</span
                      >
                      <span
                        v-else-if="isBigTransport(row.item)"
                        class="absolute inset-x-0 bottom-0 bg-black/60 pt-[2px] pb-[3px] text-center text-[11px] leading-[1.2] text-white"
                        >{{ rowSub(row.item) }}</span
                      >
                      <span
                        v-else
                        class="absolute inset-x-0 top-[19px] text-center text-[13px] leading-none font-medium"
                        :style="{ color: 'var(--m-lodging-text)' }"
                        >{{ row.stay === 'checkin' ? '入住' : '退房' }}</span
                      >
                    </div>
                    <div class="relative min-w-0 flex-1">
                      <div
                        v-if="hasRowHeader(row)"
                        class="flex flex-wrap items-center gap-x-2 gap-y-1 pr-24"
                      >
                        <span
                          v-if="
                            row.stay !== 'checkin' &&
                            row.stay !== 'checkout' &&
                            !isBigTransport(row.item)
                          "
                          class="kind-chip inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] leading-5"
                          :style="{
                            '--k': KIND_BG[row.item.kind],
                            '--k-text': KIND_VAR[row.item.kind],
                          }"
                        >
                          <component :is="iconOf(row.item)" class="size-3.5" />
                          {{ KIND_LABEL[row.item.kind] }}
                        </span>
                        <span
                          v-if="rowSub(row.item) && !isBigTransport(row.item)"
                          class="text-[12px] text-muted-foreground"
                          >{{ rowSub(row.item) }}</span
                        >
                        <span
                          v-if="row.item.code"
                          class="num text-[12.5px] text-muted-foreground"
                          >{{ row.item.code }}</span
                        >
                      </div>
                      <p
                        class="text-[15.5px] leading-snug font-medium"
                        :class="hasRowHeader(row) ? 'mt-1.5' : ''"
                      >
                        <template v-if="isTransport(row.item)">
                          {{ row.item.from || '未填起点' }}
                          <span class="px-1.5 text-muted-foreground">→</span>
                          {{ row.item.to || '未填终点' }}
                          <span
                            v-if="row.item.endTime && !isBigTransport(row.item)"
                            class="num whitespace-nowrap pl-1.5 text-[12.5px] font-normal text-muted-foreground"
                          >
                            {{ row.item.endTime }} 抵达
                          </span>
                        </template>
                        <template v-else>{{ row.item.title }}</template>
                      </p>

                      <p
                        v-if="isBigTransport(row.item)"
                        class="num mt-1.5 flex items-baseline gap-1.5 text-[15px] font-medium text-foreground"
                      >
                        <span>{{ row.item.startTime || '--:--' }}</span>
                        <span class="text-[12px] font-normal text-muted-foreground">出发</span>
                        <span class="px-0.5 text-muted-foreground/70">—</span>
                        <span>{{ row.item.endTime || '--:--' }}</span>
                        <span class="text-[12px] font-normal text-muted-foreground">抵达</span>
                      </p>

                      <p
                        v-if="rowMetaParts(row.item).length"
                        class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground"
                      >
                        <span v-for="part in rowMetaParts(row.item)" :key="part">{{ part }}</span>
                      </p>

                      <PhotoCarousel
                        v-if="active === 'activity' && row.item.photos?.length"
                        :photos="row.item.photos ?? []"
                        :photo-url="attachmentUrl"
                        :editable="!readOnly"
                        :max="10"
                        @add="(file) => addItemPhoto(row.item, file)"
                        @remove="(name) => removeItemPhoto(row.item, name)"
                      />
                    </div>
                    <div
                      class="flex flex-none gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-sm:mt-1 max-sm:w-full max-sm:justify-end max-sm:opacity-100"
                    >
                      <Button
                        v-if="!readOnly"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="复制子项"
                        @click="openDuplicate(row.item)"
                      >
                        <Copy class="size-4" />
                      </Button>
                      <Button
                        v-if="!readOnly"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="编辑子项"
                        @click="openEdit(row.item)"
                      >
                        <AppIcon name="pencil" :size="16" />
                      </Button>
                      <Button
                        v-if="!readOnly"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="删除子项"
                        @click="removing = row.item"
                      >
                        <AppIcon name="trash" :size="16" />
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
            </ol>
            <p
              v-else
              class="mt-3 rounded-md border border-dashed border-border px-4 py-3 text-center text-[12.5px] text-muted-foreground"
            >
              这一天还空着。
            </p>
          </section>

          <section v-if="unscheduled.length" class="mt-10">
            <div class="flex items-center gap-3 border-b border-border pb-2.5">
              <span class="num text-[26px] leading-none text-primary">—</span>
              <div class="leading-tight">
                <h2 class="text-[14px] font-medium">未排期</h2>
                <p class="mt-0.5 text-[12px] text-muted-foreground">还没落到某一天</p>
              </div>
            </div>
            <div class="mt-3 flex flex-col gap-2">
              <article
                v-for="item in unscheduled"
                :key="item.id"
                class="group flex max-w-[620px] items-start gap-3 self-start rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-soft transition-[transform,box-shadow,border-color] hover:-translate-y-0.5 hover:border-line-2 hover:shadow-lift"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span
                      class="kind-chip inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] leading-5"
                      :style="{ '--k': KIND_BG[item.kind], '--k-text': KIND_VAR[item.kind] }"
                    >
                      <component :is="iconOf(item)" class="size-3.5" />
                      {{ KIND_LABEL[item.kind] }}
                    </span>
                    <span v-if="rowSub(item)" class="text-[12px] text-muted-foreground">{{
                      rowSub(item)
                    }}</span>
                    <span v-if="item.code" class="num text-[12.5px] text-muted-foreground">{{
                      item.code
                    }}</span>
                  </div>
                  <p class="mt-1.5 text-[15.5px] leading-snug font-medium">{{ rowTitle(item) }}</p>
                  <p
                    v-if="rowMetaParts(item).length"
                    class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground"
                  >
                    <span v-for="part in rowMetaParts(item)" :key="part">{{ part }}</span>
                  </p>
                </div>
                <div
                  class="flex flex-none gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100"
                >
                  <Button
                    v-if="!readOnly && active === 'activity' && !item.photos?.length"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="加配图"
                    @click="pickActivityPhoto(item)"
                  >
                    <ImagePlus class="size-4" />
                  </Button>
                  <Button
                    v-if="!readOnly"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="复制子项"
                    @click="openDuplicate(item)"
                  >
                    <Copy class="size-4" />
                  </Button>
                  <Button
                    v-if="!readOnly"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="编辑子项"
                    @click="openEdit(item)"
                  >
                    <AppIcon name="pencil" :size="16" />
                  </Button>
                  <Button
                    v-if="!readOnly"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="删除子项"
                    @click="removing = item"
                  >
                    <AppIcon name="trash" :size="16" />
                  </Button>
                </div>
              </article>
            </div>
          </section>
        </div>

        <!-- 单个模块 -->
        <div v-else-if="trip" class="mx-auto w-full max-w-[1180px] px-4 py-5 md:px-7 md:py-6">
          <div v-if="active === 'lodging' && lodgingItems.length" class="flex flex-col gap-3 pb-2">
            <LodgingCard
              v-for="item in lodgingItems"
              :key="item.id"
              :item="item"
              :editable="!readOnly"
              :photo-url="attachmentUrl"
              @edit="openEdit(item)"
              @duplicate="openDuplicate(item)"
              @remove="removing = item"
              @upload-photo="(file) => uploadItemPhoto(item, file)"
            />
          </div>

          <div
            v-if="
              !listGroups.length &&
              !(active === 'lodging' && lodgingItems.length) &&
              !(active === 'place' && cityGroups.length)
            "
            class="mt-10 flex flex-col items-center gap-3 text-center text-muted-foreground"
          >
            <component :is="current.icon" class="size-7 opacity-60" />
            <p class="text-sm">这个模块还空着</p>
            <p class="max-w-sm text-[12.5px]">{{ current.hint }}，记一笔就会出现在这里。</p>
            <Button v-if="!readOnly" variant="outline" size="sm" class="mt-1" @click="openCreate()">
              <AppIcon name="circle-plus" :size="15" />
              {{ current.action }}
            </Button>
          </div>

          <div
            v-if="active === 'place'"
            class="mt-3 flex flex-col gap-3 max-lg:mt-0 max-lg:gap-0 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start lg:gap-4"
          >
            <div
              ref="cityRail"
              class="no-scrollbar flex flex-col gap-3 max-lg:h-[calc(33vh-1.5rem)] max-lg:flex-row max-lg:gap-3 max-lg:overflow-x-auto max-lg:overflow-y-hidden max-lg:overscroll-x-contain max-lg:snap-x max-lg:snap-mandatory max-lg:scroll-smooth max-lg:snap-always"
              @scroll.passive="onCityRailScroll"
            >
              <CityCard
                class="max-lg:h-full max-lg:w-full max-lg:shrink-0 max-lg:snap-center max-lg:snap-always"
                v-for="group in cityGroups"
                :key="group.key || 'unassigned'"
                :trip-id="props.tripId"
                :city="group.city || { id: '', name: group.label }"
                :places="group.items"
                :roles="cityRoleList(group.label)"
                :editable="!readOnly"
                :photo-url="attachmentUrl"
                :active="activeCity?.key === group.key"
                :picking-id="pickingPlace?.id || ''"
                @activate="pickCity"
                @toggle-city="toggleCity"
                @select-place="
                  (item) => (pickingPlace = pickingPlace?.id === item.id ? null : item)
                "
                @edit-city="editCity"
                @update-note="updateCityNote"
                @upload-photo="uploadCityPhoto"
                @add-place="(cityId) => openCreate(undefined, 'place', cityId)"
                @delete-city="(cityId) => askRemoveCity(cityId, group.label)"
                @edit-item="openEdit"
                @duplicate-item="openDuplicate"
                @remove-item="(item) => (removing = item)"
                @upload-place-photo="uploadPlacePhoto"
              />
              <p
                v-if="!cityGroups.length"
                class="py-10 text-center text-[13px] text-muted-foreground"
              >
                这个城市还没有具体地点。
              </p>
            </div>

            <div
              v-if="cityGroups.length > 1"
              class="flex h-6 items-center justify-center gap-1.5 lg:hidden"
            >
              <button
                v-for="(group, index) in cityGroups"
                :key="`dot-${group.key || 'unassigned'}`"
                type="button"
                class="h-1.5 rounded-full transition-all duration-200"
                :class="index === railIndex ? 'w-5 bg-foreground/70' : 'w-1.5 bg-foreground/20'"
                :aria-label="`切换到 ${group.label}`"
                :aria-current="index === railIndex ? 'true' : undefined"
                @click="scrollToCity(index)"
              />
            </div>

            <div
              v-if="cityGroups.length"
              class="max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-20 max-lg:h-[40vh] max-lg:overflow-hidden lg:sticky lg:top-4"
            >
              <div class="h-full lg:h-[640px] lg:max-h-[76vh]">
                <PlaceMap
                  :cities="mapCities"
                  :origin-names="mapOriginNames"
                  :return-names="mapReturnNames"
                  :picking="pickingPlace"
                  :editable="!readOnly"
                  @pick="placeMapPick"
                />
              </div>
              <p class="mt-2 hidden text-[11.5px] text-muted-foreground lg:block">
                <template v-if="pickingPlace">点地图给「{{ pickingPlace.title }}」标位置</template>
                <template v-else>点地点名可以在地图上标位置</template>
              </p>
            </div>
          </div>
          <section v-else v-for="group in listGroups" :key="group.key" class="mt-8 first:mt-0">
            <div class="flex items-baseline gap-2 border-b border-border pb-2">
              <h3
                class="tracking-wide"
                :class="
                  active === 'place' && group.key
                    ? 'text-[15px] font-medium text-foreground'
                    : 'text-[13px] font-medium text-foreground'
                "
              >
                {{ group.label }}
              </h3>
              <span class="num text-[11.5px] text-muted-foreground">{{ group.items.length }}</span>
              <span
                v-if="active === 'place' && group.key && cityRoles(group.label).length"
                class="flex items-center gap-1"
              >
                <span
                  v-for="role in cityRoles(group.label)"
                  :key="role"
                  class="rounded-full border border-border px-1.5 py-px text-[11px] text-muted-foreground"
                  >{{ role }}</span
                >
              </span>
              <div
                v-if="active === 'place' && group.key && !readOnly"
                class="ml-auto flex items-center gap-3"
              >
                <button
                  type="button"
                  class="inline-flex items-center gap-1 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
                  @click="openCreate(undefined, 'place', group.key)"
                >
                  <AppIcon name="circle-plus" :size="13" />
                  加地点
                </button>
                <button
                  type="button"
                  class="text-[12px] text-muted-foreground transition-colors hover:text-destructive"
                  @click="askRemoveCity(group.key, group.label)"
                >
                  删除城市
                </button>
              </div>
            </div>
            <div v-if="active === 'transport'" class="flex flex-wrap items-start gap-3 pt-3">
              <TransportTicket
                v-for="item in group.items"
                :key="item.id"
                :item="item"
                :editable="!readOnly"
                @edit="openEdit(item)"
                @duplicate="openDuplicate(item)"
                @remove="removing = item"
              />
            </div>
            <ul v-else :class="active === 'place' ? 'mt-1 grid gap-x-8 sm:grid-cols-2' : ''">
              <li
                v-for="item in group.items"
                :key="item.id"
                class="group flex items-start gap-3 py-3 transition-colors"
                :class="
                  active === 'place'
                    ? 'rounded-lg hover:bg-secondary/45'
                    : 'border-b border-border/70 last:border-b-0 hover:bg-secondary/45'
                "
              >
                <span
                  v-if="active !== 'place'"
                  class="w-[46px] shrink-0 pt-0.5 text-right text-[13px] leading-5 tabular-nums text-ink-2"
                >
                  {{ item.startTime || '—' }}
                </span>
                <span
                  v-if="active === 'place'"
                  class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"
                  aria-hidden="true"
                >
                  <component :is="iconOf(item)" class="size-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <p class="text-[15px] leading-snug font-medium">{{ rowTitle(item) }}</p>
                    <span
                      v-if="active === 'activity' && placeOf(item)"
                      class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px]"
                      :style="{
                        background: 'color-mix(in srgb, var(--m-place) 11%, transparent)',
                        color: 'var(--m-place)',
                      }"
                    >
                      <component :is="KIND_ICON.place" class="size-3.5" aria-hidden="true" />
                      去 {{ placeOf(item)?.title }}
                    </span>
                    <span v-if="rowSub(item)" class="text-[12px] text-muted-foreground">{{
                      rowSub(item)
                    }}</span>
                    <span
                      v-if="item.endTime && isTransport(item)"
                      class="num whitespace-nowrap text-[12.5px] text-muted-foreground"
                    >
                      {{ item.endTime }} 抵达
                    </span>
                  </div>
                  <p
                    v-if="item.kind === 'place' && item.address"
                    class="mt-0.5 truncate text-[12.5px] text-muted-foreground"
                  >
                    {{ item.address }}
                  </p>
                  <p
                    v-if="moduleMeta(item).length"
                    class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground"
                  >
                    <span
                      v-for="part in moduleMeta(item)"
                      :key="part"
                      class="whitespace-pre-wrap"
                      >{{ part }}</span
                    >
                  </p>

                  <PhotoCarousel
                    v-if="active === 'activity' && item.photos?.length"
                    :photos="item.photos ?? []"
                    :photo-url="attachmentUrl"
                    :editable="!readOnly"
                    :max="10"
                    @add="(file) => addItemPhoto(item, file)"
                    @remove="(name) => removeItemPhoto(item, name)"
                  />
                </div>
                <span
                  v-if="rowRight(item) && active !== 'place'"
                  class="hidden flex-none pt-0.5 text-right text-[12.5px] tabular-nums text-muted-foreground sm:block"
                  >{{ rowRight(item) }}</span
                >
                <div
                  class="flex flex-none gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100"
                >
                  <Button
                    v-if="!readOnly"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="复制子项"
                    @click="openDuplicate(item)"
                  >
                    <Copy class="size-4" />
                  </Button>
                  <Button
                    v-if="!readOnly"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="编辑子项"
                    @click="openEdit(item)"
                  >
                    <AppIcon name="pencil" :size="16" />
                  </Button>
                  <Button
                    v-if="!readOnly"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="删除子项"
                    @click="removing = item"
                  >
                    <AppIcon name="trash" :size="16" />
                  </Button>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </div>

      <div
        class="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-background via-background/85 to-transparent md:h-12"
        aria-hidden="true"
      />
    </section>

    <TripDialog
      v-if="showTripDialog && trip"
      :trip="trip"
      @close="showTripDialog = false"
      @saved="onTripSaved"
    />
    <CityDialog
      v-if="showCityDialog && trip"
      :city="cityEditing"
      :photo-url="(name) => api.attachmentUrl(trip.id, name)"
      :trip-id="props.tripId"
      :cities="cities"
      :places="[...trip.origins, ...trip.destinations, ...(trip.returns ?? [])]"
      @close="closeCityDialog"
      @saved="
        closeCityDialog();
        load()
      "
    />
    <JourneyEditor
      v-if="journeyDialog !== undefined"
      :trip-id="props.tripId"
      :items="items"
      :journey="journeyDialog"
      :journeys="journeys"
      @close="journeyDialog = undefined"
      @saved="
        journeyDialog = undefined;
        load()
      "
    />

    <div
      v-if="flashText"
      class="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-foreground px-3 py-2 text-[12.5px] text-background shadow-lg"
    >
      {{ flashText }}
    </div>

    <ConfirmDialog
      v-if="removingJourney"
      title="删除这段行程？"
      :body="`「${removingJourney.title || '未命名行程'}」只是节点链，不会删掉里面的子项。`"
      confirm-label="删除"
      @close="removingJourney = null"
      @confirm="removeJourney"
    />

    <ItemDialog
      v-if="itemDialog"
      :trip-id="props.tripId"
      :item="itemDialog.item"
      :duplicate="Boolean(itemDialog.duplicate)"
      :default-date="itemDialog.date"
      :default-kind="itemDialog.kind"
      :default-city-id="itemDialog.cityId"
      :min-date="trip?.startDate"
      :max-date="trip?.endDate"
      :cities="cities"
      :places="placeItems"
      @close="itemDialog = null"
      @saved="afterSave"
    />
    <ConfirmDialog
      v-if="removingCity"
      :title="`删除「${removingCity.name}」这个城市？`"
      body="城市会被移除，里面的地点不会删，只会退回「未分配城市」。"
      confirm-label="删除城市"
      @close="removingCity = null"
      @confirm="confirmRemoveCity"
    />
    <ConfirmDialog
      v-if="removing"
      title="删除这个子项？"
      :body="`「${removing.title}」会被删除，且不可恢复。`"
      confirm-label="删除"
      @close="removing = null"
      @confirm="confirmRemove"
    />
  </div>
</template>
