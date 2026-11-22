<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import type { Place } from '../types'

const props = withDefaults(
  defineProps<{
    origins: Place[]
    destinations: Place[]
    returns?: Place[]
    size?: 'sm' | 'md'
    hideReturns?: boolean
    wrap?: boolean
  }>(),
  { returns: () => [], size: 'sm', hideReturns: false, wrap: false },
)

function label(places: Place[]) {
  const names = places.map((place) => place.name)
  if (!names.length) return ''
  if (props.size === 'md' || names.length <= 2) return names.join('、')
  // 折起来的部分明确写成「+N」，不会被读成全程地点数
  return `${names.slice(0, 2).join('、')} +${names.length - 2}`
}

const originsText = computed(() => label(props.origins))
const destinationsText = computed(() => label(props.destinations))

/** 回程地和目的地完全重合时不重复显示；窄处只留第一个 + 数量 */
const returnsText = computed(() => {
  const dest = new Set(props.destinations.map((place) => place.name.toLowerCase()))
  const extra = props.returns.filter((place) => !dest.has(place.name.toLowerCase()))
  if (!extra.length) return ''
  if (props.size === 'md' || extra.length <= 2) return label(extra)
  return `${extra[0].name} +${extra.length - 1}`
})

const empty = computed(() => !originsText.value && !destinationsText.value && !returnsText.value)
const icon = computed(() => (props.origins.length ? 'route' : 'map-pin'))
const iconSize = computed(() => (props.size === 'md' ? 16 : 14))
const arrowWidth = computed(() => (props.size === 'md' ? 22 : 18))
</script>

<template>
  <span
    class="flex min-w-0 gap-1.5"
    :class="[
      size === 'md' ? 'gap-y-1 text-[14px]' : 'text-[13.5px]',
      size === 'md' || wrap ? 'flex-wrap items-center' : 'items-center',
    ]"
  >
    <AppIcon :name="icon" :size="iconSize" class="shrink-0" />

    <template v-if="originsText">
      <span
        class="min-w-0"
        :class="size === 'md' ? 'text-muted-foreground' : 'truncate text-muted-foreground'"
        >{{ originsText }}</span
      >
      <svg
        class="shrink-0 text-line-2"
        :width="arrowWidth"
        height="8"
        viewBox="0 0 22 8"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M0 4h18M15 1l3 3-3 3"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </template>

    <span
      :class="[
        destinationsText ? 'text-ink-2' : 'text-muted-foreground',
        size === 'md' || wrap ? 'min-w-0' : 'truncate',
      ]"
    >
      {{ destinationsText || '目的地未定' }}
    </span>

    <template v-if="returnsText && !hideReturns">
      <span v-if="wrap" class="basis-full" aria-hidden="true"></span>
      <svg
        class="shrink-0 text-line-2"
        :width="arrowWidth"
        height="8"
        viewBox="0 0 22 8"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M0 4h18M15 1l3 3-3 3"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span class="shrink-0 text-[11.5px] text-muted-foreground">回</span>
      <span :class="size === 'md' || wrap ? 'min-w-0 text-ink-2' : 'truncate text-ink-2'">{{
        returnsText
      }}</span>
    </template>

    <span v-if="empty" class="sr-only">还没有填出发地和目的地</span>
  </span>
</template>
