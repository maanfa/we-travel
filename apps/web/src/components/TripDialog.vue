<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import PlaceField from './PlaceField.vue'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Textarea } from './ui/textarea'
import { Button } from './ui/button'
import { api } from '../api'
import type { Trip } from '../types'

const props = defineProps<{ trip: Trip | null }>()
const emit = defineEmits<{ close: []; saved: [] }>()

const form = reactive({
  title: props.trip?.title ?? '',
  origins: [...(props.trip?.origins ?? [])],
  destinations: [...(props.trip?.destinations ?? [])],
  returns: [...(props.trip?.returns ?? [])],
  startDate: props.trip?.startDate ?? '',
  endDate: props.trip?.endDate ?? '',
  notes: props.trip?.notes ?? '',
})

const saving = ref(false)
const error = ref('')

const invalidRange = computed(() =>
  Boolean(form.startDate && form.endDate && form.endDate < form.startDate),
)
const canSave = computed(() => form.title.trim().length > 0 && !invalidRange.value && !saving.value)

async function submit() {
  if (!canSave.value) return
  saving.value = true
  error.value = ''
  const payload = {
    title: form.title.trim(),
    origins: form.origins,
    destinations: form.destinations,
    returns: form.returns,
    startDate: form.startDate,
    endDate: form.endDate,
    notes: form.notes.trim(),
  }
  try {
    if (props.trip) await api.updateTrip(props.trip.id, payload)
    else await api.createTrip(payload)
    emit('saved')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存失败'
  } finally {
    saving.value = false
  }
}

function onOpenChange(open: boolean) {
  if (!open) emit('close')
}
/** 所有已经出现过的地名 + 城市名，作为输入建议，避免「深圳」「深圳市」被当成两个地方 */
const suggestions = computed(() => {
  const names = new Set<string>()
  for (const city of props.trip?.cities ?? []) names.add(city.name)
  for (const place of props.trip?.origins ?? []) names.add(place.name)
  for (const place of props.trip?.destinations ?? []) names.add(place.name)
  for (const place of props.trip?.returns ?? []) names.add(place.name)
  return [...names].filter(Boolean)
})
</script>

<template>
  <Dialog :open="true" @update:open="onOpenChange">
    <DialogContent class="sm:max-w-[540px]">
      <form class="grid gap-5" @submit.prevent="submit">
        <DialogHeader>
          <DialogTitle class="text-[19px]">{{ props.trip ? '编辑行程' : '新建行程' }}</DialogTitle>
        </DialogHeader>

        <div class="grid gap-4">
          <div class="grid gap-2">
            <Label for="trip-title">行程名称</Label>
            <Input
              id="trip-title"
              autofocus
              v-model="form.title"
              required
              placeholder="例如：东京 2027 春"
            />
          </div>

          <PlaceField
            id="trip-origins"
            v-model="form.origins"
            label="出发地"
            icon="compass"
            placeholder="输入出发地…"
            :suggestions="suggestions"
          />

          <PlaceField
            id="trip-destinations"
            v-model="form.destinations"
            label="目的地"
            icon="map-pin"
            placeholder="输入目的地…"
            :suggestions="suggestions"
          />

          <div class="grid gap-1.5">
            <PlaceField
              id="trip-returns"
              v-model="form.returns"
              label="终点"
              icon="flag"
              placeholder="各自回家的地方…"
              :suggestions="suggestions"
            />
            <p class="text-[12px] text-muted-foreground">
              一伙人分头回家时，把每个人回的城市都填上；跟目的地一样就不用填。
            </p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div class="grid gap-2">
              <Label for="trip-start">出发</Label>
              <Input id="trip-start" v-model="form.startDate" type="date" class="tabular-nums" />
            </div>
            <div class="grid gap-2">
              <Label for="trip-end">返回</Label>
              <Input
                id="trip-end"
                v-model="form.endDate"
                type="date"
                class="tabular-nums"
                :aria-invalid="invalidRange"
              />
            </div>
          </div>

          <p v-if="invalidRange" class="-mt-1 text-[12.5px] text-destructive">
            返回日期不能早于出发日期。
          </p>

          <div class="grid gap-2">
            <Label for="trip-notes">备注</Label>
            <Textarea
              id="trip-notes"
              v-model="form.notes"
              placeholder="同行人、预算、想去看的东西…"
            />
          </div>
        </div>

        <p v-if="error" class="text-[12.5px] text-destructive" role="alert">{{ error }}</p>

        <DialogFooter>
          <Button variant="ghost" type="button" @click="emit('close')">取消</Button>
          <Button type="submit" :disabled="!canSave">
            <AppIcon v-if="!props.trip" name="circle-plus" :size="17" />
            {{ saving ? '保存中…' : '保存' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
