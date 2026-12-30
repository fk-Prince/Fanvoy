<script setup lang="ts">
import type { ReportList, ReportStatus } from '#shared/types/admin-api';

const t = texts.reports, statuses = ['received', 'reviewing', 'closed'] as const;
const list = useListAddress({ status: statuses });
const reports = useLoad<ReportList>(() => `/reports${list.query}`);
useRealPage(() => reports.data, (page) => list.to({ page }));

const filters = computed(() => statuses.map((value) => ({ value, label: texts.status.report[value], count: reports.data?.counts[value] })));
const columns = [{ name: 'name', label: t.columns.name }, { name: 'why', label: t.columns.why }, { name: 'by', label: t.columns.by }, { name: 'newest', label: t.columns.newest }] as const;
const empty = computed(() => t.empty[list.choice.status as ReportStatus]);

// The number in the menu is asked for every minute. When it changes, this list is no longer what it says.
const overview = useOverview();
watch(() => overview.data?.reports.received, (now, before) => { if (before !== undefined && now !== reports.data?.counts.received) void reports.reload(); });
</script>

<template>
  <div>
    <PageHeader :title="t.title" :lead="t.lead" />
    <FilterLinks class="mb-6" :label="t.filter" :options="filters" :chosen="list.choice.status" :to="(status) => list.to({ status })" />
    <StateBox :of="reports" :is-empty="!reports.data?.items.length" :empty="empty.title" :empty-hint="empty.hint" empty-icon="flag">
      <template v-if="reports.data">
        <DataTable :caption="`${t.title}: ${texts.status.report[list.choice.status]}`" :columns="columns" :rows="reports.data.items" :row-key="(r) => r.type + r.id" :to="(r) => `/reports/${r.type}/${r.id}`">
          <template #name="{ row }"><bdi>{{ nameOfReport(row) }}</bdi><span v-if="row.type !== 'message' && row.type !== 'app'" class="block text-small font-normal text-soft">{{ t.types[row.type] }}</span></template>
          <template #why="{ row }">
            {{ row.reasons.map((reason) => t.reasons[reason]).join(' · ') }}
            <span v-if="row.erasedOn" class="block text-small text-soft">{{ t.erased }} <LocalTime :at="row.erasedOn" as="day" /></span>
          </template>
          <!-- Nobody is counted any more who deleted the account. -->
          <template #by="{ row }"><span class="whitespace-nowrap">{{ row.people ? t.by(row.people) : t.total(row.total) }}</span><span v-if="row.people && row.total > row.people" class="block text-small text-soft">{{ t.total(row.total) }}</span></template>
          <template #newest="{ row }"><LocalTime :at="row.newestAt" as="ago" class="whitespace-nowrap" /></template>
        </DataTable>
        <PagerLinks v-bind="reports.data" :to="(page) => list.to({ page })" />
      </template>
    </StateBox>
  </div>
</template>
