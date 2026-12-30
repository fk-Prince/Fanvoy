<script setup lang="ts">
/** One field with its label, hint and error. `isPassword` adds the button that shows what is typed. */
defineOptions({ inheritAttrs: false });
const { hint, error, isPassword, type = 'text' } = defineProps<{ label: string; hint?: string; error?: string; type?: string; isPassword?: boolean }>();
const model = defineModel<string>({ required: true });
const id = useId(), isShown = ref(false);
const describedBy = computed(() => [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined);
</script>

<template>
  <div>
    <label :for="id" class="mb-1.5 block font-semibold">{{ label }}</label>
    <div class="relative">
      <input :id="id" v-model="model" v-bind="$attrs" :type="isPassword && !isShown ? 'password' : isPassword ? 'text' : type" :aria-invalid="error ? true : undefined" :aria-describedby="describedBy" class="field" :class="isPassword && 'pr-12'" >
      <button v-if="isPassword" type="button" class="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-field text-soft hover:text-ink" :aria-label="isShown ? texts.password.hide : texts.password.show" @click="isShown = !isShown">
        <AppIcon :name="isShown ? 'eye-off' : 'eye'" />
      </button>
    </div>
    <p v-if="error" :id="`${id}-error`" class="mt-1.5 flex gap-1.5 text-small font-semibold text-stop"><AppIcon name="octagon-x" class="mt-px size-4 shrink-0" />{{ error }}</p>
    <p v-if="hint" :id="`${id}-hint`" class="mt-1.5 text-small text-soft">{{ hint }}</p>
  </div>
</template>
