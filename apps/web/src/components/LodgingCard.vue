<script setup lang="ts">
import { computed, ref } from 'vue'
import { BedDouble, Copy, ImagePlus, Pencil, Trash2, User, Wallet } from 'lucide-vue-next'
import type { TripItem } from '../types'
import { formatDate, nightCount } from '../utils'

const props = defineProps<{
  item: TripItem
  editable?: boolean
  photoUrl?: (name: string) => string
}>()
const emit = defineEmits<{ edit: []; remove: []; duplicate: []; 'upload-photo': [file: File] }>()

const fileInput = ref<HTMLInputElement | null>(null)
const cover = computed(() =>
  props.item.photo && props.photoUrl ? props.photoUrl(props.item.photo) : '',
)

const cardRef = ref<HTMLElement | null>(null)

function pickFile() {
  fileInput.value?.click()
}

function onCardClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select')) return
  cardRef.value?.focus()
}

function onPaste(event: ClipboardEvent) {
  if (!props.editable) return
  const file = imageFromClipboard(event)
  if (!file) return
  event.preventDefault()
  emit('upload-photo', file)
}

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) emit('upload-photo', file)
  input.value = ''
}

const orders = computed(() => props.item.orders ?? [])
const hasOrders = computed(() => orders.value.length > 0)
const nights = computed(() => nightCount(props.item.date, props.item.endDate))
const hasPrice = computed(() => props.item.price !== null && props.item.price !== undefined)
const total = computed(() => {
  if (!hasPrice.value || !nights.value) return ''
  return `共 ¥${money(Number(props.item.price) * nights.value)}`
})

const money = (value: number) => Math.round(value * 100) / 100

/** 有订单时晚数与金额都逐单累加：订单价格可以不一样，均价必须按「总价 ÷ 有价晚数」算 */
const orderNights = computed(() =>
  orders.value.reduce((sum, order) => sum + (nightCount(order.from, order.to) || 0), 0),
)
const orderTotal = computed(() =>
  orders.value.reduce((sum, order) => {
    const each = nightCount(order.from, order.to) || 0
    if (order.price === null || order.price === undefined) return sum
    return sum + Number(order.price) * each
  }, 0),
)
/** 有价格的晚数，用来算均价（没填价的那几晚不参与） */
const pricedNights = computed(() =>
  orders.value.reduce((sum, order) => {
    const each = nightCount(order.from, order.to) || 0
    return order.price === null || order.price === undefined ? sum : sum + each
  }, 0),
)
const stayNights = computed(() => (hasOrders.value ? orderNights.value : nights.value))
const avgPrice = computed<number | null>(() => {
  if (!hasOrders.value) return hasPrice.value ? Number(props.item.price) : null
  if (!pricedNights.value) return null
  return money(orderTotal.value / pricedNights.value)
})
const orderTotalText = computed(() => (orderTotal.value ? `共 ¥${money(orderTotal.value)}` : ''))

/** 免费房（中转免费、朋友家沙发）：价格是 0 就直接说「免费」，别显示成 ¥0 / 晚 */
const isFree = computed(() =>
  hasOrders.value
    ? pricedNights.value > 0 && orderTotal.value === 0
    : hasPrice.value && Number(props.item.price) === 0,
)
const dateText = computed(() => {
  const from = props.item.date ? formatDate(props.item.date) : '未定入住'
  const to = props.item.endDate ? formatDate(props.item.endDate) : '未定退房'
  return `${from} → ${to}`
})
</script>

<template>
  <article
    ref="cardRef"
    tabindex="0"
    class="group relative flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-soft outline-none transition-[box-shadow,border-color] hover:border-line-2 hover:shadow-lift focus-visible:border-line-2 focus-visible:ring-[3px] focus-visible:ring-ring/25 sm:min-h-[212px] sm:flex-row"
    @click="onCardClick"
    @paste="onPaste"
  >
    <span v-if="!cover" class="hidden w-[3px] shrink-0 bg-primary/55 sm:block" aria-hidden="true" />

    <!-- 左：封面，高度跟着卡片走 -->
    <div
      v-if="cover"
      class="relative h-36 shrink-0 bg-secondary/40 sm:h-auto sm:w-[210px] sm:self-stretch"
    >
      <img :src="cover" :alt="item.title" class="h-full w-full object-cover" />
      <button
        v-if="editable"
        type="button"
        class="absolute right-2 bottom-2 rounded-md bg-background/85 px-2 py-1 text-[11.5px] text-foreground/80 backdrop-blur transition hover:bg-background"
        @click="pickFile"
      >
        换图
      </button>
    </div>

    <!-- 右：详情 -->
    <div class="flex min-w-0 flex-1 flex-col gap-4 px-4 py-4 sm:pl-5">
      <header class="flex items-start gap-3">
        <span
          class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"
          aria-hidden="true"
        >
          <BedDouble class="size-4.5" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">Stay</p>
          <h3 class="line-clamp-2 text-[16.5px] leading-snug font-semibold">{{ item.title }}</h3>
        </div>
        <div
          v-if="editable"
          class="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 max-sm:opacity-100"
        >
          <button
            v-if="!cover"
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="贴一张酒店头图"
            @click="pickFile"
          >
            <ImagePlus class="size-4" />
          </button>
          <button
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="复制住宿"
            @click="emit('duplicate')"
          >
            <Copy class="size-4" />
          </button>
          <button
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="编辑住宿"
            @click="emit('edit')"
          >
            <Pencil class="size-4" />
          </button>
          <button
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive"
            aria-label="删除住宿"
            @click="emit('remove')"
          >
            <Trash2 class="size-4" />
          </button>
        </div>
      </header>

      <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div class="min-w-0">
          <p class="num text-[15px] leading-snug font-medium">{{ dateText }}</p>
          <p class="mt-1 text-[12.5px] text-muted-foreground">
            {{ stayNights ? `住 ${stayNights} 晚` : '还没填退房日期' }}
          </p>
        </div>
        <div class="text-right">
          <template v-if="hasOrders">
            <p class="num text-[22px] leading-none font-semibold">
              <template v-if="isFree">免费</template>
              <template v-else>
                {{ avgPrice !== null ? `¥${avgPrice}` : '—' }}
                <span class="text-[11.5px] font-normal text-muted-foreground">/ 晚</span>
              </template>
            </p>
            <p class="num mt-1.5 text-[12.5px] text-muted-foreground">
              <template v-if="orderTotalText">{{ orderTotalText }} · </template>
              {{ orders.length }} 张订单
              <template v-if="orderNights"> · 共 {{ orderNights }} 晚</template>
            </p>
          </template>
          <template v-else>
            <p class="num text-[22px] leading-none font-semibold">
              <template v-if="isFree">免费</template>
              <template v-else>
                {{ hasPrice ? `¥${item.price}` : '—' }}
                <span class="text-[11.5px] font-normal text-muted-foreground">/ 晚</span>
              </template>
            </p>
            <p v-if="total && !isFree" class="num mt-1.5 text-[12.5px] text-muted-foreground">
              {{ total }}
            </p>
          </template>
        </div>
      </div>

      <ul v-if="hasOrders" class="grid gap-1.5 border-t border-dashed border-border pt-3">
        <li
          v-for="(order, index) in orders"
          :key="order.id || index"
          class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[12.5px]"
        >
          <span class="num text-[12.5px] font-medium">
            {{ order.from ? formatDate(order.from) : '?' }} →
            {{ order.to ? formatDate(order.to) : '?' }}
          </span>
          <span class="text-muted-foreground">
            {{ nightCount(order.from, order.to) }} 晚
            <template v-if="order.price !== null && order.price !== undefined">
              · ¥{{ order.price }}/晚 · 共 ¥{{
                Math.round(order.price * nightCount(order.from, order.to) * 100) / 100
              }}
            </template>
          </span>
          <span v-if="order.bookedBy" class="inline-flex items-center gap-1 text-muted-foreground">
            <User class="size-3" aria-hidden="true" />{{ order.bookedBy }} 订
          </span>
          <span v-if="order.payer" class="inline-flex items-center gap-1 text-muted-foreground">
            <Wallet class="size-3" aria-hidden="true" />{{ order.payer }} 付
          </span>
          <span v-if="order.confirmation" class="num text-muted-foreground">{{
            order.confirmation
          }}</span>
        </li>
      </ul>

      <div
        v-if="
          item.address ||
          (!hasOrders && (item.bookedBy || item.confirmation || item.payer)) ||
          item.notes
        "
        class="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-dashed border-border pt-3 text-[12.5px] text-muted-foreground"
      >
        <span v-if="item.address" class="min-w-0 truncate">{{ item.address }}</span>
        <span v-if="item.bookedBy" class="inline-flex items-center gap-1.5">
          <User class="size-3.5" aria-hidden="true" />
          {{ item.bookedBy }} 订
        </span>
        <span v-if="!hasOrders && item.payer" class="inline-flex items-center gap-1.5">
          <Wallet class="size-3.5" aria-hidden="true" />
          {{ item.payer }} 付
        </span>
        <span v-if="item.confirmation" class="num">确认号 {{ item.confirmation }}</span>
        <span v-if="item.notes" class="min-w-0 truncate">{{ item.notes }}</span>
      </div>
    </div>
    <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFile" />
  </article>
</template>
