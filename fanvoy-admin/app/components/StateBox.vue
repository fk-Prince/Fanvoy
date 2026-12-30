<script setup lang="ts">
import type { Failure } from '~/utils/failure';
import type { IconName } from '~/utils/icons';

/**
 * Around everything that is loaded: shows the quiet blocks, the error with "Try again", the empty text, or the content.
 *   <StateBox :of="people" :is-empty="!people.data?.items.length" empty="Nobody yet" empty-hint="…"> … </StateBox>
 * An error while older data is there stands above that data and does not take it away.
 */
const { of, rows = 6 } = defineProps<{
  of: { data: unknown; failure: Failure | null; isLoading: boolean; reload: () => unknown };
  isEmpty?: boolean;
  empty?: string;
  emptyHint?: string;
  emptyIcon?: IconName;
  rows?: number;
}>();
const shows = computed(() => (of.data !== undefined ? 'content' : of.failure ? 'failure' : 'loading'));
</script>

<template>
  <div>
    <div v-if="of.failure" role="alert" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-box bg-stop-soft px-5 py-4" :class="shows === 'content' && 'mb-6'">
      <div class="flex min-w-0 gap-3 text-stop">
        <AppIcon name="octagon-x" class="mt-0.5 shrink-0" />
        <div><p class="font-semibold">{{ texts.errors.title }}</p><p class="mt-0.5 text-ink">{{ of.failure.text }}</p></div>
      </div>
      <AppButton icon="refresh-cw" :busy="of.isLoading && texts.overview.refreshing" @click="of.reload()">{{ texts.errors.retry }}</AppButton>
    </div>

    <div v-if="shows === 'loading'" role="status">
      <span class="sr-only">{{ texts.list.loading }}</span>
      <slot name="loading">
        <div aria-hidden="true" class="border-t border-line">
          <div v-for="n in rows" :key="n" class="flex items-center gap-6 border-b border-line py-4.5">
            <div class="loading-block h-4" :class="['w-2/5', 'w-1/3', 'w-1/2'][n % 3]" /><div class="loading-block ml-auto h-4 w-24" />
          </div>
        </div>
      </slot>
    </div>
    <template v-else-if="shows === 'content'">
      <div v-if="isEmpty" class="flex gap-3.5 border-y border-line py-7">
        <AppIcon :name="emptyIcon ?? 'check'" class="mt-0.5 shrink-0 text-soft" />
        <div><p class="font-semibold">{{ empty }}</p><p v-if="emptyHint" class="mt-1 max-w-prose text-soft">{{ emptyHint }}</p><slot name="empty" /></div>
      </div>
      <div v-else class="transition-opacity duration-200" :class="of.isLoading && 'opacity-60'" :aria-busy="of.isLoading"><slot /></div>
    </template>
  </div>
</template>
