<script setup lang="ts">
import type { Me, OpenInvitation } from '#shared/types/admin-api';

definePageMeta({ layout: 'bare', isPublic: true });
useHead({ title: texts.signUp.title });

const admin = useAdmin(), { own } = useApi(), { say } = useToasts();
const state = ref<'checking' | 'open' | 'gone' | 'none' | 'failed'>('checking');
const invitation = shallowRef<OpenInvitation>();
const name = ref(''), password = ref(''), isBusy = ref(false), failure = ref<Failure | null>(null);
let code = '';

async function look() {
  state.value = 'checking';
  try {
    invitation.value = await own<OpenInvitation>('/invitation/look', 'POST', { code });
    state.value = 'open';
  } catch (error) {
    failure.value = error instanceof Failure ? error : new Failure('unknown');
    state.value = failure.value.code === 'not_found' ? 'gone' : 'failed';
  }
}
onMounted(() => {
  // The code stands after #, which browsers send to nobody. It leaves the address bar and the history at once.
  code = location.hash.slice(1).trim();
  if (!code) { state.value = 'none'; return; }
  history.replaceState(history.state, '', location.pathname);
  void look();
});

async function join() {
  if (isBusy.value) return;
  isBusy.value = true;
  failure.value = null;
  try {
    const answer = await own<{ admin: Me }>('/invitation/accept', 'POST', { code, name: name.value.trim(), password: password.value });
    admin.value = answer.admin;
    await navigateTo('/', { replace: true });
    say(texts.signUp.welcome(answer.admin.name));
  } catch (error) {
    failure.value = error instanceof Failure ? error : new Failure('unknown');
    if (failure.value.code === 'not_found') state.value = 'gone';
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <div>
    <template v-if="state === 'none' || state === 'gone'">
      <h1 class="font-title text-title font-semibold tracking-[-0.01em]">{{ state === 'none' ? texts.signUp.noneTitle : texts.signUp.goneTitle }}</h1>
      <p class="mt-3 text-soft">{{ state === 'none' ? texts.signUp.none : texts.signUp.gone }}</p>
      <AppButton to="/sign-in" class="mt-8">{{ texts.signUp.toSignIn }}</AppButton>
    </template>

    <template v-else>
      <h1 class="font-title text-title font-semibold tracking-[-0.01em]">{{ texts.signUp.title }}</h1>
      <div v-if="state === 'checking'" role="status" class="mt-3 flex items-center gap-2.5 text-soft"><AppIcon name="loader-circle" class="animate-spin" />{{ texts.signUp.checking }}</div>
      <template v-else-if="state === 'failed'">
        <NoticeBox tone="stop" class="mt-6">{{ failure?.text }}</NoticeBox>
        <AppButton icon="refresh-cw" class="mt-6" @click="look">{{ texts.errors.retry }}</AppButton>
      </template>
      <template v-else-if="invitation">
        <p class="mt-1.5 text-soft">{{ texts.signUp.lead(invitation.role) }}</p>
        <NoticeBox v-if="failure && failure.code !== 'invalid'" tone="stop" class="mt-6">{{ failure.text }}</NoticeBox>
        <form method="post" class="mt-8 space-y-6" novalidate @submit.prevent="join">
          <TextField :model-value="invitation.email" :label="texts.signUp.email" :hint="texts.signUp.emailHint" type="email" name="email" autocomplete="username" readonly />
          <TextField v-model="name" :label="texts.signUp.name" :hint="texts.signUp.nameHint" name="name" autocomplete="name" maxlength="80" :error="failure?.field('name')" />
          <TextField v-model="password" :label="texts.signUp.password" :hint="texts.password.hint" is-password name="password" autocomplete="new-password" :error="failure?.field('password')" />
          <AppButton look="main" type="submit" class="w-full" :busy="isBusy && texts.signUp.busy">{{ texts.signUp.button }}</AppButton>
        </form>
        <p class="mt-8 text-small text-soft">{{ texts.signUp.ends }} <LocalTime :at="invitation.expiresAt" />.</p>
      </template>
    </template>
  </div>
</template>
