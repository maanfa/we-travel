<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TimeDial from './TimeDial.vue'

const props = defineProps<{
  modelValue: string
  id?: string
  placeholder?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const pos = ref({ top: 0, left: 0 })

const PANEL_W = 262
const PANEL_H = 396

const display = computed(() => props.modelValue || props.placeholder || '选时间')

function place() {
  const trigger = root.value?.querySelector('button')
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const spaceBelow = window.innerHeight - rect.bottom
  const top = spaceBelow > PANEL_H + 12 ? rect.bottom + 6 : Math.max(8, rect.top - PANEL_H - 6)
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - PANEL_W - 8)
  pos.value = { top, left }
}

function toggle() {
  open.value = !open.value
  if (open.value) void nextTick(place)
}

function setValue(value: string) {
  emit('update:modelValue', value)
}

function onDocPointer(event: PointerEvent) {
  if (!open.value) return
  const target = event.target as Node
  if (root.value?.contains(target) || panel.value?.contains(target)) return
  open.value = false
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false
}

function close() {
  open.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointer, true)
  document.addEventListener('keydown', onKey)
  window.addEventListener('resize', close)
  window.addEventListener('scroll', close, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointer, true)
  document.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', close)
  window.removeEventListener('scroll', close, true)
})

watch(open, (value) => {
  if (value) void nextTick(place)
})
</script>

<template>
  <div ref="root" class="time-field">
    <button
      :id="id"
      type="button"
      class="time-trigger"
      :class="{ 'is-empty': !modelValue }"
      @click="toggle"
    >
      <span class="time-text">{{ display }}</span>
      <span class="time-icon" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.3" />
          <path
            d="M8 4.6V8l2.4 1.6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
          />
        </svg>
      </span>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="panel"
        class="time-pop"
        :style="{ top: `${pos.top}px`, left: `${pos.left}px` }"
      >
        <TimeDial :model-value="modelValue" @update:model-value="setValue" />
        <div class="time-actions">
          <button
            type="button"
            class="time-link"
            @click="
              setValue('');
              open = false
            "
          >
            清除
          </button>
          <button type="button" class="time-done" @click="open = false">完成</button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.time-field {
  position: relative;
}

.time-trigger {
  display: flex;
  width: 100%;
  height: 38px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid var(--color-border);
  background: var(--color-card);
  font-size: 13.5px;
  font-variant-numeric: tabular-nums;
  color: var(--color-foreground);
  cursor: pointer;
}

.time-trigger.is-empty .time-text {
  color: var(--color-muted-foreground);
}

.time-trigger:hover {
  border-color: color-mix(in srgb, var(--color-foreground) 22%, var(--color-border));
}

.time-icon {
  display: inline-flex;
  color: var(--color-muted-foreground);
}

.time-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 4px;
}

.time-link,
.time-done {
  border: 0;
  background: none;
  font-size: 12.5px;
  cursor: pointer;
}

.time-link {
  color: var(--color-muted-foreground);
}

.time-done {
  color: var(--color-foreground);
  font-weight: 500;
}
</style>

<style>
.time-pop {
  position: fixed;
  z-index: 80;
  width: 262px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px 14px 10px;
  border-radius: 16px;
  border: 1px solid var(--color-border);
  background: var(--color-card);
  box-shadow: 0 20px 44px rgb(15 23 42 / 16%);
  /* reka-ui 弹窗打开时给 body 设了 pointer-events:none，Teleport 出去的面板要自己收回事件 */
  pointer-events: auto;
}
</style>
