<script setup lang="ts">
import type { Report, ReportType } from '#shared/types/admin-api';

/** What was there when somebody reported it: the profile, the group, the concert, or the message with the chat around it. */
const { report, type, name } = defineProps<{ report: Report; type: ReportType; /** What it is called now. */ name: string | null; isSame: boolean }>();
const t = texts.reports.one;
const evidence = computed(() => report.evidence);
const facts = computed(() => (evidence.value ? factsOf(evidence.value, type, name) : []));
const hasMessage = computed(() => evidence.value?.messages.some((line) => line.isReported) ?? false);
</script>

<template>
  <p v-if="isSame" class="mt-4 text-soft">{{ t.same[type] }}</p>
  <div v-else class="mt-5">
    <NoticeBox v-if="report.evidenceUnreadable" tone="warn">{{ t.unreadable }}</NoticeBox>
    <template v-else-if="evidence">
      <h4 class="font-semibold">{{ t.then[type] }}</h4>
      <p v-if="evidence.isErased" class="mt-1 text-soft">{{ t.partErased }}</p>
      <p v-if="type === 'message' && evidence.groupName" class="mt-0.5 text-soft">{{ t.inGroup }} <bdi class="wrap-anywhere">{{ evidence.groupName }}</bdi></p>

      <dl v-if="facts.length" class="mt-2 grid gap-x-8 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div v-for="fact in facts" :key="fact.label" class="py-1.5 sm:col-span-2 sm:grid sm:grid-cols-subgrid">
          <dt class="text-soft">{{ fact.label }}</dt>
          <dd>
            <p class="max-w-prose whitespace-pre-line wrap-anywhere" :dir="fact.isWritten ? 'auto' : undefined">{{ fact.text }}</p>
            <p v-if="fact.hint" class="text-small text-soft">{{ fact.hint }}</p>
          </dd>
        </div>
      </dl>

      <ol v-if="evidence.messages.length" class="mt-3 space-y-1">
        <li v-for="(line, index) in evidence.messages" :key="index" class="rounded-field px-4 py-3" :class="line.isReported ? 'bg-blush' : ''">
          <p v-if="line.isReported" class="mb-1.5 flex items-center gap-1.5 text-small font-semibold"><AppIcon name="flag" class="size-4" />{{ t.reportedMessage }}</p>
          <div class="flex flex-wrap items-baseline gap-x-3">
            <p class="font-semibold wrap-anywhere"><bdi>{{ line.from }}</bdi></p>
            <p class="text-small" :class="line.isReported ? 'text-ink' : 'text-soft'"><LocalTime :at="line.at" /></p>
          </div>
          <p v-if="line.isErased" class="mt-0.5" :class="line.isReported ? '' : 'text-soft'">{{ t.erasedMessage }}</p>
          <template v-else>
            <p v-if="line.text" dir="auto" class="mt-0.5 max-w-prose whitespace-pre-line wrap-anywhere">{{ line.text }}</p>
            <template v-if="line.media && !line.isReported"><p class="mt-0.5 text-soft">{{ t.sent[line.media] }}</p></template>
            <p v-else-if="line.media && !report.media" class="mt-0.5">{{ t.mediaGone[line.media] }}</p>
          </template>
          <ReportMedia v-if="line.isReported && report.media" :report-id="report.id" :media="report.media" />
        </li>
      </ol>
    </template>
    <p v-else-if="type !== 'app'" class="text-soft">{{ t.nothingKept }}</p>
    <!-- The chat cannot be read, but the file is still there. -->
    <ReportMedia v-if="report.media && !hasMessage" :report-id="report.id" :media="report.media" />
  </div>
</template>
