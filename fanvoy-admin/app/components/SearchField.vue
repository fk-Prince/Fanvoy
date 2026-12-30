<script setup lang="ts">
/** Searches when Enter or the button is pressed, never on each letter: <SearchField label="Name or whole email address" :value="list.q" @search="(q) => navigateTo(list.to({ q }))" /> */
const { value } = defineProps<{ label: string; value: string }>();
const emit = defineEmits<{ search: [q: string] }>();
const id = useId();
const text = ref(value);
watch(() => value, (now) => { text.value = now; });
</script>

<template>
  <form role="search" class="flex w-full max-w-md items-end gap-2" @submit.prevent="emit('search', text.trim())">
    <div class="min-w-0 flex-1">
      <label :for="id" class="mb-1.5 block text-small font-semibold">{{ label }}</label>
      <div class="relative">
        <input :id="id" v-model="text" type="text" inputmode="search" enterkeyhint="search" maxlength="80" autocomplete="off" spellcheck="false" class="field pr-11" >
        <button v-if="value" type="button" class="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-field text-soft hover:text-ink" :aria-label="texts.list.clear" @click="emit('search', '')"><AppIcon name="x" class="size-4.5" /></button>
      </div>
    </div>
    <AppButton type="submit" icon="search">{{ texts.list.search }}</AppButton>
  </form>
</template>
