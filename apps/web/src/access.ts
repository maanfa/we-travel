import { ref } from 'vue'

/** 由 /api/health 判定：局域网来的页面是只读的，编辑入口要收起来。 */
export const readOnly = ref(false)

export async function initAccess() {
  try {
    const response = await fetch('/api/health')
    if (!response.ok) return
    const data = (await response.json()) as { readOnly?: boolean }
    readOnly.value = Boolean(data.readOnly)
  } catch {
    // 网络断了就保持默认的“可编辑”，写操作会自己报错
  }
}
