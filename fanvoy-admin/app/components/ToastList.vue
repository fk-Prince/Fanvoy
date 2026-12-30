<script setup lang="ts">
/** Short news at the bottom. It stays 7 seconds, and as long as somebody points at it or is in it. */
const { toasts, close } = useToasts();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const hold = (id: number) => clearTimeout(timers.get(id));
function countDown(id: number) {
  hold(id);
  timers.set(id, setTimeout(() => { timers.delete(id); close(id); }, 7000));
}
watch(toasts, (now) => { for (const { id } of now) if (!timers.has(id)) countDown(id); });
</script>

<template>
  <div role="status" class="on-plum pointer-events-none fixed inset-x-4 bottom-4 z-40 flex flex-col items-center gap-2 sm:bottom-6 lg:left-60">
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto flex max-w-lg items-center gap-3 rounded-field border border-plum-raised bg-plum py-1.5 pr-1.5 pl-4 text-white shadow-float"
        @pointerenter="hold(toast.id)"
        @pointerleave="countDown(toast.id)"
        @focusin="hold(toast.id)"
        @focusout="countDown(toast.id)"
      >
        <AppIcon :name="toast.tone === 'good' ? 'circle-check' : 'octagon-x'" class="shrink-0" :class="toast.tone === 'good' ? 'text-[#86e0ac]' : 'text-[#ffa3ac]'" />
        <p class="min-w-0 flex-1 py-1 wrap-anywhere">{{ toast.text }}</p>
        <button type="button" class="inline-flex size-9 shrink-0 items-center justify-center rounded-field text-plum-soft hover:bg-plum-raised hover:text-white" :aria-label="texts.toast.close" @click="close(toast.id)"><AppIcon name="x" class="size-4.5" /></button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active, .toast-leave-active { transition: opacity 180ms var(--ease-out), translate 220ms var(--ease-out); }
.toast-enter-from, .toast-leave-to { opacity: 0; translate: 0 0.75rem; }
</style>
