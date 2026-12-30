<script setup lang="ts">
import type { IconName } from '~/utils/icons';

/**
 * `main` is the one pink button of a page. `stop` takes something away. `plain` is everything else, `quiet` sits in rows.
 * With `to` it is a link that looks the same.
 */
const { look = 'plain', type = 'button' } = defineProps<{
  look?: 'main' | 'plain' | 'quiet' | 'stop';
  icon?: IconName;
  to?: string;
  type?: 'button' | 'submit';
  /** Says what is happening, and takes no second click meanwhile. */
  busy?: string | false;
}>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
const Link = resolveComponent('NuxtLink');

const looks = {
  main: 'min-h-11 px-5 bg-pink text-plum hover:bg-pink-strong active:bg-pink-strong',
  plain: 'min-h-11 px-4 border border-outline text-ink hover:bg-panel active:bg-blush',
  quiet: 'min-h-9 px-3 -mx-3 text-ink underline decoration-outline underline-offset-4 hover:bg-panel hover:decoration-ink active:bg-blush',
  stop: 'min-h-11 px-5 bg-stop-fill text-white hover:bg-[#93101f] active:bg-[#7d0c1a]',
};
</script>

<template>
  <component
    :is="to ? Link : 'button'"
    :to
    :type="to ? undefined : type"
    :aria-disabled="busy ? true : undefined"
    class="inline-flex items-center justify-center gap-2 rounded-field font-semibold transition-colors duration-150 disabled:opacity-50 aria-disabled:opacity-70"
    :class="looks[look]"
    @click="(event: MouseEvent) => (busy ? event.preventDefault() : emit('click', event))"
  >
    <AppIcon v-if="busy" name="loader-circle" class="animate-spin" />
    <AppIcon v-else-if="icon" :name="icon" />
    <span><template v-if="busy">{{ busy }}</template><slot v-else /></span>
  </component>
</template>
