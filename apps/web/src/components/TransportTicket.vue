<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  ArrowRight,
  Plane,
  TrainFront,
  CarFront,
  TramFront,
  Bus,
  CarTaxiFront,
  Copy,
  Pencil,
  Trash2,
} from 'lucide-vue-next'
import type { TripItem, TransportMode } from '../types'
import { CheckSquare } from 'lucide-vue-next'
import { MODE_META } from '../kindMeta'
import {
  findMetroLine,
  metroCityById,
  metroLineColor,
  metroLineTextColor,
  stationSpan,
} from '../data/metro'
import { airlineCodeOf, airlineOf, onBrand } from '../data/airlines'
import { formatDuration } from '../utils'

const props = defineProps<{ item: TripItem; editable?: boolean }>()

defineEmits<{ edit: []; remove: []; duplicate: [] }>()

/* 登机牌外框用 SVG 画：圆角 + 票根两侧的半圆缺口都由一条 path 描出来，
   比 CSS mask/伪元素稳，边框在缺口处会自然断开。 */
const cardEl = ref<HTMLElement | null>(null)
const frame = ref({ w: 0, h: 0, stub: 0 })
let observer: ResizeObserver | null = null

function measure() {
  const el = cardEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const stub = Number.parseFloat(getComputedStyle(el).getPropertyValue('--stub')) || 0
  frame.value = { w: Math.round(rect.width), h: Math.round(rect.height), stub: Math.round(stub) }
}

const framePath = computed(() => {
  const { w, h } = frame.value
  if (!w || !h) return ''
  const r = 14
  return [
    `M ${r} 0`,
    `H ${w - r}`,
    `A ${r} ${r} 0 0 1 ${w} ${r}`,
    `V ${h - r}`,
    `A ${r} ${r} 0 0 1 ${w - r} ${h}`,
    `H ${r}`,
    `A ${r} ${r} 0 0 1 0 ${h - r}`,
    `V ${r}`,
    `A ${r} ${r} 0 0 1 ${r} 0`,
    'Z',
  ].join(' ')
})

const hasStubFrame = computed(() => frame.value.stub >= 40)

const dividerX = computed(() => frame.value.w - frame.value.stub)

/** 票根：只把右边两个角做成圆角，左边沿分界线切齐 */
const stubPath = computed(() => {
  const { w, h } = frame.value
  if (!w || !h || !hasStubFrame.value) return ''
  const cx = dividerX.value
  const r = 14
  return [
    `M ${cx} 0`,
    `H ${w - r}`,
    `A ${r} ${r} 0 0 1 ${w} ${r}`,
    `V ${h - r}`,
    `A ${r} ${r} 0 0 1 ${w - r} ${h}`,
    `H ${cx}`,
    'Z',
  ].join(' ')
})

/** 每个实例一个 mask id，用来在上下边缘挖出两个半圆缺口 */
const maskId = `bp-mask-${Math.random().toString(36).slice(2, 8)}`

const notchR = 10

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && cardEl.value) {
    observer = new ResizeObserver(measure)
    observer.observe(cardEl.value)
  }
  window.addEventListener('resize', measure)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', measure)
})

const mode = computed<TransportMode>(() => (props.item.mode || 'flight') as TransportMode)
const kind = computed(() =>
  mode.value === 'flight' ? 'flight' : mode.value === 'rail' ? 'rail' : 'ground',
)

const ICONS = {
  flight: Plane,
  rail: TrainFront,
  drive: CarFront,
  metro: TramFront,
  bus: Bus,
  taxi: CarTaxiFront,
}
const modeIcon = computed(() => ICONS[mode.value] ?? Plane)

const airline = computed(() => airlineOf(props.item.code))
const carrier = computed(() => airline.value.name)
const airlineCode = computed(() => airlineCodeOf(props.item.code))
const brandInk = computed(() => onBrand(airline.value.color))

const dateLabel = computed(() => {
  if (!props.item.date) return ''
  const [, month, day] = props.item.date.split('-')
  return `${Number(month)}月${Number(day)}日`
})
const duration = computed(() => formatDuration(props.item.startTime, props.item.endTime))

const clean = (value?: string, station?: string) => {
  const text = (value || '').trim()
  if (!text) return ''
  return (station || '').includes(text) ? '' : text
}

/** 起点里已经写了航站楼就别再重复一遍 */
const fromTerminal = computed(() => clean(props.item.fromTerminal, props.item.from))
const toTerminal = computed(() => clean(props.item.toTerminal, props.item.to))

const startVerb = computed(() => {
  if (mode.value === 'flight') return '计划起飞'
  if (mode.value === 'rail' || mode.value === 'metro' || mode.value === 'bus') return '发车'
  return '出发'
})
const endVerb = computed(() => {
  if (mode.value === 'flight') return '计划到达'
  if (mode.value === 'rail' || mode.value === 'metro' || mode.value === 'bus') return '到站'
  return '到达'
})

/** 票面下半部分的字段，按方式取 */
// 记了票价之后，「约 90 元」这种备注就不用再显示一遍
const groundNote = computed(() => {
  const note = props.item.notes || ''
  if (props.item.price && /^约?\s*[¥￥]?\s*\d+(\.\d+)?\s*元?$/.test(note.trim())) return ''
  return note
})

const dateWeekLabel = computed(() => {
  const date = props.item.date
  if (!date) return '日期待填'
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) return date
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][
    new Date(y, m - 1, d).getDay()
  ]
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')} ${week}`
})

const railDaysLeft = computed(() => {
  const date = props.item.date
  if (!date) return null
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) return null
  const target = new Date(y, m - 1, d)
  const today = new Date()
  return Math.round(
    (target.getTime() -
      new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) /
      86400000,
  )
})

const railCountdown = computed(() => {
  const days = railDaysLeft.value
  if (days === null) return ''
  if (days === 0) return '今天出发'
  if (days > 0) return `剩余 ${days} 天出发`
  return ''
})

const details = computed(() => {
  const item = props.item
  const priceText = item.price !== null && item.price !== undefined ? `¥${item.price}` : ''
  if (mode.value === 'flight') {
    return [
      { label: '值机柜台', value: item.counter },
      { label: '登机口', value: item.gate },
      { label: '登机时间', value: item.boardingTime },
      { label: '票价', value: priceText },
    ]
  }
  if (mode.value === 'rail') {
    return [
      { label: '检票口 / 站台', value: item.fromTerminal },
      { label: '车厢座位', value: item.seat },
      { label: '票价', value: priceText },
    ]
  }
  if (mode.value === 'metro' || mode.value === 'bus') {
    return [
      { label: '线路', value: legLines.value || item.code },
      { label: '换乘', value: legTransfers.value },
      { label: '进出口', value: legGates.value || item.address },
      { label: '票价', value: priceText || item.confirmation },
    ]
  }
  return [
    { label: '车牌号', value: item.plate },
    { label: '票价', value: priceText || item.confirmation },
    { label: '上下车点', value: item.address },
  ]
})

const LINE_COLORS = [
  '#c2185b',
  '#6a1b9a',
  '#1565c0',
  '#00796b',
  '#e65100',
  '#2e7d32',
  '#ad1457',
  '#283593',
]

/** 高德那种一条线一个颜色：按线路名做稳定哈希，同一线路每次都同色 */
function lineColor(key: string) {
  let hash = 0
  for (const char of key || '') hash = (hash * 31 + char.codePointAt(0)!) % 9973
  return LINE_COLORS[hash % LINE_COLORS.length]
}

/** 每一段的线路、上下车站、站数；换乘站统一取下一段的上车站 */
const legDetail = computed(() => {
  const legs = (props.item.legs ?? []).filter(
    (leg) => (leg.line ?? '').trim() || (leg.from && leg.to),
  )
  if (!legs.length) {
    return props.item.code
      ? [
          {
            line: props.item.code,
            color: metroLineColor(null, props.item.code),
            text: '#ffffff',
            city: '',
            from: '',
            to: '',
            span: null,
            transfer: '',
          },
        ]
      : []
  }
  return legs.map((leg, index) => {
    const city = metroCityById(leg.cityId)
    const matched = findMetroLine(city, leg.line)
    const color = metroLineColor(matched, leg.line)
    return {
      line: leg.line || '这一段',
      color,
      text: metroLineTextColor(color),
      city: city?.city || '',
      from: leg.from || '',
      to: leg.to || '',
      span: leg.from && leg.to ? stationSpan(city, leg.from, leg.to) : null,
      transfer: legs[index + 1]?.from || leg.transfer || '',
    }
  })
})

const legCityLabels = computed(() => {
  const names = [...new Set(legDetail.value.map((leg) => leg.city).filter(Boolean))]
  return names.length > 1 ? names : []
})

/** 机票可能一人一张：有 fares 就用各自实付之和，否则退回单一 price */
const fares = computed(() =>
  (props.item.fares ?? []).filter((fare) => fare.name || fare.price !== null),
)
const fareSum = computed(() => {
  const total = fares.value.reduce((acc, fare) => acc + (fare.price ?? 0), 0)
  return Math.round(total * 100) / 100
})

const priceValue = computed(() => {
  if (fares.value.length && fareSum.value > 0) return fareSum.value
  const value = props.item.price
  return value !== null && value !== undefined ? value : null
})

/** 实付人：多张票各自可能有不同的付款人，去重后用 / 连接；没填就看条目自己的 */
const payerLabel = computed(() => {
  const names = Array.from(
    new Set(fares.value.map((fare) => (fare.payer ?? '').trim()).filter(Boolean)),
  )
  if (names.length) return names.join(' / ')
  return (props.item.payer ?? '').trim()
})

const legLines = computed(() =>
  (props.item.legs ?? [])
    .map((leg) => leg.line)
    .filter(Boolean)
    .join(' → '),
)
const legTransfers = computed(() =>
  (props.item.legs ?? [])
    .map((leg) => leg.transfer)
    .filter(Boolean)
    .join(' → '),
)
const legGates = computed(() => {
  const parts = []
  if (props.item.entrance) parts.push(`进 ${props.item.entrance}`)
  if (props.item.exit) parts.push(`出 ${props.item.exit}`)
  return parts.join(' · ')
})

const extras = computed(() => {
  if (mode.value === 'flight') {
    return [
      { label: '座位号', value: props.item.seat },
      { label: '行李转盘', value: props.item.baggage },
    ]
  }
  if (mode.value === 'rail') {
    const note = [
      props.item.confirmation ? `票号 ${props.item.confirmation}` : '',
      props.item.notes,
    ]
      .filter(Boolean)
      .join(' · ')
    return [{ label: '备注', value: note }]
  }
  return [{ label: '备注', value: props.item.notes }]
})
</script>

<template>
  <article
    ref="cardEl"
    class="ticket group"
    :class="`ticket--${kind}`"
    :style="kind === 'flight' ? { '--bp': airline.color } : undefined"
  >
    <!-- 备选方案：整张票套一圈虚线，比只看徽章更醒目 -->
    <span v-if="item.backup" class="ticket-backup-ring" aria-hidden="true" />
    <svg v-if="kind === 'flight'" class="bp-frame" aria-hidden="true">
      <defs>
        <mask
          :id="maskId"
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          :width="frame.w || 1"
          :height="frame.h || 1"
        >
          <rect :width="frame.w" :height="frame.h" fill="#fff" />
          <template v-if="hasStubFrame">
            <circle :cx="dividerX" cy="0" :r="notchR" fill="#000" />
            <circle :cx="dividerX" :cy="frame.h" :r="notchR" fill="#000" />
          </template>
        </mask>
      </defs>
      <g :mask="`url(#${maskId})`">
        <path class="bp-frame-fill" :d="framePath" />
        <path v-if="hasStubFrame" class="bp-stub-fill" :d="stubPath" />
        <path class="bp-frame-line" :d="framePath" />
        <line
          v-if="hasStubFrame"
          class="bp-divider"
          :x1="dividerX"
          :y1="notchR + 2"
          :x2="dividerX"
          :y2="frame.h - notchR - 2"
        />
      </g>
    </svg>
    <!-- 登机牌 -->
    <template v-if="kind === 'flight'">
      <div class="bp-main">
        <div class="bp-head">
          <span class="bp-code"><Plane class="size-3.5" />{{ item.code || '未填航班号' }}</span>
          <span class="bp-date">{{ dateLabel }}</span>
          <span v-if="item.backup" class="bp-backup">备选</span>
          <span v-if="carrier || item.confirmation" class="bp-carrier">
            <span v-if="carrier" class="bp-airline" aria-hidden="true">
              <img v-if="airline.logo" :src="airline.logo" :alt="carrier" class="bp-airline-img" />
              <span v-else class="bp-airline-mark">{{ airlineCode }}</span>
            </span>
            {{ item.confirmation ? '已出票' : ''
            }}<template v-if="carrier && item.confirmation"> · </template>{{ carrier }}
          </span>
        </div>

        <div class="bp-route">
          <div class="bp-end">
            <p class="bp-city">{{ item.from || '起点' }}</p>
            <p class="bp-side">
              <span v-if="fromTerminal">{{ fromTerminal }}</span><span>{{ startVerb }}</span>
            </p>
            <p class="bp-time num">{{ item.startTime || '--:--' }}</p>
          </div>

          <div class="bp-axis" aria-hidden="true">
            <svg class="bp-arc" viewBox="0 0 200 44" preserveAspectRatio="none">
              <path d="M6 36 Q100 2 194 36" />
              <circle cx="6" cy="36" r="3.2" />
              <circle cx="194" cy="36" r="3.2" />
            </svg>
            <span class="bp-plane"><Plane class="size-3.5" /></span>
            <span class="bp-duration">{{ duration || '直飞' }}</span>
          </div>

          <div class="bp-end bp-end--right">
            <p class="bp-city">{{ item.to || '终点' }}</p>
            <p class="bp-side">
              <span v-if="toTerminal">{{ toTerminal }}</span><span>{{ endVerb }}</span>
            </p>
            <p class="bp-time num">{{ item.endTime || '--:--' }}</p>
          </div>
        </div>

        <dl class="bp-facts">
          <div>
            <dt>值机柜台</dt>
            <dd>{{ item.counter || '—' }}</dd>
          </div>
          <div>
            <dt>登机口</dt>
            <dd>{{ item.gate || '—' }}</dd>
          </div>
          <div>
            <dt>登机时间</dt>
            <dd class="num">{{ item.boardingTime || '—' }}</dd>
          </div>
          <div>
            <dt>行李转盘</dt>
            <dd>{{ item.baggage || '—' }}</dd>
          </div>
        </dl>

        <div class="barcode" aria-hidden="true">
          <i v-for="n in 48" :key="n" :style="{ opacity: n % 3 === 0 ? 0.45 : 0.9 }" />
        </div>
      </div>

      <aside class="bp-stub">
        <template v-if="fares.length > 1">
          <p class="bp-stub-label">乘机人 · {{ fares.length }} 张</p>
          <ul class="bp-fare-list">
            <li v-for="fare in fares" :key="fare.id">
              <span class="bp-fare-name">{{ fare.name || '未署名' }}</span>
              <span class="bp-fare-seat">{{ fare.seat || '—' }}</span>
              <b>{{ fare.price !== null ? `¥${fare.price}` : '—' }}</b>
            </li>
          </ul>
          <p class="bp-stub-label">合计</p>
          <p class="bp-stub-price">{{ priceValue !== null ? `¥${priceValue}` : '—' }}</p>
        </template>
        <template v-else>
          <p class="bp-stub-label">座位</p>
          <p class="bp-stub-seat">{{ item.seat || fares[0]?.seat || '—' }}</p>

          <p class="bp-stub-label">票价</p>
          <p class="bp-stub-price">{{ priceValue !== null ? `¥${priceValue}` : '—' }}</p>
        </template>

        <template v-if="payerLabel">
          <p class="bp-stub-label">实付人</p>
          <p class="bp-stub-code">{{ payerLabel }}</p>
        </template>

        <p class="bp-stub-label">确认号</p>
        <p class="bp-stub-code">{{ item.confirmation || '未填' }}</p>

        <p class="bp-stub-date">{{ dateLabel }}</p>
      </aside>
    </template>

    <!-- 高铁票 -->
    <template v-else-if="kind === 'rail'">
      <div class="rail-card">
        <div class="rail-band">
          <div class="rail-band-head">
            <span class="rail-when">{{ dateWeekLabel }}</span>
            <span v-if="railCountdown" class="rail-countdown">{{ railCountdown }}</span>
            <span v-else-if="railDaysLeft !== null && railDaysLeft < 0" class="rail-stamp"
              >已出行</span
            >
          </div>
          <div class="rail-route">
            <div class="rail-end">
              <span class="rail-station">
                <span class="rail-pin" aria-hidden="true" />
                {{ item.from || '起点站' }}
              </span>
              <span class="rail-time num">{{ item.startTime || '--:--' }}</span>
            </div>
            <div class="rail-mid">
              <span class="rail-code">{{ item.code || '车次待填' }}</span>
              <span class="rail-line" aria-hidden="true" />
              <span class="rail-duration">{{ duration || '历时未知' }}</span>
            </div>
            <div class="rail-end rail-end--right">
              <span class="rail-station">
                <span class="rail-pin" aria-hidden="true" />
                {{ item.to || '终点站' }}
              </span>
              <span class="rail-time num">{{ item.endTime || '--:--' }}</span>
            </div>
          </div>
        </div>

        <div class="rail-body">
          <dl class="rail-facts">
            <div>
              <dt>检票口<span class="rail-dot">!</span></dt>
              <dd>{{ item.fromTerminal || '—' }}</dd>
            </div>
            <div>
              <dt>座位号</dt>
              <dd>{{ item.seat || '—' }}</dd>
            </div>
            <div v-if="priceValue !== null">
              <dt>票价</dt>
              <dd>¥{{ priceValue }}</dd>
            </div>
            <div v-if="item.payer">
              <dt>实付人</dt>
              <dd>{{ item.payer }}</dd>
            </div>
            <div v-if="item.confirmation">
              <dt>票号</dt>
              <dd class="rail-mono">{{ item.confirmation }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </template>

    <!-- 市域轨道 / 公交：高德那种路线卡 -->
    <template v-else-if="mode === 'metro' || mode === 'bus'">
      <div class="metro-card">
        <div class="metro-head">
          <span class="metro-icon"><component :is="modeIcon" class="size-4" /></span>
          <span class="metro-duration">{{ duration || '这一段' }}</span>
          <span class="metro-mode">{{ MODE_META[mode].label }}</span>
          <span v-if="priceValue !== null" class="metro-price">¥{{ priceValue }}</span>
        </div>

        <div v-if="legDetail.length" class="metro-legs">
          <div v-for="(leg, index) in legDetail" :key="index" class="metro-leg">
            <span class="line-pill" :style="{ background: leg.color, color: leg.text }">{{
              leg.line
            }}</span>
            <span v-if="legCityLabels.length" class="metro-leg-city">{{ leg.city }}</span>
            <span v-if="leg.from || leg.to" class="metro-leg-route">
              {{ leg.from || '上车' }}
              <ArrowRight class="mx-1 inline size-3 align-[-2px] opacity-60" />
              {{ leg.to || '下车' }}
            </span>
            <span v-if="leg.span" class="metro-leg-span">{{ leg.span }} 站</span>
            <span v-if="leg.transfer" class="metro-leg-transfer">换 {{ leg.transfer }}</span>
          </div>
        </div>

        <p class="metro-route">
          {{ item.from || '起点' }}
          <ArrowRight class="mx-1 inline size-3.5 align-[-2px] opacity-60" />
          {{ item.to || '终点' }}
        </p>
        <p class="metro-time">
          <span class="num">{{ item.startTime || '--:--' }} – {{ item.endTime || '--:--' }}</span>
          <span class="mx-1">·</span>
          <span>{{ dateLabel }}</span>
          <span v-if="item.confirmation" class="mx-1">·</span>
          <span v-if="item.confirmation">{{ item.confirmation }}</span>
          <template v-if="item.payer">
            <span class="mx-1">·</span>
            <span>{{ item.payer }} 付</span>
          </template>
        </p>
      </div>
    </template>

    <!-- 自驾 / 打车：同一套路线卡 -->
    <template v-else>
      <div class="metro-card">
        <div class="metro-head">
          <span class="metro-icon"><component :is="modeIcon" class="size-4" /></span>
          <span class="metro-duration">{{ duration || '这一段' }}</span>
          <span class="metro-mode">{{ MODE_META[mode].label }}</span>
          <span v-if="priceValue !== null" class="metro-price">¥{{ priceValue }}</span>
        </div>

        <div v-if="item.plate || item.code" class="metro-lines">
          <span class="line-pill is-plain">{{ item.plate || item.code }}</span>
        </div>

        <p v-if="item.address || item.confirmation || groundNote || item.payer" class="metro-meta">
          <span v-if="item.address">{{ item.address }}</span>
          <span v-if="item.confirmation">{{ item.confirmation }}</span>
          <span v-if="groundNote">{{ groundNote }}</span>
          <span v-if="item.payer">{{ item.payer }} 付</span>
        </p>

        <p class="metro-route">
          {{ item.from || '起点' }}
          <ArrowRight class="mx-1 inline size-3.5 align-[-2px] opacity-60" />
          {{ item.to || '终点' }}
        </p>
        <p class="metro-time">
          <span class="num">{{ item.startTime || '--:--' }} – {{ item.endTime || '--:--' }}</span>
          <span class="mx-1">·</span>
          <span>{{ dateLabel }}</span>
        </p>
      </div>
    </template>

    <div v-if="editable !== false" class="ticket-actions">
      <button
        type="button"
        class="ticket-btn"
        aria-label="复制这条交通"
        @click="$emit('duplicate')"
      >
        <Copy class="size-3.5" />
      </button>
      <button type="button" class="ticket-btn" aria-label="编辑这条交通" @click="$emit('edit')">
        <Pencil class="size-3.5" />
      </button>
      <button type="button" class="ticket-btn" aria-label="删除这条交通" @click="$emit('remove')">
        <Trash2 class="size-3.5" />
      </button>
    </div>
  </article>
</template>

<style scoped>
.ticket {
  position: relative;
  width: fit-content;
  max-width: 100%;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: var(--color-card);
  color: var(--color-foreground);
  box-shadow: 0 1px 2px rgb(0 0 0 / 3%);
  transition:
    box-shadow 160ms ease,
    transform 160ms ease;
}

.ticket:hover {
  box-shadow: 0 6px 18px rgb(0 0 0 / 6%);
}

/* 备选方案：贴着票面内缘的一圈虚线（.ticket 有 overflow:hidden，所以走 inset） */
.ticket-backup-ring {
  position: absolute;
  inset: 3px;
  z-index: 3;
  border: 1.5px dashed color-mix(in srgb, var(--color-muted-foreground) 62%, transparent);
  border-radius: 11px;
  pointer-events: none;
}

:global(.dark) .ticket-backup-ring {
  border-color: color-mix(in srgb, var(--color-muted-foreground) 78%, transparent);
}

/* ---- 登机牌 ---- */
.ticket--flight {
  --bp: var(--m-transport, #0e7490);
  --stub: 186px;
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--stub);
  min-width: min(100%, 566px);
  max-width: 100%;
  padding: 0;
  overflow: visible;
}

.ticket--flight {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
}

.bp-frame {
  position: absolute;
  z-index: 0;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  filter: drop-shadow(0 1px 0 rgb(15 23 42 / 3%)) drop-shadow(0 8px 20px rgb(15 23 42 / 5%));
}

.bp-frame-fill {
  fill: var(--color-background, #fafafa);
}

.bp-frame-line {
  fill: none;
  stroke: var(--color-border, #e5e7eb);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}

.bp-stub-fill {
  fill: var(--bp-tint, color-mix(in srgb, var(--bp) 5%, transparent));
}

.bp-divider {
  stroke: var(--color-border, #e5e7eb);
  stroke-width: 1;
  stroke-dasharray: 5 5;
  vector-effect: non-scaling-stroke;
}

.bp-main {
  position: relative;
  z-index: 1;
  min-width: 0;
  padding: 13px 15px 11px;
}

.bp-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding-bottom: 9px;
}

.ticket--flight .bp-code {
  padding: 3px 10px 3px 8px;
  border-radius: 999px;
  background: var(--bp);
  color: var(--bp-fg, #fff);
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.01em;
}

/* 深色下品牌色普遍偏暗，统一往白里提一档 */
:global(.dark) .ticket--flight .bp-arc {
  stroke: color-mix(in srgb, var(--bp) 55%, #ffffff);
}

:global(.dark) .ticket--flight .bp-arc circle {
  stroke: color-mix(in srgb, var(--bp) 62%, #ffffff);
}

:global(.dark) .ticket--flight .bp-plane {
  fill: color-mix(in srgb, var(--bp) 58%, #ffffff);
}

.bp-airline {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  border-radius: 999px;
  background: var(--bp);
  color: var(--bp-fg, #fff);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0;
  text-indent: 0.01em;
  line-height: 1;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 18%);
}

.bp-airline-img {
  width: 100%;
  height: 100%;
  border-radius: 999px;
  object-fit: contain;
  padding: 1.5px;
  background: #fff;
}

.bp-airline-mark {
  transform: scale(0.96);
}

.bp-dot {
  color: color-mix(in srgb, var(--bp) 62%, #ffffff);
}

:global(.dark) .ticket--flight .bp-dot {
  background: color-mix(in srgb, var(--bp) 62%, #ffffff);
}

:global(.dark) .ticket--flight {
  --bp-tint: color-mix(in srgb, var(--bp) 22%, transparent);
}

.bp-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 5px;
  border-radius: 50%;
  background: var(--bp);
  vertical-align: 1px;
}

.bp-code {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--bp);
}

.bp-date {
  font-size: 12px;
  color: var(--color-muted-foreground);
}

.bp-backup {
  margin-left: 2px;
  border-radius: 999px;
  border: 1px dashed color-mix(in srgb, var(--color-muted-foreground) 55%, transparent);
  padding: 1px 7px;
  font-size: 11px;
  color: var(--color-muted-foreground);
}

.bp-carrier {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  font-size: 11.5px;
  color: var(--color-muted-foreground);
  white-space: nowrap;
}

/* 大号城市名 + 中间虚线弧 */
.bp-route {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 112px minmax(0, 1fr);
  align-items: start;
  gap: 4px;
  padding: 2px 0 10px;
}

.bp-end {
  min-width: 0;
}

.bp-end--right {
  text-align: right;
}

.bp-city {
  overflow: hidden;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bp-side {
  display: flex;
  gap: 8px;
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--color-muted-foreground);
}

.bp-end--right .bp-side {
  justify-content: flex-end;
}

.bp-time {
  margin-top: 5px;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.05;
  letter-spacing: -0.01em;
}

.bp-axis {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 12px;
}

.bp-arc {
  display: block;
  width: 100%;
  height: 34px;
  overflow: visible;
  fill: none;
  stroke: color-mix(in srgb, var(--bp) 55%, var(--color-border));
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-dasharray: 4 5;
}

.bp-arc circle {
  fill: var(--color-card);
  stroke: color-mix(in srgb, var(--bp) 70%, var(--color-border));
  stroke-dasharray: none;
  stroke-width: 1.6;
}

.bp-plane {
  position: absolute;
  top: 2px;
  left: 50%;
  color: var(--bp);
  transform: translateX(-50%);
}

.bp-duration {
  margin-top: 2px;
  font-size: 11px;
  color: var(--color-muted-foreground);
  white-space: nowrap;
}

/* 信息格子：2 列两行，竖线分隔 */
.bp-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px 0;
  margin: 0;
  padding: 9px 0;
  border-top: 1px solid var(--color-border);
}

.bp-facts > div {
  min-width: 0;
  padding: 0 12px;
  border-left: 1px solid var(--color-border);
}

.bp-facts > div:nth-child(2n + 1) {
  padding-left: 0;
  border-left: 0;
}

.bp-facts dt {
  font-size: 11px;
  color: var(--color-muted-foreground);
}

.bp-facts dd {
  margin: 3px 0 0;
  overflow: hidden;
  font-size: 13.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 右侧票根：竖向虚线 + 淡底 */
.bp-stub {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1px;
  justify-content: center;
  min-width: 0;
  padding: 52px 14px 14px;
  background: transparent;
  text-align: left;
}

.bp-stub-label {
  font-size: 11px;
  letter-spacing: 0.04em;
  color: var(--color-muted-foreground);
}

.bp-stub-seat {
  margin-bottom: 8px;
  font-size: 19px;
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: 0.01em;
}

.bp-fare-list {
  margin: 2px 0 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11.5px;
  color: var(--color-muted-foreground);
}

.bp-fare-list li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 48px auto;
  align-items: baseline;
  gap: 8px;
}

.bp-fare-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bp-fare-seat {
  font-variant-numeric: tabular-nums;
  color: var(--color-muted-foreground);
}

.bp-fare-list b {
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: right;
  color: var(--color-foreground);
}

.bp-stub-price {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
}

.bp-stub-code {
  overflow: hidden;
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bp-stub-date {
  margin-top: auto;
  padding-top: 10px;
  font-size: 11.5px;
  color: var(--color-muted-foreground);
}

.ticket--rail {
  min-width: min(100%, 430px);
  max-width: 460px;
  padding: 0;
  overflow: hidden;
  border-color: color-mix(in srgb, #1e6fb8 26%, var(--color-border));
  background: var(--color-card, #fff);
  color: var(--color-foreground);
}

.rail-band {
  padding: 11px 14px 13px;
  background: linear-gradient(135deg, #4b97d8, #2f7bc0);
  color: #f5faff;
}

:global(.dark) .rail-band {
  background: linear-gradient(135deg, #2f6fa8, #1d4f7d);
}

.rail-band-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11.5px;
  color: rgb(255 255 255 / 82%);
}

.rail-countdown {
  font-size: 11px;
  color: rgb(255 255 255 / 72%);
}

/* 已经过去的车次盖一枚邮戳 */
.rail-stamp {
  margin-left: auto;
  padding: 1px 8px 2px;
  border: 1.4px solid rgb(255 255 255 / 72%);
  border-radius: 5px;
  outline: 1px dashed rgb(255 255 255 / 38%);
  outline-offset: 2px;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.16em;
  color: rgb(255 255 255 / 88%);
  transform: rotate(-6deg);
  opacity: 0.95;
}

.rail-route {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 104px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.rail-end--right {
  text-align: right;
}

.rail-station {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 14px;
  color: rgb(255 255 255 / 92%);
}

.rail-pin {
  width: 8px;
  height: 8px;
  border: 1.5px solid rgb(255 255 255 / 70%);
  border-radius: 50%;
}

.rail-time {
  display: block;
  margin-top: 2px;
  font-size: 23px;
  font-weight: 600;
  line-height: 1.15;
}

.rail-mid {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: rgb(255 255 255 / 78%);
}

.rail-code {
  font-size: 12px;
  font-weight: 500;
  color: rgb(255 255 255 / 95%);
}

.rail-line {
  position: relative;
  width: 100%;
  height: 1px;
  background: rgb(255 255 255 / 55%);
}

.rail-line::after {
  content: '';
  position: absolute;
  top: -2.5px;
  right: -1px;
  border-width: 3px 0 3px 5px;
  border-style: solid;
  border-color: transparent transparent transparent rgb(255 255 255 / 70%);
}

.rail-duration {
  font-size: 11px;
}

.rail-body {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 10px 14px 12px;
}

.rail-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 14px;
  flex: 1 1 auto;
  min-width: 0;
}

@media (max-width: 380px) {
  .rail-facts {
    grid-template-columns: minmax(0, 1fr);
  }
}

.rail-facts > div {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.rail-facts dt {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  font-size: 11.5px;
  color: var(--color-muted-foreground);
}

.rail-facts dd {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 500;
}

.rail-ico {
  width: 11px;
  height: 11px;
  opacity: 0.55;
}

.rail-dot {
  display: inline-grid;
  place-items: center;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: color-mix(in srgb, #2f7bc0 16%, transparent);
  color: #1e6fb8;
  font-size: 7px;
  font-weight: 700;
}

.rail-mono {
  font-variant-numeric: tabular-nums;
}

.rail-qr {
  position: relative;
  flex: 0 0 auto;
  width: 34px;
  margin-top: 2px;
}

.rail-qr-svg {
  display: block;
  width: 100%;
  height: auto;
  fill: color-mix(in srgb, var(--color-foreground) 82%, transparent);
}

.rail-qr-hole {
  fill: var(--color-card, #fff);
}

.rail-qr-label {
  display: block;
  margin-top: 2px;
  text-align: center;
  font-size: 9px;
  color: var(--color-muted-foreground);
  white-space: nowrap;
}

.barcode {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 26px;
  margin-top: 10px;
}

.barcode > i {
  display: block;
  flex: 1;
  height: 100%;
  border-radius: 1px;
  background: var(--color-foreground);
}

.barcode--light {
  opacity: 0.35;
}

.barcode--light > i {
  background: #fff;
}

/* ---- 地面票（轨道 / 公交 / 自驾 / 打车）---- */
.ticket--ground {
  min-width: min(100%, 320px);
  padding: 12px 14px;
  border-left: 3px solid var(--color-line-2);
}

/* 市域轨道 / 公交：高德那种路线卡 */
.metro-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.metro-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.metro-icon {
  display: inline-flex;
  width: 28px;
  height: 28px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: color-mix(in srgb, var(--m-transport) 12%, transparent);
  color: var(--m-transport);
}

.metro-duration {
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--color-foreground);
}

.metro-mode {
  font-size: 12px;
  color: var(--color-muted-foreground);
}

.metro-price {
  margin-left: auto;
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-foreground);
}

.metro-lines {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.line-pill {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 500;
  color: #fff;
  letter-spacing: 0.01em;
}

/* 市域轨道：一段一行，线路 + 上下车站 + 站数 + 换乘站 */
.metro-legs {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.metro-leg {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
}

.metro-leg-city {
  color: var(--color-muted-foreground);
}

.metro-leg-route {
  color: var(--color-foreground);
}

.metro-leg-span,
.metro-leg-transfer {
  color: var(--color-muted-foreground);
}

.line-pill.is-plain {
  background: var(--color-secondary);
  color: var(--color-secondary-foreground);
}

.metro-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 12px;
  color: var(--color-muted-foreground);
}

.metro-meta span + span::before {
  content: '·';
  margin-right: 10px;
  opacity: 0.6;
}

.metro-route {
  font-size: 14px;
  font-weight: 500;
  color: var(--color-foreground);
}

.metro-time {
  font-size: 12px;
  color: var(--color-muted-foreground);
}

.ticket-actions {
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity 160ms ease;
}

.ticket:hover .ticket-actions,
.ticket:focus-within .ticket-actions {
  opacity: 1;
}

.ticket-btn {
  display: inline-flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  border: 1px solid transparent;
  background: var(--color-card);
  color: var(--color-muted-foreground);
  cursor: pointer;
}

.ticket-btn:hover {
  border-color: var(--color-border);
  color: var(--color-foreground);
}

.ticket--rail .ticket-actions {
  top: auto;
  bottom: 10px;
}

.ticket--rail .ticket-actions .ticket-btn {
  background: rgb(10 30 48 / 55%);
  color: rgb(244 248 252 / 85%);
}

@media (hover: none) {
  .ticket-actions {
    opacity: 1;
  }
}

@media (max-width: 640px) {
  .leg-time {
    font-size: 24px;
  }

  .details {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .details--rail {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ticket-actions {
    opacity: 1;
  }
}

@media (max-width: 640px) {
  .ticket--rail .ticket-actions {
    top: 6px;
    right: 6px;
    bottom: auto;
  }

  .ticket--rail .rail-countdown {
    display: none;
  }
}

@media (max-width: 620px) {
  .ticket--flight {
    --stub: 0px;
    grid-template-columns: minmax(0, 1fr);
  }

  .bp-stub {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 4px 16px;
    padding: 10px 15px 12px;
    border-top: 1px dashed var(--color-border);
    border-left: 0;
  }

  .bp-head {
    flex-wrap: wrap;
    gap: 4px 10px;
    padding-right: 76px;
  }

  .bp-carrier {
    margin-left: 0;
  }

  .bp-route {
    grid-template-columns: minmax(0, 1fr) 92px minmax(0, 1fr);
  }

  .bp-city {
    font-size: 17px;
  }

  .bp-time {
    font-size: 21px;
  }
}
</style>
