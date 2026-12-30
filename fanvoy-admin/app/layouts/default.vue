<script setup lang="ts">
const overview = useOverview();
useEveryMinute(overview.reload);

const menu = useTemplateRef<HTMLDialogElement>('menu');
const isOpen = ref(false);
function openMenu() {
  menu.value?.showModal();
  isOpen.value = true;
}
// Choosing a page closes the menu.
const route = useRoute();
watch(() => route.fullPath, () => menu.value?.close());
</script>

<template>
  <div class="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
    <a href="#content" class="sr-only z-50 rounded-field bg-pink px-4 py-3 font-semibold text-plum focus:not-sr-only focus:fixed focus:top-3 focus:left-3">{{ texts.skip }}</a>

    <!-- Wide: the rail stays. -->
    <div class="on-plum sticky top-0 hidden h-dvh flex-col overflow-y-auto bg-plum text-white lg:flex">
      <NuxtLink to="/" class="mx-4 mt-6 mb-7 rounded-field px-1.5 py-1"><BrandLogo white /></NuxtLink>
      <MainNav :overview="overview.data" class="flex-1 px-3 pb-3" />
    </div>

    <!-- Narrow: a bar with a menu. -->
    <div class="on-plum sticky top-0 z-30 flex items-center justify-between bg-plum px-4 py-2.5 text-white lg:hidden">
      <NuxtLink to="/" class="-ml-1 rounded-field px-1 py-0.5"><BrandLogo white /></NuxtLink>
      <button type="button" class="-mr-2 inline-flex min-h-11 items-center gap-2 rounded-field px-3 font-semibold hover:bg-plum-raised" aria-haspopup="dialog" :aria-expanded="isOpen" @click="openMenu">
        <AppIcon name="menu" />{{ texts.nav.open }}
      </button>
    </div>
    <dialog ref="menu" class="on-plum m-0 h-dvh max-h-none w-full max-w-none bg-plum text-white backdrop:bg-plum" :aria-label="texts.nav.open" @close="isOpen = false">
      <div class="flex min-h-full flex-col">
        <div class="flex items-center justify-between px-4 py-2.5">
          <BrandLogo white />
          <button type="button" class="-mr-2 inline-flex size-11 items-center justify-center rounded-field hover:bg-plum-raised" :aria-label="texts.nav.close" @click="menu?.close()"><AppIcon name="x" /></button>
        </div>
        <MainNav :overview="overview.data" class="flex-1 px-3 pt-3 pb-4" @choose="menu?.close()" />
      </div>
    </dialog>

    <main id="content" tabindex="-1" class="mx-auto w-full max-w-[74rem] min-w-0 px-4 pt-7 pb-20 outline-none sm:px-7 lg:px-10 lg:pt-9"><slot /></main>
  </div>
</template>
