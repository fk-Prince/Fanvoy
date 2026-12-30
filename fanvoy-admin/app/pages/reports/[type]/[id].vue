<script setup lang="ts">
import type { ReportDetail, ReportType } from '#shared/types/admin-api';

definePageMeta({ validate: ({ params }) => typeof params.type === 'string' && ['user', 'group', 'message', 'concert', 'app'].includes(params.type) });

const route = useRoute(), t = texts.reports.one;
const type = route.params.type as ReportType, id = String(route.params.id);
const list = useListAddress({});
const report = useLoad<ReportDetail>(() => `/reports/${type}/${encodeURIComponent(id)}${list.query}`);
const overview = useOverview();
useRealPage(() => report.data?.reports, (page) => list.to({ page }));

/**
 * The newest report that was on the screen, for `close`. The first page has the newest ones. When a new report comes in while
 * somebody turns the pages, they have not seen it, and closing must leave it open.
 */
const seenAt = ref('');
watch(() => report.data, (now) => { if (now && (now.reports.page === 1 || !seenAt.value)) seenAt.value = now.seenAt; }, { immediate: true });
const hasNewer = computed(() => !!report.data && report.data.seenAt > seenAt.value);

const title = computed(() => (report.data && report.failure?.code !== 'not_found' ? nameOfReport(report.data) : t.about[type]));
const isUntouched = computed(() => report.data?.decisions.every(({ action }) => action === 'review' || action === 'close') ?? false);

/** Where the person stands, said before anything else. */
const standing = computed(() => {
  const now = report.data;
  if (!now) return null;
  if (type === 'app') return { tone: 'calm', title: t.appNote, hint: t.appHint } as const;
  if (type === 'concert') return { tone: 'calm', title: t.concertNote, hint: t.concertHint } as const;
  if (!now.people.length) return null;
  const suspended = now.people.filter((person) => person.isSuspended).length;
  const calm = now.status === 'closed' ? t.closedHintAbove : t.readFirst;
  if (now.people.length > 1) {
    return suspended ? { tone: 'warn', title: t.someSuspended, hint: t.someSuspendedHint } as const : { tone: 'calm', title: isUntouched.value ? t.nobodyTouched : t.nobodySuspended, hint: calm } as const;
  }
  const [person] = now.people, name = person!.isDeleted ? '' : person!.name;
  if (suspended) return { tone: 'warn', title: t.suspended(name || t.thisPersonFirst), hint: t.suspendedHint } as const;
  return { tone: 'calm', title: isUntouched.value ? t.untouched(name || t.thisPerson) : t.notSuspended(name || t.thisPersonFirst), hint: calm } as const;
});

/** The list this page was opened from, with its filter and page. */
const back = ref('/reports');
onMounted(() => {
  const from: unknown = window.history.state?.back;
  if (typeof from === 'string' && /^\/reports(\?|$)/.test(from)) back.value = from;
});

const EARLIER = 4;
const showsAll = ref(false);
const earlier = computed(() => (showsAll.value ? report.data?.decisions : report.data?.decisions.slice(0, EARLIER)) ?? []);
const links = computed(() => {
  const now = report.data;
  if (!now) return [];
  const all: { to: string; label: string; key: string }[] = [];
  if (type === 'group' && now.name !== null) all.push({ key: 'group', to: `/groups/${id}`, label: t.openGroup });
  if (type === 'concert' && now.name !== null) all.push({ key: 'concert', to: `/concerts/${id}`, label: t.openConcert });
  return all;
});
const personTitle = computed(() => (report.data?.people.length ? t.person[type] : texts.reports.types[type]));

const heading = useTemplateRef<HTMLElement>('decision');
async function look() {
  void overview.reload();
  await report.reload();
  await nextTick();
  // The button that opened the dialog may be gone now. The keyboard stays in this part of the page.
  if (!document.activeElement || document.activeElement === document.body) heading.value?.focus();
}
</script>

<template>
  <div>
    <PageHeader :title :lead="title === t.about[type] ? undefined : t.about[type]" :back="{ to: back, label: t.back }">
      <StatusWord v-if="report.data && report.failure?.code !== 'not_found'" v-bind="lookOf.report(report.data.status)" />
    </PageHeader>

    <DetailBox side-right :of="report" :gone="t.missing" :gone-hint="t.missingHint">
      <div v-if="report.data" class="grid gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_18rem] xl:grid-rows-[auto_1fr]">
        <section aria-labelledby="reports" class="min-w-0">
          <NoticeBox v-if="standing" :tone="standing.tone" class="mb-10">
            <p class="text-lead font-semibold wrap-anywhere">{{ standing.title }}</p>
            <p class="mt-1 max-w-prose">{{ standing.hint }}</p>
            <a href="#decision" class="-mx-1 mt-2 inline-block rounded-field px-1 py-1 underline decoration-outline underline-offset-4 hover:decoration-ink">{{ t.toDecision }}</a>
          </NoticeBox>

          <div class="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id="reports" tabindex="-1" class="scroll-mt-20 font-title text-heading font-semibold outline-none">{{ t.reports }}</h2>
            <p class="text-soft">{{ texts.reports.total(report.data.reports.total) }}</p>
          </div>
          <NoticeBox v-if="hasNewer" tone="warn" class="mb-5">{{ t.newer }} <NuxtLink :to="{ ...list.to({ page: 1 }), hash: '#reports' }" class="font-semibold underline underline-offset-4">{{ t.seeNewer }}</NuxtLink></NoticeBox>

          <ol class="border-t border-line">
            <li v-for="(one, index) in report.data.reports.items" :key="one.id" class="border-b border-line py-7">
              <article :aria-labelledby="`why-${one.id}`">
                <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                  <h3 :id="`why-${one.id}`" class="text-lead font-semibold">{{ texts.reports.reasons[one.reason] }}</h3>
                  <p class="flex flex-wrap items-center gap-x-3 text-small text-soft">
                    <StatusWord v-if="one.status !== report.data.status" v-bind="lookOf.report(one.status)" /><LocalTime :at="one.createdAt" />
                  </p>
                </div>
                <template v-if="one.details">
                  <h4 class="sr-only">{{ t.wrote }}</h4>
                  <p dir="auto" class="mt-2 max-w-prose whitespace-pre-line wrap-anywhere">{{ one.details }}</p>
                </template>
                <p v-else class="mt-2 text-soft">{{ one.detailsErased ? t.detailsErased : t.noDetails }}</p>
                <p v-if="one.erasedOn" class="mt-3 flex gap-2 text-warn"><AppIcon name="hourglass" class="mt-0.5 size-4.5 shrink-0" /><span>{{ t.erasedOn }} <LocalTime :at="one.erasedOn" as="day" />.</span></p>
                <ReportEvidence :report="one" :type :name="report.data.name" :is-same="isSameEvidence(report.data.reports.items[index - 1], one)" />
              </article>
            </li>
          </ol>
          <p class="mt-4 text-small text-soft">{{ t.whoReported }}</p>
          <PagerLinks v-if="report.data.reports.pages > 1" v-bind="report.data.reports" :to="(page) => ({ ...list.to({ page }), hash: '#reports' })" />
        </section>

        <div class="min-w-0 space-y-10 xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <section v-if="type !== 'app' && (report.data.people.length || links.length || report.data.photo)" aria-labelledby="about">
            <h2 id="about" class="mb-4 font-title text-heading font-semibold">{{ personTitle }}</h2>
            <HiddenPhoto v-if="report.data.photo" :src="report.data.photo" :name="report.data.name ?? t.thisPerson" class="mb-5" />
            <ul class="space-y-4">
              <li v-for="person in report.data.people" :key="person.id">
                <p v-if="type !== 'user' || person.isDeleted" class="font-semibold wrap-anywhere"><bdi>{{ person.isDeleted ? texts.reports.deletedPerson : person.name }}</bdi></p>
                <template v-if="person.isDeleted"><p class="text-small text-soft">{{ texts.reports.code(codeOf(person.id)) }}</p><p class="mt-1 text-soft">{{ t.deletedHint }}</p></template>
                <p v-else><NuxtLink :to="`/people/${person.id}`" class="inline-block py-1 underline decoration-outline underline-offset-4 hover:decoration-ink">{{ t.openPerson }}</NuxtLink></p>
                <p v-if="type !== 'user' && person.hasReports"><NuxtLink :to="`/reports/user/${person.id}`" class="inline-block py-1 underline decoration-outline underline-offset-4 wrap-anywhere hover:decoration-ink">{{ t.otherReports(person.isDeleted ? t.thisPerson : person.name) }}</NuxtLink></p>
              </li>
              <li v-for="link in links" :key="link.key"><NuxtLink :to="link.to" class="inline-block py-1 underline decoration-outline underline-offset-4 hover:decoration-ink">{{ link.label }}</NuxtLink></li>
            </ul>
          </section>

          <section aria-labelledby="earlier">
            <h2 id="earlier" class="mb-4 font-title text-heading font-semibold">{{ t.earlier }}</h2>
            <DecisionHistory :decisions="earlier" :empty="t.noEarlier" />
            <AppButton v-if="report.data.decisions.length > earlier.length" look="quiet" class="mt-3" @click="showsAll = true">{{ t.allEarlier(report.data.decisions.length) }}</AppButton>
          </section>
        </div>

        <section aria-labelledby="decision" class="min-w-0">
          <h2 id="decision" ref="decision" tabindex="-1" class="scroll-mt-20 font-title text-heading font-semibold outline-none">{{ t.decide }}</h2>
          <p class="mt-1 mb-4 max-w-prose text-soft">{{ t.decideHint }}</p>
          <ReportDecide :report="report.data" :seen-at="seenAt" @done="look" @stale="look" />
        </section>
      </div>
    </DetailBox>
  </div>
</template>
