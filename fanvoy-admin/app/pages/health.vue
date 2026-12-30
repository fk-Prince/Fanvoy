<script setup lang="ts">
import type { Health } from '#shared/types/admin-api';

const health = useLoad<Health>(() => '/health');
useEveryMinute(health.reload);

const t = texts.health;
const parts = computed(() => (health.data ? healthParts(health.data) : []));
/** What does not work at all comes before what only needs watching. */
const troubles = computed(() => parts.value.filter((part) => part.tone !== 'good').sort((a, b) => Number(b.tone === 'stop') - Number(a.tone === 'stop')));
const fine = computed(() => parts.value.filter((part) => part.tone === 'good'));

// A failed update keeps the old time, which is the truth.
const updatedAt = ref<string>();
watch(() => health.data, (now) => { if (now) updatedAt.value = new Date().toISOString(); }, { immediate: true });
</script>

<template>
  <div>
    <PageHeader :title="t.title" :lead="t.lead">
      <div class="flex items-center gap-4 text-soft">
        <p v-if="updatedAt" class="text-small">{{ texts.overview.updated }} <LocalTime :at="updatedAt" as="ago" /></p>
        <AppButton look="quiet" icon="refresh-cw" :busy="health.isLoading && texts.overview.refreshing" @click="health.reload()">{{ texts.overview.refresh }}</AppButton>
      </div>
    </PageHeader>

    <StateBox :of="health">
      <div role="status" class="flex gap-3.5">
        <AppIcon :name="troubles.length ? 'triangle-alert' : 'circle-check'" class="mt-1 size-6 shrink-0" :class="troubles.length ? 'text-warn' : 'text-good'" />
        <div>
          <h2 class="font-title text-heading font-semibold">{{ troubles.length ? t.needs(troubles.length) : t.fine }}</h2>
          <p class="mt-0.5 text-soft">{{ troubles.length ? t.needsHint : t.fineHint }}</p>
        </div>
      </div>

      <ul v-if="troubles.length" class="mt-6 border-t border-line">
        <li v-for="part in troubles" :key="part.key" class="grid gap-x-12 gap-y-4 border-b border-line py-7 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h3 class="text-lead font-semibold">{{ part.name }}</h3>
              <StatusWord :word="part.word" :icon="part.icon" :tone="part.tone" />
            </div>
            <p class="mt-1.5 text-soft">{{ part.about }}</p>
            <p v-if="part.hint" class="mt-1.5 text-small text-soft">{{ part.hint }} <LocalTime v-if="part.at" :at="part.at" as="ago" /></p>
          </div>
          <div>
            <h4 class="font-semibold">{{ t.todo }}</h4>
            <p class="mt-1 max-w-prose">{{ part.todo }}</p>
          </div>
        </li>
      </ul>

      <section v-if="fine.length" :aria-label="t.working" :class="troubles.length ? 'mt-14' : 'mt-6'">
        <h2 v-if="troubles.length" class="mb-4 font-title text-heading font-semibold">{{ t.working }}</h2>
        <ul class="border-t border-line">
          <li v-for="part in fine" :key="part.key" class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line py-5 lg:grid lg:grid-cols-[11rem_10rem_minmax(0,1fr)] lg:items-start lg:gap-x-6">
            <h3 class="font-semibold">{{ part.name }}</h3>
            <div><StatusWord :word="part.word" :icon="part.icon" :tone="part.tone" /></div>
            <div class="w-full">
              <p>{{ part.about }}</p>
              <p v-if="part.hint" class="mt-1 text-small text-soft">{{ part.hint }} <LocalTime v-if="part.at" :at="part.at" as="ago" /></p>
            </div>
          </li>
        </ul>
      </section>
    </StateBox>
    <p v-if="health.failure?.code === 'server_away' && !health.data" class="mt-6 max-w-prose">{{ t.away }}</p>
  </div>
</template>
