<script setup lang="ts">
import type { IconName } from '~/utils/icons';

const overview = useOverview();
const data = computed(() => overview.data);

const waiting = computed(() => {
  if (!data.value) return [];
  const { reports, counts } = data.value, t = texts.overview;
  const rows: { key: string; icon: IconName; to: string; title: string; hint: string; at?: string | null }[] = [];
  const trouble = healthParts(data.value.health).filter((part) => part.tone !== 'good');
  if (trouble.length) rows.push({ key: 'server', icon: 'heart-pulse', to: '/health', title: t.trouble, hint: `${trouble.map((part) => `${part.name}: ${part.word}`).join(' · ')}` });
  if (reports.received) rows.push({ key: 'received', icon: 'flag', to: '/reports', title: t.received(reports.received), hint: t.oldest, at: reports.oldestOpenAt });
  if (counts.concertsUnderReview) rows.push({ key: 'paused', icon: 'triangle-alert', to: '/concerts', title: t.paused(counts.concertsUnderReview), hint: t.pausedHint });
  if (reports.reviewing) rows.push({ key: 'reviewing', icon: 'eye', to: '/reports?status=reviewing', title: t.reviewing(reports.reviewing), hint: t.reviewingHint });
  if (counts.concertsUnchecked) rows.push({ key: 'unchecked', icon: 'ticket', to: '/concerts', title: t.unchecked(counts.concertsUnchecked), hint: t.uncheckedHint });
  return rows;
});

const numbers = computed(() => {
  if (!data.value) return [];
  const { counts } = data.value, t = texts.overview;
  return [
    { label: t.people, value: counts.people, hint: t.newPeople(counts.newPeople7d), to: '/people' },
    { label: t.active, value: counts.activePeople7d, hint: counts.people ? t.share(Math.round((counts.activePeople7d / counts.people) * 100)) : '' },
    { label: t.messages, value: counts.messages7d, hint: counts.messages7d ? t.perDay(Math.round(counts.messages7d / 7)) : '' },
    { label: t.groups, value: counts.groupsActive, to: '/groups' },
    { label: t.concerts, value: counts.concertsUpcoming, to: '/concerts?filter=upcoming' },
    { label: t.suspended, value: counts.suspended, hint: counts.suspended ? t.suspendedHint : '', to: '/suspended' },
  ];
});

// When these numbers came. A failed update keeps the old time, which is the truth.
const updatedAt = ref<string>();
watch(() => overview.data, (now) => { if (now) updatedAt.value = new Date().toISOString(); }, { immediate: true });
</script>

<template>
  <div>
    <PageHeader :title="texts.overview.title">
      <div class="flex items-center gap-4 text-soft">
        <p v-if="updatedAt" class="text-small">{{ texts.overview.updated }} <LocalTime :at="updatedAt" as="ago" /></p>
        <AppButton look="quiet" icon="refresh-cw" class="text-body" :busy="overview.isLoading && texts.overview.refreshing" @click="overview.reload()">{{ texts.overview.refresh }}</AppButton>
      </div>
    </PageHeader>

    <StateBox :of="overview" :rows="7">
      <template v-if="data">
        <div class="grid gap-x-12 gap-y-12 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <section aria-labelledby="decide">
            <h2 id="decide" class="mb-4 font-title text-heading font-semibold">{{ texts.overview.decide }}</h2>
            <template v-if="waiting.length">
              <ul class="border-t border-line">
                <li v-for="row in waiting" :key="row.key" class="relative flex items-center gap-4 border-b border-line py-4 transition-colors duration-150 hover:bg-panel">
                  <AppIcon :name="row.icon" class="mt-0.5 shrink-0 self-start text-soft" />
                  <div class="min-w-0 flex-1">
                    <NuxtLink :to="row.to" class="covers-row text-lead font-semibold">{{ row.title }}</NuxtLink>
                    <p class="mt-0.5 text-soft">{{ row.hint }}<template v-if="row.at">{{ ' ' }}<LocalTime :at="row.at" as="ago" />.</template></p>
                  </div>
                  <AppIcon name="chevron-right" class="shrink-0 text-soft" />
                </li>
              </ul>
              <AppButton v-if="data.reports.received" look="main" to="/reports" class="mt-6">{{ texts.overview.read }}</AppButton>
            </template>
            <div v-else class="flex gap-3.5 border-y border-line py-6">
              <AppIcon name="circle-check" class="mt-0.5 shrink-0 text-good" />
              <div><p class="text-lead font-semibold">{{ texts.overview.nothing }}</p><p class="mt-1 text-soft">{{ texts.overview.nothingHint }}</p></div>
            </div>
          </section>

          <section aria-labelledby="newest">
            <div class="mb-4 flex items-baseline justify-between gap-4">
              <h2 id="newest" class="font-title text-heading font-semibold">{{ texts.overview.newest }}</h2>
              <NuxtLink to="/reports" class="-my-2 rounded-field py-2 text-soft underline decoration-outline underline-offset-4 hover:text-ink">{{ texts.overview.allReports }}</NuxtLink>
            </div>
            <ul v-if="data.latestReports.length" class="border-t border-line">
              <li v-for="report in data.latestReports" :key="report.type + report.id" class="relative border-b border-line py-3.5 transition-colors duration-150 hover:bg-panel">
                <div class="flex items-baseline justify-between gap-4">
                  <NuxtLink :to="`/reports/${report.type}/${report.id}`" class="covers-row min-w-0 font-semibold wrap-anywhere">{{ nameOfReport(report) }}</NuxtLink>
                  <span class="shrink-0 text-small text-soft"><LocalTime :at="report.newestAt" as="ago" /></span>
                </div>
                <p class="mt-0.5 text-soft">
                  <template v-if="report.type !== 'message' && report.type !== 'app'">{{ texts.reports.types[report.type] }} · </template>{{ report.reasons.map((r) => texts.reports.reasons[r]).join(', ') }}<template v-if="report.total > 1"> · {{ texts.reports.total(report.total) }}</template>
                </p>
              </li>
            </ul>
            <p v-else class="border-y border-line py-6 text-soft">{{ texts.overview.noReports }}</p>
          </section>
        </div>

        <section aria-labelledby="numbers" class="mt-16">
          <h2 id="numbers" class="mb-4 font-title text-heading font-semibold">{{ texts.overview.numbers }}</h2>
          <dl class="grid grid-cols-2 border-t border-line sm:grid-cols-3">
            <div v-for="item in numbers" :key="item.label" class="relative border-b border-line py-4 pr-4" :class="item.to && 'transition-colors duration-150 hover:bg-panel'">
              <dt class="text-soft"><NuxtLink v-if="item.to" :to="item.to" class="covers-row underline decoration-outline decoration-1 underline-offset-4">{{ item.label }}</NuxtLink><template v-else>{{ item.label }}</template></dt>
              <dd class="mt-1 text-figure font-semibold">{{ texts.number(item.value) }}</dd>
              <dd v-if="item.hint" class="text-small text-soft">{{ item.hint }}</dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="days" class="mt-16">
          <h2 id="days" class="mb-3 font-title text-heading font-semibold">{{ texts.days.title }}</h2>
          <ThirtyDays :days="data.days" />
        </section>

        <section aria-labelledby="server" class="mt-16">
          <div class="mb-4 flex items-baseline justify-between gap-4">
            <h2 id="server" class="font-title text-heading font-semibold">{{ texts.overview.health }}</h2>
            <NuxtLink to="/health" class="-my-2 rounded-field py-2 text-soft underline decoration-outline underline-offset-4 hover:text-ink">{{ texts.overview.healthLink }}</NuxtLink>
          </div>
          <HealthParts :health="data.health" />
        </section>
      </template>
    </StateBox>
  </div>
</template>
