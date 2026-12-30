<script setup lang="ts">
import type { ReportItem } from '#shared/types/admin-api';

/** Reports about one person or in one group, as rows that open the report. */
defineProps<{ reports: readonly ReportItem[]; empty: string }>();
</script>

<template>
  <ShortList v-if="reports.length" v-slot="{ item }" :items="reports">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <NuxtLink :to="`/reports/${item.type}/${item.id}`" class="covers-row min-w-0 font-semibold underline decoration-outline underline-offset-4 wrap-anywhere">{{ nameOfReport(item) }}</NuxtLink>
      <StatusWord v-bind="lookOf.report(item.status)" />
    </div>
    <p class="mt-1">{{ item.reasons.map((reason) => texts.reports.reasons[reason]).join(' · ') }}</p>
    <p class="mt-0.5 text-small text-soft">{{ texts.reports.types[item.type] }} · {{ texts.reports.total(item.total) }} · <LocalTime :at="item.newestAt" as="ago" /></p>
  </ShortList>
  <p v-else class="border-y border-line py-5 text-soft">{{ empty }}</p>
</template>
