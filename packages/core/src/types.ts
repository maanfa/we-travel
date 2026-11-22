/** 数据目录里持久化的实体类型（core 是唯一真源，web 从这里再抄一份给界面用）。 */

export type ItemKind = 'place' | 'transport' | 'lodging' | 'activity' | 'note'

export type TransportMode = 'flight' | 'rail' | 'drive' | 'metro' | 'bus' | 'taxi'

export type ActivityCategory = 'food' | 'sight'

export type PlaceKind = 'sight' | 'airport' | 'hotel' | 'station' | 'food'

/** 飞机的一位乘机人：姓名可选、座位可选、实付金额可选（多张票时用）。 */
export interface TripFare {
  id: string
  name: string
  seat: string
  price: number | null
  /** 这张票是谁付的钱（可以和乘机人不是一个人） */
  payer: string
}

/** 住宿的一笔订单：一个人订了一段日子。 */
export interface LodgingOrder {
  id: string
  from: string
  to: string
  price: number | null
  bookedBy: string
  confirmation: string
  /** 这一单房费是谁付的钱 */
  payer: string
}

/** 市内交通的一段：一条线路 + 上下车站，换乘站由相邻段推导。 */
export interface TripLeg {
  id: string
  cityId: string
  line: string
  from: string
  to: string
  transfer: string
}

export interface Place {
  id: string
  name: string
}

export interface City {
  id: string
  name: string
  note: string
  photo: string
  /** 在地点模块里是否展开：折叠状态跟着行程存，换台设备打开还是原样 */
  open: boolean
}

export interface Journey {
  id: string
  title: string
  itemIds: string[]
  notes: string
}

export interface Trip {
  id: string
  schemaVersion: number
  title: string
  origins: Place[]
  destinations: Place[]
  returns: Place[]
  cities: City[]
  journeys: Journey[]
  startDate: string
  endDate: string
  notes: string
  createdAt: string
  updatedAt: string
  /** 只在 listTrips 里出现，方便首页不用再读 items.json */
  itemCount?: number
  /** 从压缩包导入的副本会记下来源行程 id */
  importedFrom?: string
}

export interface TripItem {
  id: string
  kind: ItemKind
  title: string
  date: string
  startTime: string
  endTime: string
  mode: TransportMode | ''
  category: ActivityCategory | ''
  placeKind: PlaceKind | ''
  cityId: string
  placeId: string
  fares: TripFare[]
  backup: boolean
  lat: number | null
  lng: number | null
  from: string
  to: string
  fromTerminal: string
  toTerminal: string
  code: string
  address: string
  confirmation: string
  counter: string
  gate: string
  seat: string
  baggage: string
  boardingTime: string
  plate: string
  legs: TripLeg[]
  entrance: string
  exit: string
  endDate: string
  orders: LodgingOrder[]
  price: number | null
  photo: string
  photos: string[]
  bookedBy: string
  /** 这条子项的钱是谁付的：机票/住宿按票/按单填，高铁这类单价的直接记条目上 */
  payer: string
  notes: string
  createdAt: string
  updatedAt: string
}

export interface ItemsDoc {
  schemaVersion: number
  items: TripItem[]
}

export interface TripMeta {
  schemaVersion: number
  createdAt: string
  readToken?: string
  pairedAt?: string
}

/** 入参一律当作不可信的外部输入，交给清洗函数处理。 */
export type Input = Record<string, unknown>

export interface ImportedTripSummary {
  id: string
  title: string
  copy: boolean
}

export interface ImportResult {
  trips: ImportedTripSummary[]
  itemCount: number
}

export interface ExportResult {
  filename: string
  buffer: Buffer
  tripCount: number
}

export interface AttachmentResult {
  buffer: Buffer
  type: string
}
