<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue';
import type { DecisionAction, DecisionWords } from '~/utils/texts';

/**
 * Asks for the reason of a decision and says what will happen. Nothing is sent before the second button.
 *
 *   <DecisionDialog v-model:open="isOpen" action="suspend" :name="person.name" :send="(note) => post(`/people/${id}/suspend`, { note })"
 *     @done="person.reload()" @stale="person.reload()" />
 *
 * The words come from texts.decide.actions. `done`: it worked, and a toast says so. `stale`: someone else was faster or it looks
 * different now, and the person wants to look again.
 */
const isOpen = defineModel<boolean>('open', { required: true });
const { action, name = '', send, isNoteOptional, more } = defineProps<{ action: DecisionAction; name?: string; send: (note: string) => Promise<unknown>; isNoteOptional?: boolean; /** What else will happen, only in this case. */ more?: string }>();
const emit = defineEmits<{ done: []; stale: [] }>();

const { say } = useToasts();
const words = computed<DecisionWords>(() => texts.decide.actions[action]);
const id = useId(), note = ref(''), isBusy = ref(false), noteError = ref<string>(), failure = ref<Failure | null>(null);
const field = useTemplateRef<HTMLTextAreaElement>('field'), again = useTemplateRef<ComponentPublicInstance>('again');
const isStale = computed(() => failure.value?.code === 'too_late' || failure.value?.code === 'changed');
const LONGEST = 500;

watch(isOpen, (open) => { if (open) { note.value = ''; noteError.value = undefined; failure.value = null; } });

async function decide() {
  if (isBusy.value) return;
  const text = note.value.trim();
  noteError.value = (text || !isNoteOptional) && (text.length < 3 || text.length > LONGEST) ? texts.errors.note.required : undefined;
  if (noteError.value) return field.value?.focus();
  isBusy.value = true;
  failure.value = null;
  try {
    await send(text);
    isOpen.value = false;
    say(words.value.done(name));
    emit('done');
  } catch (error) {
    failure.value = error instanceof Failure ? error : new Failure('unknown');
    noteError.value = failure.value.field('note');
    if (noteError.value) field.value?.focus();
    // The form is gone, and the keyboard with it.
    else if (isStale.value) void nextTick(() => again.value?.$el.focus());
  } finally {
    isBusy.value = false;
  }
}
function lookAgain() {
  isOpen.value = false;
  emit('stale');
}
</script>

<template>
  <DialogBox v-model:open="isOpen" :title="words.title(name)" :is-busy>
    <template v-if="isStale">
      <NoticeBox tone="warn">{{ failure!.code === 'changed' ? texts.decide.changed : texts.decide.tooLate }}</NoticeBox>
      <div class="mt-6 flex justify-end"><AppButton ref="again" icon="refresh-cw" @click="lookAgain">{{ texts.decide.again }}</AppButton></div>
    </template>
    <form v-else novalidate @submit.prevent="decide">
      <p v-if="words.yours" class="mb-5 text-lead">{{ words.yours }}</p>
      <h3 class="mb-2 font-semibold">{{ texts.decide.before }}</h3>
      <ul class="mb-6 list-disc space-y-1.5 pl-5 marker:text-outline">
        <li v-for="effect in more ? [...words.effects, more] : words.effects" :key="effect">{{ effect }}</li>
      </ul>

      <label :for="id" class="block font-semibold">{{ isNoteOptional ? texts.team.dialog.note : texts.decide.reason }}</label>
      <p :id="`${id}-hint`" class="mt-0.5 mb-2 text-small text-soft">{{ texts.decide.reasonHint }}</p>
      <textarea :id="id" ref="field" v-model="note" rows="3" :maxlength="LONGEST" class="field field-sizing-content min-h-24 resize-y" :aria-invalid="noteError ? true : undefined" :aria-describedby="`${id}-hint${noteError ? ` ${id}-error` : ''}`" />
      <p v-if="noteError" :id="`${id}-error`" class="mt-1.5 flex gap-1.5 text-small font-semibold text-stop"><AppIcon name="octagon-x" class="mt-px size-4 shrink-0" />{{ noteError }}</p>

      <NoticeBox v-if="failure && !noteError" tone="stop" class="mt-4">{{ failure.text }}</NoticeBox>
      <div class="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <AppButton :disabled="isBusy" @click="isOpen = false">{{ texts.decide.back }}</AppButton>
        <AppButton :look="words.isHard ? 'stop' : 'main'" type="submit" :busy="isBusy && texts.decide.busy">{{ words.button }}</AppButton>
      </div>
    </form>
  </DialogBox>
</template>
