<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Map as MlMap, Marker, setWorkerUrl } from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { TripItem } from '../types'
import { locateCity } from '../data/geoIndex'
import { normalizePlaceName } from '../utils'

setWorkerUrl(workerUrl)

export interface MapCity {
  key: string
  label: string
  /** 第几站：按行程里的城市顺序从 1 开始 */
  index?: number
  /** 停留日期范围，比如「12月12日 – 12月13日」 */
  stayText?: string
  items: TripItem[]
}

const props = defineProps<{
  /** 这一趟要一起画到图上的所有城市 */
  cities: MapCity[]
  /** 行程的出发城市名（已 normalize），用来跳过「家 → 第一站」那一段 */
  originNames?: string[]
  returnNames?: string[]
  /** 当前高亮的城市 key（点卡片切换） */
  /** 正在等坐标的那个地点（点地图给它标位置） */
  picking?: TripItem | null
  editable?: boolean
}>()

const emit = defineEmits<{ (event: 'pick', lng: number, lat: number): void }>()

const host = ref<HTMLElement | null>(null)
const status = ref<'idle' | 'loading' | 'ready' | 'empty'>('idle')

let map: MlMap | null = null
let bridgeMarkers = new Map<string, Marker>()
let centerMarkers: Marker[] = []
let styleReady = false
let pendingShape: GeoJSON.GeoJSON | null = null
let observer: MutationObserver | null = null

const allPlaces = computed(() => props.cities.flatMap((city) => city.items))

const withCoords = computed(() =>
  allPlaces.value.filter((item) => typeof item.lat === 'number' && typeof item.lng === 'number'),
)

function themed() {
  const dark = document.documentElement.classList.contains('dark')
  return {
    fill: dark ? 'rgba(56, 89, 132, 0.42)' : 'rgba(29, 78, 216, 0.10)',
    line: dark ? 'rgba(147, 197, 253, 0.72)' : 'rgba(29, 78, 216, 0.42)',
    link: dark ? 'rgba(191, 219, 254, 0.92)' : 'rgba(37, 99, 235, 0.78)',
    pin: dark ? '#93c5fd' : '#1d4ed8',
  }
}

function paint() {
  if (!map || !styleReady) return
  const tone = themed()
  if (map.getLayer('area-fill')) map.setPaintProperty('area-fill', 'fill-color', tone.fill)
  if (map.getLayer('area-line')) map.setPaintProperty('area-line', 'line-color', tone.line)
  if (map.getLayer('city-link-line'))
    map.setPaintProperty('city-link-line', 'line-color', tone.link)
}

async function loadJson(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`load ${url} failed`)
  return response.json()
}

let provincesData: GeoJSON.FeatureCollection | null = null

/** 全国省份轮廓只取一次，之后复用 */
async function loadProvinces(): Promise<GeoJSON.FeatureCollection> {
  if (!provincesData) {
    provincesData = (await loadJson('/geo/provinces.json')) as GeoJSON.FeatureCollection
  }
  return provincesData
}

function drawShape(shape: GeoJSON.GeoJSON | null, fit = true) {
  if (!map || !styleReady) {
    pendingShape = shape
    return
  }
  lastShape = shape
  const source = map.getSource('area') as GeoJSONSource | undefined
  if (!source) return
  source.setData(shape ?? { type: 'FeatureCollection', features: [] })

  if (!shape) {
    if (fit) map.jumpTo({ center: [104, 34], zoom: 3.2 })
    return
  }
  if (!fit) return

  const box = bboxOf(shape)
  if (box) {
    map.fitBounds(box, { padding: 28, duration: 600, maxZoom: 10 })
  }
}

type LngLatBox = [[number, number], [number, number]]

let lastShape: GeoJSON.GeoJSON | null = null

function bboxOf(shape: GeoJSON.GeoJSON | null): LngLatBox | null {
  if (!shape) return null
  let minX = 180
  let minY = 90
  let maxX = -180
  let maxY = -90
  const walk = (coords: unknown) => {
    if (typeof coords === 'number') return
    if (Array.isArray(coords) && typeof coords[0] === 'number') {
      const [x, y] = coords as [number, number]
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      return
    }
    if (Array.isArray(coords)) coords.forEach(walk)
  }
  if (shape.type === 'Feature') walk(shape.geometry.coordinates)
  if (shape.type === 'FeatureCollection') {
    for (const feature of shape.features) {
      if (feature.geometry) walk(feature.geometry.coordinates)
    }
  }
  if (minX >= maxX || minY >= maxY) return null
  return [
    [minX, minY],
    [maxX, maxY],
  ]
}

function syncPins() {
  if (!map) return
  for (const marker of bridgeMarkers.values()) marker.remove()
  bridgeMarkers = new Map()

  for (const place of withCoords.value) {
    const node = document.createElement('span')
    node.className = 'place-pin'
    node.textContent = place.title.slice(0, 6)
    const marker = new Marker({ element: node, anchor: 'bottom' })
      .setLngLat([place.lng as number, place.lat as number])
      .addTo(map)
    bridgeMarkers.set(place.id, marker)
  }
}

const showLabels = ref(false)

function fitAll() {
  if (!lastShape) return
  const box = bboxOf(lastShape)
  if (box) map?.fitBounds(box, { padding: 24, duration: 520 })
}

async function syncCityLink() {
  const source = map?.getSource('city-link') as GeoJSONSource | undefined
  if (!source) return
  const points: [number, number][] = []
  for (const city of props.cities) {
    const center = (await locateCity(city.label))?.center
    if (center) points.push(center)
  }
  // 按行程顺序逐段连线；起点同时也在「终点」里时，补一段回程把路线闭环
  const first = props.cities.length ? normalizePlaceName(props.cities[0].label) : ''
  const loopHome =
    Boolean(first) &&
    (props.originNames ?? []).includes(first) &&
    (props.returnNames ?? []).includes(first) &&
    points.length > 2
  const journey = loopHome ? [...points, points[0]] : [...points]
  // 一段一条 Feature：整条 LineString 在首段上偶发不渲染，拆开更稳，也方便以后逐段高亮
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = []
  for (let index = 1; index < journey.length; index += 1) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [journey[index - 1], journey[index]] },
    })
  }
  source.setData({ type: 'FeatureCollection', features })
}

async function syncCenters() {
  if (!map) return
  for (const marker of centerMarkers) marker.remove()
  centerMarkers = []

  for (const city of props.cities) {
    const located = await locateCity(city.label)
    const center = located?.center
    if (!center) continue
    const [lng, lat] = center
    const node = document.createElement('span')
    node.className = 'city-pin'
    const order = city.index ? `<b class="city-pin-order">${city.index}</b>` : ''
    const stay = city.stayText ? `<em class="city-pin-stay">${city.stayText}</em>` : ''
    node.innerHTML = `<i></i><span class="city-pin-text"><span class="city-pin-name">${order}${city.label}</span>${stay}</span>`
    node.title = `${city.label} · ${lat.toFixed(4)}, ${lng.toFixed(4)}`
    const marker = new Marker({ element: node, anchor: 'center' }).setLngLat([lng, lat]).addTo(map)
    centerMarkers.push(marker)
  }
}

// label 默认水平中心对齐 pin 图标；只有在贴边会被切掉时，才整体水平平移把它推回画布内。
// 视口一变（fitBounds 动画、窗口缩放）都要重算，所以单独抽出来。
function alignLabels() {
  if (!map) return
  const width = map.getContainer().clientWidth || 0
  const placed: Array<{ x0: number; x1: number; y0: number; y1: number }> = []
  const LIFTS = [0, 22, 44]
  for (const marker of centerMarkers) {
    const node = marker.getElement()
    const label = node.querySelector<HTMLElement>('.city-pin-text')
    if (!label) continue
    const point = map.project(marker.getLngLat())
    const half = label.offsetWidth / 2
    const height = label.offsetHeight
    const margin = 6
    const left = point.x - half
    const right = point.x + half
    let shift = 0
    if (left < margin) shift = margin - left
    else if (width && right > width - margin) shift = width - margin - right
    // 城市挤在一起时 label 会互相盖住：往上抬一档，直到和已放的 label 不再相交
    const cx = point.x + shift
    const lift =
      LIFTS.find((candidate) => {
        const y1 = point.y - 20 - candidate
        const y0 = y1 - height
        return !placed.some(
          (rect) =>
            cx - half < rect.x1 + 2 &&
            cx + half > rect.x0 - 2 &&
            y0 < rect.y1 + 2 &&
            y1 > rect.y0 - 2,
        )
      }) ?? LIFTS[LIFTS.length - 1]
    const y1 = point.y - 20 - lift
    placed.push({ x0: cx - half, x1: cx + half, y0: y1 - height, y1 })
    label.style.setProperty('--label-shift', `${Math.round(shift)}px`)
    label.style.setProperty('--label-lift', `${lift}px`)
  }
}

async function refresh() {
  if (!map) return
  status.value = 'loading'
  try {
    drawShape(await loadProvinces())
    status.value = 'ready'
  } catch {
    status.value = 'empty'
  }
  syncPins()
  await syncCenters()
  alignLabels()
  await syncCityLink()
}

function onThemeChange() {
  paint()
}

onMounted(() => {
  if (!host.value) return
  map = new MlMap({
    container: host.value,
    style: { version: 8, sources: {}, layers: [] },
    center: [104, 34],
    zoom: 3.2,
    attributionControl: false,
  })
  map.on('load', () => {
    styleReady = true
    const tone = themed()
    map!.addSource('area', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    })
    map!.addLayer({
      id: 'area-fill',
      type: 'fill',
      source: 'area',
      paint: { 'fill-color': tone.fill },
    })
    map!.addLayer({
      id: 'area-line',
      type: 'line',
      source: 'area',
      paint: { 'line-color': tone.line, 'line-width': 1.2 },
    })
    map!.addSource('city-link', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    })
    map!.addLayer({
      id: 'city-link-line',
      type: 'line',
      source: 'city-link',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': tone.link,
        'line-width': 2.4,
        'line-opacity': 0.95,
      },
    })
    if (pendingShape) {
      const shape = pendingShape
      pendingShape = null
      drawShape(shape)
    }
    map!.on('click', (event) => {
      if (!props.editable || !props.picking) return
      emit('pick', Number(event.lngLat.lng.toFixed(6)), Number(event.lngLat.lat.toFixed(6)))
    })
    map!.on('moveend', alignLabels)
    map!.on('resize', alignLabels)
    void refresh()
  })

  observer = new MutationObserver(onThemeChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
})

watch(
  () => props.cities.map((city) => `${city.key}:${city.label}`).join('|'),
  () => {
    void refresh()
  },
)

watch(
  () => allPlaces.value.map((item) => `${item.id}:${item.lat ?? ''},${item.lng ?? ''}`).join('|'),
  () => syncPins(),
)

onBeforeUnmount(() => {
  observer?.disconnect()
  for (const marker of bridgeMarkers.values()) marker.remove()
  for (const marker of centerMarkers) marker.remove()
  map?.remove()
  map = null
})
</script>

<template>
  <div class="place-map" :class="{ 'labels-on': showLabels, 'detail-on': showLabels }">
    <div ref="host" class="place-map-canvas" :class="{ 'is-picking': editable && picking }" />

    <div v-if="status !== 'loading'" class="place-map-foot">
      <span class="place-map-note">
        <template v-if="picking && editable">点地图给「{{ picking.title }}」标个位置</template>
        <template v-else-if="status === 'empty'">这些城市的范围还没取到</template>
        <template v-else-if="allPlaces.length && !withCoords.length">这些地点还没标坐标</template>
      </span>
      <button v-if="status === 'ready'" type="button" class="place-map-reset" @click="fitAll">
        全部
      </button>
    </div>
  </div>
</template>

<style scoped>
.place-map {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  border-radius: 14px;
  border: 1px solid var(--color-border);
  background: var(--color-background);
}

/* 手机上地图是通栏的，圆角和左右描边都去掉，只留一条上边线 */
@media (max-width: 1023.98px) {
  .place-map {
    border-radius: 0;
    border-width: 0;
    border-top-width: 1px;
  }
}

.place-map-canvas {
  flex: 1 1 auto;
  min-height: 0;
}

.place-map-canvas.is-picking {
  cursor: crosshair;
}

.place-map-hint {
  position: absolute;
  left: 10px;
  bottom: 10px;
  right: 10px;
  padding: 6px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--color-card) 88%, transparent);
  border: 1px solid var(--color-border);
  font-size: 11.5px;
  color: var(--color-muted-foreground);
  backdrop-filter: blur(6px);
}

/* marker 是 0×0 的锚点：水滴的尖端正好落在经纬度上，label 挂在正上方 */
.place-map :deep(.city-pin) {
  /* 不要动 position：MapLibre 用 .maplibregl-marker 的 absolute 定位 + transform 摆位置 */
  width: 0;
  height: 0;
  z-index: 2;
  cursor: pointer;
}

/* 城市名 label：序号徽章 + 城市名 + 停留日期，居中挂在 pin 正上方 */
.place-map :deep(.city-pin-text) {
  position: absolute;
  left: 0;
  bottom: calc(20px + var(--label-lift, 0px));
  transform: translateX(-50%) translateX(var(--label-shift, 0px));
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 1px 8px 1px 5px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--color-border) 86%, transparent);
  background: color-mix(in srgb, var(--color-card) 84%, transparent);
  backdrop-filter: blur(3px);
  box-shadow: 0 3px 10px rgb(15 23 42 / 10%);
  max-width: 190px;
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--color-foreground);
}

.place-map :deep(.city-pin-name) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

/* 小屏地图窄：label 字号和留白都收一点，别把连线整块盖住 */
@media (max-width: 1023.98px) {
  .place-map :deep(.city-pin-text) {
    max-width: 158px;
    font-size: 10.5px;
    padding: 1px 6px 1px 4px;
  }
}

.place-map :deep(.city-pin-order) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 13px;
  height: 13px;
  padding: 0 3px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-foreground) 88%, transparent);
  font-size: 9.5px;
  font-weight: 600;
  font-style: normal;
  line-height: 1;
  color: var(--color-card);
}

.place-map :deep(.city-pin-stay) {
  font-style: normal;
  font-size: 10px;
  color: var(--color-muted-foreground);
}

/* 水滴形 pin：圆头 + 尖尾；旋转后的尖角正好在 (0,0)，也就是经纬度上 */
.place-map :deep(.city-pin i) {
  position: absolute;
  left: -6.5px;
  top: -15.7px;
  width: 13px;
  height: 13px;
  border-radius: 50% 50% 50% 0;
  transform: rotate(-45deg);
  background: var(--color-foreground);
  border: 2px solid var(--color-card);
  box-shadow: 0 2px 6px rgb(15 23 42 / 22%);
  flex: none;
}

.place-map:not(.detail-on) :deep(.place-pin) {
  display: none;
}

.place-map-foot {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 34px;
  padding: 4px 10px;
  border-top: 1px solid var(--color-border);
  background: var(--color-background);
}

.place-map-note {
  min-width: 0;
  overflow: hidden;
  font-size: 11.5px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-muted-foreground);
}

.place-map-reset {
  flex: none;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: color-mix(in srgb, var(--color-card) 92%, transparent);
  font-size: 11.5px;
  color: var(--color-muted-foreground);
  cursor: pointer;
}

.place-map-reset:hover {
  color: var(--color-foreground);
  border-color: color-mix(in srgb, var(--color-border) 60%, var(--color-foreground));
}

.place-map :deep(.place-pin) {
  display: inline-block;
  max-width: 96px;
  padding: 2px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-card) 92%, transparent);
  border: 1px solid var(--color-border);
  box-shadow: 0 4px 12px rgb(15 23 42 / 12%);
  font-size: 11px;
  line-height: 1.5;
  color: var(--color-foreground);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transform: translateY(-4px);
}
</style>
