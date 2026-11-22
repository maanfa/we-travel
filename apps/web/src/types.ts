export type ItemKind = 'place' | 'transport' | 'lodging' | 'activity' | 'note'
export type TransportMode = 'flight' | 'rail' | 'drive' | 'metro' | 'bus' | 'taxi'
export type ActivityCategory = 'food' | 'sight'
export type PlaceKind = 'sight' | 'airport' | 'hotel' | 'station' | 'food'

export interface Place {
  id: string
  name: string
}

export interface City {
  id: string
  name: string
  note?: string
  photo?: string
  /** 在地点模块里是否展开：跟行程一起存，不用本地变量 */
  open?: boolean
  /** 出行配图，最多 10 张（存文件名） */
  photos?: string[]
}

export interface Journey {
  id: string
  title: string
  itemIds: string[]
  notes: string
}

export interface Trip {
  id: string
  title: string
  origins: Place[]
  destinations: Place[]
  returns?: Place[]
  cities?: City[]
  journeys?: Journey[]
  startDate?: string
  endDate?: string
  orders?: LodgingOrder[]
  /** 同一趟航班/车次下，每人一张票的实付价格 */
  fares?: TripFare[]
  /** 备选方案：还没买，先不排进时间轴、也不计入记账 */
  backup?: boolean
  notes?: string
  createdAt: string
  updatedAt: string
  schemaVersion: number
  itemCount?: number
}

export interface TripLeg {
  id: string
  /** 这一段坐哪座城市的地铁（以后可能跨市） */
  cityId?: string
  line: string
  /** 这一段的起点站 / 终点站 */
  from?: string
  to?: string
  /** 到这一段的终点后换乘到哪条线（保存时取下一段的上车站） */
  transfer: string
}

export interface LodgingOrder {
  id: string
  from: string
  to: string
  price: number | null
  bookedBy: string
  confirmation: string
  /** 这一单房费是谁付的钱 */
  payer?: string
}

export interface TripFare {
  id: string
  name: string
  price: number | null
  /** 该乘客的座位号（可选） */
  seat?: string
  /** 这张票是谁付的钱（可选） */
  payer?: string
}

export interface TripItem {
  id: string
  kind: ItemKind
  title: string
  date?: string
  startTime?: string
  endTime?: string
  mode?: TransportMode | ''
  category?: ActivityCategory | ''
  placeKind?: PlaceKind | ''
  cityId?: string
  /** 出行去哪：指向本条行程里的一个地点 */
  placeId?: string
  /** 地点在地图上的经纬度（没标过就是 null） */
  lat?: number | null
  lng?: number | null
  from?: string
  to?: string
  fromTerminal?: string
  toTerminal?: string
  code?: string
  address?: string
  confirmation?: string
  counter?: string
  gate?: string
  seat?: string
  baggage?: string
  boardingTime?: string
  plate?: string
  legs?: TripLeg[]
  entrance?: string
  exit?: string
  endDate?: string
  price?: number | null
  bookedBy?: string
  /** 这条子项的钱是谁付的（机票/住宿按票、按单填时优先用它们的） */
  payer?: string
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface TripDetail {
  trip: Trip
  items: TripItem[]
}

export const TRANSPORT_MODES: Record<TransportMode, string> = {
  flight: '飞机',
  rail: '高铁',
  drive: '自驾',
  metro: '市域轨道',
  bus: '公交',
  taxi: '打车',
}

export const ACTIVITY_CATEGORIES: Record<ActivityCategory, string> = {
  food: '吃饮',
  sight: '游玩',
}

/** 地点类型：景点 / 机场 / 酒店 / 车站 / 餐饮（顺序就是 chip 的顺序） */
export const PLACE_KINDS: Record<PlaceKind, string> = {
  sight: '景点',
  airport: '机场',
  hotel: '酒店',
  station: '车站',
  food: '餐饮',
}

export const ITEM_KINDS: { id: ItemKind; label: string; icon: string; hint: string }[] = [
  { id: 'place', label: '地点', icon: 'map-pin', hint: '机场、车站、城市、街区' },
  { id: 'transport', label: '交通', icon: 'plane', hint: '飞机、高铁、自驾、市轨、公交、打车' },
  { id: 'lodging', label: '住宿', icon: 'bed', hint: '酒店、民宿、朋友家' },
  { id: 'activity', label: '出行', icon: 'compass', hint: '吃饮、游玩' },
  { id: 'note', label: '备忘', icon: 'sticky-note', hint: '不需要时间的提醒' },
]
