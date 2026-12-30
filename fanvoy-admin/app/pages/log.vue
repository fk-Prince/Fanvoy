<script setup lang="ts">
import type { Log, LoggedAction } from '#shared/types/admin-api';

const t = texts.log, route = useRoute(), me = useAdmin(), now = useNow();
const words = texts.decide.actions;

/** The filters stand in the address. Anything that cannot be a filter is left out, so an old link still opens. */
const admin = computed(() => (/^[\w-]{1,64}$/.test(String(route.query.admin ?? '')) ? String(route.query.admin) : ''));
const action = computed(() => (Object.hasOwn(words, String(route.query.action)) ? (route.query.action as LoggedAction) : ''));
const page = computed(() => Math.max(1, Math.floor(Number(route.query.page)) || 1));
const isFiltered = computed(() => !!(admin.value || action.value));
function to(change: { admin?: string; action?: string; page?: number }) {
  const next = { admin: admin.value, action: action.value, page: 1, ...change };
  return { path: route.path, query: { ...(next.admin ? { admin: next.admin } : {}), ...(next.action ? { action: next.action } : {}), ...(next.page > 1 ? { page: String(next.page) } : {}) } };
}
const log = useLoad<Log>(() => {
  const query = new URLSearchParams(to({ page: page.value }).query as Record<string, string>).toString();
  return `/log${query ? `?${query}` : ''}`;
});
useRealPage(() => log.data, (next) => to({ page: next }));

const days = computed(() => byDay(log.data?.items ?? [], now.value).map((day) => ({ ...day, decisions: day.decisions.map((decision) => ({ ...decision, about: targetOf(decision, me.value?.role === 'owner') })) })));
const kinds = Object.entries(actionKinds) as [keyof typeof t.kinds, LoggedAction[]][];
const [adminId, actionId] = [useId(), useId()];
const valueOf = (event: Event) => (event.target as HTMLSelectElement).value;
</script>

<template>
  <div>
    <PageHeader :title="t.title" :lead="t.lead" />

    <div class="mb-8 flex flex-wrap items-end gap-x-5 gap-y-4">
      <div class="w-full sm:w-60">
        <label :for="adminId" class="mb-1.5 block text-small font-semibold">{{ t.admin }}</label>
        <select :id="adminId" class="field" :value="admin" @change="(event) => navigateTo(to({ admin: valueOf(event) }))">
          <option value="">{{ t.everyone }}</option>
          <!-- From an old link, or while the names are still on their way. -->
          <option v-if="admin && !log.data?.admins.some((one) => one.id === admin)" :value="admin">{{ t.oneAdmin }}</option>
          <option v-for="one in log.data?.admins ?? []" :key="one.id" :value="one.id">{{ one.name }}</option>
        </select>
      </div>
      <div class="w-full sm:w-80">
        <label :for="actionId" class="mb-1.5 block text-small font-semibold">{{ t.action }}</label>
        <select :id="actionId" class="field" :value="action" @change="(event) => navigateTo(to({ action: valueOf(event) }))">
          <option value="">{{ t.everything }}</option>
          <optgroup v-for="[kind, actions] in kinds" :key="kind" :label="t.kinds[kind]">
            <option v-for="one in actions" :key="one" :value="one">{{ words[one].log }}</option>
          </optgroup>
        </select>
      </div>
      <AppButton v-if="isFiltered" look="quiet" class="mx-0! min-h-11!" @click="navigateTo(to({ admin: '', action: '' }))">{{ t.clear }}</AppButton>
    </div>

    <StateBox :of="log" :is-empty="!log.data?.items.length" :empty="isFiltered ? t.noMatch : t.empty" :empty-hint="isFiltered ? t.noMatchHint : t.emptyHint" empty-icon="scroll-text">
      <template v-if="log.data">
        <div class="border-b border-line">
          <!-- The day stands once, beside everything that was decided on it. -->
          <section v-for="day in days" :key="day.key" :aria-labelledby="`day-${day.decisions[0]!.id}`" class="border-t border-line pt-5 md:grid md:grid-cols-[8rem_minmax(0,1fr)] md:gap-x-8 md:pt-0">
            <h2 :id="`day-${day.decisions[0]!.id}`" class="text-soft md:py-5">{{ day.title }}</h2>
            <ol class="divide-y divide-line">
              <li v-for="decision in day.decisions" :key="decision.id" class="py-5 md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-x-10">
                <div class="min-w-0">
                  <p class="font-semibold">{{ words[decision.action].log }}</p>
                  <p class="mt-0.5 wrap-anywhere">
                    <NuxtLink v-if="decision.about.to" :to="decision.about.to" class="inline-block py-0.5 underline decoration-outline underline-offset-4 hover:decoration-ink"><bdi>{{ decision.about.name }}</bdi></NuxtLink>
                    <bdi v-else>{{ decision.about.name }}</bdi>
                  </p>
                  <p v-if="decision.about.code" class="text-small text-soft">{{ texts.reports.code(decision.about.code) }}</p>
                </div>
                <div class="mt-2 min-w-0 md:mt-0">
                  <p v-if="decision.note" dir="auto" class="max-w-prose whitespace-pre-line wrap-anywhere">{{ decision.note }}</p>
                  <p v-else class="text-soft">{{ t.noNote }}</p>
                  <p class="mt-1 text-small text-soft"><bdi>{{ decision.admin?.name ?? t.server }}</bdi> · <LocalTime :at="decision.at" as="time" /></p>
                </div>
              </li>
            </ol>
          </section>
        </div>
        <PagerLinks v-bind="log.data" :to="(next) => to({ page: next })" />
      </template>
    </StateBox>
  </div>
</template>
