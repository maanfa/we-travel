<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-vue-next'
import type { Place } from '../types'
import { samePlace } from '../utils'

const props = defineProps<{
  origins: Place[]
  destinations: Place[]
  returns: Place[]
  editable?: boolean
}>()

const emit = defineEmits<{ move: [from: number, to: number] }>()

/** 起点和沿途里的哪一站是同一个城市（回环：从深圳出发又回深圳） */
const loopIndex = computed(() => {
  const origin = props.origins[0]?.name
  if (!origin) return -1
  return props.destinations.findIndex((place) => samePlace(place.name, origin))
})

const isLoop = computed(() => loopIndex.value >= 0)

/** 回环时那一站不再重复画在「沿途」里，改由「回到起点」标注 */
const routeStops = computed(() => {
  const skip = loopIndex.value
  return props.destinations
    .map((place, index) => ({ place, index }))
    .filter((entry) => entry.index !== skip)
})

/** 终点里跟目的地、起点重名的部分不画，避免图上出现两个同样的节点 */
const returnNodes = computed(() => {
  const seen = props.destinations.map((place) => place.name)
  const origin = props.origins[0]?.name
  return props.returns.filter(
    (place) => !seen.some((name) => samePlace(name, place.name)) && !samePlace(origin, place.name),
  )
})

const empty = computed(
  () => !props.origins.length && !props.destinations.length && !returnNodes.value.length,
)

/** 在「沿途」这条可见链上前后挪一位（跳过回环那一站） */
function neighbor(pos: number, delta: number) {
  const target = routeStops.value[pos + delta]
  return target ? target.index : -1
}

function canMove(pos: number, delta: number) {
  return Boolean(props.editable) && neighbor(pos, delta) >= 0
}

function move(pos: number, delta: number) {
  const to = neighbor(pos, delta)
  if (to >= 0) emit('move', routeStops.value[pos].index, to)
}

// ---- 回环方向线：起点和终点是同一座城时，从最后一站画一条弧回起点 ----
const canvasEl = ref<HTMLElement | null>(null)
const originEl = ref<HTMLElement | null>(null)
const stopEls = ref<HTMLElement[]>([])
const loopPath = ref('')
const captionStyle = ref<Record<string, string>>({})
const returnsHome = computed(() => {
  const origin = props.origins[0]?.name
  if (!origin) return false
  return props.returns.some((place) => samePlace(place.name, origin))
})

/** 回环有两种：沿途里出现了起点，或者终点填的就是起点（各回各家时也会出现） */
const loopsBack = computed(() => Boolean(props.origins[0]) && (isLoop.value || returnsHome.value))
const showLoop = computed(() => loopsBack.value && routeStops.value.length > 0)

function layoutLoop() {
  const canvas = canvasEl.value
  const origin = originEl.value
  const last = stopEls.value[stopEls.value.length - 1] ?? null
  if (!showLoop.value || !canvas || !origin) {
    loopPath.value = ''
    captionStyle.value = {}
    return
  }
  const box = canvas.getBoundingClientRect()
  const a = origin.getBoundingClientRect()
  const b = (last ?? origin).getBoundingClientRect()
  const desktop = window.matchMedia('(min-width: 768px)').matches

  if (desktop) {
    const x1 = b.left - box.left + b.width / 2
    const x2 = a.left - box.left + a.width / 2
    const y1 = b.top - box.top
    const y2 = a.top - box.top
    const yTop = Math.min(y1, y2) - 44
    loopPath.value = `M ${x1} ${y1} C ${x1} ${yTop}, ${x2} ${yTop}, ${x2} ${y2 - 4}`
    captionStyle.value = {
      left: `${(x1 + x2) / 2}px`,
      top: `${yTop - 16}px`,
      transform: 'translateX(-50%)',
    }
  } else {
    const x1 = b.left - box.left + b.width + 10
    const y1 = b.top - box.top + b.height / 2
    const x2 = a.left - box.left + a.width + 10
    const y2 = a.top - box.top + a.height / 2
    const xRight = Math.max(x1, x2) + 22
    loopPath.value = `M ${x1} ${y1} C ${xRight} ${y1}, ${xRight} ${y2}, ${x2} ${y2}`
    captionStyle.value = {
      left: `${xRight + 6}px`,
      top: `${(y1 + y2) / 2}px`,
      transform: 'translateY(-50%)',
    }
  }
}

let observer: ResizeObserver | null = null
onMounted(() => {
  nextTick(layoutLoop)
  if (typeof ResizeObserver !== 'undefined' && canvasEl.value) {
    observer = new ResizeObserver(() => layoutLoop())
    observer.observe(canvasEl.value)
  }
})
onBeforeUnmount(() => observer?.disconnect())
watch(
  () => [props.origins, props.destinations, props.returns],
  () => nextTick(layoutLoop),
  { deep: true },
)
</script>

<template>
  <div
    v-if="empty"
    class="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground"
  >
    <p class="text-sm">这趟行程还没有起点和目的地</p>
    <p class="text-[12.5px]">在「编辑行程」里填上，这里就会画出路线。</p>
  </div>

  <div v-else ref="canvasEl" class="route-canvas">
    <svg v-if="loopPath" class="loop-layer" aria-hidden="true">
      <defs>
        <marker
          id="loop-head"
          viewBox="0 0 8 8"
          refX="5.5"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
        >
          <path
            d="M1 1.2 L6 4 L1 6.8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </marker>
      </defs>
      <path class="loop-line" :d="loopPath" marker-end="url(#loop-head)" />
    </svg>
    <span v-if="loopPath" class="loop-caption" :style="captionStyle">回到起点</span>

    <div class="route-graph">
      <!-- 起点 -->
      <section class="graph-group">
        <p class="graph-label">起点</p>
        <div class="graph-stack">
          <div
            v-for="(place, i) in origins"
            :key="place.id"
            :ref="i === 0 ? (el) => (originEl = el as HTMLElement) : undefined"
            class="node node-origin"
          >
            {{ place.name }}
          </div>
          <p v-if="!origins.length" class="node node-empty">未填</p>
        </div>
      </section>

      <div class="graph-arrow" aria-hidden="true">
        <svg class="hidden md:block" width="40" height="10" viewBox="0 0 40 10" fill="none">
          <path
            d="M0 5h34M31 2l3.5 3-3.5 3"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <ArrowDown class="size-4 md:hidden" />
      </div>

      <!-- 目的地：单方向顺序链条 -->
      <section class="graph-group graph-group-wide">
        <p class="graph-label">沿途</p>
        <div class="graph-chain">
          <template v-for="({ place }, pos) in routeStops" :key="place.id">
            <div ref="stopEls" class="node node-stop">
              <span class="node-index">{{ pos + 1 }}</span>
              <span class="node-name">{{ place.name }}</span>
              <span v-if="editable" class="node-move">
                <button
                  type="button"
                  class="node-move-btn"
                  :disabled="!canMove(pos, -1)"
                  aria-label="往前挪一位"
                  @click="move(pos, -1)"
                >
                  <ArrowUp class="size-3" />
                </button>
                <button
                  type="button"
                  class="node-move-btn"
                  :disabled="!canMove(pos, 1)"
                  aria-label="往后挪一位"
                  @click="move(pos, 1)"
                >
                  <ArrowDown class="size-3" />
                </button>
              </span>
            </div>
            <template v-if="index < routeStops.length - 1">
              <ArrowRight class="hidden size-4 shrink-0 text-line-2 md:block" aria-hidden="true" />
              <ArrowDown class="size-4 shrink-0 text-line-2 md:hidden" aria-hidden="true" />
            </template>
          </template>
          <p v-if="!routeStops.length" class="node node-empty">未填目的地</p>
        </div>
      </section>

      <template v-if="returnNodes.length">
        <div class="graph-arrow" aria-hidden="true">
          <svg class="hidden md:block" width="40" height="10" viewBox="0 0 40 10" fill="none">
            <path
              d="M0 5h34M31 2l3.5 3-3.5 3"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <ArrowDown class="size-4 md:hidden" />
        </div>

        <section class="graph-group">
          <p class="graph-label">终点</p>
          <div class="graph-stack">
            <div v-for="place in returnNodes" :key="place.id" class="node node-return">
              {{ place.name }}
            </div>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.route-canvas {
  position: relative;
  display: flex;
  min-height: 13rem;
  align-items: center;
  border-radius: 0.9rem;
  border: 1px solid var(--color-border, #e9e6df);
  background:
    radial-gradient(
        circle at 1px 1px,
        color-mix(in srgb, var(--color-border, #e9e6df) 70%, transparent) 1px,
        transparent 0
      )
      0 0 / 18px 18px,
    color-mix(in srgb, var(--color-card, #ffffff) 55%, transparent);
  padding: 1.5rem 1.25rem;
}

@media (min-width: 768px) {
  .route-canvas {
    padding: 3rem 1.75rem 2.5rem;
  }
}

.loop-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  color: color-mix(in srgb, var(--color-primary, #2b4a63) 62%, transparent);
}

.loop-line {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-dasharray: 4 4;
  stroke-linecap: round;
}

.loop-caption {
  position: absolute;
  padding: 0 6px;
  background: var(--color-card, #ffffff);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--color-muted-foreground, #6b6b6b);
  white-space: nowrap;
}

.route-graph {
  position: relative;
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: stretch;
  gap: 0.75rem;
}

@media (min-width: 768px) {
  .route-graph {
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
  }
}

.graph-group {
  position: relative;
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.5rem;
}

@media (min-width: 768px) {
  .graph-label {
    position: absolute;
    top: -1.7rem;
    left: 0;
    white-space: nowrap;
  }
}

.graph-group-wide {
  flex: 0 1 auto;
}

.graph-label {
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: var(--color-muted-foreground, #6b6862);
}

.graph-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.375rem;
}

.graph-chain {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.375rem;
}

@media (min-width: 768px) {
  .graph-chain {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
  }
}

.graph-arrow {
  display: flex;
  flex: none;
  justify-content: flex-start;
  padding-left: 1rem;
  color: var(--color-line-2, #d9d5cd);
}

@media (min-width: 768px) {
  .graph-arrow {
    justify-content: center;
    padding-left: 0;
  }
}

.node {
  display: inline-flex;
  min-height: 2.5rem;
  align-items: center;
  gap: 0.4rem;
  border-radius: 0.625rem;
  border: 1px solid var(--color-border, #e9e6df);
  background: var(--color-card, #ffffff);
  box-shadow: 0 1px 2px rgb(28 26 22 / 4%);
  padding: 0.45rem 0.75rem;
  font-size: 13.5px;
  line-height: 1.3;
  white-space: nowrap;
}

.node-origin {
  color: var(--color-muted-foreground, #6b6862);
}

.node-loop {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

.loop-mark {
  opacity: 0.75;
}

.node-return {
  border-style: dashed;
  color: var(--color-ink-2, #4a4741);
}

.node-empty {
  border-style: dashed;
  color: var(--color-muted-foreground, #6b6862);
}

.node-stop {
  position: relative;
  padding-right: 0.9rem;
}

.node-index {
  display: inline-flex;
  height: 1.15rem;
  min-width: 1.15rem;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: var(--color-accent, #eaf0f4);
  color: var(--color-accent-foreground, #2b4a63);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  padding: 0 0.25rem;
}

.node-name {
  color: var(--color-foreground, #1b1a17);
}

.node-move {
  display: flex;
  flex-direction: column;
  gap: 1px;
  opacity: 0;
  transition: opacity 120ms ease;
}

.node-stop:hover .node-move,
.node-stop:focus-within .node-move {
  opacity: 1;
}

@media (hover: none) {
  .node-move {
    opacity: 1;
  }
}

.node-move-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1rem;
  height: 0.85rem;
  border-radius: 0.2rem;
  color: var(--color-muted-foreground, #6b6862);
  cursor: pointer;
}

.node-move-btn:hover:not(:disabled) {
  background: var(--color-secondary, #f3f1ec);
  color: var(--color-foreground, #1b1a17);
}

.node-move-btn:disabled {
  opacity: 0.3;
  cursor: default;
}
</style>
