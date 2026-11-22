<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { TabsList, type TabsListProps } from 'reka-ui'
import { cn } from '@/lib/utils'

const props = defineProps<TabsListProps & { class?: HTMLAttributes['class'] }>()
</script>

<template>
  <TabsList
    :class="
      cn(
        'inline-flex items-center gap-1 rounded-full border border-border bg-secondary/60 p-1',
        props.class,
      )
    "
  >
    <slot />
  </TabsList>
</template>
