<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Textarea } from './ui/textarea'
import { Button } from './ui/button'
import { api } from '../api'
import TimeField from './TimeField.vue'
import { ACTIVITY_CATEGORIES, ITEM_KINDS, PLACE_KINDS, TRANSPORT_MODES } from '../types'
import type {
  ActivityCategory,
  City,
  ItemKind,
  PlaceKind,
  TransportMode,
  TripItem,
  TripLeg,
} from '../types'
import { CATEGORY_META, KIND_ICON, MODE_META, PLACE_KIND_META, placeKindOf } from '../kindMeta'
import { pickerDefaults, rememberPicker } from '../pickerDefaults'
import { formatDuration, formatRange, nightCount, shrinkImage } from '../utils'
import {
  METRO_CITIES,
  findMetroCity,
  findMetroLine,
  metroCityById,
  stationSpan,
} from '../data/metro'
import { ImagePlus, X } from 'lucide-vue-next'

const props = defineProps<{
  tripId: string
  item: TripItem | null
  /** 复制一条已有子项：字段都预填，但保存时走新增 */
  duplicate?: boolean
  defaultDate?: string
  /** 行程的起止日期，用来把日期选择器收在这段区间里 */
  minDate?: string
  maxDate?: string
  defaultKind?: ItemKind
  defaultCityId?: string
  cities?: City[]
  /** 「出行」可以挂到某个地点上 */
  places?: TripItem[]
}>()
/**
 * 时间拨盘是 Teleport 到 body 的浮层，落在 DialogContent 之外；
 * reka-ui 会把它当成「点到外面」而关闭弹窗，这里拦一下。
 */
function onPointerDownOutside(event: Event & { detail?: { originalEvent?: Event } }) {
  const original = (event.detail?.originalEvent ?? event) as PointerEvent | undefined
  const target = original?.target as HTMLElement | null
  if (target?.closest?.('.time-pop')) {
    event.preventDefault()
    original?.preventDefault()
  }
}

const emit = defineEmits<{ close: []; saved: [] }>()

const MODE_IDS = Object.keys(TRANSPORT_MODES) as TransportMode[]
const CATEGORY_IDS = Object.keys(ACTIVITY_CATEGORIES) as ActivityCategory[]
const PLACE_IDS = Object.keys(PLACE_KINDS) as PlaceKind[]

/* 新建时沿用上次选过的类型；编辑 / 复制则用条目自己的 */
const kind = ref<ItemKind>(
  (props.item?.kind as ItemKind) ?? props.defaultKind ?? pickerDefaults.kind,
)

/* 住宿头图：可以直接从剪贴板粘贴 */
const coverInput = ref<HTMLInputElement | null>(null)
const coverFile = ref<File | null>(null)
const coverObjectUrl = ref('')
const coverPreview = computed(() => {
  if (coverObjectUrl.value) return coverObjectUrl.value
  const name = props.item?.photo
  return name ? api.attachmentUrl(props.tripId, name) : ''
})

function takeCoverFile(file: File | null) {
  if (!file || !file.type.startsWith('image/')) return
  if (coverObjectUrl.value) URL.revokeObjectURL(coverObjectUrl.value)
  coverFile.value = file
  coverObjectUrl.value = URL.createObjectURL(file)
}

function pickCover() {
  coverInput.value?.click()
}

function onCoverPicked(event: Event) {
  const input = event.target as HTMLInputElement
  takeCoverFile(input.files?.[0] ?? null)
  input.value = ''
}

function clearCover() {
  if (coverObjectUrl.value) URL.revokeObjectURL(coverObjectUrl.value)
  coverObjectUrl.value = ''
  coverFile.value = null
}

/** 截图后 Ctrl+V / ⌘V 直接贴进来 */
function onPaste(event: ClipboardEvent) {
  if (kind.value !== 'lodging' && kind.value !== 'activity') return
  const items = event.clipboardData?.items
  if (!items) return
  const files: File[] = []
  for (let i = 0; i < items.length; i += 1) {
    const entry = items[i]
    if (entry.kind !== 'file' || !entry.type.startsWith('image/')) continue
    const file = entry.getAsFile()
    if (file) files.push(file)
  }
  if (!files.length) return
  event.preventDefault()
  if (kind.value === 'lodging') {
    takeCoverFile(files[0])
    flashHint('图片已贴进来，保存时一起上传')
    return
  }
  takeActivityPhotos(files)
}

/* 出行配图：贴进来的先挂着，保存后再逐张上传 */
const pendingPhotos = ref<{ file: File; url: string }[]>([])

function takeActivityPhotos(files: File[]) {
  const existing = props.item?.photos?.length ?? 0
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue
    if (existing + pendingPhotos.value.length >= 10) {
      flashHint('最多 10 张，多了存不下')
      break
    }
    pendingPhotos.value.push({ file, url: URL.createObjectURL(file) })
  }
  if (pendingPhotos.value.length) flashHint(`已贴 ${pendingPhotos.value.length} 张，保存后上传`)
}

function dropPendingPhoto(index: number) {
  const [gone] = pendingPhotos.value.splice(index, 1)
  if (gone) URL.revokeObjectURL(gone.url)
}

/* 弹窗开着时接住整页的粘贴，焦点在哪都行 */
onMounted(() => document.addEventListener('paste', onPaste))
onBeforeUnmount(() => document.removeEventListener('paste', onPaste))

const hint = ref('')
let hintTimer: number | undefined
function flashHint(text: string) {
  hint.value = text
  window.clearTimeout(hintTimer)
  hintTimer = window.setTimeout(() => (hint.value = ''), 2400)
}
/** 表单里的默认城市：优先取行程城市里能对上地铁字典的那个 */
function defaultMetroCityId(): string {
  for (const city of props.cities ?? []) {
    const hit = findMetroCity(city.name)
    if (hit) return hit.cityId
  }
  return ''
}

/**
 * 载入已有分段：老数据只有 line + transfer，
 * 这里把 transfer 还原成「下一段的上车站」，保证换乘站和下一段一致。
 */
function initialLegs(): TripLeg[] {
  const saved = props.item?.legs
  if (!saved?.length) {
    return [{ id: '', cityId: defaultMetroCityId(), line: '', from: '', to: '', transfer: '' }]
  }
  const legs = saved.map((leg) => ({
    id: leg.id,
    cityId: leg.cityId || defaultMetroCityId(),
    line: leg.line ?? '',
    from: leg.from ?? '',
    to: leg.to ?? '',
    transfer: leg.transfer ?? '',
  }))
  for (let i = 0; i < legs.length - 1; i += 1) {
    if (!legs[i + 1].from && legs[i].transfer) legs[i + 1].from = legs[i].transfer
  }
  return legs
}

const form = reactive({
  title: props.item?.title ?? '',
  date: props.item?.date ?? props.defaultDate ?? '',
  startTime: props.item?.startTime ?? '',
  endTime: props.item?.endTime ?? '',
  mode: (props.item?.mode || pickerDefaults.mode) as TransportMode,
  category: (props.item?.category || pickerDefaults.category) as ActivityCategory,
  placeKind: props.item?.placeKind ? placeKindOf(props.item.placeKind) : pickerDefaults.placeKind,
  cityId: props.item?.cityId || props.defaultCityId || '',
  placeId: props.item?.placeId ?? '',
  from: props.item?.from ?? '',
  to: props.item?.to ?? '',
  fromTerminal: props.item?.fromTerminal ?? '',
  toTerminal: props.item?.toTerminal ?? '',
  code: props.item?.code ?? '',
  address: props.item?.address ?? '',
  confirmation: props.item?.confirmation ?? '',
  counter: props.item?.counter ?? '',
  gate: props.item?.gate ?? '',
  seat: props.item?.seat ?? '',
  baggage: props.item?.baggage ?? '',
  boardingTime: props.item?.boardingTime ?? '',
  plate: props.item?.plate ?? '',
  legs: initialLegs(),
  entrance: props.item?.entrance ?? '',
  exit: props.item?.exit ?? '',
  endDate: props.item?.endDate ?? '',
  price:
    props.item?.price !== null && props.item?.price !== undefined ? String(props.item.price) : '',
  bookedBy: props.item?.bookedBy ?? '',
  payer: props.item?.payer ?? '',
  orders: (props.item?.orders ?? []).map((order) => ({
    ...order,
    payer: order.payer ?? '',
  })),
  fares:
    props.item?.fares && props.item.fares.length
      ? props.item.fares.map((fare) => ({
          id: fare.id,
          name: fare.name,
          seat: fare.seat ?? '',
          price: fare.price === null || fare.price === undefined ? '' : String(fare.price),
          payer: fare.payer ?? '',
        }))
      : [{ id: '', name: '', seat: '', price: '', payer: '' }],
  notes: props.item?.notes ?? '',
  backup: props.item?.backup === true,
})

/* chip 一改就记进 localStorage：下次新建默认还是这一项 */
watch(kind, (value) => rememberPicker('kind', value))
watch(
  () => [form.mode, form.category, form.placeKind] as const,
  ([mode, category, placeKind]) => {
    rememberPicker('mode', mode)
    rememberPicker('category', category)
    rememberPicker('placeKind', placeKind)
  },
)

/** 每种交通方式有自己的一套字段：飞机看柜台登机口，自驾看车牌 */
const MODE_FIELDS: Record<
  TransportMode,
  { key: keyof typeof form; label: string; placeholder: string; type?: string }[]
> = {
  flight: [
    { key: 'code', label: '航班号', placeholder: '例如：CZ 6855' },
    { key: 'counter', label: '值机柜台', placeholder: '例如：C35-C46' },
    { key: 'gate', label: '登机口', placeholder: '例如：B12' },
    { key: 'seat', label: '座位号', placeholder: '例如：32A' },
    { key: 'baggage', label: '行李转盘', placeholder: '例如：5 号' },
  ],
  rail: [
    { key: 'code', label: '车次', placeholder: '例如：G 184' },
    { key: 'seat', label: '车厢座位', placeholder: '例如：05 车 12F' },
  ],
  drive: [{ key: 'plate', label: '车牌号', placeholder: '例如：粤B·12345' }],
  metro: [{ key: 'code', label: '线路', placeholder: '例如：1 号线' }],
  bus: [{ key: 'code', label: '线路', placeholder: '例如：K54' }],
  taxi: [{ key: 'plate', label: '车牌号', placeholder: '例如：鲁A·12345' }],
}

const GROUND_MODES: TransportMode[] = ['metro', 'bus', 'taxi', 'drive']
const isGround = computed(() => GROUND_MODES.includes(form.mode))
const groundDuration = computed(() => formatDuration(form.startTime, form.endTime))
function addLeg() {
  if (form.legs.length >= 8) return
  const previous = form.legs[form.legs.length - 1]
  form.legs.push({
    id: '',
    cityId: previous?.cityId || defaultMetroCityId(),
    line: '',
    // 新一段的上车站，就是上一段的换乘站
    from: previous?.to || '',
    to: '',
    transfer: '',
  })
}

/** 换乘站统一取下一段的上车站，避免两处填不一样 */
function transferFor(index: number): string {
  const next = form.legs[index + 1]
  return next?.from?.trim() || ''
}

function legCity(leg: TripLeg) {
  return metroCityById(leg.cityId)
}

function legLineOptions(leg: TripLeg): { value: string; label: string }[] {
  const city = legCity(leg)
  if (!city) return []
  return city.lines.map((line) => ({
    value: line.name,
    label: line.aliases?.length ? `${line.name} · ${line.aliases[0]}` : line.name,
  }))
}

function legStations(leg: TripLeg): string[] {
  const line = findMetroLine(legCity(leg), leg.line)
  return line?.stations ?? []
}

function legLineColor(leg: TripLeg): string {
  const line = findMetroLine(legCity(leg), leg.line)
  return line?.color || '#94a3b8'
}

function legSpan(leg: TripLeg): number | null {
  if (!leg.from || !leg.to) return null
  return stationSpan(legCity(leg), leg.from, leg.to)
}

/** 换城市时把对不上的线路和站点清掉，避免「深圳 1 号线」配「哈尔滨」 */
function changeLegCity(leg: TripLeg, cityId: string) {
  leg.cityId = cityId
  const line = findMetroLine(legCity(leg), leg.line)
  if (!line) {
    leg.line = ''
    leg.from = ''
    leg.to = ''
  }
}
function removeLeg(index: number) {
  if (form.legs.length <= 1) return
  form.legs.splice(index, 1)
}

const modeFields = computed(() => MODE_FIELDS[form.mode] ?? [])

const fromTerminalLabel = computed(() => {
  if (form.mode === 'flight') return '航站楼'
  if (form.mode === 'rail') return '站台 / 检票口'
  return '上车点'
})
const toTerminalLabel = computed(() => {
  if (form.mode === 'flight') return '航站楼'
  if (form.mode === 'rail') return '出站口'
  return '下车点'
})

const addressLabel = computed(() => {
  if (kind.value !== 'transport') return '地址'
  return form.mode === 'flight' ? '航站楼' : form.mode === 'rail' ? '检票口 / 站台' : '上下车地点'
})
const addressPlaceholder = computed(() => {
  if (kind.value !== 'transport') return '可留空'
  if (form.mode === 'flight') return '例如：T1 航站楼'
  if (form.mode === 'rail') return '例如：济南西站 3 站台'
  return '例如：小区门口'
})

const startLabel = computed(() => {
  if (kind.value === 'lodging') return '入住'
  if (kind.value === 'note') return '开始'
  if (kind.value !== 'transport') return '开始时间'
  if (form.mode === 'flight') return '起飞'
  if (form.mode === 'rail' || form.mode === 'metro' || form.mode === 'bus') return '发车'
  return '出发'
})
const endLabel = computed(() => {
  if (kind.value === 'lodging') return '退房'
  if (kind.value === 'note') return '结束'
  if (kind.value !== 'transport') return '结束时间'
  if (form.mode === 'flight') return '到达'
  if (form.mode === 'rail' || form.mode === 'metro' || form.mode === 'bus') return '到站'
  return '到达'
})

const confirmationLabel = computed(() => {
  if (kind.value !== 'transport') return '确认号'
  if (form.mode === 'flight' || form.mode === 'rail') return '票号 / 订单号'
  return '费用 / 订单号'
})
const notesPlaceholder = computed(() => {
  if (kind.value === 'place') return '营业时间、电话、怎么走…'
  if (kind.value === 'lodging') return '早餐、停车、几点到店…'
  return '座位、电话、注意事项…'
})

const confirmationPlaceholder = computed(() =>
  form.mode === 'flight' || form.mode === 'rail' ? '可留空' : '例如：约 90 元',
)

const saving = ref(false)
const error = ref('')

const isEdit = computed(() => Boolean(props.item) && !props.duplicate)
const titleLabel = computed(() => {
  if (kind.value === 'place') return '地点名称'
  if (kind.value === 'lodging') return '住宿名称'
  if (kind.value === 'activity') return '项目名称'
  return '标题'
})
const titlePlaceholder = computed(() => {
  if (kind.value === 'place') return '例如：深圳宝安机场'
  if (kind.value === 'lodging') return '例如：涩谷 Stream 酒店'
  if (kind.value === 'activity')
    return form.category === 'food' ? '例如：筑地场外市场早餐' : '例如：千鸟渊夜樱'
  return '例如：记得带转换插头'
})

const dayOptions = computed(() => {
  if (!props.minDate || !props.maxDate) return []
  const out: { value: string; label: string }[] = []
  const start = new Date(`${props.minDate}T00:00:00`)
  const end = new Date(`${props.maxDate}T00:00:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return []
  let index = 0
  for (
    let d = new Date(start);
    d.getTime() <= end.getTime() && index < 31;
    d.setDate(d.getDate() + 1)
  ) {
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    out.push({ value, label: `第 ${index + 1} 天 · ${d.getMonth() + 1}月${d.getDate()}日` })
    index += 1
  }
  return out
})

const useOrders = computed(() => form.orders.length > 0)
function addOrder() {
  form.orders.push({
    id: '',
    from: form.date || '',
    to: '',
    price: '',
    bookedBy: '',
    confirmation: '',
    payer: '',
  })
}
function removeOrder(index: number) {
  form.orders.splice(index, 1)
}
function orderNights(order: { from: string; to: string }) {
  return nightCount(order.from || undefined, order.to || undefined)
}
function addFare() {
  form.fares.push({ id: '', name: '', seat: '', price: '', payer: '' })
}

function removeFare(index: number) {
  form.fares.splice(index, 1)
  if (!form.fares.length) addFare()
}

/** 机票总额 = 各人实付价格之和 */
const fareTotal = computed(() => {
  const total = form.fares.reduce((acc, fare) => {
    const value = Number.parseFloat(String(fare.price || ''))
    return Number.isFinite(value) && value > 0 ? acc + value : acc
  }, 0)
  return total > 0 ? `¥${Math.round(total * 100) / 100}` : ''
})

const fareTotalNumber = computed(() =>
  form.fares.reduce((acc, fare) => {
    const value = Number.parseFloat(String(fare.price || ''))
    return Number.isFinite(value) && value > 0 ? acc + value : acc
  }, 0),
)

function orderTotal(order: { from: string; to: string; price: string | number }) {
  const price = Number.parseFloat(String(order.price || '0'))
  const nights = orderNights(order)
  if (!Number.isFinite(price) || price <= 0 || !nights) return ''
  return `¥${Math.round(price * nights * 100) / 100}`
}
const ordersSpan = computed(() => {
  const froms = form.orders
    .map((o) => o.from)
    .filter(Boolean)
    .sort()
  const tos = form.orders
    .map((o) => o.to)
    .filter(Boolean)
    .sort()
  if (!froms.length || !tos.length) return ''
  return `${formatRange(froms[0], tos[tos.length - 1])} · 住 ${nightCount(froms[0], tos[tos.length - 1])} 晚`
})
const ordersTotal = computed(() => {
  const sum = form.orders.reduce((acc, order) => {
    const price = Number.parseFloat(String(order.price || '0'))
    const nights = orderNights(order)
    if (!Number.isFinite(price) || price <= 0 || !nights) return acc
    return acc + price * nights
  }, 0)
  return sum > 0 ? `共 ¥${Math.round(sum * 100) / 100}` : ''
})
const ordersInvalid = computed(() =>
  form.orders.some((order) => order.from && order.to && order.to <= order.from),
)

const dateTarget = ref<'in' | 'out'>('in')
function pickDay(value: string) {
  if (dateTarget.value === 'out' && kind.value === 'lodging') form.endDate = value
  else form.date = value
}
const activeChipDate = computed(() =>
  dateTarget.value === 'out' && kind.value === 'lodging' ? form.endDate : form.date,
)

const stayNights = computed(() => {
  if (!form.date || !form.endDate) return 0
  const from = new Date(`${form.date}T00:00:00`)
  const to = new Date(`${form.endDate}T00:00:00`)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return 0
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
})
const stayInvalid = computed(() => Boolean(form.date && form.endDate && form.endDate <= form.date))
const stayTotal = computed(() => {
  const price = Number.parseFloat(form.price ?? '')
  if (!Number.isFinite(price) || price < 0 || !stayNights.value) return ''
  return `共 ¥${Math.round(price * stayNights.value * 100) / 100}`
})

const timeInvalid = computed(() => {
  // 住宿的退房时间属于第二天，比入住时间早是正常的
  if (kind.value === 'lodging') return false
  if (!form.startTime || !form.endTime) return false
  // 夜里出发的航班/高铁也会跨零点，20 点之后出发就不当作填反了
  if (form.startTime >= '20:00') return false
  return form.endTime < form.startTime
})

const derivedTitle = computed(() => {
  if (kind.value === 'transport') return `${form.from || '未填起点'} → ${form.to || '未填终点'}`
  return form.title.trim()
})

const valid = computed(() => {
  if (!derivedTitle.value || derivedTitle.value === '未填起点 → 未填终点') return false
  if (timeInvalid.value) return false
  if (kind.value === 'lodging' && ordersInvalid.value) return false
  if (kind.value === 'lodging' && !useOrders.value && stayInvalid.value) return false
  return true
})

function pickKind(id: ItemKind) {
  kind.value = id
}

async function submit() {
  if (!valid.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const payload = {
      kind: kind.value,
      title: derivedTitle.value,
      date: form.date,
      startTime: form.startTime,
      endTime: form.endTime,
      mode: kind.value === 'transport' ? form.mode : '',
      category: kind.value === 'activity' ? form.category : '',
      placeKind: kind.value === 'place' ? form.placeKind : '',
      cityId: kind.value === 'place' ? form.cityId : '',
      placeId: kind.value === 'activity' ? form.placeId : '',
      from: kind.value === 'transport' ? form.from : '',
      to: kind.value === 'transport' ? form.to : '',
      fromTerminal: kind.value === 'transport' ? form.fromTerminal : '',
      toTerminal: kind.value === 'transport' ? form.toTerminal : '',
      code: form.code,
      address: form.address,
      confirmation: form.confirmation,
      counter: form.counter,
      gate: form.gate,
      seat: form.seat,
      baggage: form.baggage,
      boardingTime: form.boardingTime,
      plate: form.plate,
      legs: form.legs
        .filter(
          (leg) => leg.line.trim() || leg.from?.trim() || leg.to?.trim() || leg.transfer.trim(),
        )
        .map((leg) => ({
          id: leg.id,
          cityId: leg.cityId || '',
          line: leg.line,
          from: (leg.from || '').trim(),
          to: (leg.to || '').trim(),
          transfer: transferFor(form.legs.indexOf(leg)),
        })),
      entrance: form.entrance,
      exit: form.exit,
      endDate: kind.value === 'lodging' ? form.endDate : '',
      price:
        kind.value === 'transport' && form.mode === 'flight' ? fareTotalNumber.value : form.price,
      backup: kind.value === 'transport' && form.mode === 'flight' ? form.backup === true : false,
      fares:
        kind.value === 'transport' && form.mode === 'flight'
          ? form.fares
              .filter((fare) => fare.name.trim() || String(fare.price).trim())
              .map((fare) => {
                const value = Number.parseFloat(String(fare.price || ''))
                return {
                  id: fare.id,
                  name: fare.name.trim(),
                  seat: fare.seat.trim(),
                  price: Number.isFinite(value) ? value : null,
                  payer: fare.payer.trim(),
                }
              })
          : [],
      bookedBy: kind.value === 'lodging' ? form.bookedBy : '',
      payer: kind.value === 'transport' || kind.value === 'lodging' ? form.payer : '',
      orders: kind.value === 'lodging' ? form.orders : [],
      notes: form.notes,
    }
    const saved =
      isEdit.value && props.item
        ? await api.updateItem(props.tripId, props.item.id, payload)
        : await api.addItem(props.tripId, payload)
    // 服务端如果是旧进程，会把 kind 丢掉（老 schema 只有 type），存完就只剩时间线能看到
    if (saved?.item && saved.item.kind !== payload.kind) {
      console.warn(
        '[wetravel] 服务端返回的 kind 与提交不一致，多半是旧进程，重启 `wetravel serve` 即可',
      )
    }
    // 备选/多票价是后加字段：旧进程会默默丢掉，存完发现没生效就提示重启
    if (payload.backup === true && (saved as TripItem | undefined)?.backup !== true) {
      error.value = '服务端是旧版本，没保存「备选方案」。重启一下 `wetravel serve` 再试。'
      return
    }
    // addItem/updateItem 直接返回 item，别假设外面还有一层 { item }
    const savedItem = (saved as TripItem | { item?: TripItem } | undefined) ?? undefined
    const targetId =
      (savedItem as TripItem | undefined)?.id ??
      (savedItem as { item?: TripItem })?.item?.id ??
      props.item?.id
    if (coverFile.value && targetId) {
      const blob = await shrinkImage(coverFile.value, 1600)
      await api.uploadItemPhoto(props.tripId, targetId, blob)
    }
    if (pendingPhotos.value.length && targetId) {
      for (const photo of pendingPhotos.value) {
        const blob = await shrinkImage(photo.file, 1600)
        await api.addItemPhoto(props.tripId, targetId, blob)
      }
    }
    emit('saved')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存失败'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="true" @update:open="(open) => !open && emit('close')">
    <DialogContent class="sm:max-w-[880px]" @pointer-down-outside="onPointerDownOutside">
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <DialogHeader>
          <DialogTitle class="text-[19px]">{{ isEdit ? '编辑子项' : '添加子项' }}</DialogTitle>
        </DialogHeader>

        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="子项模块">
          <button
            v-for="entry in ITEM_KINDS"
            :key="entry.id"
            type="button"
            role="radio"
            :aria-checked="kind === entry.id"
            class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors"
            :class="
              kind === entry.id
                ? 'border-primary bg-accent text-accent-foreground'
                : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
            "
            @click="pickKind(entry.id)"
          >
            <component :is="KIND_ICON[entry.id]" class="size-3.5" />
            {{ entry.label }}
          </button>
        </div>

        <div
          v-if="kind === 'place'"
          class="flex flex-wrap items-center gap-2"
          role="radiogroup"
          aria-label="地点类型"
        >
          <span class="mr-1 text-[12px] text-muted-foreground">类型</span>
          <button
            v-for="id in PLACE_IDS"
            :key="id"
            type="button"
            role="radio"
            :aria-checked="form.placeKind === id"
            class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors"
            :class="
              form.placeKind === id
                ? 'border-primary bg-card text-foreground'
                : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
            "
            @click="form.placeKind = id"
          >
            <component :is="PLACE_KIND_META[id].icon" class="size-3.5" />
            {{ PLACE_KINDS[id] }}
          </button>
        </div>

        <div v-if="kind === 'place'" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div class="grid gap-1.5">
            <label class="text-[13px] font-medium" :for="'item-city'">所在城市</label>
            <select
              id="item-city"
              v-model="form.cityId"
              class="h-11 w-full rounded-md border border-input bg-card px-3 text-base text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 md:text-sm"
            >
              <option value="">未分配</option>
              <option v-for="city in cities" :key="city.id" :value="city.id">
                {{ city.name }}
              </option>
            </select>
          </div>
          <p
            v-if="cities.length"
            class="self-end pb-2.5 text-[12px] text-muted-foreground lg:col-span-3"
          >
            城市在「地点」模块右上角的「城市」里创建
          </p>
          <p v-else class="self-end pb-2.5 text-[12px] text-muted-foreground lg:col-span-3">
            先去「地点」模块右上角建一个城市，就能把地点归进去
          </p>
        </div>

        <div
          v-if="kind === 'transport'"
          class="flex flex-wrap items-center gap-2"
          role="radiogroup"
          aria-label="交通方式"
        >
          <span class="mr-1 text-[12px] text-muted-foreground">方式</span>
          <button
            v-for="id in MODE_IDS"
            :key="id"
            type="button"
            role="radio"
            :aria-checked="form.mode === id"
            class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors"
            :class="
              form.mode === id
                ? 'border-primary bg-card text-foreground'
                : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
            "
            @click="form.mode = id"
          >
            <component :is="MODE_META[id].icon" class="size-3.5" />
            {{ MODE_META[id].label }}
          </button>
        </div>

        <div
          v-if="kind === 'activity'"
          class="flex flex-wrap items-center gap-2"
          role="radiogroup"
          aria-label="出行类别"
        >
          <span class="mr-1 text-[12px] text-muted-foreground">类别</span>
          <button
            v-for="id in CATEGORY_IDS"
            :key="id"
            type="button"
            role="radio"
            :aria-checked="form.category === id"
            class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors"
            :class="
              form.category === id
                ? 'border-primary bg-card text-foreground'
                : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
            "
            @click="form.category = id"
          >
            <component :is="CATEGORY_META[id].icon" class="size-3.5" />
            {{ CATEGORY_META[id].label }}
          </button>
        </div>

        <!-- 市内交通：这一段 + 坐哪几段 -->
        <template v-if="kind === 'transport' && isGround">
          <section class="grid gap-2.5 rounded-xl border border-border px-3.5 py-3">
            <p class="flex items-baseline gap-2">
              <span class="eyebrow">01</span><span class="text-[13px] font-medium">这一段</span>
            </p>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2 lg:col-span-2">
                <Label for="item-from">起点</Label>
                <Input
                  id="item-from"
                  v-model="form.from"
                  :placeholder="
                    form.mode === 'taxi' ? '例如：遥墙机场 T3 到达层' : '例如：会展中心站 B 口'
                  "
                />
              </div>
              <div class="grid gap-2 lg:col-span-2">
                <Label for="item-to">终点</Label>
                <Input id="item-to" v-model="form.to" placeholder="例如：深圳宝安机场" />
              </div>
              <div class="grid gap-2">
                <Label for="item-start">上车时间</Label>
                <TimeField id="item-start" v-model="form.startTime" placeholder="选时间" />
              </div>
              <div class="grid gap-2">
                <Label for="item-end">下车时间</Label>
                <TimeField id="item-end" v-model="form.endTime" placeholder="选时间" />
              </div>
              <div class="grid gap-2">
                <span class="text-[13px] font-medium">耗时</span>
                <p
                  class="flex h-11 items-center rounded-lg border border-dashed border-border px-3 text-[13px] text-muted-foreground"
                >
                  {{ groundDuration ? `约 ${groundDuration}` : '填上下车时间自动算' }}
                </p>
              </div>
              <div class="grid gap-2">
                <Label for="item-date">日期</Label>
                <Input
                  id="item-date"
                  v-model="form.date"
                  type="date"
                  :min="minDate"
                  :max="maxDate"
                />
              </div>
              <div v-if="form.mode === 'drive' || form.mode === 'taxi'" class="grid gap-2">
                <Label for="item-plate">车牌号</Label>
                <Input id="item-plate" v-model="form.plate" placeholder="例如：粤B·12345" />
              </div>
              <div class="grid gap-2">
                <Label for="item-confirmation">{{ confirmationLabel }}</Label>
                <Input
                  id="item-confirmation"
                  v-model="form.confirmation"
                  :placeholder="confirmationPlaceholder"
                />
              </div>
              <div class="grid gap-2">
                <Label for="item-price">预估费用</Label>
                <Input
                  id="item-price"
                  v-model="form.price"
                  inputmode="decimal"
                  placeholder="例如：7"
                />
              </div>
              <div class="grid gap-2">
                <Label for="item-payer">实付人</Label>
                <Input id="item-payer" v-model="form.payer" placeholder="谁付的钱" />
              </div>
            </div>

            <div v-if="dayOptions.length > 1" class="flex flex-wrap gap-1.5">
              <button
                v-for="day in dayOptions"
                :key="day.value"
                type="button"
                class="inline-flex h-7 items-center rounded-full border px-2.5 text-[12px] transition-colors"
                :class="
                  form.date === day.value
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
                "
                @click="form.date = day.value"
              >
                {{ day.label }}
              </button>
            </div>
          </section>

          <section
            v-if="form.mode === 'metro' || form.mode === 'bus'"
            class="grid gap-2.5 rounded-xl border border-border px-3.5 py-3"
          >
            <p class="flex items-baseline gap-2">
              <span class="eyebrow">02</span><span class="text-[13px] font-medium">坐哪几段</span>
            </p>
            <p class="text-[12.5px] text-muted-foreground">
              一段一条线路；换乘站自动取下一段的上车站，第一段写从哪个口进，最后一段写从哪个口出。
            </p>

            <div
              v-for="(leg, index) in form.legs"
              :key="index"
              class="grid gap-2.5 rounded-lg border border-dashed border-border px-3 py-2.5"
            >
              <div class="flex items-center justify-between">
                <span class="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                  第 {{ index + 1 }} 段
                  <span
                    v-if="legSpan(leg)"
                    class="rounded-full px-1.5 py-0.5 text-[11px] num"
                    :style="{ background: 'var(--secondary)', color: 'var(--foreground)' }"
                  >
                    {{ legSpan(leg) }} 站
                  </span>
                </span>
                <button
                  v-if="form.legs.length > 1"
                  type="button"
                  class="text-[12px] text-muted-foreground transition-colors hover:text-foreground"
                  @click="removeLeg(index)"
                >
                  删掉
                </button>
              </div>

              <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div class="grid gap-2">
                  <Label :for="`leg-city-${index}`">城市</Label>
                  <select
                    :id="`leg-city-${index}`"
                    class="h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13.5px]"
                    :value="leg.cityId"
                    @change="changeLegCity(leg, ($event.target as HTMLSelectElement).value)"
                  >
                    <option value="">选城市</option>
                    <option v-for="city in METRO_CITIES" :key="city.cityId" :value="city.cityId">
                      {{ city.city }}
                    </option>
                  </select>
                </div>
                <div class="grid gap-2">
                  <Label :for="`leg-line-${index}`">线路</Label>
                  <select
                    :id="`leg-line-${index}`"
                    class="h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13.5px]"
                    :value="leg.line"
                    :disabled="!leg.cityId"
                    @change="
                      leg.line = ($event.target as HTMLSelectElement).value;
                      leg.from = '';
                      leg.to = ''
                    "
                  >
                    <option value="">选线路</option>
                    <option
                      v-for="option in legLineOptions(leg)"
                      :key="option.value"
                      :value="option.value"
                    >
                      {{ option.label }}
                    </option>
                  </select>
                </div>
                <div class="grid gap-2">
                  <Label :for="`leg-from-${index}`">上车站</Label>
                  <Input
                    :id="`leg-from-${index}`"
                    v-model="leg.from"
                    :list="`leg-from-list-${index}`"
                    :placeholder="leg.line ? '选或填站名' : '先选线路'"
                    :disabled="!leg.line"
                  />
                  <datalist :id="`leg-from-list-${index}`">
                    <option v-for="station in legStations(leg)" :key="station" :value="station" />
                  </datalist>
                </div>
                <div class="grid gap-2">
                  <Label :for="`leg-to-${index}`">下车站</Label>
                  <Input
                    :id="`leg-to-${index}`"
                    v-model="leg.to"
                    :list="`leg-to-list-${index}`"
                    :placeholder="leg.line ? '选或填站名' : '先选线路'"
                    :disabled="!leg.line"
                  />
                  <datalist :id="`leg-to-list-${index}`">
                    <option v-for="station in legStations(leg)" :key="station" :value="station" />
                  </datalist>
                </div>
              </div>

              <p v-if="transferFor(index)" class="text-[12px] text-muted-foreground">
                换乘站
                <span class="font-medium text-foreground">{{ transferFor(index) }}</span>
                ，取自下一段的上车站
              </p>
              <div v-if="index === 0" class="grid gap-3 sm:grid-cols-2">
                <div class="grid gap-2">
                  <Label for="item-entrance">从哪个口进</Label>
                  <Input id="item-entrance" v-model="form.entrance" placeholder="例如：B 口" />
                </div>
              </div>
              <div v-if="index === form.legs.length - 1" class="grid gap-3 sm:grid-cols-2">
                <div class="grid gap-2">
                  <Label for="item-exit">从哪个口出</Label>
                  <Input id="item-exit" v-model="form.exit" placeholder="例如：D 口" />
                </div>
              </div>
            </div>

            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                :disabled="form.legs.length >= 8"
                @click="addLeg"
              >
                <AppIcon name="circle-plus" :size="15" />
                再加一段
              </Button>
            </div>
          </section>
        </template>

        <!-- 交通：起点 / 终点 / 公共信息 三块 -->
        <template v-else-if="kind === 'transport'">
          <section class="grid gap-2.5 rounded-xl border border-border px-3.5 py-3">
            <p class="flex items-baseline gap-2">
              <span class="eyebrow">01</span><span class="text-[13px] font-medium">起点</span>
            </p>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2 lg:col-span-2">
                <Label for="item-from">地点</Label>
                <Input id="item-from" v-model="form.from" placeholder="例如：深圳宝安机场" />
              </div>
              <div class="grid gap-2">
                <Label for="item-from-terminal">{{ fromTerminalLabel }}</Label>
                <Input
                  id="item-from-terminal"
                  v-model="form.fromTerminal"
                  placeholder="没有就留空"
                />
              </div>
              <div class="grid gap-2">
                <Label for="item-start">{{ startLabel }}</Label>
                <TimeField id="item-start" v-model="form.startTime" placeholder="选时间" />
              </div>
            </div>
          </section>

          <section class="grid gap-2.5 rounded-xl border border-border px-3.5 py-3">
            <p class="flex items-baseline gap-2">
              <span class="eyebrow">02</span><span class="text-[13px] font-medium">终点</span>
            </p>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2 lg:col-span-2">
                <Label for="item-to">地点</Label>
                <Input id="item-to" v-model="form.to" placeholder="例如：济南遥墙机场" />
              </div>
              <div class="grid gap-2">
                <Label for="item-to-terminal">{{ toTerminalLabel }}</Label>
                <Input id="item-to-terminal" v-model="form.toTerminal" placeholder="没有就留空" />
              </div>
              <div class="grid gap-2">
                <Label for="item-end">{{ endLabel }}</Label>
                <TimeField id="item-end" v-model="form.endTime" placeholder="选时间" />
              </div>
            </div>
          </section>

          <section class="grid gap-2.5 rounded-xl border border-border px-3.5 py-3">
            <p class="flex items-baseline gap-2">
              <span class="eyebrow">03</span><span class="text-[13px] font-medium">票据与时间</span>
            </p>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div v-for="field in modeFields" :key="field.key" class="grid gap-2">
                <Label :for="`item-${field.key}`">{{ field.label }}</Label>
                <Input
                  :id="`item-${field.key}`"
                  v-model="form[field.key]"
                  :type="field.type ?? 'text'"
                  :placeholder="field.placeholder"
                />
              </div>
              <div v-if="form.mode === 'flight'" class="grid gap-2">
                <Label for="item-boarding">登机时间</Label>
                <TimeField id="item-boarding" v-model="form.boardingTime" placeholder="选时间" />
              </div>
            </div>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div class="grid gap-2 lg:col-span-2">
                <Label for="item-date">日期</Label>
                <Input
                  id="item-date"
                  v-model="form.date"
                  type="date"
                  :min="minDate"
                  :max="maxDate"
                />
              </div>
              <div class="grid gap-2">
                <Label for="item-confirmation">{{ confirmationLabel }}</Label>
                <Input
                  id="item-confirmation"
                  v-model="form.confirmation"
                  :placeholder="confirmationPlaceholder"
                />
              </div>
              <div v-if="form.mode !== 'flight'" class="grid gap-2">
                <Label for="item-price">票价</Label>
                <Input
                  id="item-price"
                  v-model="form.price"
                  inputmode="decimal"
                  placeholder="例如：680"
                />
              </div>
              <div v-if="form.mode !== 'flight'" class="grid gap-2">
                <Label for="item-payer">实付人</Label>
                <Input id="item-payer" v-model="form.payer" placeholder="谁付的钱" />
              </div>
            </div>

            <label
              v-if="form.mode === 'flight'"
              class="flex cursor-pointer items-start gap-2.5 rounded-lg bg-secondary/40 px-3 py-2.5"
            >
              <input v-model="form.backup" type="checkbox" class="mt-0.5 size-4 accent-primary" />
              <span class="flex flex-col gap-0.5">
                <span class="text-[13px] font-medium">备选方案（还没买）</span>
                <span class="text-[11.5px] text-muted-foreground"
                  >勾上之后不进时间轴、也不计进记账，先当个候选放着</span
                >
              </span>
            </label>

            <div v-if="form.mode === 'flight'" class="rounded-lg border border-border px-3 py-2.5">
              <div class="flex items-baseline justify-between gap-3">
                <p class="text-[12.5px] text-muted-foreground">
                  机票价格 · 一人一张，填乘机人、座位和实付金额
                </p>
                <button
                  type="button"
                  class="text-[12.5px] text-primary transition hover:opacity-80"
                  @click="addFare"
                >
                  ＋ 再加一张
                </button>
              </div>
              <div
                v-for="(fare, index) in form.fares"
                :key="index"
                class="mt-2 grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_88px_112px_minmax(0,1fr)_32px]"
              >
                <div class="grid gap-1.5">
                  <Label :for="`fare-name-${index}`">乘机人</Label>
                  <Input :id="`fare-name-${index}`" v-model="fare.name" placeholder="例如：张三" />
                </div>
                <div class="grid gap-1.5">
                  <Label :for="`fare-seat-${index}`">座位</Label>
                  <Input :id="`fare-seat-${index}`" v-model="fare.seat" placeholder="32A" />
                </div>
                <div class="grid gap-1.5">
                  <Label :for="`fare-price-${index}`">实付</Label>
                  <Input
                    :id="`fare-price-${index}`"
                    v-model="fare.price"
                    inputmode="decimal"
                    placeholder="例如：680"
                  />
                </div>
                <div class="grid gap-1.5">
                  <Label :for="`fare-payer-${index}`">实付人</Label>
                  <Input :id="`fare-payer-${index}`" v-model="fare.payer" placeholder="谁付的钱" />
                </div>
                <button
                  type="button"
                  class="mb-1 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-secondary hover:text-destructive"
                  aria-label="删除这张票价"
                  @click="removeFare(index)"
                >
                  <AppIcon name="circle-x" :size="15" />
                </button>
              </div>
              <p v-if="fareTotal" class="mt-2 text-[12px] text-muted-foreground">
                合计 {{ fareTotal }}
              </p>
            </div>

            <div v-if="dayOptions.length > 1" class="flex flex-wrap gap-1.5">
              <button
                v-for="day in dayOptions"
                :key="day.value"
                type="button"
                class="inline-flex h-7 items-center rounded-full border px-2.5 text-[12px] transition-colors"
                :class="
                  form.date === day.value
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
                "
                @click="form.date = day.value"
              >
                {{ day.label }}
              </button>
            </div>
          </section>
        </template>

        <template v-else>
          <div class="grid gap-2">
            <Label for="item-title">{{ titleLabel }}</Label>
            <Input
              id="item-title"
              v-model="form.title"
              autofocus
              required
              :placeholder="titlePlaceholder"
            />
          </div>

          <template v-if="kind === 'lodging'">
            <div
              class="flex items-center gap-3 rounded-xl border border-dashed border-border bg-secondary/20 px-3 py-2.5"
            >
              <div class="size-16 shrink-0 overflow-hidden rounded-lg bg-secondary">
                <img
                  v-if="coverPreview"
                  :src="coverPreview"
                  alt=""
                  class="size-full object-cover"
                />
                <div
                  v-else
                  class="flex size-full items-center justify-center text-muted-foreground"
                >
                  <ImagePlus class="size-5" />
                </div>
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-[13px] font-medium">酒店头图</p>
                <p class="mt-0.5 text-[12px] leading-snug text-muted-foreground">
                  截图后直接 Ctrl+V / ⌘V 粘贴到这里，或点右边选一张
                </p>
                <p v-if="hint" class="mt-1 text-[12px]" :style="{ color: 'var(--m-lodging-text)' }">
                  {{ hint }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <Button type="button" variant="outline" size="sm" @click="pickCover">
                  {{ coverPreview ? '换一张' : '选图' }}
                </Button>
                <Button
                  v-if="coverPreview"
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="去掉头图"
                  @click="clearCover"
                >
                  <X class="size-4" />
                </Button>
              </div>
              <input
                ref="coverInput"
                type="file"
                accept="image/*"
                class="hidden"
                @change="onCoverPicked"
              />
            </div>

            <div v-if="!useOrders" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div class="grid gap-2">
                <Label for="stay-in">入住日期</Label>
                <Input
                  id="stay-in"
                  v-model="form.date"
                  type="date"
                  :min="minDate"
                  :max="maxDate"
                  @focus="dateTarget = 'in'"
                />
              </div>
              <div class="grid gap-2">
                <Label for="stay-out">退房日期</Label>
                <Input
                  id="stay-out"
                  v-model="form.endDate"
                  type="date"
                  :min="form.date || minDate"
                  :max="maxDate"
                  @focus="dateTarget = 'out'"
                />
              </div>
              <div class="grid gap-2">
                <Label for="stay-price">每晚价格</Label>
                <Input
                  id="stay-price"
                  v-model="form.price"
                  inputmode="decimal"
                  placeholder="例如：320"
                />
              </div>
              <div class="grid gap-2">
                <Label for="stay-booked">谁订的</Label>
                <Input
                  id="stay-booked"
                  v-model="form.bookedBy"
                  placeholder="例如：我自己 / 王同学"
                />
              </div>
              <div class="grid gap-2">
                <Label for="stay-payer">实付人</Label>
                <Input id="stay-payer" v-model="form.payer" placeholder="谁付的钱" />
              </div>
            </div>

            <div v-else class="grid gap-2 rounded-xl border border-border px-3.5 py-3">
              <div class="flex flex-wrap items-baseline justify-between gap-2">
                <p class="text-[13px] font-medium">{{ ordersSpan || '还没填全日期' }}</p>
                <p v-if="ordersTotal" class="num text-[13px] font-semibold">{{ ordersTotal }}</p>
              </div>
              <div
                v-for="(order, index) in form.orders"
                :key="order.id || index"
                class="grid gap-2 rounded-lg bg-secondary/40 px-3 py-2.5"
              >
                <div
                  class="flex items-center justify-between gap-2 text-[12px] text-muted-foreground"
                >
                  <span>
                    第 {{ index + 1 }} 单
                    <template v-if="orderNights(order)"> · 住 {{ orderNights(order) }} 晚</template>
                    <template v-if="orderTotal(order)"> · {{ orderTotal(order) }}</template>
                  </span>
                  <button
                    type="button"
                    class="rounded-md px-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    @click="removeOrder(index)"
                  >
                    删掉
                  </button>
                </div>
                <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <div class="grid gap-1.5">
                    <Label :for="`order-in-${index}`">入住</Label>
                    <Input
                      :id="`order-in-${index}`"
                      v-model="order.from"
                      type="date"
                      :min="minDate"
                      :max="maxDate"
                    />
                  </div>
                  <div class="grid gap-1.5">
                    <Label :for="`order-out-${index}`">退房</Label>
                    <Input
                      :id="`order-out-${index}`"
                      v-model="order.to"
                      type="date"
                      :min="order.from || minDate"
                      :max="maxDate"
                    />
                  </div>
                  <div class="grid gap-1.5">
                    <Label :for="`order-price-${index}`">每晚</Label>
                    <Input
                      :id="`order-price-${index}`"
                      v-model="order.price"
                      inputmode="decimal"
                      placeholder="例如：320"
                    />
                  </div>
                  <div class="grid gap-1.5">
                    <Label :for="`order-by-${index}`">谁订的</Label>
                    <Input
                      :id="`order-by-${index}`"
                      v-model="order.bookedBy"
                      placeholder="例如：我自己"
                    />
                  </div>
                  <div class="grid gap-1.5">
                    <Label :for="`order-payer-${index}`">实付人</Label>
                    <Input
                      :id="`order-payer-${index}`"
                      v-model="order.payer"
                      placeholder="谁付的钱"
                    />
                  </div>
                  <div class="grid gap-1.5">
                    <Label :for="`order-conf-${index}`">确认号</Label>
                    <Input
                      :id="`order-conf-${index}`"
                      v-model="order.confirmation"
                      placeholder="可留空"
                    />
                  </div>
                </div>
              </div>
              <p v-if="ordersInvalid" class="text-[12.5px] text-destructive" role="alert">
                有订单的退房日期早于或等于入住日期。
              </p>
            </div>

            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2">
                <Label for="stay-in-time">入住时间</Label>
                <TimeField id="stay-in-time" v-model="form.startTime" placeholder="入住时间" />
              </div>
              <div class="grid gap-2">
                <Label for="stay-out-time">退房时间</Label>
                <TimeField id="stay-out-time" v-model="form.endTime" placeholder="退房时间" />
              </div>
              <p class="self-end text-[12px] leading-relaxed text-muted-foreground lg:col-span-2">
                填了时间，时间线上「入住 / 退房」就会按时间排到当天的对应位置；不填按 15:00
                入住、12:00 退房算
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" type="button" @click="addOrder">
                {{ useOrders ? '再加一单' : '拆成多单' }}
              </Button>
              <span class="text-[12px] text-muted-foreground">
                不同人订不同天数时，按订单各填各的，总价和入住区间会自动算。
              </span>
            </div>

            <div v-if="!useOrders" class="flex flex-wrap items-center gap-1.5">
              <span class="mr-1 text-[11.5px] text-muted-foreground">
                填到{{ dateTarget === 'out' ? '退房' : '入住' }}
              </span>
              <button
                v-for="day in dayOptions"
                :key="day.value"
                type="button"
                class="inline-flex h-7 items-center rounded-full border px-2.5 text-[12px] transition-colors"
                :class="
                  activeChipDate === day.value
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
                "
                @click="pickDay(day.value)"
              >
                {{ day.label }}
              </button>
            </div>

            <p v-if="!useOrders && stayInvalid" class="text-[12.5px] text-destructive" role="alert">
              退房日期要晚于入住日期。
            </p>

            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2 lg:col-span-2">
                <Label for="item-address">地址</Label>
                <Input
                  id="item-address"
                  v-model="form.address"
                  placeholder="例如：泺源大街 106 号"
                />
              </div>
              <div v-if="!useOrders" class="grid gap-2">
                <Label for="item-confirmation">确认号</Label>
                <Input id="item-confirmation" v-model="form.confirmation" placeholder="可留空" />
              </div>
              <div class="flex items-end pb-2.5 text-[12px] text-muted-foreground">
                <span v-if="!useOrders && stayNights">
                  {{ `住 ${stayNights} 晚` }}{{ stayTotal ? ` · ${stayTotal}` : '' }}
                </span>
                <span v-else-if="!useOrders">填了退房日期就能算出住几晚</span>
              </div>
            </div>
          </template>

          <template v-else-if="kind !== 'place'">
            <div v-if="kind === 'activity'" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2 lg:col-span-2">
                <Label for="item-place">去哪</Label>
                <select
                  id="item-place"
                  v-model="form.placeId"
                  class="h-11 w-full rounded-md border border-input bg-card px-3 text-base text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 md:text-sm"
                >
                  <option value="">不指定地点</option>
                  <option v-for="place in places ?? []" :key="place.id" :value="place.id">
                    {{ place.title }}
                  </option>
                </select>
              </div>
              <p
                v-if="(places ?? []).length"
                class="self-end pb-2.5 text-[12px] text-muted-foreground lg:col-span-2"
              >
                从「地点」模块里挑一个，列表里会显示成「芙蓉街小吃 · 去 芙蓉街」
              </p>
              <p v-else class="self-end pb-2.5 text-[12px] text-muted-foreground lg:col-span-2">
                先去「地点」模块记几个地方，就能挂上「去哪」
              </p>
            </div>

            <div v-if="kind === 'activity'" class="grid gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <Label>配图</Label>
                <span class="text-[12px] text-muted-foreground">
                  截图后 Ctrl+V / ⌘V 直接贴，最多 10 张
                </span>
              </div>
              <div v-if="pendingPhotos.length" class="flex flex-wrap gap-2">
                <div
                  v-for="(photo, index) in pendingPhotos"
                  :key="photo.url"
                  class="relative size-20 overflow-hidden rounded-lg border border-border"
                >
                  <img :src="photo.url" alt="" class="size-full object-cover" />
                  <button
                    type="button"
                    class="absolute top-1 right-1 rounded-md bg-background/85 p-0.5 text-muted-foreground hover:text-destructive"
                    aria-label="不贴这张"
                    @click="dropPendingPhoto(index)"
                  >
                    <X class="size-3.5" />
                  </button>
                </div>
              </div>
              <p v-if="hint" class="text-[12px]" :style="{ color: 'var(--m-activity)' }">
                {{ hint }}
              </p>
            </div>

            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2">
                <Label for="item-date">日期</Label>
                <Input
                  id="item-date"
                  v-model="form.date"
                  type="date"
                  :min="minDate"
                  :max="maxDate"
                />
              </div>
              <div class="grid gap-2">
                <Label for="item-address">地址</Label>
                <Input id="item-address" v-model="form.address" placeholder="可留空" />
              </div>
              <div class="grid gap-2">
                <Label for="item-start">{{ startLabel }}</Label>
                <TimeField id="item-start" v-model="form.startTime" placeholder="选时间" />
              </div>
              <div class="grid gap-2">
                <Label for="item-end">{{ endLabel }}</Label>
                <TimeField id="item-end" v-model="form.endTime" placeholder="选时间" />
              </div>
            </div>

            <div v-if="dayOptions.length > 1" class="flex flex-wrap gap-1.5">
              <button
                v-for="day in dayOptions"
                :key="day.value"
                type="button"
                class="inline-flex h-7 items-center rounded-full border px-2.5 text-[12px] transition-colors"
                :class="
                  form.date === day.value
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border text-muted-foreground hover:border-line-2 hover:text-foreground'
                "
                @click="form.date = day.value"
              >
                {{ day.label }}
              </button>
            </div>
            <p v-else-if="minDate && maxDate" class="text-[11.5px] text-muted-foreground">
              只能选行程区间内的日期（{{ formatRange(minDate, maxDate) }}）
            </p>

            <p v-if="timeInvalid" class="text-[12.5px] text-destructive" role="alert">
              结束时间早于开始时间。
            </p>

            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="grid gap-2">
                <Label for="item-confirmation">{{ confirmationLabel }}</Label>
                <Input
                  id="item-confirmation"
                  v-model="form.confirmation"
                  :placeholder="confirmationPlaceholder"
                />
              </div>
              <div class="grid gap-2">
                <Label for="item-price">花费</Label>
                <Input
                  id="item-price"
                  v-model="form.price"
                  inputmode="decimal"
                  placeholder="可留空"
                />
              </div>
            </div>
          </template>

          <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div class="grid gap-2 lg:col-span-2">
              <Label for="item-address-place">地址</Label>
              <Input
                id="item-address-place"
                v-model="form.address"
                placeholder="例如：泺源大街 106 号"
              />
            </div>
          </div>
        </template>

        <div class="grid gap-2">
          <Label for="item-notes">备注</Label>
          <Textarea
            id="item-notes"
            v-model="form.notes"
            :rows="3"
            :placeholder="notesPlaceholder"
          />
        </div>

        <p v-if="error" class="text-[12.5px] text-destructive" role="alert">{{ error }}</p>

        <DialogFooter class="gap-2">
          <Button variant="ghost" type="button" @click="emit('close')">取消</Button>
          <Button type="submit" :disabled="!valid || saving">{{
            saving ? '保存中…' : '保存'
          }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
