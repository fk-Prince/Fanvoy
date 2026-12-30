<script setup lang="ts">
/** For people who are not logged in: the brand at one side, one form at the other. */
</script>

<template>
  <div class="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-1">
    <div class="on-plum bg-plum px-5 py-4 text-white sm:px-8 lg:flex lg:flex-col lg:p-12">
      <BrandLogo white class="lg:hidden" />
      <!-- The supplied symbol, whole and as it is. -->
      <img src="/brand/fanvoy-symbol-pink.svg" alt="" width="208" height="208" class="my-auto hidden w-full max-w-md self-center lg:block" >
      <p class="hidden font-title text-heading font-semibold lg:block">{{ texts.site }}</p>
    </div>
    <main id="content" class="flex flex-col px-5 py-10 sm:px-8 lg:justify-center lg:px-16"><div class="mx-auto w-full max-w-md lg:mx-0"><slot /></div></main>
  </div>
</template>
