import { reactive } from 'vue'
import { ACTIVITY_CATEGORIES, ITEM_KINDS, PLACE_KINDS, TRANSPORT_MODES } from './types'
import type { ActivityCategory, ItemKind, PlaceKind, TransportMode } from './types'

/**
 * 「添加子项」弹窗里那几排 chip（子项类型 / 交通方式 / 地点类型 / 出行类别）
 * 记住上次的选择：下次新建时默认还是那一项，省一次点击。
 * 存在 localStorage，跟着这台设备走，不进行程数据。
 */
export interface PickerDefaults {
  kind: ItemKind
  mode: TransportMode
  placeKind: PlaceKind
  category: ActivityCategory
}

const STORAGE_KEY = 'wetravel.picker-defaults'

const FALLBACK: PickerDefaults = {
  kind: 'activity',
  mode: 'flight',
  placeKind: 'sight',
  category: 'sight',
}

function pickFrom<T extends string>(value: unknown, table: Record<string, string>, fallback: T): T {
  return typeof value === 'string' && Object.hasOwn(table, value) ? (value as T) : fallback
}

function readStored(): PickerDefaults {
  const base = { ...FALLBACK }
  if (typeof localStorage === 'undefined') return base
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const kinds: Record<string, string> = Object.fromEntries(
      ITEM_KINDS.map((entry) => [entry.id, entry.label]),
    )
    return {
      kind: pickFrom(parsed.kind, kinds, base.kind),
      mode: pickFrom(parsed.mode, TRANSPORT_MODES, base.mode),
      placeKind: pickFrom(parsed.placeKind, PLACE_KINDS, base.placeKind),
      category: pickFrom(parsed.category, ACTIVITY_CATEGORIES, base.category),
    }
  } catch {
    // 存储被禁用或内容坏了：退回默认值，不影响使用
    return base
  }
}

/** 当前记住的选择（响应式，界面上可以直接读） */
export const pickerDefaults = reactive<PickerDefaults>(readStored())

/** 记下这次的选择，下次新建时用它当默认值 */
export function rememberPicker<K extends keyof PickerDefaults>(key: K, value: PickerDefaults[K]) {
  if (pickerDefaults[key] === value) return
  pickerDefaults[key] = value
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...pickerDefaults }))
  } catch {
    // 隐私模式写不进去就算了，本次会话内仍然是记住的
  }
}
