<script setup lang="ts">
const look = useLook();
useHead({
  titleTemplate: (title) => (title ? `${title} · ${texts.site}` : texts.site),
  htmlAttrs: { 'data-theme': () => (look.value === 'system' ? undefined : look.value) },
});
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <ToastList />
</template>
