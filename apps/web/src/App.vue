<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './components/AppIcon.vue'
import { Button } from './components/ui/button'
import { captureToken } from './api'
import { initAccess } from './access'
import Home from './views/Home.vue'
import Trip from './views/Trip.vue'

captureToken()

interface Route {
  view: 'home' | 'trip'
  id: string
}

function readRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [view, id] = raw.split('/')
  return view === 'trip' && id ? { view: 'trip', id } : { view: 'home', id: '' }
}

const route = ref<Route>(readRoute())
const sync = () => {
  route.value = readRoute()
}

const stored = localStorage.getItem('wetravel-theme')
const theme = ref<'light' | 'dark'>(
  stored === 'dark' || stored === 'light'
    ? stored
    : window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light',
)

watch(
  theme,
  (value) => {
    const root = document.documentElement
    root.classList.toggle('dark', value === 'dark')
    root.style.colorScheme = value
    localStorage.setItem('wetravel-theme', value)
  },
  { immediate: true },
)

onMounted(() => {
  initAccess()
  window.addEventListener('hashchange', sync)
})
onBeforeUnmount(() => window.removeEventListener('hashchange', sync))
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-background">
    <header
      class="z-20 shrink-0 border-b border-border bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70"
    >
      <div class="flex h-14 w-full items-center justify-between px-5 md:px-6">
        <a
          class="inline-flex items-baseline gap-[3px] text-[13.5px] tracking-[0.26em] text-foreground uppercase no-underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
          href="#/"
          aria-label="回到行程列表"
        >
          <span>we</span><span class="tracking-normal text-primary">·</span><span>travel</span>
        </a>
        <Button
          variant="ghost"
          size="icon"
          :aria-label="theme === 'dark' ? '切换到浅色' : '切换到深色'"
          @click="theme = theme === 'dark' ? 'light' : 'dark'"
        >
          <AppIcon :name="theme === 'dark' ? 'sun' : 'moon'" :size="18" />
        </Button>
      </div>
    </header>

    <main class="min-h-0 flex-1">
      <Home v-if="route.view === 'home'" />
      <Trip v-else :trip-id="route.id" />
    </main>
  </div>
</template>
