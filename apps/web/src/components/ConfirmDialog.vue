<script setup lang="ts">
import { Button } from './ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'

const props = withDefaults(
  defineProps<{
    title: string
    body?: string
    confirmLabel?: string
    cancelLabel?: string
  }>(),
  { confirmLabel: '确定', cancelLabel: '取消' },
)

const emit = defineEmits<{ close: []; confirm: [] }>()

function onOpenChange(open: boolean) {
  if (!open) emit('close')
}
</script>

<template>
  <Dialog :open="true" @update:open="onOpenChange">
    <DialogContent class="sm:max-w-[420px]">
      <DialogHeader>
        <DialogTitle class="text-[18px]">{{ props.title }}</DialogTitle>
        <DialogDescription v-if="props.body" class="text-[13.5px] leading-relaxed">
          {{ props.body }}
        </DialogDescription>
      </DialogHeader>

      <DialogFooter>
        <Button variant="ghost" type="button" autofocus @click="emit('close')">{{
          props.cancelLabel
        }}</Button>
        <Button variant="destructive" type="button" @click="emit('confirm')">
          {{ props.confirmLabel }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
