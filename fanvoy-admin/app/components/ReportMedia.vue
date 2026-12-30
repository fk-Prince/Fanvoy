<script setup lang="ts">
import type { Report } from '#shared/types/admin-api';

/**
 * The reported photo or video behind a cover. Nothing of it is asked from the server before the button is pressed, also not the
 * still picture of a video, because it can be shocking.
 */
const { reportId, media } = defineProps<{ reportId: string; media: NonNullable<Report['media']> }>();
const t = texts.reports.media;
const shown = ref<'file' | 'still' | null>(null), state = ref<'loading' | 'ready' | 'failed'>('loading');
const box = useTemplateRef<HTMLElement>('box');
const address = computed(() => `/media/report/${reportId}${shown.value === 'still' ? '/still' : ''}`);
const kind = computed(() => (shown.value === 'still' ? 'still' : media.kind));

/** The button that was pressed goes away, so the keyboard moves on to the one that takes its place. */
async function show(what: 'file' | 'still' | null) {
  shown.value = what;
  state.value = 'loading';
  await nextTick();
  box.value?.querySelector('button')?.focus();
}
async function tryAgain() {
  const what = shown.value;
  shown.value = null;
  await nextTick();
  await show(what);
}
</script>

<template>
  <div ref="box" role="group" :aria-label="t.title[media.kind]" class="mt-4 max-w-lg border-t border-outline/50 pt-4">
    <div v-if="!shown" class="flex gap-3.5 pb-1">
      <AppIcon name="eye-off" class="mt-0.5 shrink-0" />
      <div class="min-w-0">
        <p class="font-semibold">{{ t.title[media.kind] }}</p>
        <p class="mt-0.5">{{ t.warning }}</p>
        <p v-if="!media.hasFile" class="mt-1.5">{{ t.stillOnly }}</p>
        <p v-else-if="media.hasStill" class="mt-1.5">{{ t.stillFirst }}</p>
        <div class="mt-4 flex flex-wrap gap-3">
          <AppButton v-if="media.hasStill" icon="image" @click="show('still')">{{ t.show.still }}</AppButton>
          <AppButton v-if="media.hasFile" :icon="media.kind === 'video' ? 'play' : 'image'" @click="show('file')">{{ t.show[media.kind] }}</AppButton>
        </div>
      </div>
    </div>
    <template v-else>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1 pb-2.5">
        <AppButton look="quiet" icon="eye-off" @click="show(null)">{{ t.hide }}</AppButton>
        <AppButton v-if="shown === 'still' && media.hasFile" look="quiet" icon="play" @click="show('file')">{{ t.show.video }}</AppButton>
        <p v-if="kind === 'video' && state !== 'failed'" class="py-1.5 text-small">{{ t.muted }}</p>
      </div>
      <div v-if="state === 'failed'" role="alert" class="flex flex-wrap items-center justify-between gap-3 pb-1">
        <p class="flex gap-2.5"><AppIcon name="octagon-x" class="mt-0.5 shrink-0 text-stop" />{{ t.failed }}</p>
        <AppButton icon="refresh-cw" @click="tryAgain">{{ texts.errors.retry }}</AppButton>
      </div>
      <div v-else class="overflow-hidden rounded-field bg-plum">
        <p v-if="state === 'loading' && kind !== 'video'" role="status" class="px-4 py-3 text-white">{{ t.loading }}</p>
        <!-- eslint-disable-next-line vuejs-accessibility/media-has-caption -->
        <video v-if="kind === 'video'" :src="address" :aria-label="t.alt.video" controls muted playsinline preload="metadata" class="mx-auto max-h-[32rem] w-full" @loadedmetadata="state = 'ready'" @error="state = 'failed'" />
        <img v-else :src="address" :alt="t.alt[kind]" class="mx-auto max-h-[32rem] max-w-full" @load="state = 'ready'" @error="state = 'failed'" >
      </div>
    </template>
  </div>
</template>
