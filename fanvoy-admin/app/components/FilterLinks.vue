<script setup lang="ts" generic="Value extends string">
import type { RouteLocationRaw } from 'vue-router';

/** One choice out of a few, as links, so that each has an address: <FilterLinks label="Status" :options :chosen="list.choice.status" :to="(status) => list.to({ status })" /> */
defineProps<{ label: string; options: readonly { value: Value; label: string; count?: number }[]; chosen: Value; to: (value: Value) => RouteLocationRaw }>();
</script>

<template>
  <nav :aria-label="label" class="-mx-1 flex flex-wrap gap-1">
    <NuxtLink
      v-for="option in options"
      :key="option.value"
      :to="to(option.value)"
      :aria-current="option.value === chosen ? 'true' : undefined"
      class="inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 transition-colors duration-150"
      :class="option.value === chosen ? 'bg-ink font-semibold text-ground' : 'text-soft hover:bg-panel hover:text-ink'"
    >
      {{ option.label }}<span v-if="option.count !== undefined" class="tabular-nums" :class="option.value === chosen ? '' : 'text-ink'">{{ texts.number(option.count) }}</span>
    </NuxtLink>
  </nav>
</template>
