<script setup lang="ts">
/**
 * A time from the server, in this browser's own zone. The exact time is there on hover and for screen readers.
 * `moment`: 28 Dec, 10:12. `ago`: 2 hours ago. `day`: 28 Dec 2026. `time`: 10:12.
 */
const { at, as = 'moment' } = defineProps<{ at: string; as?: 'moment' | 'ago' | 'day' | 'time' }>();
const now = useNow();
const shown = computed(() => (as === 'ago' ? agoText(at, now.value) : as === 'day' ? dayText(at) : as === 'time' ? timeText(at) : momentText(at, new Date(now.value))));
const exact = computed(() => exactText(at));
</script>

<template>
  <time :datetime="at" :title="exact"><span aria-hidden="true">{{ shown }}</span><span class="sr-only">{{ as === 'ago' ? `${shown}, ${exact}` : exact }}</span></time>
</template>
