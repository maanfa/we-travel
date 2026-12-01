/**
 * 航司品牌色。
 *
 * 只取「主色」一个值，颜色会用在登机牌的航班号胶囊、航线虚弧、票根竖虚线与淡底上，
 * 所以取的都是各家涂装/标志里最有识别度的那一支，纯黑纯白一律排除。
 */
export interface AirlineTheme {
  name: string
  color: string
  /** 可选的圆形 logo（放在 apps/web/public 下），没有就用字母圆章 */
  logo?: string
}

const AIRLINES: Record<string, AirlineTheme> = {
  // 国内
  CA: { name: '中国国航', color: '#c8102e', logo: '/airlines/CA.png' },
  MU: { name: '东方航空', color: '#1b4c8c', logo: '/airlines/MU.png' },
  CZ: { name: '南方航空', color: '#0b63ad', logo: '/airlines/CZ.png' },
  HU: { name: '海南航空', color: '#b8212d', logo: '/airlines/HU.png' },
  '3U': { name: '四川航空', color: '#c8102e', logo: '/airlines/3U.png' },
  ZH: { name: '深圳航空', color: '#c8102e', logo: '/airlines/ZH.png' },
  MF: { name: '厦门航空', color: '#0d5aa7', logo: '/airlines/MF.png' },
  SC: { name: '山东航空', color: '#1b4c8c', logo: '/airlines/SC.png' },
  FM: { name: '上海航空', color: '#0b4a86' },
  GS: { name: '天津航空', color: '#1b6ea8' },
  KN: { name: '中国联航', color: '#0f7a4a' },
  '9C': { name: '春秋航空', color: '#0f8b4c', logo: '/airlines/9C.png' },
  HO: { name: '吉祥航空', color: '#d0021b', logo: '/airlines/HO.png' },
  JD: { name: '首都航空', color: '#b8212d' },
  EU: { name: '成都航空', color: '#0b63ad' },
  GJ: { name: '长龙航空', color: '#0f5c9e' },
  PN: { name: '西部航空', color: '#a4342a' },
  '8L': { name: '祥鹏航空', color: '#0b6a8f' },
  KY: { name: '昆明航空', color: '#0f7a4a' },
  NS: { name: '河北航空', color: '#1b4c8c' },
  AQ: { name: '九元航空', color: '#d0021b' },
  Y8: { name: '金鹏航空', color: '#0b63ad' },
  DZ: { name: '东海航空', color: '#0f8b4c' },
  TV: { name: '西藏航空', color: '#b8212d' },
  QW: { name: '青岛航空', color: '#0b6a8f' },
  RY: { name: '江西航空', color: '#0f5c9e' },

  // 周边与洲际常见
  NH: { name: '全日空', color: '#0b3b8c', logo: '/airlines/NH.png' },
  JL: { name: '日本航空', color: '#b3001b', logo: '/airlines/JL.png' },
  MM: { name: '乐桃航空', color: '#c2185b' },
  KE: { name: '大韩航空', color: '#0a5bd6', logo: '/airlines/KE.png' },
  OZ: { name: '韩亚航空', color: '#a6192e' },
  SQ: { name: '新加坡航空', color: '#0b2a63', logo: '/airlines/SQ.png' },
  CX: { name: '国泰航空', color: '#00645a', logo: '/airlines/CX.png' },
  TG: { name: '泰国国际航空', color: '#5b2d90', logo: '/airlines/TG.png' },
  MH: { name: '马来西亚航空', color: '#0f4c81' },
  BR: { name: '长荣航空', color: '#0f7a3f' },
  CI: { name: '中华航空', color: '#b3001b' },
  VN: { name: '越南航空', color: '#0f6a4a' },
  GA: { name: '印尼鹰航', color: '#0b6a8f' },
  PR: { name: '菲律宾航空', color: '#0b3b8c' },
  UA: { name: '美联航', color: '#0b3b8c', logo: '/airlines/UA.png' },
  AA: { name: '美国航空', color: '#b91c1c' },
  DL: { name: '达美航空', color: '#b3132b', logo: '/airlines/DL.png' },
  AC: { name: '加拿大航空', color: '#b91c1c', logo: '/airlines/AC.png' },
  BA: { name: '英国航空', color: '#0b3b8c', logo: '/airlines/BA.png' },
  VS: { name: '维珍航空', color: '#b3001b' },
  LH: { name: '汉莎航空', color: '#0b2a63', logo: '/airlines/LH.png' },
  AF: { name: '法国航空', color: '#0b2a63', logo: '/airlines/AF.png' },
  KL: { name: '荷兰皇家航空', color: '#0f8bd6' },
  LX: { name: '瑞士国际航空', color: '#b3132b' },
  OS: { name: '奥地利航空', color: '#b3132b' },
  AY: { name: '芬兰航空', color: '#0b3b8c' },
  SK: { name: '北欧航空', color: '#0b3b8c' },
  FI: { name: '冰岛航空', color: '#0f7a8b' },
  TK: { name: '土耳其航空', color: '#b91c1c', logo: '/airlines/TK.png' },
  SU: { name: '俄罗斯航空', color: '#0b3b8c' },
  QR: { name: '卡塔尔航空', color: '#5c0632', logo: '/airlines/QR.png' },
  EK: { name: '阿联酋航空', color: '#b3132b', logo: '/airlines/EK.png' },
  EY: { name: '阿提哈德航空', color: '#b48a3a' },
  QF: { name: '澳洲航空', color: '#b3132b', logo: '/airlines/QF.png' },
  NZ: { name: '新西兰航空', color: '#0f3d3a' },
  AI: { name: '印度航空', color: '#b3132b' },
}

/** 认不出来的航司统一用交通模块的青色 */
const FALLBACK: AirlineTheme = { name: '', color: '#0e7490' }

/** 从航班号里取两位航司代码：MU5335 / mu 5335 / 3U8633 都能取对 */
export function airlineCodeOf(code?: string): string {
  const cleaned = (code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  if (!cleaned) return ''
  const match = cleaned.match(/^[0-9]?[A-Z]{2}/)
  return match ? match[0] : cleaned.slice(0, 2)
}

export function airlineOf(code?: string): AirlineTheme {
  const key = airlineCodeOf(code)
  return AIRLINES[key] ?? FALLBACK
}

export function airlineNameOf(code?: string): string {
  return airlineOf(code).name
}

/**
 * 品牌色上该用白字还是深色字：按相对亮度算对比度，取更清楚的那支。
 */
export function onBrand(color: string): '#ffffff' | '#0b1220' {
  const hex = color.replace('#', '')
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex
  const r = parseInt(full.slice(0, 2), 16) / 255
  const g = parseInt(full.slice(2, 4), 16) / 255
  const b = parseInt(full.slice(4, 6), 16) / 255
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const onWhite = 1.05 / (luminance + 0.05)
  const onDark = (luminance + 0.05) / 0.05
  return onWhite >= onDark ? '#ffffff' : '#0b1220'
}
