<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router';

/** Under a list: <PagerLinks v-bind="people.data" :to="(page) => list.to({ page })" /> */
defineProps<{ page: number; pages: number; total: number; to: (page: number) => RouteLocationRaw }>();
defineOptions({ inheritAttrs: false });
const link = 'inline-flex min-h-11 items-center gap-1.5 rounded-field border border-outline px-3.5 font-semibold hover:bg-panel';
</script>

<template>
  <nav :aria-label="texts.list.pages" class="mt-6 flex flex-wrap items-center justify-between gap-4 text-soft">
    <p class="tabular-nums"><template v-if="pages > 1">{{ texts.list.where(page, pages) }} · </template>{{ texts.list.total(total) }}</p>
    <div v-if="pages > 1" class="flex gap-2 text-ink">
      <NuxtLink v-if="page > 1" :to="to(page - 1)" rel="prev" :class="link"><AppIcon name="chevron-left" />{{ texts.list.earlier }}</NuxtLink>
      <NuxtLink v-if="page < pages" :to="to(page + 1)" rel="next" :class="link">{{ texts.list.later }}<AppIcon name="chevron-right" /></NuxtLink>
    </div>
  </nav>
</template>
