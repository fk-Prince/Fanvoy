<script setup lang="ts">
import type { Look } from '~/composables/useLook';
import type { IconName } from '~/utils/icons';

const admin = useAdmin(), { put, own } = useApi(), { say } = useToasts(), look = useLook();
const looks: { value: Look; icon: IconName }[] = [{ value: 'system', icon: 'monitor' }, { value: 'light', icon: 'sun' }, { value: 'dark', icon: 'moon' }];

const current = ref(''), next = ref(''), isChanging = ref(false), failure = ref<Failure | null>(null);
const isWrong = computed(() => failure.value?.code === 'credentials_wrong');
async function change() {
  if (isChanging.value) return;
  isChanging.value = true;
  failure.value = null;
  try {
    await put('/me/password', { currentPassword: current.value, newPassword: next.value });
    current.value = next.value = '';
    say(texts.account.changed);
  } catch (error) {
    failure.value = error instanceof Failure ? error : new Failure('unknown');
  } finally {
    isChanging.value = false;
  }
}

const isLeaving = ref(false), leaveFailure = ref<Failure | null>(null);
async function leave() {
  isLeaving.value = true;
  leaveFailure.value = null;
  try {
    await own('/session', 'DELETE');
    // A whole new page, so that nothing of what was loaded stays in this one.
    await navigateTo('/sign-in?done=1', { external: true });
  } catch (error) {
    leaveFailure.value = error instanceof Failure ? error : new Failure('unknown');
    isLeaving.value = false;
  }
}
</script>

<template>
  <div v-if="admin" class="max-w-3xl">
    <PageHeader :title="texts.account.title" />
    <dl class="grid border-t border-line sm:grid-cols-3">
      <div class="border-b border-line py-4 pr-6"><dt class="text-small text-soft">{{ texts.account.name }}</dt><dd class="mt-0.5 font-semibold wrap-anywhere">{{ admin.name }}</dd></div>
      <div class="border-b border-line py-4 pr-6"><dt class="text-small text-soft">{{ texts.account.email }}</dt><dd class="mt-0.5 font-semibold wrap-anywhere">{{ admin.email }}</dd></div>
      <div class="border-b border-line py-4 pr-6"><dt class="text-small text-soft">{{ texts.account.role }}</dt><dd class="mt-0.5 font-semibold">{{ texts.roles[admin.role] }}</dd></div>
    </dl>

    <section aria-labelledby="password" class="mt-14 grid gap-x-12 gap-y-6 md:grid-cols-[15rem_minmax(0,1fr)]">
      <div><h2 id="password" class="font-title text-heading font-semibold">{{ texts.account.passwordTitle }}</h2><p class="mt-1.5 text-soft">{{ texts.account.passwordLead }}</p></div>
      <form method="post" class="space-y-6" novalidate @submit.prevent="change">
        <input type="text" name="email" autocomplete="username" :value="admin.email" readonly hidden >
        <TextField v-model="current" :label="texts.account.current" is-password name="current" autocomplete="current-password" :error="isWrong ? texts.account.wrong : failure?.field('currentPassword')" />
        <TextField v-model="next" :label="texts.account.next" :hint="texts.password.hint" is-password name="new" autocomplete="new-password" :error="failure?.field('newPassword')" />
        <NoticeBox v-if="failure && !isWrong && failure.code !== 'invalid'" tone="stop">{{ failure.text }}</NoticeBox>
        <AppButton look="main" type="submit" :busy="isChanging && texts.account.changing">{{ texts.account.change }}</AppButton>
      </form>
    </section>

    <section aria-labelledby="look" class="mt-14 grid gap-x-12 gap-y-5 border-t border-line pt-10 md:grid-cols-[15rem_minmax(0,1fr)]">
      <h2 id="look" class="font-title text-heading font-semibold">{{ texts.account.lookTitle }}</h2>
      <div role="radiogroup" aria-labelledby="look" class="flex flex-wrap gap-2">
        <label v-for="{ value, icon } in looks" :key="value" class="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-field border border-outline px-3 sm:px-4 has-checked:border-ink has-checked:bg-ink has-checked:font-semibold has-checked:text-ground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
          <input v-model="look" type="radio" name="look" :value class="sr-only" ><AppIcon :name="icon" />{{ texts.account.look[value] }}
        </label>
      </div>
    </section>

    <section aria-labelledby="leave" class="mt-14 grid gap-x-12 gap-y-5 border-t border-line pt-10 md:grid-cols-[15rem_minmax(0,1fr)]">
      <div><h2 id="leave" class="font-title text-heading font-semibold">{{ texts.account.outTitle }}</h2><p class="mt-1.5 text-soft">{{ texts.account.outLead }}</p></div>
      <div>
        <AppButton icon="log-out" :busy="isLeaving && texts.account.outBusy" @click="leave">{{ texts.account.out }}</AppButton>
        <NoticeBox v-if="leaveFailure" tone="stop" class="mt-4">{{ leaveFailure.text }}</NoticeBox>
      </div>
    </section>
  </div>
</template>
