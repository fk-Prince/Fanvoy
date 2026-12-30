<script setup lang="ts">
/** A dialog of the browser itself: it keeps the keyboard inside, closes with Escape and gives the focus back. */
const isOpen = defineModel<boolean>('open', { required: true });
const { isBusy } = defineProps<{ title: string; isBusy?: boolean }>();
const box = useTemplateRef<HTMLDialogElement>('box');
const id = useId();

watch(isOpen, (open) => (open ? box.value?.showModal() : box.value?.close()), { flush: 'post' });
onMounted(() => { if (isOpen.value) box.value?.showModal(); });
</script>

<template>
  <dialog
    ref="box"
    :aria-labelledby="id"
    class="mt-auto mb-0 max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-box bg-ground p-0 text-ink shadow-float backdrop:bg-[#1c040f]/60 sm:m-auto sm:max-w-[34rem] sm:rounded-box dark-edge"
    @close="isOpen = false"
    @cancel="(event) => { if (isBusy) event.preventDefault(); }"
  >
    <div v-if="isOpen" class="px-5 pt-6 pb-6 sm:px-7 sm:pb-7">
      <h2 :id="id" class="mb-4 font-title text-heading font-semibold wrap-anywhere">{{ title }}</h2>
      <slot />
    </div>
  </dialog>
</template>
