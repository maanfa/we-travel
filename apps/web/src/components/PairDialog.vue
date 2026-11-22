<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import qrcode from 'qrcode-generator'
import { Check, Copy, RefreshCw } from 'lucide-vue-next'
import { api } from '../api'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface HostOption {
  host: string
  url: string
}

const emit = defineEmits<{ close: [] }>()

const pair = ref<{ hosts: HostOption[] } | null>(null)
const index = ref(0)
const error = ref('')
const copied = ref(false)
const rotating = ref(false)

const QUIET = 2

const port = computed(() => {
  const url = current.value?.url ?? ''
  const match = url.match(/:(\d+)\//)
  return match?.[1] ?? '7788'
})

const firewallCmd = computed(
  () =>
    `netsh advfirewall firewall add rule name="wetravel ${port.value}" dir=in action=allow protocol=TCP localport=${port.value}`,
)

const copiedCmd = ref(false)

async function copyCmd() {
  try {
    await navigator.clipboard.writeText(firewallCmd.value)
    copiedCmd.value = true
    window.setTimeout(() => (copiedCmd.value = false), 1600)
  } catch {
    copiedCmd.value = false
  }
}

const current = computed<HostOption | null>(() => {
  const hosts = pair.value?.hosts ?? []
  return hosts[index.value] ?? hosts[0] ?? null
})

const codes = computed(() => {
  if (!current.value) return null
  const qr = qrcode(0, 'M')
  qr.addData(current.value.url)
  qr.make()
  const count = qr.getModuleCount()
  const parts: string[] = []
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) parts.push(`M${col + QUIET} ${row + QUIET}h1v1h-1z`)
    }
  }
  return { path: parts.join(''), size: count + QUIET * 2 }
})

async function load() {
  try {
    pair.value = await api.getPair()
    index.value = 0
    error.value = ''
  } catch (err) {
    error.value = err instanceof Error ? err.message : '拿不到配对信息'
  }
}

async function rotate() {
  rotating.value = true
  try {
    pair.value = await api.rotatePair()
    index.value = 0
    error.value = ''
  } catch (err) {
    error.value = err instanceof Error ? err.message : '换不了，再试一次'
  } finally {
    rotating.value = false
  }
}

function nextHost() {
  const total = pair.value?.hosts.length ?? 0
  if (total > 1) index.value = (index.value + 1) % total
}

async function copy() {
  if (!current.value) return
  try {
    await navigator.clipboard.writeText(current.value.url)
    copied.value = true
    setTimeout(() => (copied.value = false), 1600)
  } catch {
    error.value = '复制失败，长按上面的地址手动选择吧'
  }
}

onMounted(load)
</script>

<template>
  <Dialog :open="true" @update:open="(open: boolean) => !open && emit('close')">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>手机上查看</DialogTitle>
        <DialogDescription>
          手机和电脑连同一个 Wi-Fi，用相机扫一下。扫开是只读视图，编辑还是回电脑上做。
        </DialogDescription>
      </DialogHeader>

      <div class="flex flex-col items-center gap-4 py-1">
        <div v-if="codes" class="rounded-xl border border-border bg-card p-3 shadow-soft">
          <svg
            :viewBox="`0 0 ${codes.size} ${codes.size}`"
            class="size-[196px]"
            role="img"
            aria-label="手机配对二维码"
          >
            <path :d="codes.path" fill="currentColor" class="text-foreground" />
          </svg>
        </div>
        <div
          v-else
          class="grid size-[196px] place-items-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground"
        >
          {{ error || '正在生成…' }}
        </div>

        <p
          v-if="current"
          class="select-all break-all rounded-md bg-secondary px-3 py-2 text-center text-[12.5px] text-muted-foreground"
        >
          {{ current.url }}
        </p>

        <button
          v-if="(pair?.hosts.length ?? 0) > 1"
          class="text-xs text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground"
          @click="nextHost"
        >
          扫不开？换一个地址（{{ index + 1 }}/{{ pair?.hosts.length }}）
        </button>

        <div class="space-y-2 rounded-lg border border-border bg-secondary/40 p-3">
          <p class="text-xs leading-relaxed text-muted-foreground">
            扫开了但打不开，多半是 Windows 防火墙拦了入站 {{ port }} 端口。在电脑上用<strong
              class="text-foreground"
              >管理员</strong
            >身份运行一次：
          </p>
          <div class="flex items-start gap-2">
            <code
              class="min-w-0 flex-1 break-all rounded bg-background px-2 py-1.5 font-mono text-[11.5px] leading-5 text-ink-2"
              >{{ firewallCmd }}</code
            >
            <Button
              variant="outline"
              size="icon-sm"
              :aria-label="copiedCmd ? '已复制' : '复制命令'"
              @click="copyCmd"
            >
              <Check v-if="copiedCmd" class="size-3.5" />
              <Copy v-else class="size-3.5" />
            </Button>
          </div>
          <p class="text-[11.5px] leading-relaxed text-muted-foreground">
            另一种做法：把当前网络从「公用」改成「专用」（设置 → 网络和 Internet → 以太网 →
            网络配置文件）。
          </p>
        </div>
      </div>

      <DialogFooter class="gap-2 sm:justify-between">
        <Button variant="ghost" :disabled="rotating || !pair" @click="rotate">
          <RefreshCw class="size-4" :class="rotating && 'animate-spin'" />
          换一个
        </Button>
        <div class="flex items-center gap-2">
          <Button variant="outline" :disabled="!current" @click="copy">
            <component :is="copied ? Check : Copy" class="size-4" />
            {{ copied ? '已复制' : '复制地址' }}
          </Button>
          <Button @click="emit('close')">完成</Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
