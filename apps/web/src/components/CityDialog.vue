<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Button } from './ui/button'
import { api } from '../api'
import { shrinkImage } from '../utils'
import AreaPicker from './AreaPicker.vue'
import { locateCity } from '../data/geoIndex'
import { ImagePlus, X } from 'lucide-vue-next'
import type { City, Place } from '../types'

const props = defineProps<{
  tripId: string
  cities: City[]
  places: Place[]
  city?: City | null
  photoUrl?: (name: string) => string
}>()

const editing = computed(() => Boolean(props.city?.id))
const emit = defineEmits<{ close: []; saved: [] }>()

const name = ref(props.city?.name ?? '')
const saving = ref(false)
const showMap = ref(false)
/** 打开地图时先落到这个城市所在的省 + 市（用于二次编辑回看） */
const locatedProvince = ref(0)
const locatedCity = ref(0)

async function locate() {
  const found = await locateCity(name.value)
  locatedProvince.value = found?.provinceAdcode ?? 0
  locatedCity.value = found?.cityAdcode ?? 0
}

async function toggleMap() {
  if (showMap.value) {
    showMap.value = false
    return
  }
  await locate()
  showMap.value = true
}
const pickedProvince = ref('')

function takeArea(picked: { province: string; city: string }) {
  name.value = picked.city.replace(/(市|地区|自治州|盟)$/g, '')
  pickedProvince.value = picked.province
  showMap.value = false
}
const error = ref('')

/* 城市头图：贴到弹窗里，建好城市后一起传 */
const coverInput = ref<HTMLInputElement | null>(null)
const coverFile = ref<File | null>(null)
const coverUrl = ref(props.city?.photo && props.photoUrl ? props.photoUrl(props.city.photo) : '')

function takeCoverFile(file: File | null) {
  if (!file || !file.type.startsWith('image/')) return
  if (coverUrl.value.startsWith('blob:')) URL.revokeObjectURL(coverUrl.value)
  coverFile.value = file
  coverUrl.value = URL.createObjectURL(file)
}

function onPaste(event: ClipboardEvent) {
  const items = event.clipboardData?.items
  if (!items) return
  for (let i = 0; i < items.length; i += 1) {
    const entry = items[i]
    if (entry.kind !== 'file' || !entry.type.startsWith('image/')) continue
    const file = entry.getAsFile()
    if (!file) continue
    event.preventDefault()
    takeCoverFile(file)
    return
  }
}

onMounted(() => {
  document.addEventListener('paste', onPaste)
  // 二次编辑时直接把地图展开，并落到这座城市
  if (editing.value) void toggleMap()
})
onBeforeUnmount(() => document.removeEventListener('paste', onPaste))

function onCoverPicked(event: Event) {
  const input = event.target as HTMLInputElement
  takeCoverFile(input.files?.[0] ?? null)
  input.value = ''
}

/** 行程里出现过的地名（出发地/目的地/终点）里还没有建成城市的，一键拿来当城市 */
const quick = computed(() => {
  const existing = new Set(props.cities.map((city) => city.name.toLowerCase()))
  const seen = new Set<string>()
  return props.places.filter((place) => {
    const key = place.name.toLowerCase()
    if (existing.has(key) || seen.has(key)) return false
    seen.add(key)
    return true
  })
})

const canSave = computed(() => name.value.trim().length > 0 && !saving.value)

async function create(value: string) {
  const trimmed = value.trim()
  if (!trimmed || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const cityId = editing.value
      ? (await api.updateCity(props.tripId, props.city!.id, { name: trimmed }), props.city!.id)
      : (await api.addCity(props.tripId, trimmed))?.id
    if (coverFile.value && cityId) {
      const blob = await shrinkImage(coverFile.value, 1600)
      await api.uploadCityPhoto(props.tripId, cityId, blob)
    }
    emit('saved')
  } catch (err) {
    error.value = err instanceof Error ? err.message : editing.value ? '保存失败' : '创建失败'
  } finally {
    saving.value = false
  }
}

function onOpenChange(open: boolean) {
  if (!open) emit('close')
}
</script>

<template>
  <Dialog :open="true" @update:open="onOpenChange">
    <DialogContent class="sm:max-w-[460px]">
      <form class="grid gap-5" @submit.prevent="create(name)">
        <DialogHeader>
          <DialogTitle class="text-[19px]">{{ editing ? '编辑城市' : '添加城市' }}</DialogTitle>
        </DialogHeader>

        <div
          class="flex items-center gap-3 rounded-xl border border-dashed border-border bg-secondary/20 px-3 py-2.5"
        >
          <div class="size-14 shrink-0 overflow-hidden rounded-lg bg-secondary">
            <img v-if="coverUrl" :src="coverUrl" alt="" class="size-full object-cover" />
            <div v-else class="flex size-full items-center justify-center text-muted-foreground">
              <ImagePlus class="size-5" />
            </div>
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-[13px] font-medium">{{ editing ? '城市头图' : '城市头图（可跳过）' }}</p>
            <p class="mt-0.5 text-[12px] leading-snug text-muted-foreground">
              截图后 Ctrl+V / ⌘V 粘贴到这里，或点右边选一张
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <Button type="button" variant="outline" size="sm" @click="coverInput?.click()">
              {{ coverUrl ? '换一张' : '选图' }}
            </Button>
            <Button
              v-if="coverUrl"
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="去掉头图"
              @click="
                coverUrl = '';
                coverFile = null
              "
            >
              <X class="size-4" />
            </Button>
          </div>
          <input
            ref="coverInput"
            type="file"
            accept="image/*"
            class="hidden"
            @change="onCoverPicked"
          />
        </div>

        <div class="grid gap-2">
          <div class="flex items-center justify-between">
            <Label for="city-name">城市名</Label>
            <button type="button" class="area-toggle" :aria-expanded="showMap" @click="toggleMap">
              {{ showMap ? '收起地图' : '地图上选' }}
            </button>
          </div>
          <Input id="city-name" autofocus v-model="name" placeholder="例如：济南" />
          <p class="text-[12px] text-muted-foreground">
            城市是地点模块的分组。建好以后，地点可以选择归到哪个城市。
          </p>
          <AreaPicker
            v-if="showMap"
            :province-adcode="locatedProvince"
            :city-adcode="locatedCity"
            @select="takeArea"
            @close="showMap = false"
          />
          <p v-if="pickedProvince && !showMap" class="text-[12px] text-muted-foreground">
            已从地图选：{{ pickedProvince }}
          </p>
        </div>

        <div v-if="quick.length && !editing" class="grid gap-2">
          <p class="text-[12.5px] text-muted-foreground">从行程目的地直接建：</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="place in quick"
              :key="place.id"
              type="button"
              class="h-9 rounded-full border border-border px-3 text-[13px] transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
              :disabled="saving"
              @click="create(place.name)"
            >
              {{ place.name }}
            </button>
          </div>
        </div>

        <p v-if="error" class="text-[12.5px] text-destructive" role="alert">{{ error }}</p>

        <DialogFooter class="gap-2">
          <Button type="button" variant="ghost" @click="emit('close')">取消</Button>
          <Button type="submit" :disabled="!canSave">
            {{ saving ? '保存中…' : editing ? '保存' : '创建城市' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.area-toggle {
  font-size: 12px;
  color: var(--color-muted-foreground);
  padding: 2px 9px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-background);
  cursor: pointer;
}

.area-toggle:hover {
  color: var(--color-foreground);
  border-color: var(--color-line-2);
}
</style>
