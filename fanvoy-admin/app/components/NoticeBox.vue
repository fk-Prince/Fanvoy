<script setup lang="ts">
import type { IconName } from '~/utils/icons';

/** One message inside a page or form. `stop` is read out at once by screen readers. */
const { tone = 'calm' } = defineProps<{ tone?: 'calm' | 'good' | 'warn' | 'stop' }>();
const looks: Record<'calm' | 'good' | 'warn' | 'stop', { box: string; mark: string; icon: IconName }> = {
  calm: { box: 'bg-panel', mark: 'text-soft', icon: 'info' },
  good: { box: 'bg-good-soft', mark: 'text-good', icon: 'circle-check' },
  warn: { box: 'bg-warn-soft', mark: 'text-warn', icon: 'triangle-alert' },
  stop: { box: 'bg-stop-soft', mark: 'text-stop', icon: 'octagon-x' },
};
</script>

<template>
  <div :role="tone === 'stop' ? 'alert' : 'status'" class="flex gap-3 rounded-field px-4 py-3" :class="looks[tone].box">
    <AppIcon :name="looks[tone].icon" class="mt-0.5 shrink-0" :class="looks[tone].mark" />
    <div class="min-w-0 flex-1"><slot /></div>
  </div>
</template>
