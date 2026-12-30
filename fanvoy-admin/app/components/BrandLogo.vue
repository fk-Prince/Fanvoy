<script setup lang="ts">
/** The supplied files, never redrawn. `white` for plum, otherwise the one that fits light or dark. */
defineProps<{ white?: boolean }>();
</script>

<template>
  <!-- The white file has the same drawing with a small margin of its own. -->
  <img v-if="white" src="/brand/logo-white.png" alt="Fanvoy" width="4000" height="1110" class="h-9 w-auto" >
  <span v-else class="block">
    <img src="/brand/logo-dark.svg" alt="Fanvoy" width="612" height="170" class="only-light h-9 w-auto" >
    <img src="/brand/logo-white.png" alt="Fanvoy" width="4000" height="1110" class="only-dark h-9 w-auto" >
  </span>
</template>
