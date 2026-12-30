<script setup lang="ts">
import type { Me } from '#shared/types/admin-api';

definePageMeta({ layout: 'bare', isPublic: true });
useHead({ title: texts.signIn.title });

const route = useRoute(), admin = useAdmin(), { own } = useApi();
const email = ref(''), password = ref(''), isBusy = ref(false), failure = ref<Failure | null>(null);
const notice = computed(() => (route.query.ended ? texts.signIn.ended : route.query.done ? texts.signIn.done : undefined));

async function signIn() {
  if (isBusy.value) return;
  isBusy.value = true;
  failure.value = null;
  try {
    const answer = await own<{ admin: Me }>('/session', 'POST', { email: email.value, password: password.value });
    admin.value = answer.admin;
    await navigateTo(safePath(route.query.to), { replace: true });
  } catch (error) {
    failure.value = error instanceof Failure ? error : new Failure('unknown');
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <div>
    <h1 class="font-title text-title font-semibold tracking-[-0.01em]">{{ texts.signIn.title }}</h1>
    <p class="mt-1.5 text-soft">{{ texts.signIn.lead }}</p>
    <NoticeBox v-if="notice && !failure" class="mt-6">{{ notice }}</NoticeBox>
    <NoticeBox v-if="failure && failure.code !== 'invalid'" tone="stop" class="mt-6">{{ failure.text }}</NoticeBox>

    <!-- method: without JavaScript the password must never end up in the address. -->
    <form method="post" class="mt-8 space-y-6" novalidate @submit.prevent="signIn">
      <TextField v-model="email" :label="texts.signIn.email" type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" :error="failure?.field('email')" />
      <TextField v-model="password" :label="texts.signIn.password" is-password name="password" autocomplete="current-password" :error="failure?.field('password')" />
      <AppButton look="main" type="submit" class="w-full" :busy="isBusy && texts.signIn.busy">{{ texts.signIn.button }}</AppButton>
    </form>
    <p class="mt-8 text-small text-soft">{{ texts.signIn.forgot }}</p>
  </div>
</template>
