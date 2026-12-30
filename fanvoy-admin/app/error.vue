<script setup lang="ts">
import type { NuxtError } from '#app';

const { error } = defineProps<{ error: NuxtError }>();
const kind = computed(() => (error.status === 404 ? 'missing' : error.status === 403 ? 'notAllowed' : 'other'));
useHead({ title: () => texts.errorPage[`${kind.value}Title`] });
const look = useLook();
useHead({ htmlAttrs: { 'data-theme': () => (look.value === 'system' ? undefined : look.value) } });
</script>

<template>
  <NuxtLayout name="bare">
    <h1 class="font-title text-title font-semibold tracking-[-0.01em]">{{ texts.errorPage[`${kind}Title`] }}</h1>
    <p class="mt-3 text-soft">{{ texts.errorPage[kind] }}</p>
    <div class="mt-8 flex flex-wrap gap-3">
      <AppButton look="main" @click="clearError({ redirect: '/' })">{{ texts.errorPage.home }}</AppButton>
      <AppButton v-if="kind === 'other'" icon="refresh-cw" @click="reloadNuxtApp({ force: true })">{{ texts.errorPage.again }}</AppButton>
    </div>
  </NuxtLayout>
</template>
