<script setup lang="ts">
import type { Failure } from '~/utils/failure';

/**
 * StateBox for the page of one thing. When that thing is gone (an account was deleted, the link is wrong) it says so in the
 * words of the page, and does not keep showing what was there before.
 */
const { of } = defineProps<{ of: { data: unknown; failure: Failure | null; isLoading: boolean; reload: () => unknown }; gone: string; goneHint: string; /** The narrow column of the page stands on the right. */ sideRight?: boolean }>();
const isGone = computed(() => of.failure?.code === 'not_found');
</script>

<template>
  <div v-if="isGone" role="status" class="flex gap-3.5 border-y border-line py-7">
    <AppIcon name="search" class="mt-0.5 shrink-0 text-soft" />
    <div><p class="font-semibold">{{ gone }}</p><p class="mt-1 max-w-prose text-soft">{{ goneHint }}</p></div>
  </div>
  <StateBox v-else :of>
    <template #loading>
      <div aria-hidden="true" class="grid gap-x-14 gap-y-10" :class="sideRight ? 'xl:grid-cols-[minmax(0,1fr)_18rem]' : 'xl:grid-cols-[17rem_minmax(0,1fr)]'">
        <div v-for="part in 2" :key="part" class="space-y-7 border-t border-line pt-6">
          <div v-for="n in part + 3" :key="n" class="loading-block h-4" :class="['w-3/5', 'w-2/5', 'w-4/5'][n % 3]" />
        </div>
      </div>
    </template>
    <slot />
  </StateBox>
</template>
