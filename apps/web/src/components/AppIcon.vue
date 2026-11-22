<script setup lang="ts">
import icons from '../icons'

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 20 })
</script>

<template>
  <span
    class="app-icon"
    :style="{ width: `${props.size}px`, height: `${props.size}px` }"
    aria-hidden="true"
    v-html="icons[props.name] ?? ''"
  />
</template>

<style scoped>
.app-icon {
  display: inline-block;
  flex: none;
  line-height: 0;
}

.app-icon :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

.app-icon :deep(svg [stroke-width]) {
  stroke-width: 2;
}

:global(.dark) .app-icon {
  filter: brightness(1.38) saturate(1.05);
}
</style>
