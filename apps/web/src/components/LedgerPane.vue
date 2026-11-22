<script setup lang="ts">
import { computed, ref } from 'vue'
import { TRANSPORT_MODES, type TripItem, type TransportMode } from '../types'
import { nightCount } from '../utils'

const props = defineProps<{ items: TripItem[] }>()

type Group = 'lodging' | TransportMode

interface Row {
  id: string
  kind: 'lodging' | 'transport'
  group: Group
  title: string
  sub: string
  date: string
  amount: number
  missing: boolean
  /** 这笔钱算在谁头上；市域轨道/打车/公交这类不按人分，留空 */
  person?: string
  /** 这笔钱是谁付的；机票按每张票、住宿按每单、其他按条目，没填就是空 */
  payer?: string
}

const GROUP_LABEL: Record<Group, string> = {
  lodging: '住宿',
  flight: '飞机',
  rail: '高铁',
  drive: '自驾',
  metro: '市域轨道',
  bus: '公交',
  taxi: '打车',
}

function money(value: number) {
  return `¥${Math.round(value).toLocaleString('zh-CN')}`
}

function priced(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 住宿：按订单算（每单 单价 × 该单晚数），没拆单就用整体单价 × 整段晚数 */
function lodgingRows(item: TripItem): Row[] {
  const orders = item.orders ?? []
  if (orders.length) {
    return orders.map((order, index) => {
      const nights = nightCount(order.from, order.to) || 1
      const unit = priced(order.price)
      return {
        id: `${item.id}:${order.id}`,
        kind: 'lodging' as const,
        group: 'lodging' as const,
        title: item.title,
        sub: `第 ${index + 1} 单 · ${nights} 晚${order.bookedBy ? ` · ${order.bookedBy}` : ''}`,
        date: order.from || item.date || '',
        amount: (unit ?? 0) * nights,
        missing: unit === null,
        person: order.bookedBy || item.bookedBy || undefined,
        payer: order.payer || item.payer || undefined,
      }
    })
  }
  const nights = nightCount(item.date, item.endDate) || 1
  const unit = priced(item.price)
  return [
    {
      id: item.id,
      kind: 'lodging',
      group: 'lodging',
      title: item.title,
      sub: `${nights} 晚${item.bookedBy ? ` · ${item.bookedBy}` : ''}`,
      date: item.date || '',
      amount: (unit ?? 0) * nights,
      missing: unit === null,
      person: item.bookedBy || undefined,
      payer: item.payer || undefined,
    },
  ]
}

const rows = computed<Row[]>(() => {
  const out: Row[] = []
  for (const item of props.items) {
    if (item.kind === 'lodging') {
      out.push(...lodgingRows(item))
      continue
    }
    if (item.kind !== 'transport') continue
    const mode = (item.mode || 'flight') as TransportMode
    const fares = item.fares ?? []
    if (fares.length) {
      for (const fare of fares) {
        const value = priced(fare.price)
        out.push({
          id: `${item.id}:${fare.id}`,
          kind: 'transport',
          group: mode,
          title: [item.from, item.to].filter(Boolean).join(' → ') || item.title,
          sub: [fare.name || '未署名', fare.seat, TRANSPORT_MODES[mode], item.code]
            .filter(Boolean)
            .join(' · '),
          date: item.date || '',
          amount: value ?? 0,
          missing: value === null,
          person: fare.name || undefined,
          payer: fare.payer || item.payer || undefined,
        })
      }
      continue
    }
    const unit = priced(item.price)
    out.push({
      id: item.id,
      kind: 'transport',
      group: mode,
      title: [item.from, item.to].filter(Boolean).join(' → ') || item.title,
      sub: [TRANSPORT_MODES[mode], item.code].filter(Boolean).join(' · '),
      date: item.date || '',
      amount: unit ?? 0,
      missing: unit === null,
      payer: item.payer || undefined,
    })
  }
  return out.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
})

const paid = computed(() => rows.value.filter((row) => !row.missing && row.amount > 0))
const total = computed(() => paid.value.reduce((sum, row) => sum + row.amount, 0))
const missingCount = computed(() => rows.value.filter((row) => row.missing).length)

const totalOf = (kind: 'lodging' | 'transport') =>
  paid.value.filter((row) => row.kind === kind).reduce((sum, row) => sum + row.amount, 0)

/** 统计口径：按项目类型、按乘机/订房的人，或者按实付人 */
const dim = ref<'group' | 'person' | 'payer'>('group')
/** 市域轨道、打车、公交这类本来就不分人，统一记到这一档 */
const SHARED_LABEL = '共同开销'
/** 机票/住宿没填乘机人或「谁订的」，单独一档，避免和真的共同开销混在一起 */
const UNFILLED_LABEL = '未填写'
const SHARED_GROUPS: Group[] = ['metro', 'bus', 'taxi', 'drive']

const slices = computed(() => {
  const map = new Map<string, number>()
  for (const row of paid.value) {
    const key =
      dim.value === 'person'
        ? row.person || (SHARED_GROUPS.includes(row.group) ? SHARED_LABEL : UNFILLED_LABEL)
        : dim.value === 'payer'
          ? row.payer || UNFILLED_LABEL
          : row.group
    map.set(key, (map.get(key) ?? 0) + row.amount)
  }
  return [...map.entries()]
    .map(([key, amount]) => ({
      group: key,
      label: dim.value === 'group' ? GROUP_LABEL[key as Group] : key,
      amount,
    }))
    .sort((a, b) => {
      if (dim.value !== 'group') {
        if (a.label === UNFILLED_LABEL) return 1
        if (b.label === UNFILLED_LABEL) return -1
      }
      return b.amount - a.amount
    })
})

/** 甜甜圈几何：半径 54、线宽 20 的圆环按比例切成弧段 */
const R = 54
const C = 2 * Math.PI * R
const arcs = computed(() => {
  let offset = 0
  return slices.value.map((slice, index) => {
    const ratio = total.value ? slice.amount / total.value : 0
    const length = ratio * C
    const arc = {
      ...slice,
      color: `var(--exp-${(index % 7) + 1})`,
      dash: `${length} ${C - length}`,
      offset: -offset,
      percent: Math.round(ratio * 100),
    }
    offset += length
    return arc
  })
})

const view = ref<'pie' | 'bar'>('pie')
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="grid gap-3 sm:grid-cols-3">
      <div class="rounded-xl border border-border bg-card px-4 py-3.5">
        <p class="text-[12px] text-muted-foreground">总支出</p>
        <p class="num mt-1 text-[24px] leading-none font-semibold text-foreground">
          {{ money(total) }}
        </p>
        <p class="mt-2 text-[11.5px] text-muted-foreground">{{ paid.length }} 笔已填价格</p>
      </div>
      <div class="rounded-xl border border-border bg-card px-4 py-3.5">
        <p class="text-[12px] text-muted-foreground">住宿</p>
        <p class="num mt-1 text-[24px] leading-none font-semibold text-foreground">
          {{ money(totalOf('lodging')) }}
        </p>
        <p class="mt-2 text-[11.5px]" :style="{ color: 'var(--m-lodging-text)' }">
          占 {{ total ? Math.round((totalOf('lodging') / total) * 100) : 0 }}%
        </p>
      </div>
      <div class="rounded-xl border border-border bg-card px-4 py-3.5">
        <p class="text-[12px] text-muted-foreground">交通</p>
        <p class="num mt-1 text-[24px] leading-none font-semibold text-foreground">
          {{ money(totalOf('transport')) }}
        </p>
        <p class="mt-2 text-[11.5px]" :style="{ color: 'var(--m-transport)' }">
          占 {{ total ? Math.round((totalOf('transport') / total) * 100) : 0 }}%
        </p>
      </div>
    </div>

    <section v-if="total > 0" class="rounded-xl border border-border bg-card px-4 py-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-[14px] font-medium text-foreground">花费构成</h3>
          <p class="mt-0.5 text-[12px] text-muted-foreground">
            <template v-if="dim === 'group'">按项目类型分，住宿按订单单价乘晚数算</template>
            <template v-else-if="dim === 'person'"
              >按填写的人分：机票算乘机人、住宿算订单里「谁订的」，市域轨道 / 打车 /
              公交归到共同开销</template
            >
            <template v-else
              >按实付人分：机票按每张票的实付人、住宿按每单的实付人、高铁与其他交通按条目实付人，没填的归到「未填写」</template
            >
          </p>
        </div>
        <div class="flex items-center gap-2">
          <div
            class="flex rounded-lg border border-border p-0.5"
            role="tablist"
            aria-label="统计口径"
          >
            <button
              type="button"
              role="tab"
              :aria-selected="dim === 'group'"
              class="rounded-md px-2.5 py-1 text-[12.5px] transition-colors"
              :class="
                dim === 'group'
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="dim = 'group'"
            >
              按类型
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="dim === 'person'"
              class="rounded-md px-2.5 py-1 text-[12.5px] transition-colors"
              :class="
                dim === 'person'
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="dim = 'person'"
            >
              按人
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="dim === 'payer'"
              class="rounded-md px-2.5 py-1 text-[12.5px] transition-colors"
              :class="
                dim === 'payer'
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="dim = 'payer'"
            >
              按实付人
            </button>
          </div>
          <div
            class="flex rounded-lg border border-border p-0.5"
            role="tablist"
            aria-label="图表类型"
          >
            <button
              type="button"
              role="tab"
              :aria-selected="view === 'pie'"
              class="rounded-md px-2.5 py-1 text-[12.5px] transition-colors"
              :class="
                view === 'pie'
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="view = 'pie'"
            >
              饼图
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="view === 'bar'"
              class="rounded-md px-2.5 py-1 text-[12.5px] transition-colors"
              :class="
                view === 'bar'
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="view = 'bar'"
            >
              柱状图
            </button>
          </div>
        </div>
      </div>

      <div
        v-if="view === 'pie'"
        class="mt-4 flex flex-col items-center gap-5 sm:flex-row sm:items-center"
      >
        <div class="relative shrink-0">
          <svg viewBox="0 0 160 160" class="size-[168px]" role="img" aria-label="花费构成饼图">
            <circle
              cx="80"
              cy="80"
              :r="R"
              fill="none"
              stroke="var(--color-border)"
              stroke-width="20"
            />
            <circle
              v-for="arc in arcs"
              :key="arc.group"
              cx="80"
              cy="80"
              :r="R"
              fill="none"
              :stroke="arc.color"
              stroke-width="20"
              :stroke-dasharray="arc.dash"
              :stroke-dashoffset="arc.offset"
              transform="rotate(-90 80 80)"
            />
          </svg>
          <div
            class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
          >
            <span class="text-[11px] text-muted-foreground">合计</span>
            <span class="num text-[16px] font-semibold text-foreground">{{ money(total) }}</span>
          </div>
        </div>
        <ul class="flex w-full max-w-[440px] flex-col gap-2 sm:mx-0">
          <li v-for="arc in arcs" :key="arc.group" class="flex items-center gap-2 text-[13px]">
            <span
              class="size-2.5 shrink-0 rounded-sm"
              :style="{ background: arc.color }"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate text-foreground">{{ arc.label }}</span>
            <span class="num shrink-0 text-muted-foreground">{{ arc.percent }}%</span>
            <span class="num w-[86px] shrink-0 text-right font-medium text-foreground">{{
              money(arc.amount)
            }}</span>
          </li>
        </ul>
      </div>

      <ul v-else class="mt-4 flex flex-col gap-3">
        <li v-for="arc in arcs" :key="arc.group" class="flex items-center gap-3">
          <span class="w-[68px] shrink-0 text-[12.5px] text-foreground">{{ arc.label }}</span>
          <span class="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-secondary">
            <span
              class="block h-full rounded-full"
              :style="{ width: `${Math.max(arc.percent, 2)}%`, background: arc.color }"
            />
          </span>
          <span class="num w-[86px] shrink-0 text-right text-[12.5px] font-medium text-foreground">
            {{ money(arc.amount) }}
          </span>
        </li>
      </ul>

      <p v-if="missingCount" class="mt-4 text-[12px] text-muted-foreground">
        还有 {{ missingCount }} 笔没填价格，补上后会自动算进这里。
      </p>
    </section>

    <p
      v-else
      class="rounded-xl border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground"
    >
      还没有任何价格数据。先在住宿或交通里填上金额，这里会自动汇总。
    </p>

    <section v-if="rows.length" class="mt-1">
      <div class="flex items-center gap-2 border-b border-border pb-2">
        <h3 class="text-[14px] font-medium text-foreground">明细</h3>
        <span class="num text-[11.5px] text-muted-foreground">{{ rows.length }}</span>
      </div>
      <ul>
        <li
          v-for="row in rows"
          :key="row.id"
          class="flex items-center gap-3 border-b border-border/60 py-3 text-[13.5px] last:border-b-0"
        >
          <span class="num w-[74px] shrink-0 text-[12px] text-muted-foreground">
            {{ row.date ? row.date.slice(5) : '未定' }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-foreground">{{ row.title }}</span>
            <span class="mt-0.5 block truncate text-[11.5px] text-muted-foreground">
              {{ row.sub }}<template v-if="row.payer"> · 付 {{ row.payer }}</template>
            </span>
          </span>
          <span
            v-if="row.missing"
            class="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11.5px] text-muted-foreground"
          >
            未填价格
          </span>
          <span v-else class="num w-[86px] shrink-0 text-right font-medium text-foreground">
            {{ money(row.amount) }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
