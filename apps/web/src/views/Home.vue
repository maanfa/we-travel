<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ChevronRight, Smartphone } from 'lucide-vue-next'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import PairDialog from '../components/PairDialog.vue'
import RouteLine from '../components/RouteLine.vue'
import TripDialog from '../components/TripDialog.vue'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardFooter, CardHeader } from '../components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs'
import { api } from '../api'
import { readOnly } from '../access'
import type { Trip } from '../types'
import { STATUS_LABEL, dayCount, formatDate, formatRange, parseDate, tripStatus } from '../utils'

type ViewMode = 'cards' | 'list' | 'tree'

const VIEWS: { id: ViewMode; label: string; icon: string }[] = [
  { id: 'cards', label: '卡片', icon: 'grid' },
  { id: 'list', label: '列表', icon: 'list' },
  { id: 'tree', label: '树状', icon: 'sitemap' },
]

const RANK = { ongoing: 0, upcoming: 1, past: 2, undated: 3 } as const

const storedView = localStorage.getItem('wetravel-view')
const mode = ref<ViewMode>(
  VIEWS.some((view) => view.id === storedView) ? (storedView as ViewMode) : 'cards',
)

const trips = ref<Trip[]>([])
const loading = ref(true)
const error = ref('')
const flash = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const showDialog = ref(false)
const showPair = ref(false)
const editing = ref<Trip | null>(null)
const removing = ref<Trip | null>(null)

let flashTimer: ReturnType<typeof setTimeout> | undefined

function note(message: string) {
  flash.value = message
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => (flash.value = ''), 6000)
}

function pickFile() {
  fileInput.value?.click()
}

async function onImport(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  error.value = ''
  try {
    const result = await api.importZip(file)
    const copied = result.trips.filter((trip) => trip.copy).length
    note(
      `已导入 ${result.trips.length} 趟行程、${result.itemCount} 个子项` +
        (copied ? `（其中 ${copied} 趟与已有行程重名，存为副本）` : ''),
    )
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导入失败'
  }
}

function setMode(next: string | number) {
  mode.value = next as ViewMode
  localStorage.setItem('wetravel-view', next as string)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    trips.value = await api.listTrips()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '读取失败'
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editing.value = null
  showDialog.value = true
}

function openEdit(trip: Trip) {
  editing.value = trip
  showDialog.value = true
}

async function afterSave() {
  showDialog.value = false
  editing.value = null
  await load()
}

async function confirmRemove() {
  const target = removing.value
  removing.value = null
  if (!target) return
  try {
    await api.deleteTrip(target.id)
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败'
  }
}

const sorted = computed(() => {
  return [...trips.value].sort((a, b) => {
    const statusA = tripStatus(a.startDate, a.endDate)
    const statusB = tripStatus(b.startDate, b.endDate)
    if (RANK[statusA] !== RANK[statusB]) return RANK[statusA] - RANK[statusB]
    const timeA = parseDate(a.startDate)?.getTime() ?? 0
    const timeB = parseDate(b.startDate)?.getTime() ?? 0
    if (statusA === 'past') return timeB - timeA
    if (statusA === 'undated') return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
    return timeA - timeB
  })
})

const summary = computed(() => {
  const total = trips.value.length
  const ahead = trips.value.filter((trip) => {
    const status = tripStatus(trip.startDate, trip.endDate)
    return status === 'upcoming' || status === 'ongoing'
  }).length
  if (!total) return '还没有行程'
  return `${total} 趟行程 · ${ahead} 趟待出发`
})

const yearGroups = computed(() => {
  const map = new Map<string, Trip[]>()
  for (const trip of sorted.value) {
    const date = parseDate(trip.startDate)
    const key = date ? `${date.getFullYear()}` : '未定日期'
    const bucket = map.get(key)
    if (bucket) bucket.push(trip)
    else map.set(key, [trip])
  }
  const byDateDesc = (a: Trip, b: Trip) => {
    const timeA = parseDate(a.startDate)?.getTime() ?? 0
    const timeB = parseDate(b.startDate)?.getTime() ?? 0
    return timeB - timeA
  }
  const keys = [...map.keys()].sort((a, b) => {
    if (a === '未定日期') return 1
    if (b === '未定日期') return -1
    return Number(b) - Number(a)
  })
  return keys.map((key) => ({
    key,
    trips: [...(map.get(key) ?? [])].sort(byDateDesc),
  }))
})

const statusVariant = (status: string) => (status === 'past' ? 'secondary' : 'soft')

onMounted(load)
</script>

<template>
  <div class="h-full overflow-y-auto">
    <div class="mx-auto w-full max-w-[1040px] px-6 pb-16 md:px-8">
      <header class="flex items-end justify-between gap-6 pt-14 pb-7">
        <div>
          <p class="eyebrow">Travel archive</p>
          <h1 class="mt-2 text-[34px] leading-tight font-semibold tracking-tight">我的旅行</h1>
          <p class="num mt-1.5 flex items-center gap-2 text-sm text-muted-foreground">
            {{ summary }}
            <Badge v-if="readOnly" variant="outline" class="text-[11px] font-normal">只读</Badge>
          </p>
        </div>
        <Button v-if="!readOnly" class="shrink-0" @click="openCreate">
          <AppIcon name="circle-plus" :size="18" />
          新建行程
        </Button>
      </header>

      <div
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-4"
      >
        <Tabs class="w-full sm:w-auto" :model-value="mode" @update:model-value="setMode">
          <TabsList>
            <TabsTrigger v-for="view in VIEWS" :key="view.id" :value="view.id">
              <AppIcon :name="view.icon" :size="15" />
              {{ view.label }}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div class="ml-auto flex items-center gap-0.5">
          <Button
            v-if="!readOnly"
            variant="ghost"
            size="sm"
            aria-label="在手机上查看"
            @click="showPair = true"
          >
            <Smartphone class="size-4" />
            <span class="hidden sm:inline">手机</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            as="a"
            :href="api.exportUrl()"
            download
            aria-label="导出全部行程"
          >
            <AppIcon name="download" :size="16" />
            <span class="hidden sm:inline">导出</span>
          </Button>
          <Button
            v-if="!readOnly"
            variant="ghost"
            size="sm"
            aria-label="从 ZIP 导入"
            @click="pickFile"
          >
            <AppIcon name="upload" :size="16" />
            <span class="hidden sm:inline">导入</span>
          </Button>
          <input
            ref="fileInput"
            type="file"
            accept=".zip,application/zip"
            class="hidden"
            @change="onImport"
          />
          <Button variant="ghost" size="sm" aria-label="刷新" @click="load">
            <AppIcon name="sync" :size="16" />
            <span class="hidden sm:inline">刷新</span>
          </Button>
        </div>
      </div>

      <p
        v-if="flash"
        class="mt-5 rounded-md border border-border bg-secondary/60 px-4 py-2.5 text-[13px] text-ink-2"
        role="status"
      >
        {{ flash }}
      </p>

      <p
        v-if="error"
        class="mt-5 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
        role="alert"
      >
        {{ error }}
      </p>

      <div v-if="loading" class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        <div
          v-for="n in 3"
          :key="n"
          class="h-[188px] animate-pulse rounded-xl border border-border bg-secondary/50"
        />
      </div>
      <p v-if="loading" class="sr-only" role="status">正在读取行程…</p>

      <div v-else-if="!trips.length" class="mt-16 flex flex-col items-center gap-3 text-center">
        <AppIcon name="luggage" :size="34" />
        <h2 class="text-lg font-semibold">还没有行程</h2>
        <p class="max-w-sm text-sm text-muted-foreground">
          先把下一次出门的地点和日期记下来，交通、住宿和每天要去的地方都可以慢慢补。
        </p>
        <Button class="mt-2" @click="openCreate">
          <AppIcon name="circle-plus" :size="18" />
          新建行程
        </Button>
      </div>

      <!-- 卡片 -->
      <div v-else-if="mode === 'cards'" class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card
          v-for="trip in sorted"
          :key="trip.id"
          class="group relative gap-0 py-0 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lift"
        >
          <CardHeader class="flex items-center justify-between gap-3 px-5 pt-5 pb-0">
            <Badge :variant="statusVariant(tripStatus(trip.startDate, trip.endDate))">
              {{ STATUS_LABEL[tripStatus(trip.startDate, trip.endDate)] }}
            </Badge>
            <div
              class="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100"
            >
              <Button
                v-if="!readOnly"
                variant="ghost"
                size="icon-sm"
                aria-label="编辑行程"
                @click="openEdit(trip)"
              >
                <AppIcon name="pencil" :size="16" />
              </Button>
              <Button
                v-if="!readOnly"
                variant="ghost"
                size="icon-sm"
                aria-label="删除行程"
                @click="removing = trip"
              >
                <AppIcon name="trash" :size="16" />
              </Button>
            </div>
          </CardHeader>

          <a
            :href="`#/trip/${trip.id}`"
            class="block px-5 pt-3 pb-4 no-underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
          >
            <h2
              class="px-0 text-[18.5px] leading-snug font-semibold tracking-tight group-hover:text-primary"
            >
              {{ trip.title }}
            </h2>
            <RouteLine
              v-if="trip.origins.length || trip.destinations.length || trip.returns?.length"
              wrap
              class="mt-2 text-[14px] leading-6"
              :origins="trip.origins"
              :destinations="trip.destinations"
              :returns="trip.returns ?? []"
            />
            <p class="mt-1.5 flex items-center gap-1.5 text-[13.5px] text-muted-foreground">
              <AppIcon name="calendar" :size="16" />
              <span class="num">{{ formatRange(trip.startDate, trip.endDate) }}</span>
            </p>
          </a>

          <CardFooter
            class="mt-auto border-t border-border py-3 text-[12.5px] text-muted-foreground"
          >
            <span v-if="dayCount(trip.startDate, trip.endDate)" class="num">
              {{ dayCount(trip.startDate, trip.endDate) }} 天
            </span>
            <span v-if="dayCount(trip.startDate, trip.endDate)" class="px-2 opacity-50">·</span>
            <span class="num">{{ trip.itemCount ?? 0 }} 个子项</span>
          </CardFooter>
        </Card>
      </div>

      <!-- 列表 -->
      <div
        v-else-if="mode === 'list'"
        class="mt-6 overflow-hidden rounded-xl border border-border bg-card"
      >
        <div
          class="grid grid-cols-[196px_minmax(0,1fr)_86px_66px_76px] items-center gap-4 border-b border-border bg-secondary/50 px-5 py-2.5 text-[11.5px] tracking-[0.12em] text-muted-foreground uppercase max-lg:grid-cols-[150px_minmax(0,1fr)_80px_56px] max-lg:[&>*:last-child]:hidden max-sm:grid-cols-[minmax(0,1fr)_74px] max-sm:[&>*:nth-child(1)]:hidden max-sm:[&>*:nth-child(3)]:hidden max-sm:[&>*:nth-child(4)]:hidden"
        >
          <span>日期</span>
          <span>行程</span>
          <span>状态</span>
          <span>子项</span>
          <span class="sr-only">操作</span>
        </div>

        <div
          v-for="trip in sorted"
          :key="trip.id"
          class="group relative grid grid-cols-[196px_minmax(0,1fr)_86px_66px_76px] items-center gap-4 border-b border-border px-5 py-2.5 transition-colors last:border-b-0 hover:bg-secondary/40 max-lg:grid-cols-[150px_minmax(0,1fr)_80px_56px] max-sm:grid-cols-[minmax(0,1fr)_74px]"
        >
          <a
            :href="`#/trip/${trip.id}`"
            class="absolute inset-0 z-0 rounded-none outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
            tabindex="-1"
            aria-hidden="true"
          />
          <span class="when num text-[13px] text-ink-2 max-sm:hidden">
            {{ formatRange(trip.startDate, trip.endDate) }}
          </span>
          <span class="flex min-w-0 items-baseline gap-2.5">
            <a
              :href="`#/trip/${trip.id}`"
              class="min-w-0 truncate text-[15px] font-medium text-foreground outline-none hover:text-primary focus-visible:underline"
            >
              {{ trip.title }}
            </a>
            <RouteLine
              v-if="trip.origins.length || trip.destinations.length || trip.returns?.length"
              class="min-w-0 text-[12.5px] max-sm:hidden"
              :origins="trip.origins"
              :destinations="trip.destinations"
              :returns="trip.returns ?? []"
            />
          </span>
          <span class="max-sm:hidden">
            <Badge :variant="statusVariant(tripStatus(trip.startDate, trip.endDate))">
              {{ STATUS_LABEL[tripStatus(trip.startDate, trip.endDate)] }}
            </Badge>
          </span>
          <span class="num text-[12.5px] text-muted-foreground max-sm:text-right">
            {{ trip.itemCount ?? 0 }} 项
          </span>
          <span
            class="relative z-10 flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100 max-sm:absolute max-sm:top-1/2 max-sm:right-2 max-sm:-translate-y-1/2"
          >
            <Button
              v-if="!readOnly"
              variant="ghost"
              size="icon-sm"
              aria-label="编辑行程"
              @click="openEdit(trip)"
            >
              <AppIcon name="pencil" :size="16" />
            </Button>
            <Button
              v-if="!readOnly"
              variant="ghost"
              size="icon-sm"
              aria-label="删除行程"
              @click="removing = trip"
            >
              <AppIcon name="trash" :size="16" />
            </Button>
          </span>
        </div>
      </div>

      <!-- 树状 -->
      <div v-else class="mt-6 overflow-hidden rounded-xl border border-border bg-card">
        <details
          v-for="(group, index) in yearGroups"
          :key="group.key"
          class="group/year border-border not-last:border-b"
          :open="index < 3"
        >
          <summary
            class="flex cursor-pointer list-none items-center gap-2.5 px-5 py-3 text-sm font-medium select-none hover:bg-secondary/40 [&::-webkit-details-marker]:hidden"
          >
            <ChevronRight
              class="size-4 shrink-0 text-muted-foreground transition-transform group-open/year:rotate-90"
            />
            <span class="num text-[15px]">{{ group.key }}</span>
            <span class="num rounded-full bg-secondary px-1.5 text-[11.5px] text-muted-foreground">
              {{ group.trips.length }}
            </span>
          </summary>

          <div class="pb-2 pl-9">
            <div
              v-for="trip in group.trips"
              :key="trip.id"
              class="group relative ml-1 flex items-center gap-3 border-l border-border py-2.5 pr-5 pl-4 transition-colors hover:bg-secondary/40"
            >
              <a
                :href="`#/trip/${trip.id}`"
                class="absolute inset-0 z-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
                tabindex="-1"
                aria-hidden="true"
              />
              <span class="num w-16 shrink-0 text-[12.5px] text-muted-foreground">
                {{ trip.startDate ? formatDate(trip.startDate) : '—' }}
              </span>
              <a
                :href="`#/trip/${trip.id}`"
                class="min-w-0 truncate text-[14.5px] font-medium outline-none hover:text-primary focus-visible:underline"
              >
                {{ trip.title }}
              </a>
              <RouteLine
                v-if="trip.origins.length || trip.destinations.length || trip.returns?.length"
                class="min-w-0 text-[12.5px] max-sm:hidden"
                :origins="trip.origins"
                :destinations="trip.destinations"
                :returns="trip.returns ?? []"
              />
              <Badge
                class="ml-1 shrink-0"
                :variant="statusVariant(tripStatus(trip.startDate, trip.endDate))"
              >
                {{ STATUS_LABEL[tripStatus(trip.startDate, trip.endDate)] }}
              </Badge>
              <span class="num ml-auto text-[12.5px] text-muted-foreground"
                >{{ trip.itemCount ?? 0 }} 项</span
              >
              <span
                class="relative z-10 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              >
                <Button
                  v-if="!readOnly"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="编辑行程"
                  @click="openEdit(trip)"
                >
                  <AppIcon name="pencil" :size="16" />
                </Button>
                <Button
                  v-if="!readOnly"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="删除行程"
                  @click="removing = trip"
                >
                  <AppIcon name="trash" :size="16" />
                </Button>
              </span>
            </div>
          </div>
        </details>
      </div>

      <TripDialog
        v-if="showDialog"
        :trip="editing"
        @close="((showDialog = false), (editing = null))"
        @saved="afterSave"
      />

      <ConfirmDialog
        v-if="removing"
        title="删除这趟行程？"
        :body="`「${removing.title}」和它下面的所有子项都会被删除，且不可恢复。`"
        confirm-label="删除"
        @close="removing = null"
        @confirm="confirmRemove"
      />

      <PairDialog v-if="showPair" @close="showPair = false" />
    </div>
  </div>
</template>
