<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { Map as MlMap, Marker, setWorkerUrl } from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)

interface AreaFeature {
  type: 'Feature'
  properties: {
    adcode: number
    name: string
    center?: [number, number]
    centroid?: [number, number]
  }
  geometry: { type: string; coordinates: unknown }
}

const props = withDefaults(
  defineProps<{
    /** 直接落在某个省（adcode）上，跳过全国视图 */
    provinceAdcode?: number
    /** 再往下定位到某个地级市（adcode），并高亮它 */
    cityAdcode?: number
  }>(),
  { provinceAdcode: 0, cityAdcode: 0 },
)

const emit = defineEmits<{
  close: []
  select: [{ province: string; city: string; provinceAdcode: number; cityAdcode: number }]
}>()

const MUNICIPALITIES: Record<number, string> = {
  110000: '北京市',
  120000: '天津市',
  310000: '上海市',
  500000: '重庆市',
  810000: '香港特别行政区',
  820000: '澳门特别行政区',
}

function themed() {
  const dark = document.documentElement.classList.contains('dark')
  return dark
    ? { bg: '#11161c', fill: '#7dd3fc', line: '#334155', sel: 0.34, hover: 0.2, base: 0.1 }
    : { bg: '#ffffff', fill: '#3b82f6', line: '#cbd5e1', sel: 0.42, hover: 0.22, base: 0.07 }
}

const BLUE = '#1d4ed8'

const container = ref<HTMLDivElement | null>(null)
const map = shallowRef<MlMap | null>(null)
const provinces = shallowRef<AreaFeature[]>([])
const cities = shallowRef<AreaFeature[]>([])
const level = ref<'province' | 'city'>('province')
const current = ref<AreaFeature | null>(null)
const hovered = ref<number | null>(null)
const loading = ref(true)
const failed = ref('')
const markers: Marker[] = []
let observer: MutationObserver | null = null

const base = import.meta.env.BASE_URL || '/'

const breadcrumb = computed(() => {
  if (level.value === 'city' && current.value) return current.value.properties.name
  return '全国'
})

const hint = computed(() =>
  level.value === 'province' ? '点一个省；直辖市、特别行政区点一下就到手' : '点一个地级市确认',
)

async function loadGeo(url: string): Promise<AreaFeature[]> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  const json = await res.json()
  return (json.features as AreaFeature[]).filter((f) => f.properties?.name)
}

function bboxOf(features: AreaFeature[]): [number, number, number, number] {
  let minX = 180,
    minY = 90,
    maxX = -180,
    maxY = -90
  const walk = (c: unknown): void => {
    if (typeof (c as number[])[0] === 'number') {
      const [x, y] = c as [number, number]
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      return
    }
    for (const child of c as unknown[]) walk(child)
  }
  for (const f of features) walk(f.geometry.coordinates)
  return [minX, minY, maxX, maxY]
}

function clearMarkers() {
  while (markers.length) markers.pop()!.remove()
}

function addMarkers(features: AreaFeature[], kind: 'province' | 'city') {
  clearMarkers()
  const instance = map.value
  if (!instance) return
  for (const feature of features) {
    if (kind === 'province' && feature.properties.adcode === 100000) continue
    const point = feature.properties.center || feature.properties.centroid
    if (!point) continue
    const el = document.createElement('span')
    el.className = kind === 'city' ? 'area-label area-label--city' : 'area-label'
    const raw = feature.properties.name
      .replace(
        /(土家族|苗族|藏族|彝族|傣族|白族|哈尼族|壮族|蒙古族|朝鲜族|哈萨克|柯尔克孜|回族|维吾尔|布依族|侗族|景颇族|傈僳族|拉祜族|佤族|纳西族|羌族|满族)(自治州|自治县)?/g,
        '',
      )
      .replace(/(自治州|自治区|特别行政区|地区|省|市|盟)$/g, '')
    el.textContent = raw.length > 5 ? `${raw.slice(0, 3)}…` : raw
    const marker = new Marker({ element: el, anchor: 'center' }).setLngLat(point).addTo(instance)
    markers.push(marker)
  }
}

function paint() {
  const instance = map.value
  if (!instance) return
  const data =
    level.value === 'province'
      ? { type: 'FeatureCollection' as const, features: provinces.value }
      : { type: 'FeatureCollection' as const, features: cities.value }
  const source = instance.getSource('areas') as GeoJSONSource | undefined
  if (source) {
    source.setData(data as never)
  } else {
    instance.addSource('areas', {
      type: 'geojson',
      data: data as never,
      promoteId: 'adcode',
    })
    instance.addLayer({
      id: 'areas-fill',
      type: 'fill',
      source: 'areas',
      paint: {
        'fill-color': themed().fill,
        'fill-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          themed().sel,
          ['boolean', ['feature-state', 'hover'], false],
          themed().hover,
          themed().base,
        ],
      },
    })
    instance.addLayer({
      id: 'areas-line',
      type: 'line',
      source: 'areas',
      paint: { 'line-color': themed().line, 'line-width': 0.9 },
    })
    bindInteraction()
  }
  const bounds = bboxOf(data.features as AreaFeature[])
  if (Number.isFinite(bounds[0])) {
    instance.fitBounds(
      [
        [bounds[0], bounds[1]],
        [bounds[2], bounds[3]],
      ],
      { padding: { top: 26, bottom: 26, left: 14, right: 14 }, duration: 500 },
    )
  }
  addMarkers(data.features as AreaFeature[], level.value)
}

function bindInteraction() {
  const instance = map.value
  if (!instance) return
  instance.on('mousemove', 'areas-fill', (event) => {
    const feature = event.features?.[0]
    if (!feature) return
    instance.getCanvas().style.cursor = 'pointer'
    if (hovered.value !== null) {
      instance.setFeatureState({ source: 'areas', id: hovered.value }, { hover: false })
    }
    hovered.value = Number(feature.id ?? feature.properties?.adcode)
    instance.setFeatureState({ source: 'areas', id: hovered.value }, { hover: true })
  })
  instance.on('mouseleave', 'areas-fill', () => {
    const canvas = instance.getCanvas()
    canvas.style.cursor = ''
    if (hovered.value !== null) {
      instance.setFeatureState({ source: 'areas', id: hovered.value }, { hover: false })
      hovered.value = null
    }
  })
  instance.on('click', 'areas-fill', (event) => {
    const feature = event.features?.[0]
    if (!feature) return
    const picked = (level.value === 'province' ? provinces.value : cities.value).find(
      (item) => item.properties.adcode === Number(feature.properties?.adcode),
    )
    if (!picked) return
    if (level.value === 'province') {
      const name = picked.properties.name
      const direct = MUNICIPALITIES[picked.properties.adcode]
      if (direct) {
        emit('select', {
          province: name,
          city: name,
          provinceAdcode: picked.properties.adcode,
          cityAdcode: picked.properties.adcode,
        })
        return
      }
      void enterProvince(picked)
      return
    }
    emit('select', {
      province: current.value?.properties.name ?? '',
      city: picked.properties.name,
      provinceAdcode: current.value?.properties.adcode ?? 0,
      cityAdcode: picked.properties.adcode,
    })
  })
}

function expandBox(
  bounds: [number, number, number, number],
  factor: number,
  clampBox?: [number, number, number, number] | null,
): [number, number, number, number] {
  const [w, s, e, n] = bounds
  const cx = (w + e) / 2
  const cy = (s + n) / 2
  const halfW = ((e - w) / 2) * factor
  const halfH = ((n - s) / 2) * factor
  let west = cx - halfW
  let east = cx + halfW
  let south = cy - halfH
  let north = cy + halfH
  if (clampBox && Number.isFinite(clampBox[0])) {
    west = Math.max(west, clampBox[0])
    south = Math.max(south, clampBox[1])
    east = Math.min(east, clampBox[2])
    north = Math.min(north, clampBox[3])
  }
  return [west, south, east, north]
}

async function focusCity(adcode: number) {
  const instance = map.value
  if (!instance) return
  const feature = cities.value.find((item) => item.properties.adcode === adcode)
  if (!feature) return
  instance.setFeatureState({ source: 'areas', id: adcode }, { selected: true })
  const bounds = bboxOf([feature])
  if (!Number.isFinite(bounds[0])) return
  // 让这座城市大约占视口的 1/3：bbox 以中心放大 3 倍，但不越过省界
  const provinceBox = current.value ? bboxOf([current.value]) : null
  const box = expandBox(bounds, 3, provinceBox)
  instance.fitBounds(
    [
      [box[0], box[1]],
      [box[2], box[3]],
    ],
    { padding: { top: 16, bottom: 16, left: 12, right: 12 }, duration: 600 },
  )
}

const MUNICIPAL = new Set([110000, 120000, 310000, 500000, 810000, 820000])

function focusProvince(adcode: number) {
  const instance = map.value
  if (!instance) return
  const feature = provinces.value.find((item) => item.properties.adcode === adcode)
  if (!feature) return
  instance.setFeatureState({ source: 'areas', id: adcode }, { selected: true })
  const bounds = bboxOf([feature])
  if (!Number.isFinite(bounds[0])) return
  // 直辖市的「省」就是城市本身，同样只占视口 1/3，免得一进来就顶满
  const box = MUNICIPAL.has(adcode) ? expandBox(bounds, 3, null) : bounds
  instance.fitBounds(
    [
      [box[0], box[1]],
      [box[2], box[3]],
    ],
    { padding: { top: 24, bottom: 24, left: 20, right: 20 }, duration: 600, maxZoom: 8.2 },
  )
}

async function enterProvince(province: AreaFeature) {
  loading.value = true
  failed.value = ''
  try {
    const list = await loadGeo(`${base}geo/city-${province.properties.adcode}.json`)
    cities.value = list
    current.value = province
    level.value = 'city'
    if (map.value) {
      const source = map.value.getSource('areas') as GeoJSONSource | undefined
      source?.setData({ type: 'FeatureCollection', features: list } as never)
      const bounds = bboxOf(list)
      if (Number.isFinite(bounds[0])) {
        map.value.fitBounds(
          [
            [bounds[0], bounds[1]],
            [bounds[2], bounds[3]],
          ],
          { padding: { top: 26, bottom: 26, left: 14, right: 14 }, duration: 500 },
        )
      }
      addMarkers(list, 'city')
    }
    if (props.cityAdcode) void focusCity(props.cityAdcode)
  } catch (error) {
    failed.value = `这一级的边界没拿到（${(error as Error).message}）`
  } finally {
    loading.value = false
  }
}

function back() {
  level.value = 'province'
  current.value = null
  cities.value = []
  paint()
}

onMounted(async () => {
  if (!container.value) return
  map.value = new MlMap({
    container: container.value,
    style: {
      version: 8,
      sources: {},
      layers: [
        {
          id: 'area-bg',
          type: 'background',
          paint: { 'background-color': themed().bg },
        },
      ],
    },
    center: [104, 35],
    zoom: 3,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
  })
  map.value.touchZoomRotate.disableRotation()
  observer = new MutationObserver(() => {
    const instance2 = map.value
    if (!instance2) return
    const t = themed()
    instance2.setPaintProperty('area-bg', 'background-color', t.bg)
    instance2.setPaintProperty('areas-fill', 'fill-color', t.fill)
    instance2.setPaintProperty('areas-line', 'line-color', t.line)
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  try {
    provinces.value = await loadGeo(`${base}geo/provinces.json`)
    if (props.provinceAdcode) {
      const target = provinces.value.find((item) => item.properties.adcode === props.provinceAdcode)
      if (target && MUNICIPAL.has(props.provinceAdcode)) {
        paint()
        focusProvince(props.provinceAdcode)
        loading.value = false
        return
      }
      if (target) {
        paint()
        void enterProvince(target)
        loading.value = false
        return
      }
    }
    paint()
  } catch (error) {
    failed.value = `地图数据没加载出来（${(error as Error).message}）`
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  clearMarkers()
  observer?.disconnect()
  observer = null
  map.value?.remove()
  map.value = null
})
</script>

<template>
  <div class="area-picker">
    <div ref="container" class="area-canvas" />

    <div class="area-top">
      <button v-if="level === 'city'" class="area-back" type="button" @click="back">‹ 全国</button>
      <p class="area-path">{{ breadcrumb }}</p>
      <p class="area-hint">{{ hint }}</p>
      <button class="area-close" type="button" aria-label="关闭地图选点" @click="emit('close')">
        ×
      </button>
    </div>

    <p v-if="loading" class="area-loading">正在加载边界…</p>
    <p v-else-if="failed" class="area-loading">{{ failed }}</p>
  </div>
</template>

<style scoped>
.area-picker {
  position: relative;
  width: 100%;
  height: min(62vh, 520px);
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-background);
}

.area-canvas {
  position: absolute;
  inset: 0;
}

.area-top {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: none;
}

.area-top > * {
  pointer-events: auto;
}

.area-path {
  font-size: 13px;
  white-space: nowrap;
  font-weight: 600;
  color: var(--color-foreground);
  background: var(--area-surf);
  border-radius: 999px;
  padding: 3px 10px;
}

.area-hint {
  font-size: 12px;
  white-space: nowrap;
  color: var(--color-muted-foreground);
  background: var(--area-surf);
  border-radius: 999px;
  padding: 3px 10px;
}

.area-back,
.area-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--area-surf-strong);
  font-size: 12.5px;
  color: var(--color-foreground);
  cursor: pointer;
}

.area-close {
  margin-left: auto;
  width: 26px;
  padding: 0;
  font-size: 16px;
  line-height: 1;
}

.area-loading {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  font-size: 12.5px;
  color: var(--color-muted-foreground);
  background: var(--area-surf);
  border-radius: 999px;
  padding: 4px 12px;
}

@media (max-width: 560px) {
  .area-hint {
    display: none;
  }

  .area-top {
    gap: 8px;
  }
}

:deep(.maplibregl-canvas) {
  outline: none;
}

:deep(.area-label) {
  font-size: 11px;
  color: var(--area-label);
  white-space: nowrap;
  text-shadow: 0 0 2px var(--area-label-halo);
  pointer-events: none;
}

:deep(.area-label--city) {
  font-size: 11.5px;
  color: var(--area-label-strong);
}
</style>
