<script setup lang="ts">
import type { GroupItem, GroupStatus, List } from '#shared/types/admin-api';

const t = texts.groups;
const statuses = ['all', 'forming', 'open', 'full', 'closed'] as const;
const list = useListAddress({ status: statuses });
const groups = useLoad<List<GroupItem>>(() => `/groups${list.query}`);
useRealPage(() => groups.data, (page) => list.to({ page }));

const filters = statuses.map((value) => ({ value, label: value === 'all' ? t.all : texts.status.group[value as GroupStatus] }));
const columns = [
  { name: 'name', label: t.columns.name }, { name: 'status', label: t.columns.status }, { name: 'concert', label: t.columns.concert },
  { name: 'members', label: t.columns.members }, { name: 'created', label: t.columns.created },
] as const;
const isNarrowed = computed(() => list.q !== '' || list.choice.status !== 'all');
</script>

<template>
  <div>
    <PageHeader :title="t.title" :lead="t.lead" />
    <div class="mb-6 space-y-5">
      <SearchField :label="t.search" :value="list.q" @search="(q) => navigateTo(list.to({ q }))" />
      <FilterLinks :label="t.filter" :options="filters" :chosen="list.choice.status" :to="(status) => list.to({ status })" />
    </div>

    <StateBox
      :of="groups"
      :is-empty="!groups.data?.items.length"
      :empty="list.q ? texts.list.noMatch : t.empty[list.choice.status]"
      :empty-hint="list.q ? texts.list.noMatchHint : t.emptyHint"
      :empty-icon="list.q ? 'search' : 'users-round'"
    >
      <template #empty><AppButton v-if="isNarrowed" to="/groups" class="mt-4">{{ t.showAll }}</AppButton></template>
      <template v-if="groups.data">
        <DataTable :caption="t.title" :columns="columns" :rows="groups.data.items" :row-key="(group) => group.id" :to="(group) => `/groups/${group.id}`">
          <template #name="{ row }"><bdi>{{ row.name }}</bdi></template>
          <template #status="{ row }">
            <span class="inline-flex flex-wrap gap-1.5 align-middle">
              <StatusWord v-bind="lookOf.group(row.status)" />
              <StatusWord v-if="row.openReports" :word="texts.reports.total(row.openReports)" icon="flag" tone="new" />
            </span>
          </template>
          <template #concert="{ row }"><bdi class="wrap-anywhere">{{ row.concert.name }}</bdi>, <span class="whitespace-nowrap text-soft"><time :datetime="row.concert.startsAt">{{ venueTimeText(row.concert.startsAt, row.concert.timeZone, 'day') }}</time></span></template>
          <template #members="{ row }"><span class="tabular-nums">{{ t.members(row.members, row.maximumMembers) }}</span></template>
          <template #created="{ row }"><LocalTime :at="row.createdAt" as="day" class="whitespace-nowrap" /></template>
        </DataTable>
        <PagerLinks v-bind="groups.data" :to="(page) => list.to({ page })" />
      </template>
    </StateBox>
  </div>
</template>
