/** 地级市索引：把「城市名」换回省 + 市 adcode，用来自动画地图定位。 */
export interface CityIndexEntry {
  name: string
  adcode: number
  province: string
  provinceAdcode: number
}

export interface Located {
  province: string
  provinceAdcode: number
  cityAdcode: number
  /** 城市中心 [lng, lat] */
  center?: [number, number]
}

let cache: CityIndexEntry[] | null = null
let loading: Promise<CityIndexEntry[]> | null = null

const base = import.meta.env.BASE_URL || '/'

async function load(): Promise<CityIndexEntry[]> {
  if (cache) return cache
  if (!loading) {
    loading = fetch(`${base}geo/cities.json`)
      .then((res) => (res.ok ? (res.json() as Promise<CityIndexEntry[]>) : []))
      .then((list) => {
        cache = list
        return list
      })
      .catch(() => [])
  }
  return loading
}

/** 城市名去后缀，用来做宽松匹配 */
function bare(name: string): string {
  return name
    .replace(/\s+/g, '')
    .replace(/(土家族|苗族|藏族|彝族|傣族|白族|哈尼族|壮族|蒙古族|朝鲜族|哈萨克|柯尔克孜|回族|维吾尔|布依族|侗族|景颇族|傈僳族|拉祜族|佤族|纳西族|羌族|满族)(自治州)?/g, '')
    .replace(/(自治州|地区|盟|市|县)$/g, '')
}

/** 直辖市、特别行政区：省级就是目的地，没有地级市这一层 */
const DIRECT: Record<string, { province: string; adcode: number; center: [number, number] }> = {
  北京: { province: '北京市', adcode: 110000, center: [116.4074, 39.9042] },
  天津: { province: '天津市', adcode: 120000, center: [117.201, 39.0842] },
  上海: { province: '上海市', adcode: 310000, center: [121.4737, 31.2304] },
  重庆: { province: '重庆市', adcode: 500000, center: [106.5516, 29.563] },
  香港: { province: '香港特别行政区', adcode: 810000, center: [114.1734, 22.32] },
  澳门: { province: '澳门特别行政区', adcode: 820000, center: [113.549, 22.1987] },
}

/** 按城市名找它在哪个省、哪个地级市；找不到返回 null */
export async function locateCity(name: string): Promise<Located | null> {
  const key = bare(name)
  if (!key) return null

  const direct = DIRECT[key]
  if (direct) return { province: direct.province, provinceAdcode: direct.adcode, cityAdcode: 0, center: direct.center }

  const list = await load()
  const exact = list.find((item) => item.name === name)
  const loose = exact ?? list.find((item) => bare(item.name) === key)
  if (!loose) return null
  return { province: loose.province, provinceAdcode: loose.provinceAdcode, cityAdcode: loose.adcode, center: loose.center }
}
