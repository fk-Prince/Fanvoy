<script setup lang="ts">
import type { Overview } from '#shared/types/admin-api';
import type { IconName } from '~/utils/icons';

const { overview } = defineProps<{ overview?: Overview }>();
defineEmits<{ choose: [] }>();
const admin = useAdmin(), route = useRoute();

interface Place { to: string; label: string; icon: IconName; waiting?: number; trouble?: boolean }
const places = computed<Place[]>(() => [
  { to: '/', label: texts.nav.overview, icon: 'gauge' },
  { to: '/reports', label: texts.nav.reports, icon: 'flag', waiting: overview?.reports.received },
  { to: '/people', label: texts.nav.people, icon: 'users' },
  { to: '/groups', label: texts.nav.groups, icon: 'users-round' },
  { to: '/concerts', label: texts.nav.concerts, icon: 'ticket', waiting: overview?.counts.concertsUnderReview },
  { to: '/suspended', label: texts.nav.suspended, icon: 'ban' },
  { to: '/log', label: texts.nav.log, icon: 'scroll-text' },
  { to: '/health', label: texts.nav.health, icon: 'heart-pulse', trouble: overview ? !isHealthy(overview.health) : false },
  ...(admin.value?.role === 'owner' ? [{ to: '/team', label: texts.nav.team, icon: 'shield' } as const] : []),
]);
const isHere = (to: string) => (to === '/' ? route.path === '/' : route.path === to || route.path.startsWith(`${to}/`));
const row = 'flex min-h-11 items-center gap-3 rounded-field px-3 text-[0.9375rem] transition-colors duration-150';
</script>

<template>
  <nav :aria-label="texts.nav.label" class="flex flex-col">
    <ul class="space-y-0.5">
      <li v-for="place in places" :key="place.to">
        <NuxtLink
          :to="place.to"
          :aria-current="isHere(place.to) ? 'page' : undefined"
          :class="[row, isHere(place.to) ? 'bg-[#ffe0ec] font-semibold text-plum' : 'text-white hover:bg-plum-raised']"
          @click="$emit('choose')"
        >
          <AppIcon :name="place.icon" class="shrink-0" :class="isHere(place.to) ? '' : 'text-plum-soft'" />
          <span class="flex-1">{{ place.label }}</span>
          <span v-if="place.waiting" class="min-w-6 rounded-full px-1.5 text-center text-small font-semibold tabular-nums" :class="isHere(place.to) ? 'bg-plum text-white' : 'bg-white text-plum'">
            <span aria-hidden="true">{{ place.waiting }}</span><span class="sr-only">{{ texts.nav.waiting(place.waiting) }}</span>
          </span>
          <template v-if="place.trouble"><AppIcon name="triangle-alert" :class="isHere(place.to) ? 'text-[#7a4a00]' : 'text-[#ffcb78]'" /><span class="sr-only">{{ texts.nav.trouble }}</span></template>
        </NuxtLink>
      </li>
    </ul>
    <div class="mt-auto pt-6">
      <NuxtLink
        v-if="admin"
        to="/account"
        class="block rounded-field px-3 py-2.5 transition-colors duration-150"
        :class="isHere('/account') ? 'bg-[#ffe0ec] text-plum' : 'hover:bg-plum-raised'"
        :aria-current="isHere('/account') ? 'page' : undefined"
        @click="$emit('choose')"
      >
        <span class="block font-semibold wrap-anywhere">{{ admin.name }}</span>
        <span class="block text-small" :class="isHere('/account') ? 'text-[#6b4457]' : 'text-plum-soft'">{{ texts.nav.account }}</span>
      </NuxtLink>
    </div>
  </nav>
</template>
