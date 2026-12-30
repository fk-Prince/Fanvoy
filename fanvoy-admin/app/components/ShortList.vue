<script setup lang="ts" generic="Item extends { id: string }">
/** Rows of a part of a page. Only the first few, so that what stands below is not pushed far away; a button shows the rest. */
const { items, most = 5 } = defineProps<{ items: readonly Item[]; most?: number }>();
defineSlots<{ default: (props: { item: Item }) => unknown }>();
const isOpen = ref(false), id = useId();
// One more row takes no more room than the button.
const isLong = computed(() => items.length > most + 1);
const shown = computed(() => (isLong.value && !isOpen.value ? items.slice(0, most) : items));
</script>

<template>
  <div>
    <ul :id="id" class="border-t border-line">
      <li v-for="item in shown" :key="item.id" class="relative border-b border-line py-4 transition-colors duration-150 has-[.covers-row]:hover:bg-panel"><slot :item="item" /></li>
    </ul>
    <AppButton v-if="isLong" look="quiet" class="mt-3" :aria-expanded="isOpen" :aria-controls="id" @click="isOpen = !isOpen">{{ isOpen ? texts.list.fewer : texts.list.showAll(items.length) }}</AppButton>
  </div>
</template>
