<script setup lang="ts">
import type { List, PersonItem, PersonStatus } from '#shared/types/admin-api';

const t = texts.people;
const statuses = ['all', 'active', 'suspended', 'unfinished'] as const;
const list = useListAddress({ status: statuses });
const people = useLoad<List<PersonItem>>(() => `/people${list.query}`);
useRealPage(() => people.data, (page) => list.to({ page }));

const filters = statuses.map((value) => ({ value, label: value === 'all' ? t.all : texts.status.person[value as PersonStatus] }));
const columns = [
  { name: 'name', label: t.columns.name }, { name: 'status', label: t.columns.status }, { name: 'place', label: t.columns.place },
  { name: 'seen', label: t.columns.seen }, { name: 'joined', label: t.columns.joined },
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
      :of="people"
      :is-empty="!people.data?.items.length"
      :empty="list.q ? texts.list.noMatch : t.empty[list.choice.status]"
      :empty-hint="list.q ? t.noMatchHint : t.emptyHint[list.choice.status]"
      :empty-icon="list.q ? 'search' : 'users'"
    >
      <template #empty><AppButton v-if="isNarrowed" to="/people" class="mt-4">{{ t.showAll }}</AppButton></template>
      <template v-if="people.data">
        <DataTable :caption="t.title" :columns="columns" :rows="people.data.items" :row-key="(person) => person.id" :to="(person) => `/people/${person.id}`">
          <template #name="{ row }"><bdi v-if="row.name">{{ row.name }}</bdi><span v-else class="font-normal text-soft">{{ t.noName }}</span></template>
          <template #status="{ row }">
            <span class="inline-flex flex-wrap gap-1.5 align-middle">
              <StatusWord v-bind="lookOf.person(row.status)" />
              <StatusWord v-if="row.openReports" :word="texts.reports.total(row.openReports)" icon="flag" tone="new" />
            </span>
          </template>
          <template #place="{ row }"><template v-if="row.country || row.city">{{ placeText(row.city, row.country) }}</template><span v-else class="text-soft">{{ row.status === 'unfinished' ? t.notYet : t.notShown }}</span></template>
          <template #seen="{ row }"><LocalTime v-if="row.lastActiveAt" :at="row.lastActiveAt" as="ago" class="whitespace-nowrap" /><span v-else class="whitespace-nowrap text-soft">{{ t.loggedOut }}</span></template>
          <template #joined="{ row }"><LocalTime :at="row.joinedAt" as="day" class="whitespace-nowrap" /></template>
        </DataTable>
        <PagerLinks v-bind="people.data" :to="(page) => list.to({ page })" />
      </template>
    </StateBox>
  </div>
</template>
