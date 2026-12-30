<script setup lang="ts">
import type { ConcertAction, ConcertDetail } from '#shared/types/admin-api';

const t = texts.concerts;
const route = useRoute(), { post } = useApi(), overview = useOverview(), now = useNow();
const id = computed(() => String(route.params.id));
const concert = useLoad<ConcertDetail>(() => `/concerts/${id.value}`);
const data = computed(() => (concert.failure?.code === 'not_found' ? undefined : concert.data));

/** No button stands out: the page must not suggest an answer. Pink is the official page, because looking comes first.
 * From "it is right" to "it is not there at all". The server says which of them make sense now. */
const order: ConcertAction[] = ['confirm', 'clear', 'postpone', 'cancel', 'remove'];
const choices = computed(() => order.filter((action) => data.value?.actions.includes(action)));
const host = computed(() => (data.value?.officialUrl && URL.canParse(data.value.officialUrl) ? new URL(data.value.officialUrl).host : ''));
const map = computed(() => {
  const { latitude, longitude } = data.value!;
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
});

/** What the admin saw when the dialog opened: exactly this goes back to the server. */
const isDeciding = ref(false), seen = shallowRef<{ action: ConcertAction; name: string; shown: string; seenAt: string }>();
function decide(action: ConcertAction) {
  const { name, shown, seenAt } = data.value!;
  seen.value = { action, name, shown, seenAt };
  isDeciding.value = true;
}
const send = (note: string) => post(`/concerts/${id.value}/${seen.value!.action}`, { note, seenAt: seen.value!.seenAt, shown: seen.value!.shown });

const decideBox = useTemplateRef<HTMLElement>('decideBox');
async function look() {
  void overview.reload();
  await concert.reload();
  await nextTick();
  // The button that was pressed may be gone. The keyboard then goes on from here and not from the top of the page.
  if (!document.activeElement || document.activeElement === document.body) decideBox.value?.focus();
}
</script>

<template>
  <div>
    <PageHeader :title="data?.name ?? t.one" :back="{ to: '/concerts', label: t.title }" />

    <DetailBox :of="concert" :gone="t.gone" :gone-hint="t.goneHint">
      <template v-if="data">
        <p class="-mt-3 mb-8 flex flex-wrap gap-1.5"><StatusWord v-for="state in looksOfConcert(data, now)" :key="state.word" v-bind="state" /></p>
        <NoticeBox v-if="data.isUnderReview" tone="warn" class="mb-10">
          <p class="font-semibold">{{ t.pausedTitle }}</p>
          <p class="mt-0.5">{{ t.paused }}</p>
          <p class="mt-2"><NuxtLink :to="`/reports/concert/${data.id}`" class="font-semibold underline underline-offset-4">{{ t.readReports }}</NuxtLink></p>
        </NoticeBox>

        <div class="grid items-start gap-x-14 gap-y-14 xl:grid-cols-[minmax(0,1fr)_17rem]">
          <div class="min-w-0 space-y-14">
            <PageSection :title="t.says" :hint="choices.length ? t.saysHint : undefined">
              <dl class="grid gap-x-10 border-t border-line sm:grid-cols-2">
                <FactItem :label="t.artists(data.artists.length)" :class="data.kind === 'single' && 'sm:col-span-full'"><bdi>{{ data.artists.join(', ') }}</bdi></FactItem>
                <FactItem v-if="data.kind === 'festival'" :label="t.kind">{{ t.kinds[data.kind] }}</FactItem>
                <FactItem :label="t.starts"><span class="font-semibold">{{ venueTimeText(data.startsAt, data.timeZone) }}</span><span class="block text-small text-soft">{{ t.here }} <LocalTime :at="data.startsAt" /></span></FactItem>
                <FactItem :label="t.ends">{{ venueTimeText(data.endsAt, data.timeZone) }}</FactItem>
                <FactItem :label="t.venue"><bdi>{{ data.venue }}</bdi></FactItem>
                <FactItem :label="t.city">
                  {{ placeText(data.city, data.country) }}
                  <a :href="map" target="_blank" rel="noopener noreferrer" class="mt-1 flex min-h-7 w-fit items-center gap-1.5 text-small text-soft underline decoration-outline underline-offset-4 hover:text-ink">{{ t.map }}<AppIcon name="external-link" class="size-4" /><span class="sr-only">, openstreetmap.org, {{ t.newTab }}</span></a>
                </FactItem>
                <FactItem :label="t.page" class="sm:col-span-full">
                  <template v-if="data.officialUrl">
                    <span class="block font-semibold">{{ host }}</span>
                    <span class="block text-small text-soft">{{ data.officialUrl }}</span>
                    <a :href="data.officialUrl" target="_blank" rel="noopener noreferrer" class="mt-3 inline-flex min-h-11 items-center gap-2 rounded-field px-4 font-semibold transition-colors duration-150" :class="choices.includes('confirm') ? 'bg-pink text-plum hover:bg-pink-strong active:bg-pink-strong' : 'border border-outline hover:bg-panel active:bg-blush'">{{ t.open }}<AppIcon name="external-link" /><span class="sr-only">, {{ host }}, {{ t.newTab }}</span></a>
                    <span v-if="data.isFromFan && !data.isChecked" class="mt-2 block text-small text-soft">{{ t.fanLink }}</span>
                  </template>
                  <template v-else-if="data.officialUrlText">
                    <span class="block" dir="ltr">{{ data.officialUrlText }}</span>
                    <span class="mt-2 flex max-w-prose gap-2 text-small"><AppIcon name="triangle-alert" class="size-4.5 shrink-0 text-warn" />{{ t.strangeLink }}</span>
                  </template>
                  <template v-else>{{ t.noLink }}</template>
                </FactItem>
              </dl>
            </PageSection>

            <div ref="decideBox" tabindex="-1" class="outline-none focus-visible:shadow-none">
              <PageSection :title="choices.length ? t.decide : t.nothingTitle" :hint="choices.length ? t.decideHint : undefined">
                <ul v-if="choices.length" class="border-t border-line">
                  <li v-for="action in choices" :key="action" class="flex flex-col items-start justify-between gap-x-8 gap-y-3 border-b border-line py-4 sm:flex-row sm:items-center">
                    <p :id="`find-${action}`" class="max-w-prose">{{ t.find[action] }}</p>
                    <AppButton class="shrink-0 sm:min-w-52" :aria-describedby="`find-${action}`" @click="decide(action)">{{ texts.decide.actions[`concert_${action}`].open }}</AppButton>
                  </li>
                </ul>
                <p v-else class="border-y border-line py-5 text-soft">{{ data.removedAt ? t.nothingRemoved : data.status === 'cancelled' ? t.nothingCancelled : t.nothing }}</p>
              </PageSection>
            </div>

            <PageSection :title="t.decisions"><DecisionHistory :decisions="data.decisions" :empty="t.decisionsNone" /></PageSection>
          </div>

          <PageSection :title="t.fanvoy">
            <dl class="grid gap-x-10 border-t border-line sm:grid-cols-2 xl:grid-cols-1">
              <FactItem :label="t.source">{{ data.isFromFan ? t.fromFan : t.fromFanvoy }}</FactItem>
              <FactItem :label="t.plans">{{ texts.number(data.counts.plans) }}</FactItem>
              <FactItem :label="t.groups">{{ texts.number(data.counts.groups) }}</FactItem>
              <FactItem :label="t.reports">
                <template v-if="data.counts.reports">{{ t.reportCount(data.counts.openReports, data.counts.reports) }}<NuxtLink :to="`/reports/concert/${data.id}`" class="block w-fit py-1 underline decoration-outline underline-offset-4 hover:decoration-ink">{{ t.readReports }}</NuxtLink></template>
                <template v-else>{{ t.reportsNone }}</template>
              </FactItem>
            </dl>
          </PageSection>
        </div>
      </template>
    </DetailBox>

    <DecisionDialog v-if="seen" v-model:open="isDeciding" :action="`concert_${seen.action}`" :name="seen.name" :send="send" @done="look" @stale="look" />
  </div>
</template>
