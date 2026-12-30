<script setup lang="ts">
/** The top of every page. It also names the browser tab. Buttons for the whole page go into the slot. */
const { title } = defineProps<{ title: string; lead?: string; back?: { to: string; label: string } }>();
useHead({ title: () => title });
</script>

<template>
  <header class="mb-8">
    <NuxtLink v-if="back" :to="back.to" class="mb-3 -ml-1 inline-flex min-h-8 items-center gap-1.5 rounded-field px-1 text-soft underline decoration-transparent underline-offset-4 hover:text-ink hover:decoration-outline">
      <AppIcon name="arrow-left" class="size-4.5" />{{ back.label }}
    </NuxtLink>
    <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div class="min-w-0">
        <h1 class="font-title text-title font-semibold tracking-[-0.01em] wrap-anywhere">{{ title }}</h1>
        <p v-if="lead" class="mt-1.5 max-w-prose text-soft">{{ lead }}</p>
      </div>
      <slot />
    </div>
  </header>
</template>
