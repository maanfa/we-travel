<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const SIZE = 232
const CENTER = SIZE / 2
const RING = 92
const HAND = RING - 16

const mode = ref<'hour' | 'minute'>('hour')

function parse(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value ?? '')
  if (!match) return { hour: 0, minute: 0 }
  return { hour: Math.min(23, Number(match[1])), minute: Math.min(59, Number(match[2])) }
}

const current = computed(() => parse(props.modelValue))
const hour = ref(current.value.hour)
const minute = ref(current.value.minute)

watch(
  () => props.modelValue,
  (value) => {
    const parsed = parse(value)
    hour.value = parsed.hour
    minute.value = parsed.minute
  },
)

const text = computed(
  () => `${String(hour.value).padStart(2, '0')}:${String(minute.value).padStart(2, '0')}`,
)

function push() {
  emit('update:modelValue', text.value)
}

const hourMarks = computed(() =>
  Array.from({ length: 24 }, (_, index) => {
    const angle = (index / 24) * Math.PI * 2 - Math.PI / 2
    return {
      value: index,
      label: String(index).padStart(2, '0'),
      x: CENTER + Math.cos(angle) * RING,
      y: CENTER + Math.sin(angle) * RING,
    }
  }),
)

const minuteMarks = computed(() =>
  Array.from({ length: 60 }, (_, index) => {
    const angle = (index / 60) * Math.PI * 2 - Math.PI / 2
    const radius = index % 5 === 0 ? RING : RING - 7
    return {
      value: index,
      major: index % 5 === 0,
      label: String(index).padStart(2, '0'),
      x: CENTER + Math.cos(angle) * radius,
      y: CENTER + Math.sin(angle) * radius,
    }
  }),
)

const handAngle = computed(() =>
  mode.value === 'hour' ? (hour.value / 24) * 360 : (minute.value / 60) * 360,
)

const handEnd = computed(() => {
  const angle = (handAngle.value - 90) * (Math.PI / 180)
  return {
    x: CENTER + Math.cos(angle) * HAND,
    y: CENTER + Math.sin(angle) * HAND,
  }
})

const activeX = computed(() => {
  const angle = (handAngle.value - 90) * (Math.PI / 180)
  return CENTER + Math.cos(angle) * RING
})

const activeY = computed(() => {
  const angle = (handAngle.value - 90) * (Math.PI / 180)
  return CENTER + Math.sin(angle) * RING
})

const dial = ref<SVGSVGElement | null>(null)
const dragging = ref(false)

function pick(event: PointerEvent) {
  const element = dial.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * SIZE - CENTER
  const y = ((event.clientY - rect.top) / rect.height) * SIZE - CENTER
  if (Math.hypot(x, y) < 12) return
  let angle = (Math.atan2(y, x) * 180) / Math.PI + 90
  if (angle < 0) angle += 360
  if (mode.value === 'hour') {
    const next = Math.round(angle / 15) % 24
    if (next !== hour.value) {
      hour.value = next
      push()
    }
    return
  }
  const next = Math.round(angle / 6) % 60
  if (next !== minute.value) {
    minute.value = next
    push()
  }
}

function onDown(event: PointerEvent) {
  dragging.value = true
  ;(event.target as Element).setPointerCapture?.(event.pointerId)
  pick(event)
}

function onMove(event: PointerEvent) {
  if (!dragging.value) return
  pick(event)
}

function onUp() {
  if (!dragging.value) return
  dragging.value = false
  if (mode.value === 'hour') {
    window.setTimeout(() => {
      mode.value = 'minute'
    }, 160)
  }
}

function step(delta: number) {
  if (mode.value === 'hour') {
    hour.value = (hour.value + delta + 24) % 24
  } else {
    minute.value = (minute.value + delta + 60) % 60
  }
  push()
}
</script>

<template>
  <div class="time-dial">
    <div class="dial-head">
      <button
        type="button"
        class="dial-value"
        :class="{ 'is-on': mode === 'hour' }"
        @click="mode = 'hour'"
      >
        {{ String(hour).padStart(2, '0') }}
      </button>
      <span class="dial-colon">:</span>
      <button
        type="button"
        class="dial-value"
        :class="{ 'is-on': mode === 'minute' }"
        @click="mode = 'minute'"
      >
        {{ String(minute).padStart(2, '0') }}
      </button>
    </div>

    <svg
      ref="dial"
      class="dial-face"
      :viewBox="`0 0 ${SIZE} ${SIZE}`"
      role="group"
      aria-label="时间拨盘"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
    >
      <circle :cx="CENTER" :cy="CENTER" :r="RING + 18" class="dial-bg" />
      <line :x1="CENTER" :y1="CENTER" :x2="handEnd.x" :y2="handEnd.y" class="dial-hand" />
      <circle :cx="CENTER" :cy="CENTER" r="3" class="dial-pin" />
      <circle :cx="activeX" :cy="activeY" :r="17" class="dial-active" />

      <template v-if="mode === 'hour'">
        <text
          v-for="mark in hourMarks"
          :key="mark.value"
          :x="mark.x"
          :y="mark.y"
          class="dial-label"
          text-anchor="middle"
          dominant-baseline="central"
        >
          {{ mark.label }}
        </text>
      </template>

      <template v-else>
        <circle
          v-for="mark in minuteMarks"
          :key="mark.value"
          :cx="mark.x"
          :cy="mark.y"
          :r="mark.major ? 1.6 : 0.9"
          class="dial-tick"
        />
        <text
          v-for="mark in minuteMarks.filter((item) => item.major)"
          :key="`m-${mark.value}`"
          :x="CENTER + (mark.x - CENTER) * 0.78"
          :y="CENTER + (mark.y - CENTER) * 0.78"
          class="dial-label"
          text-anchor="middle"
          dominant-baseline="central"
        >
          {{ mark.label }}
        </text>
      </template>
    </svg>

    <div class="dial-switch" role="tablist" aria-label="选择小时或分钟">
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'hour'"
        :class="{ 'is-on': mode === 'hour' }"
        @click="mode = 'hour'"
      >
        小时
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'minute'"
        :class="{ 'is-on': mode === 'minute' }"
        @click="mode = 'minute'"
      >
        分钟
      </button>
    </div>

    <div class="dial-steps">
      <button type="button" aria-label="减一" @click="step(-1)">−1</button>
      <span>{{ mode === 'hour' ? '小时' : '分钟' }}</span>
      <button type="button" aria-label="加一" @click="step(1)">+1</button>
    </div>
  </div>
</template>

<style scoped>
.time-dial {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.dial-head {
  display: flex;
  align-items: baseline;
  gap: 2px;
}

.dial-value {
  border: 0;
  background: none;
  padding: 2px 4px;
  border-radius: 8px;
  font-size: 30px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-muted-foreground);
  cursor: pointer;
}

.dial-value.is-on {
  color: var(--color-foreground);
}

.dial-colon {
  font-size: 26px;
  font-weight: 600;
  color: var(--color-muted-foreground);
}

.dial-face {
  width: 232px;
  height: 232px;
  touch-action: none;
  cursor: pointer;
  user-select: none;
}

.dial-bg {
  fill: color-mix(in srgb, var(--color-foreground) 4%, transparent);
}

.dial-hand {
  stroke: var(--color-foreground);
  stroke-width: 1.4;
  opacity: 0.45;
}

.dial-pin {
  fill: var(--color-foreground);
  opacity: 0.55;
}

.dial-active {
  fill: color-mix(in srgb, var(--color-primary) 16%, transparent);
  stroke: color-mix(in srgb, var(--color-primary) 55%, transparent);
  stroke-width: 1.2;
}

.dial-label {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  fill: var(--color-foreground);
  user-select: none;
}

.dial-tick {
  fill: var(--color-muted-foreground);
  opacity: 0.72;
}

.dial-switch {
  display: inline-flex;
  padding: 3px;
  gap: 2px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-foreground) 6%, transparent);
}

.dial-switch button {
  border: 0;
  background: none;
  padding: 4px 16px;
  border-radius: 999px;
  font-size: 12.5px;
  color: var(--color-muted-foreground);
  cursor: pointer;
}

.dial-switch button.is-on {
  background: var(--color-card);
  color: var(--color-foreground);
  box-shadow: 0 1px 2px rgb(15 23 42 / 10%);
}

.dial-steps {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--color-muted-foreground);
}

.dial-steps button {
  border: 1px solid var(--color-border);
  background: none;
  border-radius: 8px;
  padding: 2px 10px;
  font-size: 12px;
  color: var(--color-foreground);
  cursor: pointer;
}
</style>
