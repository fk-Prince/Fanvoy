<script setup lang="ts">
import type { IconName } from '~/utils/icons';

/** A state in words, with an icon and a tone. The tone alone never says anything. `lookOf` in utils/status.ts gives all three. */
export interface StatusLook { word: string; icon: IconName; tone: 'good' | 'warn' | 'stop' | 'calm' | 'new' }
defineProps<StatusLook>();

const tones = {
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  stop: 'bg-stop-soft text-stop',
  new: 'bg-blush text-ink',
  calm: 'bg-panel text-soft',
};
</script>

<template>
  <span class="inline-flex min-h-6.5 items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-1.5 text-small font-semibold whitespace-nowrap" :class="tones[tone]">
    <AppIcon :name="icon" class="size-4 shrink-0" />{{ word }}
  </span>
</template>
