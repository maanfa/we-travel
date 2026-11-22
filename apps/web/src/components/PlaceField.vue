<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { Label } from './ui/label'
import type { Place } from '../types'

const props = withDefaults(
  defineProps<{
    modelValue: Place[]
    id: string
    label: string
    placeholder?: string
    icon?: string
    suggestions?: string[]
  }>(),
  { placeholder: '输入地点…', icon: 'map-pin', suggestions: () => [] },
)

const emit = defineEmits<{ 'update:modelValue': [Place[]] }>()

const draft = ref('')
const input = ref<HTMLInputElement | null>(null)

const places = computed(() => props.modelValue)

function commit() {
  const name = draft.value
    .trim()
    .replace(/[,，、]$/, '')
    .trim()
  if (!name) return
  const exists = places.value.some((place) => place.name.toLowerCase() === name.toLowerCase())
  if (!exists) {
    emit('update:modelValue', [...places.value, { id: '', name }])
  }
  draft.value = ''
}

function onKeydown(event: KeyboardEvent) {
  // 中文输入法选词时的回车/逗号不算提交
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
    event.preventDefault()
    commit()
    return
  }
  if (event.key === 'Backspace' && !draft.value && places.value.length) {
    emit('update:modelValue', places.value.slice(0, -1))
  }
}

function remove(index: number) {
  emit(
    'update:modelValue',
    places.value.filter((_, i) => i !== index),
  )
}

function focusInput() {
  input.value?.focus()
}
</script>

<template>
  <div class="grid gap-2">
    <Label :for="id" class="flex items-center gap-1.5">
      {{ label }}
      <span class="text-[11.5px] font-normal text-muted-foreground">可以多个</span>
    </Label>

    <label
      :for="id"
      class="flex min-h-11 cursor-text flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card px-2 py-1.5 transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25"
    >
      <span
        v-for="(place, index) in places"
        :key="place.id || place.name"
        class="inline-flex h-7 max-w-full items-center gap-1 rounded-md bg-secondary pr-1 pl-2 text-[13px] text-ink-2"
      >
        <AppIcon :name="icon" :size="13" />
        <span class="min-w-0 truncate">{{ place.name }}</span>
        <button
          type="button"
          class="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/30 focus-visible:outline-none"
          :aria-label="`移除 ${place.name}`"
          @click.stop="remove(index)"
        >
          <AppIcon name="circle-x" :size="13" />
        </button>
      </span>

      <input
        :id="id"
        ref="input"
        v-model="draft"
        :name="id"
        autocomplete="off"
        class="h-7 min-w-[6.5rem] flex-1 bg-transparent px-1 text-base text-foreground outline-none placeholder:text-muted-foreground md:text-sm"
        :list="`${id}-places`"
        :placeholder="placeholder"
        @keydown="onKeydown"
        @blur="commit"
      />

      <datalist :id="`${id}-places`">
        <option v-for="name in suggestions" :key="name" :value="name" />
      </datalist>
    </label>
  </div>
</template>
