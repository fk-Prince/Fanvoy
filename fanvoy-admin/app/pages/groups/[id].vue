<script setup lang="ts">
import type { GroupDetail } from '#shared/types/admin-api';

const t = texts.groups;
const route = useRoute();
const group = useLoad<GroupDetail>(() => `/groups/${String(route.params.id)}`);
const data = computed(() => (group.failure?.code === 'not_found' ? undefined : group.data));

const inside = computed(() => data.value?.members.filter((person) => person.status === 'member') ?? []);
const others = computed(() => data.value?.members.filter((person) => person.status !== 'member') ?? []);
const columnsWith = (part: string) => [{ name: 'name', label: t.memberColumns.name, width: '@2xl:w-2/5' }, { name: 'part', label: part, width: '@2xl:w-2/5' }, { name: 'joined', label: t.memberColumns.joined }] as const;
const parts = computed(() => [
  { title: t.inside, list: inside.value, columns: columnsWith(t.memberColumns.role) },
  ...(others.value.length ? [{ title: t.others, hint: t.othersHint, list: others.value, columns: columnsWith(t.memberColumns.happened) }] : []),
]);
/** The server sends at most this many people. */
const MOST = 100;
</script>

<template>
  <div>
    <PageHeader :title="data?.name ?? t.one" :back="{ to: '/groups', label: t.title }" />

    <DetailBox :of="group" :gone="t.gone" :gone-hint="t.goneHint">
      <div v-if="data" class="grid items-start gap-x-14 gap-y-14 xl:grid-cols-[17rem_minmax(0,1fr)]">
        <section :aria-label="t.about">
          <StatusWord v-bind="lookOf.group(data.status)" />
          <dl class="mt-5 grid gap-x-10 border-t border-line sm:grid-cols-2 xl:grid-cols-1">
            <FactItem :label="t.concert">
              <NuxtLink :to="`/concerts/${data.concert.id}`" class="inline-block py-0.5 font-semibold underline decoration-outline underline-offset-4 hover:decoration-ink"><bdi>{{ data.concert.name }}</bdi></NuxtLink>
              <span class="block text-soft"><time :datetime="data.concert.startsAt">{{ venueTimeText(data.concert.startsAt, data.concert.timeZone, 'day') }}</time></span>
            </FactItem>
            <FactItem :label="t.size">{{ t.members(data.memberCount, data.maximumMembers) }}</FactItem>
            <FactItem :label="t.started"><LocalTime :at="data.createdAt" as="day" /></FactItem>
          </dl>
        </section>

        <div class="min-w-0 space-y-14">
          <PageSection :title="t.reports" :hint="data.reports.length ? t.reportsHint : undefined"><ReportRows :reports="data.reports" :empty="t.reportsNone" /></PageSection>

          <PageSection :title="t.chat">
            <p class="flex max-w-prose gap-3"><AppIcon name="lock" class="mt-0.5 shrink-0 text-soft" /><span>{{ t.chatHint }} <NuxtLink to="/reports" class="underline decoration-outline underline-offset-4 hover:decoration-ink">{{ texts.nav.reports }}</NuxtLink>.</span></p>
            <dl class="mt-5 grid grid-cols-2 gap-x-10 border-t border-line sm:grid-cols-4">
              <FactItem v-for="kind in (['messages', 'photos', 'videos', 'pins'] as const)" :key="kind" :label="t[kind]"><span class="text-lead font-semibold tabular-nums">{{ texts.number(data.counts[kind]) }}</span></FactItem>
            </dl>
          </PageSection>

          <PageSection v-for="part in parts" :key="part.title" :title="part.title" :hint="part.hint">
            <DataTable v-if="part.list.length" :caption="part.title" :columns="part.columns" :rows="part.list" :row-key="(person) => person.id" :to="(person) => `/people/${person.id}`">
              <template #name="{ row }"><bdi>{{ row.name || t.noName }}</bdi></template>
              <template #part="{ row }">{{ partText(row.role, row.status) }}<StatusWord v-if="row.isSuspended" v-bind="lookOf.person('suspended')" class="my-0.5 ml-2.5" /></template>
              <template #joined="{ row }"><LocalTime v-if="row.joinedAt" :at="row.joinedAt" as="day" /><span v-else class="text-soft">{{ t.never }}</span></template>
            </DataTable>
            <p v-else class="border-y border-line py-5 text-soft">{{ t.insideNone }}</p>
          </PageSection>
          <p v-if="data.members.length >= MOST" class="text-small text-soft">{{ t.most(data.members.length) }}</p>
        </div>
      </div>
    </DetailBox>
  </div>
</template>
