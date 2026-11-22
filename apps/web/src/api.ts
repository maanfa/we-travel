import type { City, Trip, TripDetail, TripItem } from './types'

const TOKEN_KEY = 'wetravel-token'

/** 扫码进来自带的只读 token：存下来，并把地址栏里的 ?k= 擦掉。 */
export function captureToken() {
  const params = new URLSearchParams(location.search)
  const token = params.get('k')
  if (!token) return
  localStorage.setItem(TOKEN_KEY, token)
  params.delete('k')
  const query = params.toString()
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`)
}

export const readToken = () => localStorage.getItem(TOKEN_KEY) ?? ''

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const token = readToken()
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { 'x-wetravel-token': token } : {}),
      ...init?.headers,
    },
  })

  if (!response.ok) {
    let message = `请求失败 (${response.status})`
    try {
      const data = await response.json()
      if (data?.error) message = data.error
    } catch {
      // 响应不是 JSON，保留默认提示
    }
    throw new Error(message)
  }

  return response.json() as Promise<T>
}

/** 服务端是不是旧进程：改过 core/server 之后必须重启 serve，否则新接口会 404 */
export const serverFeatures = { current: [] as string[], checked: false }

export async function ensureServerFeatures(): Promise<string[]> {
  if (serverFeatures.checked) return serverFeatures.current
  try {
    const health = await request<{ features?: string[] }>('/api/health')
    serverFeatures.current = health.features ?? []
  } catch {
    serverFeatures.current = []
  }
  serverFeatures.checked = true
  return serverFeatures.current
}

function staleServerHint(needed: string) {
  return serverFeatures.current.includes(needed)
    ? ''
    : '服务端还是旧进程，先在电脑上重启 wetravel serve 再传'
}

export const api = {
  listTrips: () => request<{ trips: Trip[] }>('/api/trips').then((r) => r.trips),
  getTrip: (id: string) => request<TripDetail>(`/api/trips/${id}`),

  createTrip: (input: Partial<Trip>) =>
    request<{ trip: Trip }>('/api/trips', {
      method: 'POST',
      body: JSON.stringify(input),
    }).then((r) => r.trip),

  updateTrip: (id: string, input: Partial<Trip>) =>
    request<{ trip: Trip }>(`/api/trips/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }).then((r) => r.trip),

  deleteTrip: (id: string) => request<{ ok: true }>(`/api/trips/${id}`, { method: 'DELETE' }),

  addItem: (id: string, input: Partial<TripItem>) =>
    request<{ item: TripItem }>(`/api/trips/${id}/items`, {
      method: 'POST',
      body: JSON.stringify(input),
    }).then((r) => r.item),

  updateItem: (id: string, itemId: string, input: Partial<TripItem>) =>
    request<{ item: TripItem }>(`/api/trips/${id}/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }).then((r) => r.item),

  removeItem: (id: string, itemId: string) =>
    request<{ ok: true }>(`/api/trips/${id}/items/${itemId}`, { method: 'DELETE' }),

  addCity: (id: string, name: string) =>
    request<{ city: City }>(`/api/trips/${id}/cities`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }).then((r) => r.city),

  updateCity: (
    id: string,
    cityId: string,
    patch: { name?: string; note?: string; open?: boolean },
  ) =>
    request<{ city: City }>(`/api/trips/${id}/cities/${cityId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }).then((r) => r.city),

  uploadCityPhoto: async (id: string, cityId: string, blob: Blob) => {
    const response = await fetch(`/api/trips/${id}/cities/${cityId}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error || `上传失败（${response.status}）`)
    return data.city as City
  },

  uploadItemPhoto: async (id: string, itemId: string, blob: Blob) => {
    const response = await fetch(`/api/trips/${id}/items/${itemId}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      await ensureServerFeatures()
      const hint = staleServerHint('item-photo')
      throw new Error(hint || data.error || `上传失败（${response.status}）`)
    }
    return data.item as TripItem
  },

  addItemPhoto: async (id: string, itemId: string, blob: Blob) => {
    const response = await fetch(`/api/trips/${id}/items/${itemId}/photos`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error || `上传失败（${response.status}）`)
    return data.item as TripItem
  },

  removeItemPhoto: (id: string, itemId: string, name: string) =>
    request<{ item: TripItem }>(
      `/api/trips/${id}/items/${itemId}/photos/${encodeURIComponent(name)}`,
      { method: 'DELETE' },
    ).then((r) => r.item),

  attachmentUrl: (id: string, name: string) =>
    `/api/trips/${id}/attachments/${encodeURIComponent(name)}`,

  removeCity: (id: string, cityId: string) =>
    request<{ ok: true }>(`/api/trips/${id}/cities/${cityId}`, { method: 'DELETE' }),

  exportUrl: (tripId?: string) =>
    tripId ? `/api/export?trip=${encodeURIComponent(tripId)}` : '/api/export',

  importZip: async (file: File) => {
    const response = await fetch('/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: file,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data?.error ?? `导入失败 (${response.status})`)
    return data as { trips: { id: string; title: string; copy: boolean }[]; itemCount: number }
  },

  getPair: () =>
    request<{
      token: string
      url: string
      host: string
      port: number
      hosts: { host: string; url: string }[]
    }>('/api/pair'),

  rotatePair: () =>
    request<{
      token: string
      url: string
      host: string
      port: number
      hosts: { host: string; url: string }[]
    }>('/api/pair/rotate', { method: 'POST' }),
}
