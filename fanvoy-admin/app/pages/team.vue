<script setup lang="ts">
import type { AdminRow, Invitation, List } from '#shared/types/admin-api';

definePageMeta({ isForOwners: true });

const me = useAdmin(), { post, remove } = useApi(), route = useRoute();
/** Two lists with pages of their own: ?page= for the admins, ?invited= for the invitations. */
const pageOf = (name: string) => Math.max(1, Math.floor(Number(route.query[name])) || 1);
const to = (change: { page?: number; invited?: number }) => {
  const next = { page: pageOf('page'), invited: pageOf('invited'), ...change };
  return { path: route.path, query: Object.fromEntries(Object.entries(next).filter(([, page]) => page > 1).map(([name, page]) => [name, String(page)])) };
};
const asked = (path: string, page: number) => (page > 1 ? `${path}?page=${page}` : path);
const admins = useLoad<List<AdminRow>>(() => asked('/admins', pageOf('page')));
const invitations = useLoad<List<Invitation>>(() => asked('/invitations', pageOf('invited')));
useRealPage(() => admins.data, (page) => to({ page }));
useRealPage(() => invitations.data, (page) => to({ invited: page }));

const t = texts.team;
const adminColumns = [
  { name: 'name', label: t.columns.name }, { name: 'role', label: t.columns.role }, { name: 'status', label: t.columns.status },
  { name: 'seen', label: t.columns.seen }, { name: 'joined', label: t.columns.joined }, { name: 'action', label: t.columns.action, isPlain: true, isNumber: true },
] as const;
const invitationColumns = [
  { name: 'email', label: t.invited.email }, { name: 'role', label: t.invited.role }, { name: 'by', label: t.invited.by }, { name: 'until', label: t.invited.until }, { name: 'action', label: t.invited.action, isPlain: true, isNumber: true },
] as const;

const isInviting = ref(false);
/** The admin or the invitation that the open dialog is about. It stays while the dialog closes. */
const chosenAdmin = shallowRef<AdminRow>(), isDeciding = ref(false);
const chosenInvitation = shallowRef<Invitation>(), isTakingBack = ref(false);
const change = computed(() => (chosenAdmin.value?.isActive ? 'deactivate' : 'activate'));
function decide(admin: AdminRow) { chosenAdmin.value = admin; isDeciding.value = true; }
function takeBack(invitation: Invitation) { chosenInvitation.value = invitation; isTakingBack.value = true; }
function reloadAll() { void admins.reload(); void invitations.reload(); }
</script>

<template>
  <div>
    <PageHeader :title="t.title" :lead="t.lead"><AppButton look="main" icon="mail" @click="isInviting = true">{{ t.invite }}</AppButton></PageHeader>

    <section aria-labelledby="admins">
      <h2 id="admins" class="mb-4 font-title text-heading font-semibold">{{ t.admins }}</h2>
      <StateBox :of="admins" :rows="3">
        <DataTable v-if="admins.data" :caption="t.admins" :columns="adminColumns" :rows="admins.data.items" :row-key="(a) => a.id">
          <template #name="{ row }"><span class="font-semibold wrap-anywhere">{{ row.name }}</span><span v-if="row.id === me?.id" class="text-soft"> ({{ t.you }})</span><span class="block text-small text-soft wrap-anywhere">{{ row.email }}</span></template>
          <template #role="{ row }">{{ texts.roles[row.role] }}</template>
          <template #status="{ row }"><StatusWord v-bind="lookOf.access(row.isActive)" /></template>
          <template #seen="{ row }"><LocalTime v-if="row.lastSeenAt" :at="row.lastSeenAt" as="ago" /><template v-else>{{ t.never }}</template></template>
          <template #joined="{ row }"><LocalTime :at="row.createdAt" as="day" /></template>
          <template #action="{ row }"><AppButton v-if="row.id !== me?.id" look="quiet" :aria-label="`${row.isActive ? t.deactivate : t.activate}: ${row.name}`" @click="decide(row)">{{ row.isActive ? t.deactivate : t.activate }}</AppButton></template>
        </DataTable>
        <PagerLinks v-if="admins.data && admins.data.pages > 1" v-bind="admins.data" :to="(page) => to({ page })" />
      </StateBox>
    </section>

    <section aria-labelledby="invitations" class="mt-14">
      <h2 id="invitations" class="mb-4 font-title text-heading font-semibold">{{ t.invitations }}</h2>
      <StateBox :of="invitations" :rows="1" :is-empty="!invitations.data?.items.length" :empty="t.invitationsEmpty" :empty-hint="t.invitationsHint" empty-icon="mail">
        <DataTable v-if="invitations.data" :caption="t.invitations" :columns="invitationColumns" :rows="invitations.data.items" :row-key="(i) => i.id">
          <template #email="{ row }"><span class="font-semibold wrap-anywhere">{{ row.email }}</span></template>
          <template #role="{ row }">{{ texts.roles[row.role] }}</template>
          <template #by="{ row }">{{ row.invitedBy ?? t.byServer }}</template>
          <template #until="{ row }"><LocalTime :at="row.expiresAt" /></template>
          <template #action="{ row }"><AppButton look="quiet" :aria-label="`${t.takeBack}: ${row.email}`" @click="takeBack(row)">{{ t.takeBack }}</AppButton></template>
        </DataTable>
        <PagerLinks v-if="invitations.data && invitations.data.pages > 1" v-bind="invitations.data" :to="(page) => to({ invited: page })" />
      </StateBox>
    </section>

    <InviteDialog v-model:open="isInviting" @made="invitations.reload()" />
    <DecisionDialog
      v-if="chosenAdmin"
      v-model:open="isDeciding"
      :action="`${change}_admin`"
      :name="chosenAdmin.name"
      :send="(note) => post(`/admins/${chosenAdmin!.id}/${change}`, { note })"
      @done="reloadAll"
      @stale="reloadAll"
    />
    <DecisionDialog
      v-if="chosenInvitation"
      v-model:open="isTakingBack"
      action="revoke_invitation"
      is-note-optional
      :name="chosenInvitation.email"
      :send="(note) => remove(`/invitations/${chosenInvitation!.id}`, note ? { note } : {})"
      @done="invitations.reload()"
      @stale="invitations.reload()"
    />
  </div>
</template>
