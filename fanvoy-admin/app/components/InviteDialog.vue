<script setup lang="ts">
import type { NewInvitation, Role } from '#shared/types/admin-api';

const isOpen = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ made: [] }>();
const { post } = useApi(), t = texts.team.dialog;

const email = ref(''), role = ref<Role>('moderator'), note = ref(''), isBusy = ref(false), failure = ref<Failure | null>(null);
const made = shallowRef<NewInvitation>(), isCopied = ref(false);
const link = computed(() => (made.value ? `${location.origin}/sign-up#${made.value.code}` : ''));
const field = useTemplateRef<HTMLInputElement>('field');
const emailError = computed(() => (failure.value?.fields.email === 'taken' ? t.taken : failure.value?.field('email')));

watch(isOpen, (open) => {
  // The code is forgotten as soon as the dialog closes.
  if (!open) made.value = undefined;
  else { email.value = note.value = ''; role.value = 'moderator'; failure.value = null; isCopied.value = false; }
});

async function make() {
  if (isBusy.value) return;
  isBusy.value = true;
  failure.value = null;
  const text = note.value.trim();
  try {
    made.value = await post<NewInvitation>('/invitations', { email: email.value.trim(), role: role.value, ...(text ? { note: text } : {}) });
    emit('made');
  } catch (error) {
    failure.value = error instanceof Failure ? error : new Failure('unknown');
  } finally {
    isBusy.value = false;
  }
}
async function copy() {
  // Browsers only allow the clipboard on https and on this computer. The link is marked, so Ctrl+C works everywhere.
  field.value?.select();
  try {
    await navigator.clipboard.writeText(link.value);
    isCopied.value = true;
  } catch { /* the text stays marked */ }
}
</script>

<template>
  <DialogBox v-model:open="isOpen" :title="made ? t.readyTitle : t.title" :is-busy>
    <template v-if="made">
      <p class="mb-5">{{ t.ready(made.email) }}</p>
      <label for="invitation-link" class="mb-1.5 block font-semibold">{{ t.link }}</label>
      <input id="invitation-link" ref="field" :value="link" readonly class="field" @focus="field?.select()" >
      <div class="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <AppButton @click="isOpen = false">{{ t.done }}</AppButton>
        <AppButton look="main" :icon="isCopied ? 'check' : 'copy'" @click="copy"><span aria-live="polite">{{ isCopied ? t.copied : t.copy }}</span></AppButton>
      </div>
    </template>

    <form v-else novalidate class="space-y-6" @submit.prevent="make">
      <p class="text-soft">{{ t.lead }}</p>
      <TextField v-model="email" :label="t.email" type="email" name="invited" autocomplete="off" autocapitalize="none" spellcheck="false" :error="emailError" />
      <fieldset>
        <legend class="mb-2 font-semibold">{{ t.role }}</legend>
        <div class="space-y-2">
          <label v-for="value in (['moderator', 'owner'] as const)" :key="value" class="flex cursor-pointer gap-3 rounded-field border border-outline px-4 py-3 has-checked:border-ink has-checked:bg-panel">
            <input v-model="role" type="radio" name="role" :value class="mt-1 size-4 shrink-0 accent-data" >
            <span><span class="block font-semibold">{{ texts.roles[value] }}</span><span class="block text-small text-soft">{{ t.roles[value] }}</span></span>
          </label>
        </div>
      </fieldset>
      <TextField v-model="note" :label="t.note" maxlength="500" name="note" autocomplete="off" :error="failure?.field('note')" />
      <NoticeBox v-if="failure && failure.code !== 'invalid'" tone="stop">{{ failure.text }}</NoticeBox>
      <div class="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <AppButton :disabled="isBusy" @click="isOpen = false">{{ texts.decide.back }}</AppButton>
        <AppButton look="main" type="submit" :busy="isBusy && t.making">{{ t.make }}</AppButton>
      </div>
    </form>
  </DialogBox>
</template>
