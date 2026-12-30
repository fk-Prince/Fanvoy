<script setup lang="ts">
import type { PersonDetail } from '#shared/types/admin-api';

const t = texts.people;
const route = useRoute(), { post } = useApi(), overview = useOverview();
const id = computed(() => String(route.params.id));
const person = useLoad<PersonDetail>(() => `/people/${id.value}`);
const data = computed(() => (person.failure?.code === 'not_found' ? undefined : person.data));
const name = computed(() => (data.value ? (data.value.name ?? t.noName) : t.one));

const isPhotoBroken = ref(false);
watch(() => data.value?.photo, () => { isPhotoBroken.value = false; });

/** The decision that the open dialog is about. It stays the same while the dialog closes. */
const isDeciding = ref(false), action = ref<PersonDetail['action']>('suspend');
function decide() {
  action.value = data.value!.action;
  isDeciding.value = true;
}
function look() {
  void person.reload();
  void overview.reload();
}
</script>

<template>
  <div>
    <PageHeader :title="name" :back="{ to: '/people', label: t.title }" />

    <DetailBox :of="person" :gone="t.gone" :gone-hint="t.goneHint">
      <div v-if="data" class="grid items-start gap-x-14 gap-y-14 xl:grid-cols-[17rem_minmax(0,1fr)]">
        <section :aria-label="t.profile">
          <div class="flex flex-wrap items-center gap-x-5 gap-y-4 xl:block xl:space-y-4">
            <img v-if="data.photo && !isPhotoBroken" :src="data.photo" :alt="t.photo(name)" width="112" height="112" class="size-28 rounded-box bg-panel object-cover" @error="isPhotoBroken = true" >
            <p v-else class="flex size-28 flex-col items-center justify-center gap-1.5 rounded-box bg-panel px-2 text-center text-small text-soft"><AppIcon name="image" />{{ data.photo ? t.photoFailed : data.status === 'unfinished' ? t.photoNotYet : t.photoNone }}</p>
            <div class="space-y-2.5">
              <StatusWord v-bind="lookOf.person(data.status)" />
              <p v-if="data.openReports"><NuxtLink :to="`/reports/user/${data.id}`" class="inline-block py-0.5 font-semibold underline decoration-outline underline-offset-4 hover:decoration-ink">{{ t.readReports(data.openReports) }}</NuxtLink></p>
            </div>
          </div>
          <dl class="mt-6 grid gap-x-10 border-t border-line sm:grid-cols-2 xl:grid-cols-1">
            <FactItem v-if="data.suspendedAt" :label="t.suspendedSince" :hint="t.suspendedHint" class="sm:col-span-full"><LocalTime :at="data.suspendedAt" /></FactItem>
            <FactItem :label="t.email">{{ data.email ?? t.emailNone }}</FactItem>
            <FactItem :label="t.methods">{{ data.signInMethods.map((method) => t.method[method]).join(', ') || t.methodsNone }}</FactItem>
            <FactItem :label="t.identity">{{ data.verified ? t.checked : t.unchecked }}</FactItem>
            <FactItem :label="t.lives" :hint="data.city || data.country || data.status === 'unfinished' ? undefined : t.hiddenHint">{{ placeText(data.city, data.country) || (data.status === 'unfinished' ? t.notYet : t.notShown) }}</FactItem>
            <FactItem :label="t.about"><span class="any-script block">{{ data.bio || t.aboutNone }}</span></FactItem>
          </dl>
          <h2 class="mt-10 mb-3 font-semibold">{{ t.activity }}</h2>
          <dl class="grid gap-x-10 border-t border-line sm:grid-cols-2 xl:grid-cols-1">
            <FactItem :label="t.joined"><LocalTime :at="data.joinedAt" as="day" /></FactItem>
            <FactItem :label="t.seen"><LocalTime v-if="data.lastActiveAt" :at="data.lastActiveAt" as="ago" /><template v-else>{{ t.seenNone }}</template></FactItem>
            <FactItem :label="t.groupsNow">{{ texts.number(data.counts.groups) }}</FactItem>
            <FactItem :label="t.plansNow">{{ texts.number(data.counts.plans) }}</FactItem>
            <FactItem :label="t.messages" :hint="t.messagesHint">{{ texts.number(data.counts.messages) }}</FactItem>
          </dl>
        </section>

        <div class="min-w-0 space-y-14">
          <PageSection :title="t.reports" :hint="data.reports.length ? t.reportsHint : undefined"><ReportRows :reports="data.reports" :empty="t.reportsNone" /></PageSection>

          <PageSection :title="t.groups">
            <ShortList v-if="data.groups.length" v-slot="{ item: group }" :items="data.groups">
              <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-0.5">
                <NuxtLink :to="`/groups/${group.id}`" class="covers-row min-w-0 font-semibold underline decoration-outline underline-offset-4 wrap-anywhere"><bdi>{{ group.name }}</bdi></NuxtLink>
                <span :class="group.membership === 'member' ? '' : 'text-soft'">{{ partText(group.role, group.membership) }}</span>
              </div>
              <p class="mt-1 text-soft wrap-anywhere"><bdi>{{ group.concert }}</bdi><template v-if="group.joinedAt"> · {{ t.joinedOn }} <LocalTime :at="group.joinedAt" as="day" /></template></p>
            </ShortList>
            <p v-else class="border-y border-line py-5 text-soft">{{ t.groupsNone }}</p>
            <p v-if="data.groups.length >= 50" class="mt-3 text-small text-soft">{{ t.groupsMost(data.groups.length) }}</p>
          </PageSection>

          <PageSection :title="t.concerts">
            <ShortList v-if="data.upcomingConcerts.length" v-slot="{ item: concert }" :items="data.upcomingConcerts">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <NuxtLink :to="`/concerts/${concert.id}`" class="covers-row min-w-0 font-semibold underline decoration-outline underline-offset-4 wrap-anywhere"><bdi>{{ concert.name }}</bdi></NuxtLink>
                <StatusWord v-if="concert.status !== 'scheduled'" v-bind="lookOf.concert(concert.status)" />
              </div>
              <p class="mt-1 text-soft">{{ placeText(concert.city, concert.country) }} · <time :datetime="concert.startsAt">{{ venueTimeText(concert.startsAt, concert.timeZone, 'day') }}</time></p>
            </ShortList>
            <p v-else class="border-y border-line py-5 text-soft">{{ t.concertsNone }}</p>
          </PageSection>

          <PageSection :title="t.decisions"><DecisionHistory :decisions="data.decisions" :empty="t.decisionsNone" /></PageSection>

          <PageSection :title="t.access" :hint="data.action === 'suspend' ? t.suspendLead : t.liftLead">
            <AppButton @click="decide">{{ texts.decide.actions[data.action].open }}</AppButton>
          </PageSection>
        </div>
      </div>
    </DetailBox>

    <DecisionDialog
      v-if="data"
      v-model:open="isDeciding"
      :action="action"
      :name="data.name ?? data.email ?? t.noName"
      :send="(note) => post(`/people/${id}/${action}`, { note })"
      @done="look"
      @stale="look"
    />
  </div>
</template>
