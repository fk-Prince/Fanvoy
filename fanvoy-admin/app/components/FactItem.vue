<script setup lang="ts">
/** One line of a <dl>: what it is, and under it what it says. `hint` explains it in small letters. */
defineProps<{ label: string; hint?: string }>();
</script>

<template>
  <div class="border-b border-line py-3.5">
    <dt class="text-small text-soft">{{ label }}</dt>
    <dd class="mt-0.5 wrap-anywhere"><slot /></dd>
    <dd v-if="hint" class="mt-0.5 text-small text-soft">{{ hint }}</dd>
  </div>
</template>
