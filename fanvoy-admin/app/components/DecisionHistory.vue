<script setup lang="ts">
import type { Decision } from '#shared/types/admin-api';

/** What admins decided about one thing, newest first, each with its reason. The log has a table of its own. */
defineProps<{ decisions: readonly Decision[]; empty: string }>();
</script>

<template>
  <ShortList v-if="decisions.length" v-slot="{ item }" :items="decisions">
    <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-0.5">
      <p class="font-semibold">{{ texts.decide.actions[item.action].log }}</p>
      <p class="text-small text-soft"><LocalTime :at="item.at" /></p>
    </div>
    <p v-if="item.note" class="any-script mt-1 max-w-prose">{{ item.note }}</p>
    <p class="mt-1 text-small text-soft"><bdi>{{ item.admin?.name ?? texts.decisions.formerAdmin }}</bdi></p>
  </ShortList>
  <p v-else class="border-y border-line py-5 text-soft">{{ empty }}</p>
</template>
