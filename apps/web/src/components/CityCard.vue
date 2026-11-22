<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  ImagePlus,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import AppIcon from './AppIcon.vue'
import { imageFromClipboard } from '../utils'
import { locateCity } from '../data/geoIndex'
import type { City, TripItem } from '../types'
import { PLACE_KIND_LABEL, placeKindOf } from '../kindMeta'
import { iconOf } from '../kindMeta'

const props = defineProps<{
  tripId: string
  city: City
  places: TripItem[]
  roles: string[]
  editable: boolean
  photoUrl: (name: string) => string
  /** 是否是地图当前对准的城市 */
  active?: boolean
  /** 正在等地图上点坐标的地点 id */
  pickingId?: string
}>()

const emit = defineEmits<{
  (event: 'update-note', cityId: string, note: string): void
  (event: 'upload-photo', cityId: string, file: File): void
  (event: 'upload-place-photo', itemId: string, file: File): void
  (event: 'add-place', cityId: string): void
  (event: 'delete-city', cityId: string): void
  (event: 'edit-city', city: City): void
  (event: 'edit-item', item: TripItem): void
  (event: 'duplicate-item', item: TripItem): void
  (event: 'remove-item', item: TripItem): void
  (event: 'activate', cityId: string): void
  (event: 'select-place', item: TripItem): void
  (event: 'toggle-city', cityId: string, open: boolean): void
}>()

const cardRef = ref<HTMLElement | null>(null)
const focused = ref(false)
/** 没存进行程的临时分组（未分配城市）只能用本地状态 */
const localCollapsed = ref(false)
const collapsed = computed(() => (props.city.id ? props.city.open === false : localCollapsed.value))
const canToggle = computed(() => props.editable && Boolean(props.city.id))

/** 折叠状态写回行程：换台设备打开还是原样 */
function setCollapsed(next: boolean) {
  if (canToggle.value) emit('toggle-city', props.city.id, !next)
  else localCollapsed.value = next
}
const placeInput = ref<HTMLInputElement | null>(null)
const placeTarget = ref<TripItem | null>(null)
const placeFocusedId = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const noteDraft = ref(props.city.note || '')
const noteEditing = ref(false)

const cover = computed(() => (props.city.photo ? props.photoUrl(props.city.photo) : ''))
const count = computed(() => props.places.length)

/** 点卡片（非交互元素）就把焦点拿过来，这样 Ctrl+V 才落在这张卡 */
function onCardClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select')) return
  cardRef.value?.focus()
  if (props.city.id) emit('activate', props.city.id)
}

function onPlaceClick(item: TripItem) {
  if (!props.editable) return
  emit('select-place', item)
}

function pickFile() {
  fileInput.value?.click()
}

function onPaste(event: ClipboardEvent) {
  if (!props.editable) return
  const file = imageFromClipboard(event)
  if (!file) return
  event.preventDefault()
  emit('upload-photo', props.city.id, file)
}

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) emit('upload-photo', props.city.id, file)
  input.value = ''
}

/** 城市中心经纬度：按城市名在离线索引里查，显示在城市名下面 */
const cityCenter = ref<[number, number] | null>(null)

async function syncCityCenter() {
  const name = props.city.name
  if (!props.city.id || !name) {
    cityCenter.value = null
    return
  }
  const located = await locateCity(name)
  cityCenter.value = located?.center ?? null
}

watch(
  () => [props.city.id, props.city.name],
  () => void syncCityCenter(),
  { immediate: true },
)

const centerText = computed(() => {
  const center = cityCenter.value
  if (!center) return ''
  const [lng, lat] = center
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`
})

/** 每个地点条自己的头图：点缩略图选图，或聚焦后直接 Ctrl+V */
function pickPlacePhoto(item: TripItem) {
  placeTarget.value = item
  placeInput.value?.click()
}

function onPlaceFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const item = placeTarget.value
  input.value = ''
  if (file && item) emit('upload-place-photo', item.id, file)
}

function onPlacePaste(item: TripItem, event: ClipboardEvent) {
  if (!props.editable) return
  const file = imageFromClipboard(event)
  if (!file) return
  event.preventDefault()
  event.stopPropagation()
  emit('upload-place-photo', item.id, file)
}

function startNote() {
  if (!props.editable) return
  noteDraft.value = props.city.note || ''
  noteEditing.value = true
}

function commitNote() {
  noteEditing.value = false
  if (noteDraft.value !== (props.city.note || '')) {
    emit('update-note', props.city.id, noteDraft.value.trim())
  }
}
</script>

<template>
  <article
    ref="cardRef"
    tabindex="0"
    class="group overflow-hidden rounded-xl border bg-card outline-none transition-colors focus-visible:border-line-2 focus-visible:ring-[3px] focus-visible:ring-ring/25"
    :class="active ? 'border-primary/45 ring-1 ring-primary/15' : 'border-border'"
    @click="onCardClick"
    @focusin="focused = true"
    @focusout="focused = false"
    @paste="onPaste"
  >
    <input ref="placeInput" type="file" accept="image/*" class="hidden" @change="onPlaceFile" />

    <!-- 折叠态：只剩名字和数量 -->
    <div v-if="collapsed" class="flex items-center gap-2.5 px-4 py-2.5">
      <component :is="ChevronRight" class="size-4 shrink-0 text-muted-foreground" />
      <h3 class="truncate text-[14.5px] font-semibold tracking-tight">{{ city.name }}</h3>
      <span class="shrink-0 text-[12px] tabular-nums text-muted-foreground"
        >{{ count }} 个地点</span
      >
      <span
        v-for="role in roles"
        :key="role"
        class="hidden shrink-0 rounded-full border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline"
        >{{ role }}</span
      >
      <button
        type="button"
        class="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        :aria-label="`展开 ${city.name}`"
        @click.stop="setCollapsed(false)"
      >
        <component :is="ChevronDown" class="size-4" />
        展开
      </button>
    </div>

    <div v-else class="flex flex-col max-lg:h-full sm:flex-row">
      <!-- 左栏：手机上收成「头像 + 一行信息」，桌面上是 232px 的竖栏 -->
      <div
        class="relative px-4 py-3 max-lg:h-[15vh] max-lg:shrink-0 max-lg:overflow-hidden sm:w-[232px] sm:shrink-0 sm:p-0"
      >
        <div class="flex items-start gap-3 sm:block">
          <div
            class="relative size-12 shrink-0 overflow-hidden rounded-lg bg-secondary/40 sm:size-auto sm:rounded-none"
            @click.stop="cover && editable && pickFile()"
          >
            <img
              v-if="cover"
              :src="cover"
              :alt="city.name"
              class="size-full object-cover sm:h-[132px] sm:w-full"
            />
            <button
              v-else-if="editable"
              type="button"
              class="flex size-full items-center justify-center bg-secondary/40 text-muted-foreground transition-colors hover:bg-secondary/70 sm:h-[132px] sm:w-full sm:flex-col sm:gap-1.5"
              @click.stop="pickFile"
            >
              <ImagePlus class="size-4 sm:size-5" />
              <span class="hidden text-[12px] sm:inline">贴一张城市图片</span>
            </button>
            <div v-else class="size-full bg-secondary/40 sm:h-[132px] sm:w-full" />

            <button
              v-if="cover && editable"
              type="button"
              class="absolute right-2 bottom-2 hidden rounded-md bg-background/85 px-2 py-1 text-[11.5px] text-foreground shadow-sm backdrop-blur transition-colors hover:bg-background sm:block"
              @click.stop="pickFile"
            >
              换图
            </button>
            <p
              v-if="editable && focused"
              class="pointer-events-none absolute inset-x-2 top-2 hidden rounded-md bg-background/85 px-2 py-1 text-center text-[11.5px] text-foreground shadow-sm backdrop-blur sm:block"
            >
              按 Ctrl+V 粘贴图片
            </p>
            <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFile" />
          </div>

          <div class="min-w-0 flex-1 sm:px-4 sm:py-3">
            <div class="flex items-start gap-2">
              <button
                type="button"
                class="group/name inline-flex min-w-0 items-center gap-1 text-left"
                :disabled="!editable"
                :aria-label="`编辑城市 ${city.name}`"
                @click.stop="emit('edit-city', city)"
              >
                <h3 class="truncate text-[15px] font-semibold tracking-tight">{{ city.name }}</h3>
                <Pencil
                  v-if="editable"
                  class="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                />
              </button>
              <button
                type="button"
                class="ml-auto shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                :aria-label="`折叠 ${city.name}`"
                @click.stop="setCollapsed(true)"
              >
                <component :is="ChevronUp" class="size-4" />
              </button>
            </div>

            <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span class="text-[12px] tabular-nums text-muted-foreground">{{ count }} 个地点</span>
              <span v-if="centerText" class="text-[11.5px] tabular-nums text-muted-foreground">
                中心 {{ centerText }}
              </span>
              <span
                v-for="role in roles"
                :key="role"
                class="rounded-full border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground"
                >{{ role }}</span
              >
            </div>

            <div class="mt-1.5">
              <textarea
                v-if="noteEditing"
                v-model="noteDraft"
                rows="2"
                autofocus
                class="w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-[13px] leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                placeholder="这个城市想玩什么、为什么来…"
                @blur="commitNote"
              />
              <button
                v-else
                type="button"
                class="group flex w-full items-start gap-1.5 text-left text-[12.5px] leading-relaxed"
                :class="city.note ? 'text-ink-2' : 'text-muted-foreground'"
                @click="startNote"
              >
                <span class="min-w-0 whitespace-pre-line">{{
                  city.note || (editable ? '写一句这个城市想玩什么…' : '')
                }}</span>
                <Pencil
                  v-if="editable"
                  class="mt-0.5 ml-1 size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                />
              </button>
            </div>

            <div
              v-if="editable"
              class="mt-2.5 flex items-center gap-3 text-[12px] text-muted-foreground"
            >
              <button
                type="button"
                class="inline-flex items-center gap-1 hover:text-foreground"
                @click.stop="emit('add-place', city.id)"
              >
                <Plus class="size-3.5" /> 加地点
              </button>
              <button
                v-if="city.id"
                type="button"
                class="inline-flex items-center gap-1 hover:text-destructive"
                @click.stop="emit('delete-city', city.id)"
              >
                <Trash2 class="size-3.5" /> 删除城市
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 右栏：细长的地点条 -->
      <div
        class="no-scrollbar min-w-0 flex-1 border-t border-border px-3 py-3 max-lg:overflow-y-auto max-lg:overscroll-contain sm:border-t-0 sm:border-l"
      >
        <ul v-if="places.length" class="grid gap-1.5 xl:grid-cols-2">
          <li
            v-for="item in places"
            :key="item.id"
            tabindex="0"
            class="group/place flex items-center gap-2.5 rounded-lg border border-border bg-card px-2.5 py-1.5 outline-none transition-[transform,box-shadow,border-color] hover:-translate-y-px hover:border-line-2 hover:shadow-soft focus-visible:border-line-2 focus-visible:ring-[3px] focus-visible:ring-ring/25"
            @paste="onPlacePaste(item, $event)"
            @focus="placeFocusedId = item.id"
            @blur="placeFocusedId = ''"
          >
            <button
              type="button"
              class="relative size-10 shrink-0 overflow-hidden rounded-md bg-accent text-accent-foreground"
              :disabled="!editable"
              :aria-label="`给 ${item.title} 贴一张头图`"
              @click.stop="pickPlacePhoto(item)"
            >
              <img
                v-if="item.photo"
                :src="photoUrl(item.photo)"
                :alt="item.title"
                class="size-full object-cover"
              />
              <component :is="iconOf(item)" v-else class="absolute inset-0 m-auto size-4" />
              <span
                v-if="editable && placeFocusedId === item.id && !item.photo"
                class="absolute inset-x-0 bottom-0 bg-black/60 pt-[1px] pb-[2px] text-center text-[9.5px] leading-none text-white"
                >粘贴</span
              >
            </button>

            <div class="min-w-0 flex-1 cursor-pointer" @click.stop="onPlaceClick(item)">
              <p
                class="truncate text-[13.5px] font-medium"
                :class="pickingId === item.id ? 'text-primary' : ''"
              >
                {{ item.title }}
              </p>
              <p class="truncate text-[11.5px] text-muted-foreground">
                <span v-if="item.placeKind">{{
                  PLACE_KIND_LABEL[placeKindOf(item.placeKind)]
                }}</span>
                <span v-if="item.placeKind && item.address" class="px-1">·</span>
                <span v-if="item.address">{{ item.address }}</span>
              </p>
            </div>

            <span
              v-if="editable"
              class="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/place:opacity-100 max-sm:opacity-100"
            >
              <button
                type="button"
                class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                :aria-label="`给 ${item.title} 贴一张头图`"
                @click.stop="pickPlacePhoto(item)"
              >
                <ImagePlus class="size-3.5" />
              </button>
              <button
                type="button"
                class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                :aria-label="`复制 ${item.title}`"
                @click.stop="emit('duplicate-item', item)"
              >
                <Copy class="size-3.5" />
              </button>
              <button
                type="button"
                class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                :aria-label="`编辑 ${item.title}`"
                @click.stop="emit('edit-item', item)"
              >
                <Pencil class="size-3.5" />
              </button>
              <button
                type="button"
                class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-destructive"
                :aria-label="`删除 ${item.title}`"
                @click.stop="emit('remove-item', item)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </span>
          </li>
          <li v-if="editable">
            <button
              type="button"
              class="flex h-full min-h-[52px] w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-[12.5px] text-muted-foreground transition-colors hover:border-line-2 hover:bg-secondary/40 hover:text-foreground"
              @click.stop="emit('add-place', city.id)"
            >
              <Plus class="size-3.5" /> 加地点
            </button>
          </li>
        </ul>
        <button
          v-else-if="editable"
          type="button"
          class="flex h-full min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border text-[12.5px] text-muted-foreground transition-colors hover:border-line-2 hover:bg-secondary/40 hover:text-foreground"
          @click.stop="emit('add-place', city.id)"
        >
          <Plus class="size-4" />
          这个城市还没有具体地点，点这里加一个
        </button>
        <p v-else class="py-6 text-center text-[12.5px] text-muted-foreground">
          这个城市还没有具体地点。
        </p>
      </div>
    </div>
  </article>
</template>
