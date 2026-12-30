<script setup lang="ts">
import type { ConcertItem, List } from '#shared/types/admin-api';

const t = texts.concerts;
// Those that wait for a check are what somebody comes here for, so they are the usual choice.
const kinds = ['waiting', 'upcoming', 'past', 'cancelled', 'all'] as const;
const list = useListAddress({ filter: kinds });
const concerts = useLoad<List<ConcertItem>>(() => `/concerts${list.query}`);
useRealPage(() => concerts.data, (page) => list.to({ page }));
const now = useNow();

const filters = kinds.map((value) => ({ value, label: texts.concertFilters[value] }));
const columns = [
  { name: 'name', label: t.columns.name }, { name: 'state', label: t.columns.state }, { name: 'when', label: t.columns.when }, { name: 'where', label: t.columns.where },
] as const;
/** The artists, when the title does not say them already. */
const others = (concert: ConcertItem) => (concert.artists.length === 1 && concert.artists[0] === concert.name ? '' : concert.artists.join(', '));
</script>

<template>
  <div>
    <PageHeader :title="t.title" :lead="t.lead" />
    <div class="mb-6 space-y-5">
      <SearchField :label="t.search" :value="list.q" @search="(q) => navigateTo(list.to({ q }))" />
      <FilterLinks :label="t.filter" :options="filters" :chosen="list.choice.filter" :to="(filter) => list.to({ filter })" />
    </div>

    <StateBox
      :of="concerts"
      :is-empty="!concerts.data?.items.length"
      :empty="list.q ? texts.list.noMatch : t.empty[list.choice.filter]"
      :empty-hint="list.q ? texts.list.noMatchHint : t.emptyHint[list.choice.filter]"
      :empty-icon="list.q ? 'search' : list.choice.filter === 'waiting' ? 'circle-check' : 'ticket'"
    >
      <template #empty><AppButton v-if="list.choice.filter !== 'all' || list.q" to="/concerts?filter=all" class="mt-4">{{ t.showAll }}</AppButton></template>
      <template v-if="concerts.data">
        <DataTable :caption="t.title" :columns="columns" :rows="concerts.data.items" :row-key="(concert) => concert.id" :to="(concert) => `/concerts/${concert.id}`">
          <template #name="{ row }"><bdi>{{ row.name }}</bdi><span v-if="others(row)" class="mt-0.5 block text-small font-normal text-soft">{{ others(row) }}</span></template>
          <template #state="{ row }">
            <span class="inline-flex flex-wrap gap-1.5 align-middle">
              <StatusWord v-for="look in looksOfConcert(row, now)" :key="look.word" v-bind="look" />
              <StatusWord v-if="row.openReports" :word="texts.reports.total(row.openReports)" icon="flag" tone="new" />
            </span>
          </template>
          <template #when="{ row }"><time :datetime="row.startsAt" class="tabular-nums"><span class="whitespace-nowrap">{{ venueTimeText(row.startsAt, row.timeZone, 'day') }}</span>{{ ' ' }}<span class="whitespace-nowrap text-soft @2xl:block">{{ venueTimeText(row.startsAt, row.timeZone, 'time') }}</span></time></template>
          <template #where="{ row }"><bdi class="wrap-anywhere">{{ row.venue }}</bdi><span class="@2xl:hidden">, </span><span class="text-soft @2xl:block">{{ placeText(row.city, row.country) }}</span></template>
        </DataTable>
        <PagerLinks v-bind="concerts.data" :to="(page) => list.to({ page })" />
      </template>
    </StateBox>
  </div>
</template>
