<script setup lang="ts">
/** The profile photo of somebody who was reported. The photo can be what the report is about, so it waits for a click too. */
defineProps<{ src: string; name: string }>();
const t = texts.reports.photo;
const isShown = ref(false), hasFailed = ref(false);
function turn() {
  // After a failure the same button tries again: the picture was taken out of the page, so it is asked for anew.
  isShown.value = hasFailed.value || !isShown.value;
  hasFailed.value = false;
}
</script>

<template>
  <div class="flex items-center gap-4">
    <div class="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-box bg-panel text-soft">
      <img v-if="isShown && !hasFailed" :src :alt="t.alt(name)" class="size-full object-cover" @error="hasFailed = true" >
      <AppIcon v-else :name="hasFailed ? 'octagon-x' : 'eye-off'" />
    </div>
    <div class="min-w-0">
      <p class="font-semibold">{{ t.title }}</p>
      <p v-if="hasFailed" role="alert" class="text-small text-soft">{{ texts.reports.media.failed }}</p>
      <p v-else-if="!isShown" class="text-small text-soft">{{ t.warning }}</p>
      <!-- One button that stays, so that the keyboard keeps its place. -->
      <AppButton look="quiet" class="mt-0.5" @click="turn">{{ hasFailed ? texts.errors.retry : isShown ? texts.reports.media.hide : t.show }}</AppButton>
    </div>
  </div>
</template>
