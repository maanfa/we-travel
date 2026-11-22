<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Minus, Plus, Sparkles, X } from 'lucide-vue-next'
import type { ItemKind, Journey, TripItem } from '../types'
import { api } from '../api'
import {
  CATEGORY_META,
  KIND_LABEL,
  MODE_META,
  PLACE_KIND_LABEL,
  categoryOf,
  iconOf,
  modeOf,
  placeKindOf,
} from '../kindMeta'
import { formatDate } from '../utils'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Input } from './ui/input'

const props = defineProps<{
  tripId: string
  items: TripItem[]
  journey: Journey | null
  /** 已存在的行程，保存时要整体替换 */
  journeys: Journey[]
}>()

const emit = defineEmits<{ close: []; saved: [] }>()

const NODE_W = 208
const NODE_H = 104
const GAP = 64
const PAD = 72

const title = ref(props.journey?.title ?? '')
const order = ref<string[]>([...(props.journey?.itemIds ?? [])])
const saving = ref(false)

const byId = computed(() => new Map(props.items.map((item) => [item.id, item])))
const stops = computed(() =>
  order.value.map((id) => byId.value.get(id)).filter((item): item is TripItem => Boolean(item)),
)
const inJourney = computed(() => new Set(order.value))
const library = computed(() =>
  props.items
    .filter((item) => !inJourney.value.has(item.id))
    .sort(
      (a, b) =>
        (a.date || '').localeCompare(b.date || '') ||
        (a.startTime || '').localeCompare(b.startTime || ''),
    ),
)

const KIND_COLOR: Record<ItemKind, string> = {
  place: 'var(--m-place)',
  transport: 'var(--m-transport)',
  lodging: 'var(--m-lodging)',
  activity: 'var(--m-activity)',
  note: 'var(--m-note)',
}

function subLabel(item: TripItem) {
  if (item.kind === 'transport') return MODE_META[modeOf(item.mode)].label
  if (item.kind === 'activity') return CATEGORY_META[categoryOf(item.category)].label
  if (item.kind === 'place') return PLACE_KIND_LABEL[placeKindOf(item.placeKind)]
  return ''
}

function whenText(item: TripItem) {
  if (!item.date) return ''
  const day = formatDate(item.date)
  return item.startTime ? `${day} ${item.startTime}` : day
}

/* ---------- 画布：布局 / 平移 / 缩放 ---------- */
const viewport = ref<HTMLElement | null>(null)
const pan = ref({ x: 0, y: 0 })
const zoom = ref(1)

const cols = ref(4)
const ROW_GAP = 88

const layout = computed(() => {
  const map = new Map<string, { x: number; y: number; row: number; col: number }>()
  order.value.forEach((id, index) => {
    const row = Math.floor(index / cols.value)
    const col = index % cols.value
    map.set(id, {
      x: PAD + col * (NODE_W + GAP),
      y: PAD + row * (NODE_H + ROW_GAP),
      row,
      col,
    })
  })
  const rows = Math.max(1, Math.ceil(order.value.length / cols.value))
  return {
    map,
    width:
      PAD * 2 +
      Math.min(cols.value, Math.max(1, order.value.length)) * NODE_W +
      (Math.min(cols.value, Math.max(1, order.value.length)) - 1) * GAP,
    height: PAD * 2 + rows * NODE_H + (rows - 1) * ROW_GAP,
  }
})

const positions = computed(() => layout.value.map)
const worldWidth = computed(() => layout.value.width)
const worldHeight = computed(() => layout.value.height)

const edges = computed(() => {
  const list: { id: string; d: string; color: string }[] = []
  stops.value.forEach((item, index) => {
    if (index === stops.value.length - 1) return
    const a = positions.value.get(item.id)
    const b = positions.value.get(stops.value[index + 1].id)
    if (!a || !b) return
    let d = ''
    if (a.row === b.row) {
      const x1 = a.x + NODE_W
      const y1 = a.y + NODE_H / 2
      const x2 = b.x
      const c = Math.max(24, (x2 - x1) / 2)
      d = `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y1}, ${x2} ${y1}`
    } else {
      const x1 = a.x + NODE_W / 2
      const y1 = a.y + NODE_H
      const x2 = b.x + NODE_W / 2
      const y2 = b.y
      d = `M ${x1} ${y1} C ${x1} ${y1 + 40}, ${x2} ${y2 - 40}, ${x2} ${y2}`
    }
    list.push({ id: item.id, d, color: KIND_COLOR[item.kind] })
  })
  return list
})

function fit() {
  const el = viewport.value
  if (!el) return
  const vw = el.clientWidth
  const vh = el.clientHeight
  const nextCols = vw < 720 ? 2 : 4
  if (nextCols !== cols.value) {
    cols.value = nextCols
    nextTick(fit)
    return
  }
  const scale = Math.min(vw / worldWidth.value, vh / worldHeight.value, 1)
  zoom.value = Math.max(0.45, Math.min(scale, 1))
  pan.value = {
    x: (vw - worldWidth.value * zoom.value) / 2,
    y: (vh - worldHeight.value * zoom.value) / 2,
  }
}

function zoomBy(delta: number, cx?: number, cy?: number) {
  const el = viewport.value
  if (!el) return
  const next = Math.min(1.6, Math.max(0.4, zoom.value + delta))
  if (next === zoom.value) return
  const rect = el.getBoundingClientRect()
  const px = cx ?? rect.width / 2
  const py = cy ?? rect.height / 2
  const wx = (px - pan.value.x) / zoom.value
  const wy = (py - pan.value.y) / zoom.value
  zoom.value = next
  pan.value = { x: px - wx * next, y: py - wy * next }
}

let panning = false
let panStart = { x: 0, y: 0, px: 0, py: 0 }

function onCanvasPointerDown(event: PointerEvent) {
  if ((event.target as HTMLElement).closest('[data-node]')) return
  panning = true
  panStart = { x: event.clientX, y: event.clientY, px: pan.value.x, py: pan.value.y }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onCanvasPointerMove(event: PointerEvent) {
  if (!panning) return
  pan.value = {
    x: panStart.px + (event.clientX - panStart.x),
    y: panStart.py + (event.clientY - panStart.y),
  }
}

function onCanvasPointerUp() {
  panning = false
}

function onWheel(event: WheelEvent) {
  event.preventDefault()
  const rect = viewport.value?.getBoundingClientRect()
  zoomBy(
    event.deltaY > 0 ? -0.08 : 0.08,
    event.clientX - (rect?.left ?? 0),
    event.clientY - (rect?.top ?? 0),
  )
}

/* ---------- 拖入 / 拖动排序 ---------- */
const draggingId = ref<string | null>(null)
const dragPoint = ref({ x: 0, y: 0 })
let dragOffset = { x: 0, y: 0 }

function canvasPoint(clientX: number, clientY: number) {
  const rect = viewport.value?.getBoundingClientRect()
  if (!rect) return { x: 0, y: 0 }
  return {
    x: (clientX - rect.left - pan.value.x) / zoom.value,
    y: (clientY - rect.top - pan.value.y) / zoom.value,
  }
}

function indexForPoint(x: number, y = PAD) {
  const col = Math.round((x - PAD - NODE_W / 2) / (NODE_W + GAP))
  const row = Math.max(0, Math.round((y - PAD - NODE_H / 2) / (NODE_H + ROW_GAP)))
  const index = row * cols.value + Math.max(0, Math.min(cols.value - 1, col))
  return Math.max(0, Math.min(order.value.length, index))
}

function onNodePointerDown(event: PointerEvent, item: TripItem) {
  if ((event.target as HTMLElement).closest('[data-remove]')) return
  event.stopPropagation()
  draggingId.value = item.id
  const point = canvasPoint(event.clientX, event.clientY)
  const pos = positions.value.get(item.id)
  dragOffset = pos ? { x: point.x - pos.x, y: point.y - pos.y } : { x: 0, y: 0 }
  dragPoint.value = point
  window.addEventListener('pointermove', onNodePointerMove)
  window.addEventListener('pointerup', onNodePointerUp, { once: true })
}

function onNodePointerMove(event: PointerEvent) {
  if (!draggingId.value) return
  const point = canvasPoint(event.clientX, event.clientY)
  dragPoint.value = { x: point.x - dragOffset.x, y: point.y - dragOffset.y }
}

function onNodePointerUp() {
  const id = draggingId.value
  window.removeEventListener('pointermove', onNodePointerMove)
  draggingId.value = null
  if (!id) return
  const from = order.value.indexOf(id)
  if (from < 0) return
  const target = indexForPoint(dragPoint.value.x + NODE_W / 2, dragPoint.value.y + NODE_H / 2)
  if (target === from || target === from + 1) return
  const next = [...order.value]
  next.splice(from, 1)
  next.splice(target > from ? target - 1 : target, 0, id)
  order.value = next
}

function removeStop(id: string) {
  order.value = order.value.filter((stopId) => stopId !== id)
}

function appendStop(id: string) {
  if (inJourney.value.has(id)) return
  order.value = [...order.value, id]
}

function onPaletteDragStart(event: DragEvent, id: string) {
  event.dataTransfer?.setData('text/wetravel-item', id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy'
}

function onCanvasDrop(event: DragEvent) {
  event.preventDefault()
  const id = event.dataTransfer?.getData('text/wetravel-item')
  if (!id || inJourney.value.has(id)) return
  const point = canvasPoint(event.clientX, event.clientY)
  const index = indexForPoint(point.x, point.y)
  const next = [...order.value]
  next.splice(index, 0, id)
  order.value = next
}

/* ---------- 保存 ---------- */
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const payload: Journey = {
      id: props.journey?.id ?? '',
      title: title.value.trim() || `行程 ${props.journeys.length + 1}`,
      itemIds: order.value,
      notes: props.journey?.notes ?? '',
    }
    const others = props.journeys.filter((entry) => entry.id !== payload.id)
    await api.updateTrip(props.tripId, { journeys: [...others, payload] })
    emit('saved')
  } finally {
    saving.value = false
  }
}

watch(
  () => order.value.length,
  () => nextTick(fit),
)

let observer: ResizeObserver | null = null

onMounted(() => {
  requestAnimationFrame(() => requestAnimationFrame(fit))
  viewport.value?.addEventListener('wheel', onWheel, { passive: false })
  if (viewport.value) {
    observer = new ResizeObserver(() => fit())
    observer.observe(viewport.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  viewport.value?.removeEventListener('wheel', onWheel)
  window.removeEventListener('pointermove', onNodePointerMove)
})
</script>

<template>
  <Dialog :open="true" @update:open="(open: boolean) => !open && emit('close')">
    <DialogContent
      hide-close
      class="flex h-[84vh] max-h-[84vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1180px]"
    >
      <div
        class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 sm:px-5 sm:py-3"
      >
        <Input
          v-model="title"
          placeholder="例如：第一天 深圳 → 济南"
          class="h-9 min-w-0 flex-1 sm:max-w-[320px]"
        />
        <span class="shrink-0 text-[12.5px] whitespace-nowrap text-muted-foreground"
          >{{ stops.length }} 站</span
        >
        <div class="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1.5">
          <Button variant="ghost" size="sm" @click="fit" aria-label="自动排版">
            <Sparkles class="size-4" />
            <span class="hidden sm:inline">自动排版</span>
          </Button>
          <Button variant="ghost" size="sm" class="hidden sm:inline-flex" @click="zoomBy(-0.12)">
            <Minus class="size-4" />
          </Button>
          <span class="num hidden w-10 text-center text-[12px] text-muted-foreground sm:inline"
            >{{ Math.round(zoom * 100) }}%</span
          >
          <Button variant="ghost" size="sm" class="hidden sm:inline-flex" @click="zoomBy(0.12)">
            <Plus class="size-4" />
          </Button>
          <button
            type="button"
            class="ml-1 rounded-md p-1.5 text-muted-foreground opacity-70 transition hover:bg-secondary hover:opacity-100"
            aria-label="关闭"
            @click="emit('close')"
          >
            <X class="size-4" />
          </button>
        </div>
      </div>

      <div class="editor-body flex min-h-0 flex-1">
        <div
          ref="viewport"
          class="canvas relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden active:cursor-grabbing"
          @pointerdown="onCanvasPointerDown"
          @pointermove="onCanvasPointerMove"
          @pointerup="onCanvasPointerUp"
          @dragover.prevent
          @drop="onCanvasDrop"
        >
          <div
            class="absolute top-0 left-0 origin-top-left"
            :style="{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }"
          >
            <svg
              class="pointer-events-none absolute top-0 left-0 overflow-visible"
              :width="worldWidth"
              :height="worldHeight"
            >
              <defs>
                <marker
                  id="journey-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  marker-width="6"
                  marker-height="6"
                  orient="auto"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
                </marker>
              </defs>
              <path
                v-for="edge in edges"
                :key="edge.id"
                :d="edge.d"
                fill="none"
                :stroke="edge.color"
                stroke-width="1.6"
                stroke-linecap="round"
                marker-end="url(#journey-arrow)"
                :style="{ color: edge.color, opacity: 0.75 }"
              />
            </svg>

            <div
              v-for="(item, index) in stops"
              :key="item.id"
              data-node
              class="node absolute select-none"
              :class="draggingId === item.id ? 'is-dragging' : ''"
              :style="{
                left: `${draggingId === item.id ? dragPoint.x : (positions.get(item.id)?.x ?? 0)}px`,
                top: `${draggingId === item.id ? dragPoint.y : (positions.get(item.id)?.y ?? 0)}px`,
                width: `${NODE_W}px`,
                height: `${NODE_H}px`,
                '--k': KIND_COLOR[item.kind],
              }"
              @pointerdown="onNodePointerDown($event, item)"
            >
              <div class="node-head">
                <span class="node-order num">{{ index + 1 }}</span>
                <component :is="iconOf(item)" class="size-4 shrink-0" />
                <span class="node-kind">{{ KIND_LABEL[item.kind] }}</span>
                <span v-if="subLabel(item)" class="node-sub">{{ subLabel(item) }}</span>
                <button
                  type="button"
                  data-remove
                  class="node-remove"
                  aria-label="移出这一段"
                  @click.stop="removeStop(item.id)"
                >
                  <X class="size-3.5" />
                </button>
              </div>
              <p class="node-title">{{ item.title }}</p>
              <p class="node-when">{{ whenText(item) }}</p>
            </div>

            <div v-if="!stops.length" class="empty-hint">
              <p class="text-[13px]">从这里开始拼一段行程</p>
              <p class="mt-1 text-[12px] text-muted-foreground">
                把右侧的子项拖进画布，或点右边的 ＋
              </p>
            </div>
          </div>
        </div>

        <aside class="flex w-[268px] shrink-0 flex-col border-l border-border">
          <div
            class="border-b border-border px-4 py-2.5 text-[12.5px] font-medium text-muted-foreground"
          >
            可加入的子项
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto p-2">
            <div
              v-for="item in library"
              :key="item.id"
              class="palette-item group"
              draggable="true"
              :style="{ '--k': KIND_COLOR[item.kind] }"
              @dragstart="onPaletteDragStart($event, item.id)"
              @click="appendStop(item.id)"
            >
              <component :is="iconOf(item)" class="size-4 shrink-0" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-[13px]">{{ item.title }}</p>
                <p class="truncate text-[11.5px] text-muted-foreground">
                  {{ KIND_LABEL[item.kind]
                  }}<template v-if="subLabel(item)"> · {{ subLabel(item) }}</template>
                  <template v-if="whenText(item)"> · {{ whenText(item) }}</template>
                </p>
              </div>
              <Plus class="size-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
            </div>
            <p
              v-if="!library.length"
              class="px-2 py-6 text-center text-[12px] text-muted-foreground"
            >
              这趟行程的子项都已经在链里了
            </p>
          </div>
        </aside>
      </div>

      <div class="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
        <Button variant="ghost" @click="emit('close')">取消</Button>
        <Button :disabled="saving" @click="save">保存行程</Button>
      </div>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.canvas {
  background-color: var(--background);
  background-image: radial-gradient(
    color-mix(in srgb, var(--foreground) 12%, transparent) 1px,
    transparent 1px
  );
  background-size: 22px 22px;
}

.node {
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-radius: 14px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--k);
  background: var(--card);
  box-shadow:
    0 1px 2px rgb(0 0 0 / 6%),
    0 8px 24px -18px rgb(0 0 0 / 45%);
  padding: 10px 12px;
  cursor: grab;
  transition:
    box-shadow 160ms ease,
    transform 160ms ease;
}
.node:hover {
  box-shadow:
    0 2px 4px rgb(0 0 0 / 8%),
    0 12px 28px -16px rgb(0 0 0 / 45%);
  transform: translateY(-1px);
}
.node.is-dragging {
  cursor: grabbing;
  transform: scale(1.02);
  box-shadow: 0 10px 30px -10px rgb(0 0 0 / 35%);
  z-index: 20;
}
.node-head {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--k);
  font-size: 11.5px;
}
.node-order {
  display: inline-flex;
  height: 16px;
  min-width: 16px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: color-mix(in srgb, var(--k) 14%, transparent);
  font-size: 10.5px;
}
.node-kind {
  font-weight: 500;
}
.node-sub {
  color: var(--muted-foreground);
}
.node-remove {
  margin-left: auto;
  color: var(--muted-foreground);
  opacity: 0;
  transition: opacity 160ms ease;
}
.node:hover .node-remove {
  opacity: 1;
}
.node-remove:hover {
  color: var(--destructive);
}
.node-title {
  font-size: 13.5px;
  line-height: 1.35;
  font-weight: 500;
  color: var(--foreground);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.node-when {
  margin-top: auto;
  font-size: 11.5px;
  color: var(--muted-foreground);
  font-variant-numeric: tabular-nums;
}
.empty-hint {
  position: absolute;
  left: 72px;
  top: 72px;
  border: 1px dashed var(--border);
  border-radius: 14px;
  padding: 28px 32px;
  text-align: center;
  width: 260px;
}
.palette-item {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 10px;
  padding: 8px 10px;
  cursor: grab;
  transition: background-color 140ms ease;
}
.palette-item:hover {
  background: color-mix(in srgb, var(--k) 8%, transparent);
}
.palette-item::before {
  content: '';
  width: 3px;
  height: 26px;
  border-radius: 999px;
  background: var(--k);
  flex: none;
}
@media (max-width: 900px) {
  .editor-body {
    flex-direction: column;
  }
  .canvas {
    min-height: 44vh;
  }
  aside {
    width: 100%;
    max-height: 30vh;
    border-left: 0;
    border-top: 1px solid var(--border);
  }
}
</style>
