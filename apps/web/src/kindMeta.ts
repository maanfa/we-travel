import type { Component } from 'vue'
import {
  BedDouble,
  Bus,
  CarFront,
  CarTaxiFront,
  MapPin,
  Plane,
  StickyNote,
  TrainFront,
  TramFront,
  Utensils,
  Camera,
} from 'lucide-vue-next'
import type { ActivityCategory, ItemKind, PlaceKind, TransportMode, TripItem } from './types'

export const MODE_META: Record<TransportMode, { label: string; icon: Component }> = {
  flight: { label: '飞机', icon: Plane },
  rail: { label: '高铁', icon: TrainFront },
  drive: { label: '自驾', icon: CarFront },
  metro: { label: '市域轨道', icon: TramFront },
  bus: { label: '公交', icon: Bus },
  taxi: { label: '打车', icon: CarTaxiFront },
}

export const CATEGORY_META: Record<ActivityCategory, { label: string; icon: Component }> = {
  food: { label: '吃饮', icon: Utensils },
  sight: { label: '游玩', icon: Camera },
}

export const KIND_LABEL: Record<ItemKind, string> = {
  place: '地点',
  transport: '交通',
  lodging: '住宿',
  activity: '出行',
  note: '备忘',
}

/** 地点类型：景点 / 机场 / 酒店 / 车站 / 餐饮 */
export const PLACE_KIND_META: Record<PlaceKind, { label: string; icon: Component }> = {
  sight: { label: '景点', icon: Camera },
  airport: { label: '机场', icon: Plane },
  hotel: { label: '酒店', icon: BedDouble },
  station: { label: '车站', icon: TrainFront },
  food: { label: '餐饮', icon: Utensils },
}

export const PLACE_KIND_LABEL: Record<PlaceKind, string> = {
  sight: '景点',
  airport: '机场',
  hotel: '酒店',
  station: '车站',
  food: '餐饮',
}

/** 旧数据里是 城市 / 其他，读进来并到景点 */
const LEGACY_PLACE_KINDS: Record<string, PlaceKind> = { city: 'sight', other: 'sight' }

export function modeOf(mode?: string | null): TransportMode {
  return mode && mode in MODE_META ? (mode as TransportMode) : 'flight'
}

export function categoryOf(category?: string | null): ActivityCategory {
  return category && category in CATEGORY_META ? (category as ActivityCategory) : 'sight'
}

export function placeKindOf(kind?: string | null): PlaceKind {
  if (!kind) return 'sight'
  if (kind in PLACE_KIND_LABEL) return kind as PlaceKind
  return LEGACY_PLACE_KINDS[kind] ?? 'sight'
}

/** 地点的图标按类型走，机场是飞机、车站是车站、酒店是床 */
export function placeIcon(kind?: string | null): Component {
  return PLACE_KIND_META[placeKindOf(kind)].icon
}

export const KIND_ICON: Record<ItemKind, Component> = {
  place: MapPin,
  transport: Plane,
  lodging: BedDouble,
  activity: Utensils,
  note: StickyNote,
}

export function iconOf(item: TripItem): Component {
  if (item.kind === 'transport') return MODE_META[modeOf(item.mode)].icon
  if (item.kind === 'activity') return CATEGORY_META[categoryOf(item.category)].icon
  if (item.kind === 'lodging') return BedDouble
  if (item.kind === 'note') return StickyNote
  return placeIcon(item.placeKind)
}
