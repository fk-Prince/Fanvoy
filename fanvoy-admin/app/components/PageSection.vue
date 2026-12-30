<script setup lang="ts">
/** One part of a page under its own heading: <PageSection title="Groups" hint="…"> … </PageSection>. Space between them comes from the page. */
defineProps<{ title: string; hint?: string }>();
const id = useId();
</script>

<template>
  <section :aria-labelledby="id">
    <h2 :id="id" class="font-title text-heading font-semibold">{{ title }}</h2>
    <p v-if="hint" class="mt-1 max-w-prose text-soft">{{ hint }}</p>
    <div class="mt-4"><slot /></div>
  </section>
</template>
