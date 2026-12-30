<script setup lang="ts">
import type { ReportAction, ReportDetail, ReportPerson } from '#shared/types/admin-api';

/**
 * The last part of a report's page: what an admin can do now. The person comes last, alone, and never as the button that stands out.
 * `seenAt` is the newest report this admin really had on the screen.
 */
const { report, seenAt } = defineProps<{ report: ReportDetail; seenAt: string }>();
const emit = defineEmits<{ done: []; stale: [] }>();
const { post } = useApi();
const t = texts.reports.one;

const isOpen = ref(false), chosen = shallowRef<{ action: ReportAction; person?: ReportPerson }>();
function ask(action: ReportAction, person?: ReportPerson) {
  chosen.value = { action, person };
  isOpen.value = true;
}
const send = (note: string) => {
  const { action, person } = chosen.value!;
  return post(`/reports/${report.type}/${report.id}/${action}`, { note, seenAt, ...(person ? { personId: person.id } : {}) });
};
const nameOf = (person: ReportPerson) => (person.isDeleted ? texts.reports.deletedPerson : person.name || t.thisPersonFirst);
const canCheckConcert = computed(() => report.type === 'concert' && report.name !== null);
</script>

<template>
  <div>
    <ul class="border-t border-line">
      <li v-if="report.status === 'closed'" class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-line py-5">
        <div class="flex min-w-0 gap-3">
          <AppIcon name="circle-check" class="mt-0.5 shrink-0 text-good" />
          <div><h3 class="font-semibold">{{ t.closed }}</h3><p class="mt-0.5 text-soft">{{ t.closedHint }}</p></div>
        </div>
        <AppButton to="/reports">{{ t.toNew }}</AppButton>
      </li>
      <li v-if="canCheckConcert" class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-line py-5">
        <div class="min-w-0 flex-1 basis-72"><h3 class="font-semibold">{{ t.steps.concert.title }}</h3><p class="mt-0.5 text-soft">{{ t.steps.concert.hint }}</p></div>
        <AppButton :look="report.status === 'closed' ? 'plain' : 'main'" :to="`/concerts/${report.id}`">{{ t.openConcert }}</AppButton>
      </li>
      <li v-for="action in report.actions" :key="action" class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-line py-5">
        <div class="min-w-0 flex-1 basis-72"><h3 class="font-semibold">{{ t.steps[action].title }}</h3><p class="mt-0.5 text-soft">{{ t.steps[action].hint }}</p></div>
        <AppButton :look="action === 'review' && !canCheckConcert ? 'main' : 'plain'" aria-haspopup="dialog" @click="ask(action)">{{ texts.decide.actions[action].open }}</AppButton>
      </li>
    </ul>

    <template v-if="report.people.length">
      <h3 class="mt-10 mb-3 font-semibold">{{ t.person[report.type] }}</h3>
      <ul class="border-t border-line">
        <li v-for="person in report.people" :key="person.id" class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-line py-5">
          <div class="min-w-0 flex-1 basis-72">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h4 class="text-lead font-semibold wrap-anywhere"><bdi>{{ nameOf(person) }}</bdi></h4>
              <StatusWord v-if="person.isSuspended" v-bind="lookOf.person('suspended')" />
              <StatusWord v-else :word="t.personStands" icon="circle-check" tone="calm" />
            </div>
            <p v-if="person.isDeleted" class="mt-0.5 text-small text-soft">{{ texts.reports.code(codeOf(person.id)) }}</p>
            <p class="mt-1 max-w-prose text-soft">{{ person.isSuspended ? t.alreadyHint : person.action === 'suspend' ? t.suspendHint : person.action ? t.suspendDeletedHint : t.nothingLeft }}</p>
          </div>
          <AppButton v-if="person.action" aria-haspopup="dialog" :aria-label="`${texts.decide.actions[person.action].open}: ${nameOf(person)}`" @click="ask(person.action, person)">{{ texts.decide.actions[person.action].open }}</AppButton>
          <AppButton v-else-if="person.isSuspended" to="/suspended">{{ t.toSuspended }}</AppButton>
        </li>
      </ul>
    </template>

    <DecisionDialog
      v-if="chosen"
      v-model:open="isOpen"
      :action="chosen.action"
      :name="chosen.person ? nameOf(chosen.person) : (report.name ?? '')"
      :more="chosen.action === 'close' && report.type === 'concert' ? t.closeConcert : undefined"
      :send
      @done="emit('done')"
      @stale="emit('stale')"
    />
  </div>
</template>
