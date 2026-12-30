<script setup lang="ts">
import type { Health } from '#shared/types/admin-api';

/** The parts of the server, as a list. Used on Overview and on Health. */
const { health } = defineProps<{ health: Health }>();
const parts = computed(() => healthParts(health));
</script>

<template>
  <ul class="grid grid-cols-1 border-t border-line sm:grid-cols-2 xl:grid-cols-3">
    <li v-for="part in parts" :key="part.name" class="border-b border-line py-4 sm:pr-8">
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 sm:justify-start">
        <h3 class="font-semibold">{{ part.name }}</h3>
        <StatusWord :word="part.word" :icon="part.icon" :tone="part.tone" />
      </div>
      <p v-if="part.hint" class="mt-1 text-small text-soft">{{ part.hint }} <LocalTime v-if="part.at" :at="part.at" as="ago" /></p>
    </li>
  </ul>
</template>
