<script setup lang="ts">
import type { Suspended } from '#shared/types/admin-api';

const t = texts.suspended, { post } = useApi(), route = useRoute(), overview = useOverview();
/** Two lists with pages of their own: ?page= for the people, ?deleted= for the deleted accounts. */
const pageOf = (name: string) => Math.max(1, Math.floor(Number(route.query[name])) || 1);
const to = (change: { page?: number; deleted?: number }) => {
  const next = { page: pageOf('page'), deleted: pageOf('deleted'), ...change };
  return { path: route.path, query: Object.fromEntries(Object.entries(next).filter(([, page]) => page > 1).map(([name, page]) => [name, String(page)])) };
};
const suspended = useLoad<Suspended>(() => {
  const query = new URLSearchParams(to({}).query).toString();
  return `/suspended${query ? `?${query}` : ''}`;
});
const people = computed(() => suspended.data?.people), deleted = computed(() => suspended.data?.deleted);
useRealPage(() => people.value, (page) => to({ page }));
useRealPage(() => deleted.value, (page) => to({ deleted: page }));

type Person = Suspended['people']['items'][number];
type Account = Suspended['deleted']['items'][number];
const peopleColumns = [{ name: 'name', label: t.columns.name }, { name: 'since', label: t.columns.since }, { name: 'action', label: t.columns.action, isPlain: true, isNumber: true }] as const;
const nameOf = (person: Person) => person.name ?? texts.reports.gone.user;
const others = (account: Account) => account.labels.filter((label) => label !== account.label).map(codeOf).join(', ');

const chosen = shallowRef<{ action: 'lift' | 'lift_deleted'; name: string; path: string }>(), isOpen = ref(false);
function ask(next: NonNullable<typeof chosen.value>) {
  chosen.value = next;
  isOpen.value = true;
}
const top = useTemplateRef<HTMLElement>('top');
async function look() {
  void overview.reload();
  await suspended.reload();
  await nextTick();
  // The row with the button is gone.
  if (!document.activeElement || document.activeElement === document.body) top.value?.focus();
}
</script>

<template>
  <div>
    <PageHeader :title="t.title" :lead="t.lead">
      <NuxtLink to="/log?action=suspend" class="rounded-field py-2 text-soft underline decoration-outline underline-offset-4 hover:text-ink">{{ t.why }}</NuxtLink>
    </PageHeader>

    <div ref="top" tabindex="-1" class="outline-none">
      <StateBox :of="suspended">
        <div v-if="people && deleted" class="space-y-14">
          <PageSection :title="t.people">
            <div v-if="!people.items.length" class="flex gap-3.5 border-y border-line py-7">
              <AppIcon name="check" class="mt-0.5 shrink-0 text-soft" />
              <div><p class="font-semibold">{{ t.empty }}</p><p class="mt-1 text-soft">{{ t.emptyHint }}</p></div>
            </div>
            <template v-else>
              <DataTable :caption="t.people" :columns="peopleColumns" :rows="people.items" :row-key="(p) => p.id" :to="(p) => `/people/${p.id}`">
                <template #name="{ row }"><bdi>{{ nameOf(row) }}</bdi></template>
                <template #since="{ row }"><LocalTime :at="row.suspendedAt" as="day" /></template>
                <template #action="{ row }"><AppButton look="quiet" class="relative" aria-haspopup="dialog" :aria-label="`${texts.decide.actions.lift.open}: ${nameOf(row)}`" @click="ask({ action: 'lift', name: nameOf(row), path: `/people/${row.id}/lift` })">{{ texts.decide.actions.lift.open }}</AppButton></template>
              </DataTable>
              <PagerLinks v-bind="people" :to="(page) => to({ page })" />
            </template>
          </PageSection>

          <PageSection :title="t.deleted" :hint="t.deletedHint">
            <p v-if="!deleted.items.length" class="border-y border-line py-5 text-soft">{{ t.deletedEmpty }}</p>
            <template v-else>
              <DataTable :caption="t.deleted" :columns="peopleColumns" :rows="deleted.items" :row-key="(d) => d.label">
                <template #name="{ row }">
                  <span class="font-semibold">{{ texts.reports.code(codeOf(row.label)) }}</span>
                  <span v-if="others(row)" class="block text-small text-soft wrap-anywhere">{{ t.also(others(row)) }}</span>
                </template>
                <template #since="{ row }"><LocalTime :at="row.suspendedAt" as="day" /></template>
                <template #action="{ row }"><AppButton look="quiet" aria-haspopup="dialog" :aria-label="`${t.allow}: ${codeOf(row.label)}`" @click="ask({ action: 'lift_deleted', name: codeOf(row.label), path: `/suspended/deleted/${row.label}/lift` })">{{ t.allow }}</AppButton></template>
              </DataTable>
              <PagerLinks v-bind="deleted" :to="(page) => to({ deleted: page })" />
            </template>
          </PageSection>
        </div>
      </StateBox>
    </div>

    <DecisionDialog v-if="chosen" v-model:open="isOpen" :action="chosen.action" :name="chosen.name" :send="(note) => post(chosen!.path, { note })" @done="look" @stale="look" />
  </div>
</template>
