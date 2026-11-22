<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronLeft, ChevronRight, ImagePlus, Trash2 } from 'lucide-vue-next'

const props = defineProps<{
  photos: string[]
  photoUrl: (name: string) => string
  editable?: boolean
  max?: number
}>()

const emit = defineEmits<{
  add: [file: File]
  remove: [name: string]
}>()

const limit = computed(() => props.max ?? 10)
const canAdd = computed(() => props.editable && props.photos.length < limit.value)
const strip = ref<HTMLDivElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

function pickFile() {
  fileInput.value?.click()
}

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) emit('add', file)
  input.value = ''
}

function scrollBy(direction: -1 | 1) {
  const node = strip.value
  if (!node) return
  node.scrollBy({ left: direction * Math.max(240, node.clientWidth * 0.8), behavior: 'smooth' })
}
</script>

<template>
  <div class="mt-2.5">
    <div class="group/strip relative">
      <div
        ref="strip"
        class="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <figure
          v-for="(name, index) in photos"
          :key="name"
          class="relative shrink-0 snap-start overflow-hidden rounded-lg border border-border bg-secondary/40"
        >
          <img
            :src="photoUrl(name)"
            :alt="`配图 ${index + 1}`"
            loading="lazy"
            class="h-[124px] w-[176px] object-cover"
          />
          <button
            v-if="editable"
            type="button"
            class="absolute top-1.5 right-1.5 rounded-md bg-background/85 p-1 text-foreground/80 opacity-0 backdrop-blur transition hover:bg-background group-hover/strip:opacity-100 max-sm:opacity-100"
            aria-label="删除这张配图"
            @click="emit('remove', name)"
          >
            <Trash2 class="size-3.5" />
          </button>
        </figure>

        <button
          v-if="canAdd"
          type="button"
          class="flex h-[124px] w-[124px] shrink-0 snap-start flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-secondary/30 text-[12px] text-muted-foreground transition-colors hover:bg-secondary/60"
          @click="pickFile"
        >
          <ImagePlus class="size-4" />
          加一张
        </button>
      </div>

      <button
        v-if="photos.length > 1"
        type="button"
        class="absolute top-1/2 left-1 hidden -translate-y-1/2 rounded-full bg-background/85 p-1 text-foreground/80 opacity-0 backdrop-blur transition hover:bg-background group-hover/strip:opacity-100 sm:block"
        aria-label="上一张"
        @click="scrollBy(-1)"
      >
        <ChevronLeft class="size-4" />
      </button>
      <button
        v-if="photos.length > 1"
        type="button"
        class="absolute top-1/2 right-1 hidden -translate-y-1/2 rounded-full bg-background/85 p-1 text-foreground/80 opacity-0 backdrop-blur transition hover:bg-background group-hover/strip:opacity-100 sm:block"
        aria-label="下一张"
        @click="scrollBy(1)"
      >
        <ChevronRight class="size-4" />
      </button>
    </div>

    <p v-if="photos.length" class="mt-1.5 text-[11.5px] text-muted-foreground">
      {{ photos.length }} / {{ limit }} 张
    </p>

    <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFile" />
  </div>
</template>
